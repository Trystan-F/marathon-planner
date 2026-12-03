import { syncOneStrava, syncStrava, syncWhoop, syncWhoopResource, exchangeStravaCode, exchangeWhoopCode, stravaAuthorizeUrl, whoopAuthorizeUrl, type FetchLike, type ProviderSecrets } from './providers';
import type { Provider, SyncStore } from './store';

export const ALLOWED_ORIGIN = 'https://trystan-f.github.io';
const APP_RETURN = 'https://trystan-f.github.io/marathon-planner/#/settings';

export type SyncSecrets = ProviderSecrets & {
  accessToken: string;
  stravaVerifyToken: string;
  whoopWebhookSecret: string;
};

export async function handleSyncRequest(request: Request, store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike = fetch): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request) });

  if (url.pathname === '/strava/webhook' && request.method === 'GET') return stravaHandshake(url, secrets);
  if (url.pathname === '/strava/webhook' && request.method === 'POST') return stravaEvent(request, store, secrets, fetchImpl);
  if (url.pathname === '/whoop/webhook' && request.method === 'POST') return whoopEvent(request, store, secrets, fetchImpl);

  if (url.pathname === '/oauth/strava/callback' && request.method === 'GET') {
    return oauthCallback('strava', url, store, secrets, fetchImpl);
  }
  if (url.pathname === '/oauth/whoop/callback' && request.method === 'GET') {
    return oauthCallback('whoop', url, store, secrets, fetchImpl);
  }

  if (!authorized(request, secrets.accessToken)) {
    return json({ error: 'Unauthorized.' }, 401, request);
  }

  if (url.pathname === '/oauth/strava/start' && request.method === 'POST') return startOauth('strava', url, store, secrets, request);
  if (url.pathname === '/oauth/whoop/start' && request.method === 'POST') return startOauth('whoop', url, store, secrets, request);
  if (url.pathname === '/status' && request.method === 'GET') return status(store, request);
  if (url.pathname === '/disconnect' && request.method === 'POST') return disconnect(request, store);
  if (url.pathname === '/sync' && request.method === 'POST') return sync(request, store, secrets, fetchImpl);
  if (url.pathname === '/activities' && request.method === 'GET') {
    const since = url.searchParams.get('since');
    const activities = await store.listActivities(since);
    const removedKeys = await store.listRemovals();
    return json({ activities, removedKeys }, 200, request);
  }
  return json({ error: 'Not found.' }, 404, request);
}

export async function syncAll(store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike, since: string): Promise<void> {
  if (await store.getToken('strava')) await syncStrava(store, fetchImpl, secrets, since);
  if (await store.getToken('whoop')) await syncWhoop(store, fetchImpl, secrets, since);
}

async function startOauth(provider: Provider, url: URL, store: SyncStore, secrets: SyncSecrets, request: Request): Promise<Response> {
  const clientId = provider === 'strava' ? secrets.stravaClientId : secrets.whoopClientId;
  if (!clientId) return json({ error: `${provider} is not configured on the worker.` }, 503, request);
  const state = randomState();
  await store.putState(state, provider);
  const redirectUri = `${url.origin}/oauth/${provider}/callback`;
  const authorizeUrl = provider === 'strava' ? stravaAuthorizeUrl(clientId, redirectUri, state) : whoopAuthorizeUrl(clientId, redirectUri, state);
  return json({ authorizeUrl }, 200, request);
}

async function oauthCallback(provider: Provider, url: URL, store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike): Promise<Response> {
  const code = url.searchParams.get('code') ?? '';
  const state = url.searchParams.get('state') ?? '';
  const expected = await store.takeState(state);
  if (!code || expected !== provider) return Response.redirect(`${APP_RETURN}?connected=error`, 302);
  try {
    const redirectUri = `${url.origin}/oauth/${provider}/callback`;
    const token = provider === 'strava' ? await exchangeStravaCode(fetchImpl, secrets, code) : await exchangeWhoopCode(fetchImpl, secrets, code, redirectUri);
    await store.putToken(token);
  } catch {
    return Response.redirect(`${APP_RETURN}?connected=error`, 302);
  }
  return Response.redirect(`${APP_RETURN}?connected=${provider}`, 302);
}

