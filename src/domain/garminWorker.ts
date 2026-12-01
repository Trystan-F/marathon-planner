import { isValidDate } from './dates';
import {
  completeMfa,
  createAndScheduleWorkout,
  loginWithPassword,
  refreshTokens,
  tokenExpiresSoon,
  type FetchLike,
  type GarminTokens,
  type MfaPending,
} from './garminClient';
import type { GarminWorkout } from './garminWorkout';

export const ALLOWED_ORIGIN = 'https://trystan-f.github.io';
const TOKEN_KEY = 'garmin-tokens';

export interface GarminKv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface GarminWorkerEnv {
  GARMIN_EMAIL?: string;
  GARMIN_PASSWORD?: string;
  ACCESS_TOKEN?: string;
  GARMIN_TOKENS: GarminKv;
}

type SendBody = { workout: GarminWorkout; date: string };

export function memoryKv(): GarminKv {
  const map = new Map<string, string>();
  return {
    async get(key) {
      return map.get(key) ?? null;
    },
    async put(key, value) {
      map.set(key, value);
    },
    async delete(key) {
      map.delete(key);
    },
  };
}

function json(body: unknown, status: number, origin: string | null): Response {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (origin === ALLOWED_ORIGIN) {
    headers.set('access-control-allow-origin', ALLOWED_ORIGIN);
    headers.set('vary', 'Origin');
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function allowed(request: Request): boolean {
  return request.headers.get('origin') === ALLOWED_ORIGIN;
}

function bearer(request: Request, expected: string | undefined): boolean {
  if (!expected) return false;
  const header = request.headers.get('authorization') ?? '';
  const prefix = 'Bearer ';
  if (!header.startsWith(prefix)) return false;
  const presented = header.slice(prefix.length);
  if (presented.length !== expected.length) return false;
  let diff = 0;
  for (let index = 0; index < presented.length; index += 1) {
    diff |= presented.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return diff === 0;
}

function isWorkout(value: unknown): value is GarminWorkout {
  if (!value || typeof value !== 'object') return false;
  const workout = value as GarminWorkout;
  return typeof workout.workoutName === 'string'
    && workout.sportType?.sportTypeKey === 'running'
    && Array.isArray(workout.workoutSegments)
    && workout.workoutSegments.length === 1
    && Array.isArray(workout.workoutSegments[0]?.workoutSteps);
}

async function readSendBody(request: Request): Promise<SendBody> {
  const raw = await request.text();
  if (raw.length > 100_000) throw new Error('The workout payload is too large.');
  const parsed = JSON.parse(raw) as { workout?: unknown; date?: unknown };
  if (!isWorkout(parsed.workout)) throw new Error('The workout payload is not a running workout.');
  if (typeof parsed.date !== 'string' || !isValidDate(parsed.date)) throw new Error('The session date is not a calendar date.');
  return { workout: parsed.workout, date: parsed.date };
}

async function loadTokens(kv: GarminKv): Promise<GarminTokens | null> {
  const raw = await kv.get(TOKEN_KEY);
  if (!raw) return null;
  const parsed = JSON.parse(raw) as Partial<GarminTokens>;
  if (!parsed.accessToken || !parsed.refreshToken || !parsed.clientId) return null;
  return { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken, clientId: parsed.clientId };
}

async function saveTokens(kv: GarminKv, tokens: GarminTokens): Promise<void> {
  await kv.put(TOKEN_KEY, JSON.stringify(tokens));
}

async function accessToken(env: GarminWorkerEnv, fetchImpl: FetchLike, delayMs: number): Promise<
  { status: 'ok'; token: string } | { status: 'mfa'; pending: MfaPending; method: string }
> {
  const email = env.GARMIN_EMAIL ?? '';
  const password = env.GARMIN_PASSWORD ?? '';
  const existing = await loadTokens(env.GARMIN_TOKENS);
  if (existing && !tokenExpiresSoon(existing.accessToken)) return { status: 'ok', token: existing.accessToken };
  if (existing) {
    try {
      const refreshed = await refreshTokens(fetchImpl, existing);
      await saveTokens(env.GARMIN_TOKENS, refreshed);
      return { status: 'ok', token: refreshed.accessToken };
    } catch {
      /* Fall through to a fresh login. */
    }
  }
  if (!email || !password) throw new Error('Garmin email and password are not set on the worker.');
  const login = await loginWithPassword(fetchImpl, email, password, delayMs);
  if (login.status === 'mfa') return login;
  await saveTokens(env.GARMIN_TOKENS, login.tokens);
  return { status: 'ok', token: login.tokens.accessToken };
}

async function send(env: GarminWorkerEnv, fetchImpl: FetchLike, body: SendBody, delayMs: number): Promise<Response> {
  const auth = await accessToken(env, fetchImpl, delayMs);
  if (auth.status === 'mfa') {
    const mfaToken = crypto.randomUUID();
    await env.GARMIN_TOKENS.put(`mfa:${mfaToken}`, JSON.stringify({ pending: auth.pending, workout: body.workout, date: body.date }), {
      expirationTtl: 600,
    });
    return json({ ok: false, code: 'mfa_required', mfaToken, method: auth.method }, 401, ALLOWED_ORIGIN);
  }
  const result = await createAndScheduleWorkout(fetchImpl, auth.token, body.workout, body.date);
  return json({ ok: true, ...result }, 200, ALLOWED_ORIGIN);
}

export async function handleGarminRequest(
  request: Request,
  env: GarminWorkerEnv,
  fetchImpl: FetchLike = fetch,
  delayMs = 2000,
): Promise<Response> {
  const origin = request.headers.get('origin');
  if (request.method === 'OPTIONS') {
    if (origin !== ALLOWED_ORIGIN) return new Response(null, { status: 403 });
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': ALLOWED_ORIGIN,
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'authorization, content-type',
        'access-control-max-age': '86400',
        vary: 'Origin',
      },
    });
  }
  if (request.method === 'GET' && new URL(request.url).pathname === '/health') {
    return json({ ok: true }, 200, origin);
  }
  if (request.method !== 'POST') return json({ ok: false, error: 'Method not allowed.' }, 405, origin);
  if (!allowed(request)) return json({ ok: false, error: 'This origin is not allowed.' }, 403, origin);
  if (!bearer(request, env.ACCESS_TOKEN)) return json({ ok: false, error: 'Access token was not accepted.' }, 401, origin);

  const path = new URL(request.url).pathname;
  try {
    if (path === '/v1/workouts') {
      return await send(env, fetchImpl, await readSendBody(request), delayMs);
    }
    if (path === '/v1/mfa') {
      const parsed = JSON.parse(await request.text()) as { mfaToken?: unknown; code?: unknown };
      if (typeof parsed.mfaToken !== 'string' || typeof parsed.code !== 'string' || !parsed.code.trim()) {
        return json({ ok: false, error: 'A verification code is required.' }, 400, origin);
      }
      const stored = await env.GARMIN_TOKENS.get(`mfa:${parsed.mfaToken}`);
      if (!stored) return json({ ok: false, error: 'That verification session has expired. Send the workout again.' }, 400, origin);
      const pending = JSON.parse(stored) as { pending: MfaPending; workout: GarminWorkout; date: string };
      const tokens = await completeMfa(fetchImpl, pending.pending, parsed.code.trim());
      await saveTokens(env.GARMIN_TOKENS, tokens);
      await env.GARMIN_TOKENS.delete(`mfa:${parsed.mfaToken}`);
      const result = await createAndScheduleWorkout(fetchImpl, tokens.accessToken, pending.workout, pending.date);
      return json({ ok: true, ...result }, 200, origin);
    }
    return json({ ok: false, error: 'Not found.' }, 404, origin);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Garmin request failed.';
    return json({ ok: false, error: message }, 502, origin);
  }
}
