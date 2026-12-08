import { isGarminRunningWorkout, type GarminWorkout } from '../garminWorkout';
import { syncGarmin, syncWhoop, syncWhoopResource, exchangeWhoopCode, whoopAuthorizeUrl, finishGarminMfa, sendPlannedWorkout, sendPlannedWorkouts, type FetchLike, type GarminSendItem, type ProviderSecrets } from './providers';
import type { Provider, SyncStore } from './store';

export const ALLOWED_ORIGIN = 'https://trystan-f.github.io';
const APP_RETURN = 'https://trystan-f.github.io/marathon-planner/#/settings';

export type SyncSecrets = ProviderSecrets & {
  accessToken: string;
  whoopWebhookSecret: string;
};

export async function handleSyncRequest(request: Request, store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike = fetch, loginDelayMs = 0): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request) });
  if (url.pathname === '/whoop/webhook' && request.method === 'POST') return whoopEvent(request, store, secrets, fetchImpl);
  if (url.pathname === '/oauth/whoop/callback' && request.method === 'GET') return whoopCallback(url, store, secrets, fetchImpl);
  if (!authorized(request, secrets.accessToken)) return json({ error: 'Unauthorized.' }, 401, request);
  if (url.pathname === '/oauth/whoop/start' && request.method === 'POST') return startWhoop(url, store, secrets, request);
  if (url.pathname === '/garmin/code' && request.method === 'POST') return garminCode(request, store, fetchImpl);
  if (url.pathname === '/garmin/workout' && request.method === 'POST') return sendWorkout(request, store, secrets, fetchImpl, loginDelayMs);
  if (url.pathname === '/garmin/workouts' && request.method === 'POST') return sendWorkouts(request, store, secrets, fetchImpl, loginDelayMs);
  if (url.pathname === '/status' && request.method === 'GET') return status(store, secrets, request);
  if (url.pathname === '/disconnect' && request.method === 'POST') return disconnect(request, store);
  if (url.pathname === '/sync' && request.method === 'POST') return sync(request, store, secrets, fetchImpl, loginDelayMs);
  if (url.pathname === '/activities' && request.method === 'GET') {
    return json({ activities: await store.listActivities(url.searchParams.get('since')), removedKeys: await store.listRemovals() }, 200, request);
  }
  return json({ error: 'Not found.' }, 404, request);
}

export async function syncAll(store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike, since: string): Promise<void> {
  await runSync(store, secrets, fetchImpl, since, 2000);
}

async function startWhoop(url: URL, store: SyncStore, secrets: SyncSecrets, request: Request): Promise<Response> {
  if (!secrets.whoopClientId) return json({ error: 'WHOOP is not configured on the worker.' }, 503, request);
  const state = randomState();
  await store.putState(state, 'whoop');
  const authorizeUrl = whoopAuthorizeUrl(secrets.whoopClientId, `${url.origin}/oauth/whoop/callback`, state);
  return json({ authorizeUrl }, 200, request);
}

async function whoopCallback(url: URL, store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike): Promise<Response> {
  const code = url.searchParams.get('code') ?? '';
  const state = url.searchParams.get('state') ?? '';
  if (!code || (await store.takeState(state)) !== 'whoop') return Response.redirect(`${APP_RETURN}?connected=error`, 302);
  try {
    await store.putToken(await exchangeWhoopCode(fetchImpl, secrets, code, `${url.origin}/oauth/whoop/callback`));
    await store.putSyncState('whoop', { ...(await store.getSyncState('whoop')), lastError: null, needsCode: false });
  } catch {
    return Response.redirect(`${APP_RETURN}?connected=error`, 302);
  }
  return Response.redirect(`${APP_RETURN}?connected=whoop`, 302);
}

async function garminCode(request: Request, store: SyncStore, fetchImpl: FetchLike): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { code?: string } | null;
  const code = body?.code?.trim() ?? '';
  if (!code) return json({ error: 'Enter the Garmin verification code.' }, 400, request);
  try {
    await finishGarminMfa(store, fetchImpl, code);
    const previous = await store.getSyncState('garmin');
    await store.putSyncState('garmin', { lastSyncedAt: previous.lastSyncedAt, lastError: null, needsCode: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Garmin did not accept that code.';
    const previous = await store.getSyncState('garmin');
    await store.putSyncState('garmin', { lastSyncedAt: previous.lastSyncedAt, lastError: message, needsCode: true });
    return json({ error: message }, 400, request);
  }
  return json({ ok: true }, 200, request);
}

async function sendWorkout(request: Request, store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike, loginDelayMs: number): Promise<Response> {
  const raw = await request.text();
  if (raw.length > 100_000) return json({ ok: false, error: 'That workout is too large to send.' }, 400, request);
  const parsed = parseJson(raw);
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, 400, request);
  const item = parseSendItem(parsed.value, 'session');
  if (!item.ok) return json({ ok: false, error: item.error }, 400, request);
  try {
    const result = await sendPlannedWorkout(store, fetchImpl, secrets, item.item.workout, item.item.date, loginDelayMs, item.item);
    if (!result.ok) return mfaResponse(store, result, request);
    return json(result, 200, request);
  } catch (error) {
    return garminFailure(error, request);
  }
}

