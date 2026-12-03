import type { StoredActivity } from '../imports/activity';
import {
  mapStravaActivity,
  mapWhoopRecords,
  type StravaActivity,
  type StravaLap,
  type StravaStreams,
  type WhoopCycle,
  type WhoopRecovery,
  type WhoopSleep,
  type WhoopWorkout,
} from './map';
import type { SyncStore, TokenRow } from './store';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type ProviderSecrets = {
  stravaClientId: string;
  stravaClientSecret: string;
  whoopClientId: string;
  whoopClientSecret: string;
};

const STRAVA_AUTH = 'https://www.strava.com/oauth/authorize';
const STRAVA_TOKEN = 'https://www.strava.com/oauth/token';
const STRAVA_API = 'https://www.strava.com/api/v3';
const WHOOP_AUTH = 'https://api.prod.whoop.com/oauth/oauth2/auth';
const WHOOP_TOKEN = 'https://api.prod.whoop.com/oauth/oauth2/token';
const WHOOP_API = 'https://api.prod.whoop.com/developer';
const WHOOP_SCOPES = 'read:recovery read:cycles read:sleep read:workout offline';

export function stravaAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const url = new URL(STRAVA_AUTH);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('approval_prompt', 'auto');
  url.searchParams.set('scope', 'activity:read_all');
  url.searchParams.set('state', state);
  return url.toString();
}

export function whoopAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const url = new URL(WHOOP_AUTH);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', WHOOP_SCOPES);
  url.searchParams.set('state', state);
  return url.toString();
}

export async function exchangeStravaCode(fetchImpl: FetchLike, secrets: ProviderSecrets, code: string): Promise<TokenRow> {
  const body = new URLSearchParams({
    client_id: secrets.stravaClientId,
    client_secret: secrets.stravaClientSecret,
    code,
    grant_type: 'authorization_code',
  });
  return readToken('strava', await fetchImpl(STRAVA_TOKEN, { method: 'POST', body }));
}

export async function exchangeWhoopCode(fetchImpl: FetchLike, secrets: ProviderSecrets, code: string, redirectUri: string): Promise<TokenRow> {
  const body = new URLSearchParams({
    client_id: secrets.whoopClientId,
    client_secret: secrets.whoopClientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  });
  return readToken('whoop', await fetchImpl(WHOOP_TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }));
}

export async function syncStrava(store: SyncStore, fetchImpl: FetchLike, secrets: ProviderSecrets, since: string): Promise<{ activities: StoredActivity[]; warnings: string[] }> {
  const warnings: string[] = [];
  const token = await freshToken(store, fetchImpl, secrets, 'strava');
  if (!token) return { activities: [], warnings: ['Strava is not connected.'] };
  const after = Math.floor(Date.parse(`${since}T00:00:00Z`) / 1000);
  const summaries: StravaActivity[] = [];
  for (let page = 1; page <= 6; page += 1) {
    const response = await fetchImpl(`${STRAVA_API}/athlete/activities?after=${after}&per_page=50&page=${page}`, {
      headers: { Authorization: `Bearer ${token.accessToken}` },
    });
    if (response.status === 429) {
      warnings.push('Strava rate limit reached. The next sync will continue.');
      break;
    }
    if (!response.ok) {
      warnings.push('Strava activities could not be read.');
      break;
    }
    const pageRows = (await response.json()) as StravaActivity[];
    summaries.push(...pageRows);
    if (pageRows.length < 50) break;
  }
  const activities: StoredActivity[] = [];
  for (const summary of summaries) {
    const detailed = await stravaDetail(fetchImpl, token.accessToken, summary, warnings);
    if (detailed) {
      activities.push(detailed);
      await store.upsertActivity(detailed);
    }
  }
  await store.putCursor('strava', new Date().toISOString());
  return { activities, warnings };
}

export async function syncOneStrava(store: SyncStore, fetchImpl: FetchLike, secrets: ProviderSecrets, activityId: number): Promise<void> {
  const token = await freshToken(store, fetchImpl, secrets, 'strava');
  if (!token) return;
  const response = await fetchImpl(`${STRAVA_API}/activities/${activityId}`, { headers: { Authorization: `Bearer ${token.accessToken}` } });
  if (!response.ok) return;
  const summary = (await response.json()) as StravaActivity;
  const mapped = await stravaDetail(fetchImpl, token.accessToken, summary, []);
  if (mapped) await store.upsertActivity(mapped);
  await store.putCursor('strava', new Date().toISOString());
}

export async function syncWhoop(store: SyncStore, fetchImpl: FetchLike, secrets: ProviderSecrets, since: string): Promise<{ activities: StoredActivity[]; warnings: string[] }> {
  const warnings: string[] = [];
  const token = await freshToken(store, fetchImpl, secrets, 'whoop');
  if (!token) return { activities: [], warnings: ['WHOOP is not connected.'] };
  const start = `${since}T00:00:00.000Z`;
  const cycles = await whoopPages<WhoopCycle>(fetchImpl, token.accessToken, '/v2/cycle', start, warnings);
  const recoveries = await whoopPages<WhoopRecovery>(fetchImpl, token.accessToken, '/v2/recovery', start, warnings);
  const sleeps = await whoopPages<WhoopSleep>(fetchImpl, token.accessToken, '/v2/activity/sleep', start, warnings);
  const workouts = await whoopPages<WhoopWorkout>(fetchImpl, token.accessToken, '/v2/activity/workout', start, warnings);
  const activities = mapWhoopRecords({ cycles, recoveries, sleeps, workouts });
  for (const activity of activities) await store.upsertActivity(activity);
  await store.putCursor('whoop', new Date().toISOString());
  return { activities, warnings };
}

