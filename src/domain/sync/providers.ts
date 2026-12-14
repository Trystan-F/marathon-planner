import { addDays, todayIso } from '../dates';
import type { StoredActivity } from '../imports/activity';
import {
  completeMfa,
  GARMIN_API,
  garminApiHeaders,
  loginWithPassword,
  refreshTokens,
  tokenExpiresSoon,
  tokenExpiry,
  type FetchLike,
} from './garminLogin';
import type { GarminWorkout } from '../garminWorkout';
import { mapGarminActivity, mapWhoopRecords, type GarminActivity, type GarminSplit, type WhoopCycle, type WhoopRecovery, type WhoopSleep, type WhoopWorkout } from './map';
import type { SyncStore, TokenRow } from './store';

export type { FetchLike };

export type ProviderSecrets = {
  garminEmail: string;
  garminPassword: string;
  whoopClientId: string;
  whoopClientSecret: string;
};

const WHOOP_AUTH = 'https://api.prod.whoop.com/oauth/oauth2/auth';
const WHOOP_TOKEN = 'https://api.prod.whoop.com/oauth/oauth2/token';
const WHOOP_API = 'https://api.prod.whoop.com/developer';
const WHOOP_SCOPES = 'read:recovery read:cycles read:sleep read:workout offline';

export function whoopAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const url = new URL(WHOOP_AUTH);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', WHOOP_SCOPES);
  url.searchParams.set('state', state);
  return url.toString();
}

export async function exchangeWhoopCode(fetchImpl: FetchLike, secrets: ProviderSecrets, code: string, redirectUri: string): Promise<TokenRow> {
  const body = new URLSearchParams({
    client_id: secrets.whoopClientId,
    client_secret: secrets.whoopClientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  });
  const response = await fetchImpl(WHOOP_TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!response.ok) throw new Error(`WHOOP token exchange returned HTTP ${response.status}. Reconnect WHOOP in Settings → Connections.`);
  const payload = (await response.json()) as { access_token?: string; refresh_token?: string; expires_in?: number };
  if (!payload.access_token || !payload.refresh_token) throw new Error('WHOOP did not return tokens. Reconnect WHOOP in Settings → Connections.');
  return {
    provider: 'whoop',
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresAt: Math.floor(Date.now() / 1000) + (payload.expires_in ?? 3600),
    athleteId: null,
    clientId: null,
  };
}

export async function syncGarmin(
  store: SyncStore,
  fetchImpl: FetchLike,
  secrets: ProviderSecrets,
  since: string,
  delayMs = 0,
): Promise<{ activities: StoredActivity[]; warnings: string[] }> {
  const warnings: string[] = [];
  const access = await garminAccess(store, fetchImpl, secrets, delayMs);
  const state = await store.getSyncState('garmin');
  const start = incrementalStart(since, state.lastSyncedAt);
  const end = todayIso();
  const summaries: GarminActivity[] = [];
  for (let offset = 0; offset < 200; offset += 20) {
    const url = `${GARMIN_API}/activitylist-service/activities/search/activities?startDate=${start}&endDate=${end}&start=${offset}&limit=20`;
    const response = await fetchImpl(url, { headers: garminApiHeaders(access) });
    if (response.status === 429) {
      warnings.push('Garmin rate limit reached. Saved runs stay, and the next sync will continue.');
      break;
    }
    if (!response.ok) throw new Error(`Garmin activities could not be read (${response.status}).`);
    const page = (await response.json()) as GarminActivity[];
    summaries.push(...page);
    if (page.length < 20) break;
  }
  const activities: StoredActivity[] = [];
  let detailed = 0;
  for (const summary of summaries) {
    const sport = summary.activityType?.typeKey ?? '';
    if (!/run|trail|treadmill|track/i.test(sport)) continue;
    let laps: GarminSplit[] = [];
    if (detailed < 25 && summary.activityId != null) {
      const splitResponse = await fetchImpl(`${GARMIN_API}/activity-service/activity/${summary.activityId}/splits`, { headers: garminApiHeaders(access) });
      if (splitResponse.ok) laps = readSplits(await splitResponse.json());
      else warnings.push(`Splits for Garmin activity ${summary.activityId} were not available (${splitResponse.status}).`);
      detailed += 1;
    }
    const mapped = mapGarminActivity(summary, laps);
    if (!mapped) continue;
    activities.push(mapped);
    await store.upsertActivity(mapped);
  }
  if (summaries.filter((item) => /run|trail|treadmill|track/i.test(item.activityType?.typeKey ?? '')).length > detailed) {
    warnings.push('Some Garmin runs were saved without splits. The next sync will try again.');
  }
  return { activities, warnings };
}

