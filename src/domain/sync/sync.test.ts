import { describe, expect, it } from 'vitest';
import { mergeActivities } from '../imports/merge';
import { handleSyncRequest, whoopSignatureValid } from './handle';
import { GARMIN_API, GARMIN_DI_TOKEN_URL, GARMIN_SSO } from './garminLogin';
import { latestWhoopRecovery } from '../imports/stats';
import { mapGarminActivity, mapWhoopRecords } from './map';
import { createMemorySyncStore } from './store';

const secrets = {
  accessToken: 'app-secret',
  garminEmail: 'runner@example.com',
  garminPassword: 'secret-password',
  whoopClientId: 'whoop-id',
  whoopClientSecret: 'whoop-secret',
  whoopWebhookSecret: 'hook-secret',
};

const jwt = (exp: number) => `aaa.${btoa(JSON.stringify({ exp }))}.ccc`;

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`https://sync.example${path}`, init);
}

function runningWorkout() {
  return {
    workoutName: 'Easy',
    description: 'Easy',
    sportType: { sportTypeId: 1, sportTypeKey: 'running' as const, displayOrder: 1 },
    estimatedDurationInSecs: 600,
    workoutSegments: [
      {
        segmentOrder: 1 as const,
        sportType: { sportTypeId: 1, sportTypeKey: 'running' as const, displayOrder: 1 },
        workoutSteps: [
          {
            type: 'ExecutableStepDTO' as const,
            stepOrder: 1,
            stepType: { stepTypeId: 1, stepTypeKey: 'warmup', displayOrder: 1 },
            endCondition: { conditionTypeId: 3, conditionTypeKey: 'distance', displayOrder: 3, displayable: true },
            endConditionValue: 1000,
            targetType: { workoutTargetTypeId: 6, workoutTargetTypeKey: 'pace.zone', displayOrder: 6 },
            targetValueOne: 1000 / 330,
            targetValueTwo: 1000 / 315,
          },
        ],
      },
    ],
  };
}

function authed(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set('Authorization', 'Bearer app-secret');
  headers.set('Origin', 'https://trystan-f.github.io');
  return request(path, { ...init, headers });
}