export async function syncWhoopResource(store: SyncStore, fetchImpl: FetchLike, secrets: ProviderSecrets, kind: 'sleep' | 'workout' | 'recovery', id: string): Promise<void> {
  const token = await freshToken(store, fetchImpl, secrets, 'whoop');
  if (!token) return;
  const headers = { Authorization: `Bearer ${token.accessToken}` };
  if (kind === 'workout') {
    const response = await fetchImpl(`${WHOOP_API}/v2/activity/workout/${id}`, { headers });
    if (!response.ok) return;
    const activities = mapWhoopRecords({ workouts: [(await response.json()) as WhoopWorkout] });
    for (const activity of activities) await store.upsertActivity(activity);
  } else if (kind === 'sleep' || kind === 'recovery') {
    const response = await fetchImpl(`${WHOOP_API}/v2/activity/sleep/${id}`, { headers });
    if (!response.ok) return;
    const sleep = (await response.json()) as WhoopSleep;
    const sleeps = mapWhoopRecords({ sleeps: [sleep] });
    for (const activity of sleeps) await store.upsertActivity(activity);
    if (sleep.cycle_id != null) {
      const cycleResponse = await fetchImpl(`${WHOOP_API}/v2/cycle/${sleep.cycle_id}`, { headers });
      const recoveryResponse = await fetchImpl(`${WHOOP_API}/v2/cycle/${sleep.cycle_id}/recovery`, { headers });
      const cycles = cycleResponse.ok ? [(await cycleResponse.json()) as WhoopCycle] : [];
      const recoveries = recoveryResponse.ok ? [(await recoveryResponse.json()) as WhoopRecovery] : [];
      for (const activity of mapWhoopRecords({ cycles, recoveries })) await store.upsertActivity(activity);
    }
  }
  await store.putCursor('whoop', new Date().toISOString());
}

async function stravaDetail(fetchImpl: FetchLike, accessToken: string, summary: StravaActivity, warnings: string[]): Promise<StoredActivity | null> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  let laps: StravaLap[] = [];
  let streams: StravaStreams | undefined;
  const running = /run/i.test(summary.sport_type || summary.type || '');
  if (running) {
    const lapResponse = await fetchImpl(`${STRAVA_API}/activities/${summary.id}/laps`, { headers });
    if (lapResponse.ok) laps = (await lapResponse.json()) as StravaLap[];
    const streamResponse = await fetchImpl(`${STRAVA_API}/activities/${summary.id}/streams?keys=heartrate,time,distance&key_by_type=true`, { headers });
    if (streamResponse.status === 429) warnings.push('Strava rate limit reached while reading heart rate.');
    else if (streamResponse.ok) {
      const payload = (await streamResponse.json()) as { heartrate?: { data?: number[] }; time?: { data?: number[] }; distance?: { data?: number[] } };
      streams = { heartrate: payload.heartrate?.data, time: payload.time?.data, distance: payload.distance?.data };
    }
  }
  return mapStravaActivity(summary, laps, streams);
}

async function whoopPages<T>(fetchImpl: FetchLike, accessToken: string, path: string, start: string, warnings: string[]): Promise<T[]> {
  const rows: T[] = [];
  let next: string | null = null;
  for (let page = 0; page < 8; page += 1) {
    const url = new URL(`${WHOOP_API}${path}`);
    url.searchParams.set('limit', '25');
    url.searchParams.set('start', start);
    if (next) url.searchParams.set('nextToken', next);
    const response = await fetchImpl(url.toString(), { headers: { Authorization: `Bearer ${accessToken}` } });
    if (response.status === 429) {
      warnings.push('WHOOP rate limit reached. The next sync will continue.');
      break;
    }
    if (!response.ok) {
      warnings.push(`WHOOP ${path} could not be read.`);
      break;
    }
    const payload = (await response.json()) as { records?: T[]; next_token?: string | null };
    rows.push(...(payload.records ?? []));
    next = payload.next_token ?? null;
    if (!next) break;
  }
  return rows;
}

async function freshToken(store: SyncStore, fetchImpl: FetchLike, secrets: ProviderSecrets, provider: 'strava' | 'whoop'): Promise<TokenRow | null> {
  const current = await store.getToken(provider);
  if (!current) return null;
  if (current.expiresAt * 1000 > Date.now() + 60_000) return current;
  const body = new URLSearchParams({
    client_id: provider === 'strava' ? secrets.stravaClientId : secrets.whoopClientId,
    client_secret: provider === 'strava' ? secrets.stravaClientSecret : secrets.whoopClientSecret,
    grant_type: 'refresh_token',
    refresh_token: current.refreshToken,
  });
  const endpoint = provider === 'strava' ? STRAVA_TOKEN : WHOOP_TOKEN;
  const response = await fetchImpl(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!response.ok) return current;
  const next = await readToken(provider, response);
  next.athleteId = next.athleteId ?? current.athleteId;
  await store.putToken(next);
  return next;
}

async function readToken(provider: 'strava' | 'whoop', response: Response): Promise<TokenRow> {
  if (!response.ok) throw new Error(`${provider} token exchange failed.`);
  const payload = (await response.json()) as { access_token?: string; refresh_token?: string; expires_at?: number; expires_in?: number; athlete?: { id?: number } };
  if (!payload.access_token || !payload.refresh_token) throw new Error(`${provider} did not return tokens.`);
  const expiresAt = payload.expires_at ?? Math.floor(Date.now() / 1000) + (payload.expires_in ?? 3600);
  return {
    provider,
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresAt,
    athleteId: payload.athlete?.id != null ? String(payload.athlete.id) : null,
  };
}