export async function syncWhoop(store: SyncStore, fetchImpl: FetchLike, secrets: ProviderSecrets, since: string): Promise<{ activities: StoredActivity[]; warnings: string[] }> {
  const warnings: string[] = [];
  const fresh = await freshWhoop(store, fetchImpl, secrets);
  if (fresh.warning) return { activities: [], warnings: [fresh.warning] };
  if (!fresh.token) return { activities: [], warnings: ['WHOOP is not connected.'] };
  const token = fresh.token;
  const start = `${since}T00:00:00Z`;
  const cycles = await whoopPages<WhoopCycle>(fetchImpl, token.accessToken, '/v2/cycle', start, warnings);
  const recoveries = await whoopPages<WhoopRecovery>(fetchImpl, token.accessToken, '/v2/recovery', start, warnings);
  const sleeps = await whoopPages<WhoopSleep>(fetchImpl, token.accessToken, '/v2/activity/sleep', start, warnings);
  const workouts = await whoopPages<WhoopWorkout>(fetchImpl, token.accessToken, '/v2/activity/workout', start, warnings);
  const activities = mapWhoopRecords({ cycles, recoveries, sleeps, workouts });
  for (const activity of activities) await store.upsertActivity(activity);
  return { activities, warnings };
}

export async function syncWhoopResource(store: SyncStore, fetchImpl: FetchLike, secrets: ProviderSecrets, kind: 'sleep' | 'workout' | 'recovery', id: string): Promise<void> {
  const fresh = await freshWhoop(store, fetchImpl, secrets);
  if (!fresh.token) return;
  const token = fresh.token;
  const headers = { Authorization: `Bearer ${token.accessToken}` };
  if (kind === 'workout') {
    const response = await fetchImpl(`${WHOOP_API}/v2/activity/workout/${id}`, { headers });
    if (!response.ok) return;
    for (const activity of mapWhoopRecords({ workouts: [(await response.json()) as WhoopWorkout] })) await store.upsertActivity(activity);
  } else {
    const response = await fetchImpl(`${WHOOP_API}/v2/activity/sleep/${id}`, { headers });
    if (!response.ok) return;
    const sleep = (await response.json()) as WhoopSleep;
    for (const activity of mapWhoopRecords({ sleeps: [sleep] })) await store.upsertActivity(activity);
    if (sleep.cycle_id != null) {
      const cycleResponse = await fetchImpl(`${WHOOP_API}/v2/cycle/${sleep.cycle_id}`, { headers });
      const recoveryResponse = await fetchImpl(`${WHOOP_API}/v2/cycle/${sleep.cycle_id}/recovery`, { headers });
      const cycles = cycleResponse.ok ? [(await cycleResponse.json()) as WhoopCycle] : [];
      const recoveries = recoveryResponse.ok ? [(await recoveryResponse.json()) as WhoopRecovery] : [];
      for (const activity of mapWhoopRecords({ cycles, recoveries })) await store.upsertActivity(activity);
    }
  }
}

export async function finishGarminMfa(store: SyncStore, fetchImpl: FetchLike, code: string): Promise<void> {
  const pending = await store.getMfa();
  if (!pending) throw new Error('Garmin is not waiting for a verification code.');
  const tokens = await completeMfa(fetchImpl, pending, code);
  await saveGarminTokens(store, tokens);
  await store.putMfa(null);
}