describe('garmin and whoop mapping', () => {
  it('maps a Garmin run with splits, heart rate, cadence, climb, effect, load and VO2', () => {
    const activity = mapGarminActivity(
      {
        activityId: 42,
        activityName: 'Easy',
        activityType: { typeKey: 'running' },
        startTimeGMT: '2026-12-01 07:40:00',
        distance: 5020,
        movingDuration: 1650,
        averageHR: 142,
        maxHR: 168,
        averageRunningCadenceInStepsPerMinute: 172,
        elevationGain: 42,
        aerobicTrainingEffect: 3.2,
        activityTrainingLoad: 45,
        vO2MaxValue: 51,
      },
      [{ lapIndex: 1, distance: 1000, duration: 320, averageHR: 140 }],
    );
    expect(activity?.dedupeKey).toBe('garmin:42');
    expect(activity?.date).toBe('2026-12-01');
    expect(activity?.kind).toBe('run');
    expect(activity?.averageHr).toBe(142);
    expect(activity?.cadenceSpm).toBe(172);
    expect(activity?.elevationGainMetres).toBe(42);
    expect(activity?.trainingEffect).toBe(3.2);
    expect(activity?.trainingLoad).toBe(45);
    expect(activity?.vo2Max).toBe(51);
    expect(activity?.splits?.[0]?.averageHr).toBe(140);
    expect(mapGarminActivity({ activityId: 1, activityType: { typeKey: 'cycling' }, startTimeGMT: '2026-12-01 07:40:00' })).toBeNull();
  });

  it('folds a matching WHOOP run into the Garmin run as strain only', () => {
    const garmin = mapGarminActivity({
      activityId: 7,
      activityName: 'Easy',
      activityType: { typeKey: 'running' },
      startTimeGMT: '2026-12-01 07:40:00',
      distance: 5020,
      duration: 1650,
      averageHR: 142,
    });
    const whoop = mapWhoopRecords({
      workouts: [{ id: 'wo-1', start: '2026-12-01T07:42:00Z', end: '2026-12-01T08:09:00Z', sport_name: 'running', score: { strain: 8.1, average_heart_rate: 150, distance_meter: 4900 } }],
    })[0];
    const merged = mergeActivities(garmin ? [garmin] : [], whoop ? [whoop] : []);
    expect(merged.activities.filter((item) => item.kind === 'run')).toHaveLength(1);
    expect(merged.activities[0]?.source).toBe('garmin');
    expect(merged.activities[0]?.strain).toBe(8.1);
    expect(merged.activities[0]?.averageHr).toBe(142);
    expect(merged.activities[0]?.aliasKeys).toContain('whoop-api:workout:wo-1');
  });

  it('keeps a WHOOP run that does not match a Garmin run, and marks it', () => {
    const whoop = mapWhoopRecords({
      workouts: [{ id: 'wo-2', start: '2026-12-02T18:00:00Z', end: '2026-12-02T18:30:00Z', sport_name: 'running', score: { strain: 6, distance_meter: 4000 } }],
    });
    const merged = mergeActivities([], whoop);
    expect(merged.activities[0]?.name.startsWith('WHOOP')).toBe(true);
    expect(merged.activities[0]?.source).toBe('whoop');
  });

  it('keeps WHOOP recovery on the cycle and not on a Garmin run', () => {
    const rows = mapWhoopRecords({
      cycles: [{ id: 7, start: '2026-12-01T23:30:00.000Z', score: { strain: 10.4 } }],
      recoveries: [{ cycle_id: 7, score: { recovery_score: 72, resting_heart_rate: 48, hrv_rmssd_milli: 62.4 } }],
      sleeps: [{ id: 'sleep-1', start: '2026-12-01T23:30:00.000Z', score: { sleep_performance_percentage: 85, stage_summary: { total_light_sleep_time_milli: 3_600_000, total_slow_wave_sleep_time_milli: 3_600_000, total_rem_sleep_time_milli: 1_800_000 } } }],
    });
    expect(rows.find((row) => row.kind === 'cycle')?.recoveryPct).toBe(72);
    expect(rows.find((row) => row.kind === 'cycle')?.hrvMs).toBe(62);
    expect(rows.find((row) => row.kind === 'sleep')?.sleepMinutes).toBe(150);
    const garmin = mapGarminActivity({
      activityId: 3,
      activityName: 'Easy',
      activityType: { typeKey: 'running' },
      startTimeGMT: '2026-12-02 08:00:00',
      distance: 5000,
      duration: 1600,
    });
    expect(latestWhoopRecovery([...(garmin ? [garmin] : []), ...rows])).toBe(72);
    expect(latestWhoopRecovery(garmin ? [garmin] : [])).toBeNull();
  });
});