async function status(store: SyncStore, request: Request): Promise<Response> {
  const strava = await store.getToken('strava');
  const whoop = await store.getToken('whoop');
  return json({
    strava: { connected: strava != null, lastSyncedAt: await store.cursor('strava'), athleteId: strava?.athleteId ?? null },
    whoop: { connected: whoop != null, lastSyncedAt: await store.cursor('whoop') },
  }, 200, request);
}

async function disconnect(request: Request, store: SyncStore): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { provider?: Provider } | null;
  const provider = body?.provider;
  if (provider !== 'strava' && provider !== 'whoop') return json({ error: 'Unknown provider.' }, 400, request);
  await store.deleteToken(provider);
  await store.deleteProviderActivities(provider);
  return json({ ok: true }, 200, request);
}

async function sync(request: Request, store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { since?: string } | null;
  const since = body?.since && /^\d{4}-\d{2}-\d{2}$/.test(body.since) ? body.since : sixMonthsAgo();
  const warnings: string[] = [];
  if (await store.getToken('strava')) {
    const result = await syncStrava(store, fetchImpl, secrets, since);
    warnings.push(...result.warnings);
  }
  if (await store.getToken('whoop')) {
    const result = await syncWhoop(store, fetchImpl, secrets, since);
    warnings.push(...result.warnings);
  }
  const activities = await store.listActivities(since);
  const removedKeys = await store.listRemovals();
  return json({ activities, removedKeys, warnings, syncedAt: new Date().toISOString() }, 200, request);
}

function stravaHandshake(url: URL, secrets: SyncSecrets): Response {
  const mode = url.searchParams.get('hub.mode');
  const challenge = url.searchParams.get('hub.challenge');
  const verify = url.searchParams.get('hub.verify_token');
  if (mode === 'subscribe' && challenge && verify === secrets.stravaVerifyToken && secrets.stravaVerifyToken.length > 0) {
    return Response.json({ 'hub.challenge': challenge });
  }
  return new Response('Forbidden', { status: 403 });
}

async function stravaEvent(request: Request, store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike): Promise<Response> {
  const event = (await request.json().catch(() => null)) as { object_type?: string; aspect_type?: string; object_id?: number; subscription_id?: number } | null;
  if (event?.object_type === 'activity' && event.object_id != null) {
    if (event.aspect_type === 'delete') {
      const key = `strava:${event.object_id}`;
      await store.deleteActivity(key);
      await store.rememberRemoval(key);
    } else {
      await syncOneStrava(store, fetchImpl, secrets, event.object_id);
    }
  }
  return new Response('ok', { status: 200 });
}

async function whoopEvent(request: Request, store: SyncStore, secrets: SyncSecrets, fetchImpl: FetchLike): Promise<Response> {
  const raw = await request.text();
  const signature = request.headers.get('X-WHOOP-Signature') ?? '';
  const timestamp = request.headers.get('X-WHOOP-Signature-Timestamp') ?? '';
  if (!(await whoopSignatureValid(secrets.whoopWebhookSecret, timestamp, raw, signature))) {
    return new Response('Forbidden', { status: 403 });
  }
  const event = JSON.parse(raw) as { id?: string | number; type?: string };
  const id = event.id != null ? String(event.id) : '';
  const type = event.type ?? '';
  if (!id) return new Response('ok', { status: 200 });
  if (type === 'workout.deleted') {
    const key = `whoop-api:workout:${id}`;
    await store.deleteActivity(key);
    await store.rememberRemoval(key);
  } else if (type === 'sleep.deleted') {
    const key = `whoop-api:sleep:${id}`;
    await store.deleteActivity(key);
    await store.rememberRemoval(key);
  } else if (type === 'workout.updated') await syncWhoopResource(store, fetchImpl, secrets, 'workout', id);
  else if (type === 'sleep.updated' || type === 'recovery.updated') await syncWhoopResource(store, fetchImpl, secrets, type.startsWith('sleep') ? 'sleep' : 'recovery', id);
  return new Response('ok', { status: 200 });
}

export async function whoopSignatureValid(secret: string, timestamp: string, raw: string, signature: string): Promise<boolean> {
  if (!secret || !timestamp || !signature) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}${raw}`));
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return safeEqual(expected, signature);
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
  const origin = request.headers.get('Origin');
  if (origin === ALLOWED_ORIGIN) {
    headers.set('Access-Control-Allow-Origin', origin);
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