async function garminAccess(store: SyncStore, fetchImpl: FetchLike, secrets: ProviderSecrets, delayMs: number): Promise<string> {
  const current = await store.getToken('garmin');
  if (current?.clientId && !tokenExpiresSoon(current.accessToken)) return current.accessToken;
  if (current?.clientId) {
    try {
      const refreshed = await refreshTokens(fetchImpl, { accessToken: current.accessToken, refreshToken: current.refreshToken, clientId: current.clientId });
      await saveGarminTokens(store, refreshed);
      return refreshed.accessToken;
    } catch {
      /* Refresh failed. Sign in again with the worker secrets. */
    }
  }
  if (!secrets.garminEmail || !secrets.garminPassword) throw new Error('Garmin email and password are not set on the worker.');
  const login = await loginWithPassword(fetchImpl, secrets.garminEmail, secrets.garminPassword, delayMs);
  if (login.status === 'mfa') {
    await store.putMfa(login.pending);
    throw new Error('Garmin asked for a verification code. Enter it under Connections.');
  }
  await saveGarminTokens(store, login.tokens);
  await store.putMfa(null);
  return login.tokens.accessToken;
}

export type GarminExisting = {
  workoutId?: number;
  scheduleId?: number | null;
  scheduledDate?: string;
};

export type GarminSendSuccess = {
  ok: true;
  key: string;
  workoutId: number;
  workoutScheduleId: number | null;
  date: string;
  /** True when an existing Garmin workout was updated instead of created. */
  updated: boolean;
  /** True when the stored workout was gone, so a new one was created. */
  replaced: boolean;
};

export type GarminSendResult =
  | GarminSendSuccess
  | { ok: false; code: 'mfa_required'; method: string; error: string };

export type GarminBatchResult =
  | { ok: false; code: 'mfa_required'; method: string; error: string }
  | { ok: true; results: ({ ok: true } & Omit<GarminSendSuccess, 'ok'> | { ok: false; key: string; error: string })[] };

export type GarminSendItem = {
  key: string;
  workout: GarminWorkout;
  date: string;
} & GarminExisting;

/**
 * Create or update a running workout, then make the calendar date match.
 * A second send uses PUT on the stored workout id. The old calendar entry is
 * removed before a new date is posted, so the same session does not stack.
 * If Garmin no longer has that workout (HTTP 404), one new workout is created.
 * Any other update failure stops there and does not create another workout.
 * Not verified against a live Garmin account.
 */
export async function sendPlannedWorkout(
  store: SyncStore,
  fetchImpl: FetchLike,
  secrets: ProviderSecrets,
  workout: GarminWorkout,
  date: string,
  delayMs = 0,
  existing?: GarminExisting,
): Promise<GarminSendResult> {
  const batch = await sendPlannedWorkouts(store, fetchImpl, secrets, [{ key: 'session', workout, date, ...existing }], delayMs);
  if (!batch.ok) return batch;
  const first = batch.results[0];
  if (!first || !first.ok) throw new Error(first && !first.ok ? first.error : 'Garmin send failed.');
  return first;
}

export async function sendPlannedWorkouts(
  store: SyncStore,
  fetchImpl: FetchLike,
  secrets: ProviderSecrets,
  items: readonly GarminSendItem[],
  delayMs = 0,
): Promise<GarminBatchResult> {
  let access: string;
  try {
    access = await garminAccess(store, fetchImpl, secrets, delayMs);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Garmin send failed.';
    if (message.includes('verification code')) {
      const pending = await store.getMfa();
      return {
        ok: false,
        code: 'mfa_required',
        method: pending?.method ?? 'email',
        error: 'Garmin asked for a verification code. Enter it here. It is sent only to your worker.',
      };
    }
    throw error;
  }
  const results: Extract<GarminBatchResult, { ok: true }>['results'] = [];
  let stopped = false;
  let stoppedMessage = '';
  for (const item of items) {
    if (stopped) {
      results.push({ ok: false, key: item.key, error: stoppedMessage });
      continue;
    }
    try {
      const scheduled = await upsertAndSchedule(fetchImpl, access, item);
      results.push({ ok: true, key: item.key, ...scheduled });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Garmin send failed.';
      results.push({ ok: false, key: item.key, error: message });
      if (/HTTP 429|rate limit/i.test(message)) {
        stopped = true;
        stoppedMessage = message;
      }
    }
  }
  return { ok: true, results };
}