describe('sync worker', () => {
  it('signs into Garmin, stores the run, and keeps the last good sync when a later pull fails', async () => {
    const store = createMemorySyncStore();
    let activitiesFail = false;
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith(`${GARMIN_SSO}/mobile/sso`)) return new Response('<html>', { status: 200 });
      if (url.includes('/mobile/api/login')) {
        return Response.json({ responseStatus: { type: 'SUCCESSFUL' }, serviceTicketId: 'ticket-1' });
      }
      if (url === GARMIN_DI_TOKEN_URL) {
        const body = String(init?.body ?? '');
        if (body.includes('refresh_token')) return new Response('no', { status: 400 });
        return Response.json({ access_token: jwt(Math.floor(Date.now() / 1000) + 7200), refresh_token: 'refresh-1' });
      }
      if (url.includes('/activitylist-service/')) {
        if (activitiesFail) return new Response('down', { status: 500 });
        return Response.json([{
          activityId: 7,
          activityName: 'Park',
          activityType: { typeKey: 'running' },
          startTimeGMT: '2026-12-01 08:00:00',
          distance: 5000,
          movingDuration: 1600,
          averageHR: 140,
          aerobicTrainingEffect: 2.8,
        }]);
      }
      if (url.includes('/splits')) return Response.json({ lapDTOs: [{ lapIndex: 1, distance: 1000, duration: 300, averageHR: 138 }] });
      return new Response('missing', { status: 404 });
    };
    const first = await handleSyncRequest(authed('/sync', { method: 'POST', body: JSON.stringify({ since: '2026-11-30' }) }), store, secrets, fetchImpl);
    const body = (await first.json()) as { activities: { dedupeKey: string; splits?: unknown[] }[]; warnings: string[]; garmin: { lastError: string | null } };
    expect(body.activities.map((item) => item.dedupeKey)).toContain('garmin:7');
    expect(body.activities[0]?.splits).toHaveLength(1);
    expect(body.garmin.lastError).toBeNull();
    const good = (await store.getSyncState('garmin')).lastSyncedAt;
    activitiesFail = true;
    await store.putToken({ ...(await store.getToken('garmin'))!, accessToken: jwt(1) });
    const second = await handleSyncRequest(authed('/sync', { method: 'POST', body: JSON.stringify({ since: '2026-11-30' }) }), store, secrets, fetchImpl);
    const again = (await second.json()) as { garmin: { lastError: string | null; lastSyncedAt: string | null }; activities: { dedupeKey: string }[] };
    expect(again.garmin.lastError).toMatch(/Garmin/);
    expect(again.garmin.lastSyncedAt).toBe(good);
    expect(again.activities.map((item) => item.dedupeKey)).toContain('garmin:7');
  });

  it('asks for a Garmin code and then stores the session', async () => {
    const store = createMemorySyncStore();
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith(`${GARMIN_SSO}/mobile/sso`)) return new Response('ok', { status: 200 });
      if (url.includes('/mobile/api/login')) return Response.json({ responseStatus: { type: 'MFA_REQUIRED' }, customerMfaInfo: { mfaLastMethodUsed: 'email' } });
      if (url.includes('/mfa/verifyCode')) return Response.json({ responseStatus: { type: 'SUCCESSFUL' }, serviceTicketId: 'ticket-2' });
      if (url === GARMIN_DI_TOKEN_URL) return Response.json({ access_token: jwt(Math.floor(Date.now() / 1000) + 7200), refresh_token: 'refresh-2' });
      if (url.startsWith(GARMIN_API)) return Response.json([]);
      return new Response('missing', { status: 404, statusText: String(init?.method ?? '') });
    };
    const synced = await handleSyncRequest(authed('/sync', { method: 'POST', body: JSON.stringify({ since: '2026-11-30' }) }), store, secrets, fetchImpl);
    const body = (await synced.json()) as { garmin: { needsCode: boolean; lastError: string | null } };
    expect(body.garmin.needsCode).toBe(true);
    expect(body.garmin.lastError).toMatch(/verification code/);
    const coded = await handleSyncRequest(authed('/garmin/code', { method: 'POST', body: JSON.stringify({ code: '123456' }) }), store, secrets, fetchImpl);
    expect(coded.status).toBe(200);
    expect((await store.getToken('garmin'))?.accessToken).toContain('aaa.');
    expect(await store.getMfa()).toBeNull();
  });

  it('refreshes a WHOOP token, stores the rotated refresh token, and pages cycles with limit 25', async () => {
    const store = createMemorySyncStore();
    await store.putToken({ provider: 'garmin', accessToken: jwt(Math.floor(Date.now() / 1000) + 7200), refreshToken: 'g', expiresAt: Math.floor(Date.now() / 1000) + 7200, athleteId: null, clientId: 'gcm' });
    await store.putToken({ provider: 'whoop', accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: 1, athleteId: null, clientId: null });
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/activitylist-service/')) return Response.json([]);
      if (url.includes('/oauth/oauth2/token')) {
        expect(String(init?.body)).toContain('refresh_token=old-refresh');
        return Response.json({ access_token: 'new-access', refresh_token: 'rotated-refresh', expires_in: 3600 });
      }
      if (url.includes('/v2/cycle') && !url.includes('nextToken')) {
        return Response.json({ records: [{ id: 1, start: '2026-12-01T07:00:00Z', score: { strain: 8 } }], next_token: 'page-2' });
      }
      if (url.includes('/v2/cycle') && url.includes('nextToken=page-2')) return Response.json({ records: [] });
      if (url.includes('/v2/')) return Response.json({ records: [] });
      return new Response('missing', { status: 404 });
    };
    const response = await handleSyncRequest(authed('/sync', { method: 'POST', body: JSON.stringify({ since: '2026-11-30' }) }), store, secrets, fetchImpl);
    const body = (await response.json()) as { warnings: string[]; whoop?: { lastError: string | null } };
    expect(body.warnings.filter((item) => item.includes('/v2/cycle'))).toEqual([]);
    const first = new URL(urls.find((item) => item.includes('/v2/cycle') && !item.includes('nextToken')) ?? '');
    expect(first.searchParams.get('limit')).toBe('25');
    expect(first.searchParams.get('start')).toBe('2026-11-30T00:00:00Z');
    expect(first.searchParams.get('end')).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    const second = urls.find((item) => item.includes('nextToken=page-2')) ?? '';
    expect(second).not.toContain('start=');
    expect((await store.getToken('whoop'))?.refreshToken).toBe('rotated-refresh');
    expect((await store.getToken('whoop'))?.accessToken).toBe('new-access');
  });

  it('does not call WHOOP with a dead token when refresh fails, and says to reconnect', async () => {
    const store = createMemorySyncStore();
    await store.putToken({ provider: 'garmin', accessToken: jwt(Math.floor(Date.now() / 1000) + 7200), refreshToken: 'g', expiresAt: Math.floor(Date.now() / 1000) + 7200, athleteId: null, clientId: 'gcm' });
    await store.putToken({ provider: 'whoop', accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: 1, athleteId: null, clientId: null });
    const urls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/activitylist-service/')) return Response.json([]);
      if (url.includes('/oauth/oauth2/token')) return new Response('invalid_grant', { status: 400 });
      return Response.json({ records: [] });
    };
    const response = await handleSyncRequest(authed('/sync', { method: 'POST', body: JSON.stringify({ since: '2026-11-30' }) }), store, secrets, fetchImpl);
    const body = (await response.json()) as { warnings: string[] };
    expect(body.warnings).toContain('WHOOP token refresh returned HTTP 400. Reconnect WHOOP in Settings → Connections.');
    expect(urls.some((item) => item.includes('/v2/cycle'))).toBe(false);
    expect((await store.getToken('whoop'))?.refreshToken).toBe('old-refresh');
    expect((await store.getSyncState('whoop')).lastError).toMatch(/HTTP 400/);
  });

  it('reports the cycle HTTP status and whether reconnecting helps', async () => {
    const store = createMemorySyncStore();
    const garmin = { provider: 'garmin' as const, accessToken: jwt(Math.floor(Date.now() / 1000) + 7200), refreshToken: 'g', expiresAt: Math.floor(Date.now() / 1000) + 7200, athleteId: null, clientId: 'gcm' };
    await store.putToken(garmin);
    await store.putToken({ provider: 'whoop', accessToken: 'live-access', refreshToken: 'refresh', expiresAt: Math.floor(Date.now() / 1000) + 3600, athleteId: null, clientId: null });
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/activitylist-service/')) return Response.json([]);
      if (url.includes('/v2/cycle')) return new Response('no', { status: 401 });
      if (url.includes('/v2/')) return Response.json({ records: [] });
      return new Response('missing', { status: 404 });
    };
    const response = await handleSyncRequest(authed('/sync', { method: 'POST', body: JSON.stringify({ since: '2026-11-30' }) }), store, secrets, fetchImpl);
    const body = (await response.json()) as { warnings: string[] };
    expect(body.warnings).toContain('WHOOP /v2/cycle returned HTTP 401. Reconnect WHOOP in Settings → Connections.');
    const denied = await handleSyncRequest(authed('/sync', { method: 'POST', body: JSON.stringify({ since: '2026-11-30' }) }), store, secrets, async (input) => {
      const url = String(input);
      if (url.includes('/activitylist-service/')) return Response.json([]);
      if (url.includes('/v2/cycle')) return new Response('bad', { status: 400 });
      if (url.includes('/v2/')) return Response.json({ records: [] });
      return new Response('missing', { status: 404 });
    });
    const again = (await denied.json()) as { warnings: string[] };
    expect(again.warnings).toContain('WHOOP /v2/cycle returned HTTP 400. Reconnect will not fix this.');
  });

  it('creates a running workout on the session date and keeps pace in metres per second', async () => {
    const store = createMemorySyncStore();
    await store.putToken({ provider: 'garmin', accessToken: jwt(Math.floor(Date.now() / 1000) + 7200), refreshToken: 'g', expiresAt: Math.floor(Date.now() / 1000) + 7200, athleteId: null, clientId: 'gcm' });
    const posted: { url: string; body: string }[] = [];
    const workout = runningWorkout();
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      posted.push({ url, body: String(init?.body ?? '') });
      if (url.endsWith('/workout-service/workout')) return Response.json({ workoutId: 42 });
      if (url.includes('/workout-service/schedule/42')) return Response.json({ workoutScheduleId: 7 });
      return new Response('missing', { status: 404 });
    };
    const response = await handleSyncRequest(authed('/garmin/workout', { method: 'POST', body: JSON.stringify({ workout, date: '2026-12-16' }) }), store, secrets, fetchImpl);
    const body = (await response.json()) as { ok: boolean; workoutId: number; workoutScheduleId: number; date: string };
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, workoutId: 42, workoutScheduleId: 7, date: '2026-12-16' });
    expect(posted[0]?.url).toContain('/workout-service/workout');
    expect(posted[0]?.body).not.toMatch(/km\/h/);
    expect(posted[0]?.body).toContain(String(1000 / 330));
    expect(posted[1]?.body).toBe(JSON.stringify({ date: '2026-12-16' }));
  });

  it('asks for a Garmin code before creating a workout, and reports rate limit and captcha', async () => {
    const store = createMemorySyncStore();
    const urls: string[] = [];
    const mfaFetch: typeof fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.startsWith(`${GARMIN_SSO}/mobile/sso`)) return new Response('ok', { status: 200 });
      if (url.includes('/mobile/api/login')) return Response.json({ responseStatus: { type: 'MFA_REQUIRED' }, customerMfaInfo: { mfaLastMethodUsed: 'email' } });
      return new Response('missing', { status: 404 });
    };
    const mfa = await handleSyncRequest(authed('/garmin/workout', { method: 'POST', body: JSON.stringify({ workout: runningWorkout(), date: '2026-12-16' }) }), store, secrets, mfaFetch);
    const mfaBody = (await mfa.json()) as { ok: boolean; code: string; method: string; error: string };
    expect(mfa.status).toBe(401);
    expect(mfaBody).toMatchObject({ ok: false, code: 'mfa_required', method: 'email' });
    expect(mfaBody.error).toMatch(/verification code/);
    expect(urls.some((url) => url.includes('/workout-service/'))).toBe(false);
    expect((await store.getSyncState('garmin')).needsCode).toBe(true);

    await store.putToken({ provider: 'garmin', accessToken: jwt(Math.floor(Date.now() / 1000) + 7200), refreshToken: 'g', expiresAt: Math.floor(Date.now() / 1000) + 7200, athleteId: null, clientId: 'gcm' });
    const limited = await handleSyncRequest(authed('/garmin/workout', { method: 'POST', body: JSON.stringify({ workout: runningWorkout(), date: '2026-12-16' }) }), store, secrets, async () => new Response('slow', { status: 429 }));
    expect(limited.status).toBe(429);
    expect(((await limited.json()) as { error: string }).error).toMatch(/HTTP 429/);

    await store.deleteToken('garmin');
    const captcha = await handleSyncRequest(authed('/garmin/workout', { method: 'POST', body: JSON.stringify({ workout: runningWorkout(), date: '2026-12-16' }) }), store, secrets, async (input) => {
      const url = String(input);
      if (url.startsWith(`${GARMIN_SSO}/mobile/sso`)) return new Response('ok', { status: 200 });
      if (url.includes('/mobile/api/login')) return Response.json({ responseStatus: { type: 'CAPTCHA_REQUIRED' } });
      return new Response('missing', { status: 404 });
    });
    expect(captcha.status).toBe(403);
    expect(((await captcha.json()) as { error: string }).error).toMatch(/captcha/);

    const kmh = { ...runningWorkout(), description: '10.3 km/h' };
    const rejected = await handleSyncRequest(authed('/garmin/workout', { method: 'POST', body: JSON.stringify({ workout: kmh, date: '2026-12-16' }) }), store, secrets, async () => new Response('no', { status: 500 }));
    expect(rejected.status).toBe(400);
    expect(((await rejected.json()) as { error: string }).error).toMatch(/min\/km/);
  });

  it('updates a stored workout in place, and moves the calendar date without a second workout', async () => {
    const store = createMemorySyncStore();
    await store.putToken({ provider: 'garmin', accessToken: jwt(Math.floor(Date.now() / 1000) + 7200), refreshToken: 'g', expiresAt: Math.floor(Date.now() / 1000) + 7200, athleteId: null, clientId: 'gcm' });
    const calls: string[] = [];
    let putStatus = 200;
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url}`);
      if (method === 'PUT' && url.endsWith('/workout/42')) {
        expect(String(init?.body)).not.toMatch(/km\/h/);
        if (putStatus !== 200) return new Response('no', { status: putStatus });
        return Response.json({ workoutId: 42 });
      }
      if (method === 'DELETE') return new Response(null, { status: 200 });
      if (method === 'POST' && url.endsWith('/schedule/42')) return Response.json({ workoutScheduleId: 11 });
      if (method === 'POST' && url.endsWith('/workout-service/workout')) return Response.json({ workoutId: 99 });
      if (method === 'POST' && url.endsWith('/schedule/99')) return Response.json({ workoutScheduleId: 12 });
      return new Response('missing', { status: 404 });
    };
    const same = await handleSyncRequest(authed('/garmin/workout', {
      method: 'POST',
      body: JSON.stringify({ workout: runningWorkout(), date: '2026-12-16', workoutId: 42, scheduleId: 7, scheduledDate: '2026-12-16' }),
    }), store, secrets, fetchImpl);
    expect(same.status).toBe(200);
    expect(await same.json()).toMatchObject({ ok: true, workoutId: 42, workoutScheduleId: 7, updated: true, replaced: false, date: '2026-12-16' });
    expect(calls.filter((call) => call.startsWith('POST'))).toEqual([]);

    calls.length = 0;
    const moved = await handleSyncRequest(authed('/garmin/workout', {
      method: 'POST',
      body: JSON.stringify({ workout: runningWorkout(), date: '2026-12-18', workoutId: 42, scheduleId: 7, scheduledDate: '2026-12-16' }),
    }), store, secrets, fetchImpl);
    expect(moved.status).toBe(200);
    expect(await moved.json()).toMatchObject({ ok: true, workoutId: 42, workoutScheduleId: 11, updated: true, date: '2026-12-18' });
    expect(calls.some((call) => call.startsWith('PUT'))).toBe(true);
    expect(calls.some((call) => call.startsWith('DELETE') && call.endsWith('/schedule/7'))).toBe(true);
    expect(calls.some((call) => call.startsWith('POST') && call.endsWith('/schedule/42'))).toBe(true);
    expect(calls.some((call) => call === 'POST https://connectapi.garmin.com/workout-service/workout')).toBe(false);

    calls.length = 0;
    putStatus = 400;
    const refused = await handleSyncRequest(authed('/garmin/workout', {
      method: 'POST',
      body: JSON.stringify({ workout: runningWorkout(), date: '2026-12-18', workoutId: 42, scheduleId: 7, scheduledDate: '2026-12-16' }),
    }), store, secrets, fetchImpl);
    expect(refused.status).toBe(400);
    expect(((await refused.json()) as { error: string }).error).toMatch(/No second workout was created/);
    expect(calls.some((call) => call.startsWith('POST'))).toBe(false);

    calls.length = 0;
    putStatus = 404;
    const gone = await handleSyncRequest(authed('/garmin/workout', {
      method: 'POST',
      body: JSON.stringify({ workout: runningWorkout(), date: '2026-12-18', workoutId: 42, scheduleId: 7, scheduledDate: '2026-12-16' }),
    }), store, secrets, fetchImpl);
    expect(gone.status).toBe(200);
    expect(await gone.json()).toMatchObject({ ok: true, workoutId: 99, workoutScheduleId: 12, updated: false, replaced: true });
    expect(calls.filter((call) => call.startsWith('POST') && call.endsWith('/workout-service/workout'))).toHaveLength(1);
  });

  it('sends a week in one request and stops after a rate limit', async () => {
    const store = createMemorySyncStore();
    await store.putToken({ provider: 'garmin', accessToken: jwt(Math.floor(Date.now() / 1000) + 7200), refreshToken: 'g', expiresAt: Math.floor(Date.now() / 1000) + 7200, athleteId: null, clientId: 'gcm' });
    let creates = 0;
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (method === 'POST' && url.endsWith('/workout-service/workout')) {
        creates += 1;
        if (creates > 1) return new Response('slow', { status: 429 });
        return Response.json({ workoutId: 3 });
      }
      if (method === 'POST' && url.includes('/schedule/')) return Response.json({ workoutScheduleId: 4 });
      if (method === 'PUT') return new Response('bad', { status: 500 });
      return new Response('missing', { status: 404 });
    };
    const body = {
      items: [
        { key: 'easy', workout: runningWorkout(), date: '2026-12-16' },
        { key: 'long', workout: runningWorkout(), date: '2026-12-19', workoutId: 8, scheduleId: 9, scheduledDate: '2026-12-19' },
        { key: 'race', workout: runningWorkout(), date: '2026-12-20' },
        { key: 'extra', workout: runningWorkout(), date: '2026-12-21' },
      ],
    };
    const response = await handleSyncRequest(authed('/garmin/workouts', { method: 'POST', body: JSON.stringify(body) }), store, secrets, fetchImpl);
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { ok: boolean; results: { key: string; ok: boolean; error?: string; workoutId?: number }[] };
    expect(payload.results.map((item) => item.key)).toEqual(['easy', 'long', 'race', 'extra']);
    expect(payload.results[0]).toMatchObject({ ok: true, workoutId: 3 });
    expect(payload.results[1]?.ok).toBe(false);
    expect(payload.results[1]?.error).toMatch(/No second workout/);
    expect(payload.results[2]?.error).toMatch(/HTTP 429/);
    expect(payload.results[3]?.error).toMatch(/HTTP 429/);
    expect(creates).toBe(2);
  });

  it('rejects a bad WHOOP webhook signature', async () => {
    const raw = JSON.stringify({ id: 'sleep-1', type: 'sleep.updated' });
    const timestamp = '1700000000000';
    expect(await whoopSignatureValid(secrets.whoopWebhookSecret, timestamp, raw, 'nope')).toBe(false);
    const denied = await handleSyncRequest(request('/whoop/webhook', { method: 'POST', body: raw, headers: { 'X-WHOOP-Signature': 'nope', 'X-WHOOP-Signature-Timestamp': timestamp } }), createMemorySyncStore(), secrets);
    expect(denied.status).toBe(403);
  });
});
