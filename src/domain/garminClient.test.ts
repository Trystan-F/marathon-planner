import { describe, expect, it } from 'vitest';
import { completeMfa, loginWithPassword, refreshTokens, type FetchLike } from './garminClient';
import type { GarminWorkout } from './garminWorkout';
import { handleGarminRequest, memoryKv, type GarminWorkerEnv } from './garminWorker';

const workout: GarminWorkout = {
  workoutName: 'Test',
  description: 'A test workout.',
  sportType: { sportTypeId: 1, sportTypeKey: 'running', displayOrder: 1 },
  estimatedDurationInSecs: 600,
  workoutSegments: [{ segmentOrder: 1, sportType: { sportTypeId: 1, sportTypeKey: 'running', displayOrder: 1 }, workoutSteps: [] }],
};

function json(body: unknown, status = 200, cookie?: string): Response {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (cookie) headers.append('set-cookie', cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

function token(expSeconds: number): string {
  const payload = btoa(JSON.stringify({ exp: expSeconds })).replace(/=+$/, '');
  return `aaa.${payload}.sig`;
}

describe('Garmin client', () => {
  it('logs in, exchanges the ticket, and does not return the password', async () => {
    const calls: { url: string; body?: string }[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push({ url, body: typeof init?.body === 'string' ? init.body : undefined });
      if (url.includes('/sign-in')) return json({ ok: true }, 200, 'SESSION=abc');
      if (url.includes('/mobile/api/login')) {
        return json({ responseStatus: { type: 'SUCCESSFUL' }, serviceTicketId: 'ST-1' });
      }
      if (url.includes('/oauth/token')) return json({ access_token: 'access', refresh_token: 'refresh' });
      throw new Error(`unexpected ${url}`);
    };
    const result = await loginWithPassword(fetchImpl, 'runner@example.com', 'secret-pass', 0);
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.tokens.accessToken).toBe('access');
    expect(JSON.stringify(result)).not.toContain('secret-pass');
    expect(calls.some((call) => call.body?.includes('secret-pass'))).toBe(true);
    expect(calls.some((call) => call.url.includes('SESSION') || call.body?.includes('ST-1') || call.url.includes('oauth/token'))).toBe(true);
  });

  it('stops at MFA and keeps the password out of the pending state', async () => {
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes('/sign-in')) return json({}, 200, 'SESSION=abc');
      return json({
        responseStatus: { type: 'MFA_REQUIRED' },
        customerMfaInfo: { mfaLastMethodUsed: 'email' },
      });
    };
    const result = await loginWithPassword(fetchImpl, 'runner@example.com', 'secret-pass', 0);
    expect(result.status).toBe('mfa');
    if (result.status !== 'mfa') return;
    expect(result.method).toBe('email');
    expect(JSON.stringify(result.pending)).not.toContain('secret-pass');
    expect(result.pending.cookies.SESSION).toBe('abc');
  });

  it('refreshes a token and completes MFA into a scheduled workout', async () => {
    const refreshed = await refreshTokens(async () => json({ access_token: 'new', refresh_token: 'newer' }), {
      accessToken: 'old',
      refreshToken: 'refresh',
      clientId: 'client',
    });
    expect(refreshed.accessToken).toBe('new');

    const fetchImpl: FetchLike = async (url) => {
      if (url.includes('/mfa/verifyCode')) {
        return json({ responseStatus: { type: 'SUCCESSFUL' }, serviceTicketId: 'ST-2' });
      }
      if (url.includes('/oauth/token')) return json({ access_token: 'access', refresh_token: 'refresh' });
      throw new Error(url);
    };
    const tokens = await completeMfa(fetchImpl, {
      cookies: { SESSION: 'abc' },
      method: 'email',
      loginParams: { clientId: 'GCM_IOS_DARK', locale: 'en-US', service: 'https://mobile.integration.garmin.com/gcm/ios' },
      serviceUrl: 'https://mobile.integration.garmin.com/gcm/ios',
    }, '123456');
    expect(tokens.accessToken).toBe('access');
  });
});