async function upsertAndSchedule(
  fetchImpl: FetchLike,
  accessToken: string,
  item: GarminSendItem,
): Promise<Omit<GarminSendSuccess, 'ok' | 'key'>> {
  const headers = { ...garminApiHeaders(accessToken), 'Content-Type': 'application/json' };
  let workoutId = item.workoutId;
  let updated = false;
  let replaced = false;
  if (workoutId != null) {
    const put = await fetchImpl(`${GARMIN_API}/workout-service/workout/${workoutId}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ ...item.workout, workoutId }),
    });
    if (put.status === 429) throw new Error('Garmin rate limit reached (HTTP 429). Wait and send the workout again.');
    if (put.status === 403) throw new Error('Garmin blocked the workout update (HTTP 403). A datacentre address is often refused.');
    if (put.status === 404) {
      workoutId = undefined;
      replaced = true;
    } else if (!put.ok) {
      throw new Error(`Garmin did not update workout ${item.workoutId} (HTTP ${put.status}). No second workout was created.`);
    } else {
      updated = true;
    }
  }
  if (workoutId == null) {
    const created = await fetchImpl(`${GARMIN_API}/workout-service/workout`, {
      method: 'POST',
      headers,
      body: JSON.stringify(item.workout),
    });
    if (created.status === 429) throw new Error('Garmin rate limit reached (HTTP 429). Wait and send the workout again.');
    if (created.status === 403) throw new Error('Garmin blocked the workout request (HTTP 403). A datacentre address is often refused.');
    const createdBody = await readJsonObject(created);
    const createdId = typeof createdBody.workoutId === 'number' ? createdBody.workoutId : Number(createdBody.workoutId);
    if (!created.ok || !Number.isFinite(createdId)) throw new Error(`Garmin did not create the workout (HTTP ${created.status}).`);
    workoutId = createdId;
  }
  const sameDate = updated && item.scheduleId != null && item.scheduledDate === item.date;
  if (sameDate) {
    return { workoutId, workoutScheduleId: item.scheduleId ?? null, date: item.date, updated: true, replaced: false };
  }
  if (item.scheduleId != null) {
    const removed = await fetchImpl(`${GARMIN_API}/workout-service/schedule/${item.scheduleId}`, { method: 'DELETE', headers });
    if (removed.status === 429) throw new Error(`Workout ${workoutId} was updated, but Garmin rate limited the date change (HTTP 429).`);
    if (!removed.ok && removed.status !== 404) {
      throw new Error(`Workout ${workoutId} was updated, but Garmin did not clear the old calendar date (HTTP ${removed.status}). No second workout was created.`);
    }
  }
  const scheduled = await fetchImpl(`${GARMIN_API}/workout-service/schedule/${workoutId}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ date: item.date }),
  });
  if (scheduled.status === 429) throw new Error(`Workout ${workoutId} was saved, but Garmin rate limited scheduling (HTTP 429).`);
  const scheduledBody = await readJsonObject(scheduled);
  if (!scheduled.ok) throw new Error(`Workout ${workoutId} was saved, but Garmin did not schedule it (HTTP ${scheduled.status}).`);
  const scheduleId = typeof scheduledBody.workoutScheduleId === 'number' ? scheduledBody.workoutScheduleId : null;
  return { workoutId, workoutScheduleId: scheduleId, date: item.date, updated, replaced };
}