async function sendWorkouts(request: Request, store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike, loginDelayMs: number): Promise<Response> {
  const raw = await request.text();
  if (raw.length > 400_000) return json({ ok: false, error: 'That week is too large to send.' }, 400, request);
  const parsed = parseJson(raw);
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, 400, request);
  const body = parsed.value as { items?: unknown };
  if (!Array.isArray(body.items) || body.items.length === 0) return json({ ok: false, error: 'Send at least one running workout.' }, 400, request);
  if (body.items.length > 8) return json({ ok: false, error: 'Send at most eight workouts at once.' }, 400, request);
  const items: GarminSendItem[] = [];
  for (const [index, value] of body.items.entries()) {
    const item = parseSendItem(value, `item-${index + 1}`);
    if (!item.ok) return json({ ok: false, error: item.error }, 400, request);
    items.push(item.item);
  }
  try {
    const result = await sendPlannedWorkouts(store, fetchImpl, secrets, items, loginDelayMs);
    if (!result.ok) return mfaResponse(store, result, request);
    return json(result, 200, request);
  } catch (error) {
    return garminFailure(error, request);
  }
}

async function mfaResponse(store: SyncStore, result: { error: string }, request: Request): Promise<Response> {
  const previous = await store.getSyncState('garmin');
  await store.putSyncState('garmin', { lastSyncedAt: previous.lastSyncedAt, lastError: result.error, needsCode: true });
  return json(result, 401, request);
}

function garminFailure(error: unknown, request: Request): Response {
  const message = error instanceof Error ? error.message : 'Garmin send failed.';
  const status = /HTTP 429|rate limit/i.test(message) ? 429 : /captcha|HTTP 403|blocked/i.test(message) ? 403 : 400;
  return json({ ok: false, error: message }, status, request);
}

function parseJson(raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false, error: 'The workout body was not JSON.' };
  }
}

function parseSendItem(value: unknown, fallbackKey: string): { ok: true; item: GarminSendItem } | { ok: false; error: string } {
  if (!value || typeof value !== 'object') return { ok: false, error: 'A workout item was not an object.' };
  const body = value as Record<string, unknown>;
  if (typeof body.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
    return { ok: false, error: 'Send the session date as YYYY-MM-DD. A moved session uses its current date.' };
  }
  if (!isGarminRunningWorkout(body.workout)) {
    return { ok: false, error: 'Only a running workout in min/km can be sent. Kilometres per hour are not sent to Garmin.' };
  }
  let workoutId: number | undefined;
  if (body.workoutId != null) {
    if (!positiveInt(body.workoutId)) return { ok: false, error: 'workoutId must be a positive whole number.' };
    workoutId = body.workoutId;
  }
  let scheduleId: number | null | undefined;
  if (body.scheduleId === null) scheduleId = null;
  else if (body.scheduleId != null) {
    if (!positiveInt(body.scheduleId)) return { ok: false, error: 'scheduleId must be a positive whole number or null.' };
    scheduleId = body.scheduleId;
  }
  let scheduledDate: string | undefined;
  if (body.scheduledDate != null) {
    if (typeof body.scheduledDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.scheduledDate)) {
      return { ok: false, error: 'scheduledDate must be YYYY-MM-DD.' };
    }
    scheduledDate = body.scheduledDate;
  }
  const key = typeof body.key === 'string' && body.key.length > 0 && body.key.length <= 80 ? body.key : fallbackKey;
  const item: GarminSendItem = { key, workout: body.workout as GarminWorkout, date: body.date, scheduleId, scheduledDate };
  if (workoutId != null) item.workoutId = workoutId;
  return { ok: true, item };
}

function positiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

async function status(store: SyncStore, secrets: SyncSecrets, request: Request): Promise<Response> {
  const garmin = await store.getSyncState('garmin');
  const whoopToken = await store.getToken('whoop');
  const whoop = await store.getSyncState('whoop');
  return json({
    garmin: {
      configured: secrets.garminEmail.length > 0 && secrets.garminPassword.length > 0,
      connected: (await store.getToken('garmin')) != null,
      needsCode: garmin.needsCode || (await store.getMfa()) != null,
      lastSyncedAt: garmin.lastSyncedAt,
      lastError: garmin.lastError,
    },
    whoop: { connected: whoopToken != null, lastSyncedAt: whoop.lastSyncedAt, lastError: whoop.lastError },
  }, 200, request);
}