describe('Garmin worker', () => {
  const env = (): GarminWorkerEnv => ({
    GARMIN_EMAIL: 'runner@example.com',
    GARMIN_PASSWORD: 'secret-pass',
    ACCESS_TOKEN: 'owner-token',
    GARMIN_TOKENS: memoryKv(),
  });

  function request(path: string, init: RequestInit & { origin?: string | null } = {}): Request {
    const headers = new Headers(init.headers);
    if (init.origin !== null) headers.set('origin', init.origin ?? 'https://trystan-f.github.io');
    if (!headers.has('authorization') && path !== '/health') headers.set('authorization', 'Bearer owner-token');
    return new Request(`https://worker.example${path}`, { ...init, headers });
  }

  it('rejects other origins and a wrong access token', async () => {
    const worker = env();
    const forbidden = await handleGarminRequest(request('/v1/workouts', {
      method: 'POST',
      origin: 'https://evil.example',
      body: '{}',
    }), worker, async () => { throw new Error('should not call Garmin'); }, 0);
    expect(forbidden.status).toBe(403);
    const denied = await handleGarminRequest(request('/v1/workouts', {
      method: 'POST',
      headers: { authorization: 'Bearer wrong' },
      body: '{}',
    }), worker, async () => { throw new Error('should not call Garmin'); }, 0);
    expect(denied.status).toBe(401);
  });

  it('creates and schedules a workout, and stores tokens without the password', async () => {
    const worker = env();
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      calls.push(url);
      if (url.includes('/sign-in')) return json({}, 200, 'SESSION=abc');
      if (url.includes('/mobile/api/login')) return json({ responseStatus: { type: 'SUCCESSFUL' }, serviceTicketId: 'ST-9' });
      if (url.includes('/oauth/token')) return json({ access_token: token(Math.floor(Date.now() / 1000) + 86_400), refresh_token: 'refresh' });
      if (url.endsWith('/workout-service/workout')) return json({ workoutId: 42 });
      if (url.includes('/workout-service/schedule/42')) return json({ workoutScheduleId: 7, calendarDate: '2026-12-09' });
      throw new Error(url);
    };
    const response = await handleGarminRequest(request('/v1/workouts', {
      method: 'POST',
      body: JSON.stringify({ workout, date: '2026-12-09' }),
    }), worker, fetchImpl, 0);
    expect(response.status).toBe(200);
    const body = await response.json() as { ok: boolean; workoutId: number; workoutScheduleId: number };
    expect(body).toMatchObject({ ok: true, workoutId: 42, workoutScheduleId: 7 });
    const stored = await worker.GARMIN_TOKENS.get('garmin-tokens');
    expect(stored).toBeTruthy();
    expect(stored).not.toContain('secret-pass');
    expect(calls.some((url) => url.includes('/schedule/42'))).toBe(true);
  });

  it('asks for MFA and then finishes the send', async () => {
    const worker = env();
    let stage: 'login' | 'mfa' = 'login';
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes('/sign-in')) return json({}, 200);
      if (url.includes('/mobile/api/login')) {
        return json({ responseStatus: { type: 'MFA_REQUIRED' }, customerMfaInfo: { mfaLastMethodUsed: 'email' } });
      }
      if (url.includes('/mfa/verifyCode')) {
        stage = 'mfa';
        return json({ responseStatus: { type: 'SUCCESSFUL' }, serviceTicketId: 'ST-mfa' });
      }
      if (url.includes('/oauth/token')) return json({ access_token: token(Math.floor(Date.now() / 1000) + 86_400), refresh_token: 'refresh' });
      if (url.endsWith('/workout-service/workout')) return json({ workoutId: 8 });
      if (url.includes('/schedule/8')) return json({ workoutScheduleId: 9 });
      throw new Error(url);
    };
    const first = await handleGarminRequest(request('/v1/workouts', {
      method: 'POST',
      body: JSON.stringify({ workout, date: '2026-12-09' }),
    }), worker, fetchImpl, 0);
    const mfa = await first.json() as { code: string; mfaToken: string };
    expect(mfa.code).toBe('mfa_required');
    const stored = await worker.GARMIN_TOKENS.get(`mfa:${mfa.mfaToken}`);
    expect(stored).not.toContain('secret-pass');
    const second = await handleGarminRequest(request('/v1/mfa', {
      method: 'POST',
      body: JSON.stringify({ mfaToken: mfa.mfaToken, code: '123456' }),
    }), worker, fetchImpl, 0);
    expect(second.status).toBe(200);
    expect(stage).toBe('mfa');
    const done = await second.json() as { workoutId: number };
    expect(done.workoutId).toBe(8);
  });
});