async function readJsonObject(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

async function saveGarminTokens(store: SyncStore, tokens: { accessToken: string; refreshToken: string; clientId: string }): Promise<void> {
  await store.putToken({
    provider: 'garmin',
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokenExpiry(tokens.accessToken) ?? Math.floor(Date.now() / 1000) + 3600,
    athleteId: null,
    clientId: tokens.clientId,
  });
}

/** WHOOP collection queries use UTC instants. Fractional seconds are omitted; their page-2 example sends nextToken alone. */
export function whoopInstant(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.replace(/\.\d{3}Z$/, 'Z');
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function whoopReadWarning(path: string, status: number): string {
  const reconnect = status === 401 || status === 403;
  const action = reconnect
    ? 'Reconnect WHOOP in Settings → Connections.'
    : 'Reconnect will not fix this.';
  return `WHOOP ${path} returned HTTP ${status}. ${action}`;
}

async function whoopPages<T>(fetchImpl: FetchLike, accessToken: string, path: string, start: string, warnings: string[]): Promise<T[]> {
  const rows: T[] = [];
  let next: string | null = null;
  const end = whoopInstant(new Date().toISOString());
  for (let page = 0; page < 8; page += 1) {
    const url = new URL(`${WHOOP_API}${path}`);
    url.searchParams.set('limit', '25');
    if (next) url.searchParams.set('nextToken', next);
    else {
      url.searchParams.set('start', whoopInstant(start));
      url.searchParams.set('end', end);
    }
    const response = await fetchImpl(url.toString(), { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } });
    if (response.status === 429) {
      warnings.push('WHOOP rate limit reached. The next sync will continue.');
      break;
    }
    if (!response.ok) {
      warnings.push(whoopReadWarning(path, response.status));
      break;
    }
    const payload = (await response.json()) as { records?: T[]; next_token?: string | null; nextToken?: string | null };
    rows.push(...(payload.records ?? []));
    next = payload.next_token ?? payload.nextToken ?? null;
    if (!next) break;
  }
  return rows;
}

async function freshWhoop(store: SyncStore, fetchImpl: FetchLike, secrets: ProviderSecrets): Promise<{ token: TokenRow | null; warning: string | null }> {
  const current = await store.getToken('whoop');
  if (!current) return { token: null, warning: null };
  if (current.expiresAt * 1000 > Date.now() + 60_000) return { token: current, warning: null };
  const body = new URLSearchParams({
    client_id: secrets.whoopClientId,
    client_secret: secrets.whoopClientSecret,
    grant_type: 'refresh_token',
    refresh_token: current.refreshToken,
  });
  const response = await fetchImpl(WHOOP_TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!response.ok) {
    return { token: null, warning: `WHOOP token refresh returned HTTP ${response.status}. Reconnect WHOOP in Settings → Connections.` };
  }
  const payload = (await response.json()) as { access_token?: string; refresh_token?: string; expires_in?: number };
  if (!payload.access_token) {
    return { token: null, warning: `WHOOP token refresh returned HTTP ${response.status} without an access token. Reconnect WHOOP in Settings → Connections.` };
  }
  const next: TokenRow = {
    provider: 'whoop',
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token || current.refreshToken,
    expiresAt: Math.floor(Date.now() / 1000) + (payload.expires_in ?? 3600),
    athleteId: current.athleteId,
    clientId: current.clientId,
  };
  await store.putToken(next);
  return { token: next, warning: null };
}

function readSplits(payload: unknown): GarminSplit[] {
  if (Array.isArray(payload)) return payload as GarminSplit[];
  if (payload && typeof payload === 'object' && Array.isArray((payload as { lapDTOs?: unknown }).lapDTOs)) {
    return (payload as { lapDTOs: GarminSplit[] }).lapDTOs;
  }
  return [];
}

function incrementalStart(since: string, lastSyncedAt: string | null): string {
  if (!lastSyncedAt) return since;
  const day = lastSyncedAt.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return since;
  const recent = addDays(day, -1);
  return recent > since ? recent : since;
}