async function disconnect(request: Request, store: SyncStore): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { provider?: Provider } | null;
  if (body?.provider !== 'garmin' && body?.provider !== 'whoop') return json({ error: 'Unknown provider.' }, 400, request);
  await store.deleteToken(body.provider);
  if (body.provider === 'garmin') await store.putMfa(null);
  const previous = await store.getSyncState(body.provider);
  await store.putSyncState(body.provider, { ...previous, needsCode: false, lastError: null });
  return json({ ok: true }, 200, request);
}

async function sync(request: Request, store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike, loginDelayMs: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { since?: string } | null;
  const since = body?.since && /^\d{4}-\d{2}-\d{2}$/.test(body.since) ? body.since : sixMonthsAgo();
  const warnings = await runSync(store, secrets, fetchImpl, since, loginDelayMs);
  const garmin = await store.getSyncState('garmin');
  return json({
    activities: await store.listActivities(since),
    removedKeys: await store.listRemovals(),
    warnings,
    syncedAt: new Date().toISOString(),
    garmin: { lastSyncedAt: garmin.lastSyncedAt, lastError: garmin.lastError, needsCode: garmin.needsCode },
  }, 200, request);
}

async function runSync(store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike, since: string, loginDelayMs: number): Promise<string[]> {
  const warnings: string[] = [];
  try {
    const result = await syncGarmin(store, fetchImpl, secrets, since, loginDelayMs);
    warnings.push(...result.warnings);
    await store.putSyncState('garmin', { lastSyncedAt: new Date().toISOString(), lastError: null, needsCode: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Garmin sync failed.';
    const previous = await store.getSyncState('garmin');
    await store.putSyncState('garmin', { lastSyncedAt: previous.lastSyncedAt, lastError: message, needsCode: message.includes('verification code') });
    warnings.push(message);
  }
  if (await store.getToken('whoop')) {
    try {
      const result = await syncWhoop(store, fetchImpl, secrets, since);
      warnings.push(...result.warnings);
      const failure = result.warnings.find((item) => item.startsWith('WHOOP')) ?? null;
      const previous = await store.getSyncState('whoop');
      await store.putSyncState('whoop', {
        lastSyncedAt: failure ? previous.lastSyncedAt : new Date().toISOString(),
        lastError: failure,
        needsCode: false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'WHOOP sync failed.';
      const previous = await store.getSyncState('whoop');
      await store.putSyncState('whoop', { lastSyncedAt: previous.lastSyncedAt, lastError: message, needsCode: false });
      warnings.push(message);
    }
  }
  return warnings;
}

async function whoopEvent(request: Request, store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike): Promise<Response> {
  const raw = await request.text();
  const signature = request.headers.get('X-WHOOP-Signature') ?? '';
  const timestamp = request.headers.get('X-WHOOP-Signature-Timestamp') ?? '';
  if (!(await whoopSignatureValid(secrets.whoopWebhookSecret, timestamp, raw, signature))) return new Response('Forbidden', { status: 403 });
  const event = JSON.parse(raw) as { id?: string | number; type?: string };
  const id = event.id != null ? String(event.id) : '';
  const type = event.type ?? '';
  if (!id) return new Response('ok', { status: 200 });
  if (type === 'workout.deleted' || type === 'sleep.deleted') {
    const key = type.startsWith('workout') ? `whoop-api:workout:${id}` : `whoop-api:sleep:${id}`;
    await store.deleteActivity(key);
    await store.rememberRemoval(key);
  } else if (type === 'workout.updated') await syncWhoopResource(store, fetchImpl, secrets, 'workout', id);
  else if (type === 'sleep.updated' || type === 'recovery.updated') await syncWhoopResource(store, fetchImpl, secrets, type.startsWith('sleep') ? 'sleep' : 'recovery', id);
  return new Response('ok', { status: 200 });
}

export async function whoopSignatureValid(secret: string, timestamp: string, raw: string, signature: string): Promise<boolean> {
  if (!secret || !timestamp || !signature) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}${raw}`)));
  let binary = '';
  for (const byte of mac) binary += String.fromCharCode(byte);
  return safeEqual(btoa(binary), signature);
}

function authorized(request: Request, secret: string): boolean {
  const header = request.headers.get('Authorization') ?? '';
  return secret.length > 0 && safeEqual(header, `Bearer ${secret}`);
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function randomState(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function sixMonthsAgo(): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - 183);
  return date.toISOString().slice(0, 10);
}

function corsHeaders(request: Request): Headers {
  const headers = new Headers();
  if (request.headers.get('Origin') === ALLOWED_ORIGIN) {
    headers.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    headers.set('Vary', 'Origin');
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }
  return headers;
}

function json(body: unknown, status: number, request: Request): Response {
  const headers = corsHeaders(request);
  headers.set('Content-Type', 'application/json');
  return new Response(JSON.stringify(body), { status, headers });
}
