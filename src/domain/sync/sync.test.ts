import { describe, expect, it } from 'vitest';
import { parseGarminActivitiesCsv } from '../imports/garminCsv';
import { mergeActivities } from '../imports/merge';
import { applySyncResult } from './apply';
import { handleSyncRequest, whoopSignatureValid } from './handle';
import { mapStravaActivity, mapWhoopRecords } from './map';
import { createMemorySyncStore } from './store';

const secrets = {
  accessToken: 'app-secret',
  stravaClientId: 'stra-id',
  stravaClientSecret: 'stra-secret',
  stravaVerifyToken: 'verify-me',
  whoopClientId: 'whoop-id',
  whoopClientSecret: 'whoop-secret',
  whoopWebhookSecret: 'hook-secret',
};

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`https://sync.example${path}`, init);
}

function authed(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set('Authorization', 'Bearer app-secret');
  headers.set('Origin', 'https://trystan-f.github.io');
  return request(path, { ...init, headers });
}

describe('sync mapping', () => {
  it('maps a Strava run, laps and a heart-rate stream', () => {
    const activity = mapStravaActivity(
      {
        id: 99,
        name: 'Easy',
        sport_type: 'Run',
        start_date: '2026-12-01T07:40:00Z',
        distance: 5020,
        moving_time: 1650,
        average_cadence: 86,
        total_elevation_gain: 42,
        suffer_score: 28,
      },
      [{ lap_index: 1, distance: 1000, moving_time: 320, average_heartrate: 140 }],
      { heartrate: [130, 150, 160], distance: [0, 1000, 2000], time: [0, 320, 640] },
    );
    expect(activity?.dedupeKey).toBe('strava:99');
    expect(activity?.date).toBe('2026-12-01');
    expect(activity?.kind).toBe('run');
    expect(activity?.averageHr).toBe(147);
    expect(activity?.maxHr).toBe(160);
    expect(activity?.cadenceSpm).toBe(172);
    expect(activity?.splits?.[0]?.distanceMetres).toBe(1000);
    expect(activity?.trainingLoad).toBe(28);
  });

  it('maps WHOOP cycle, recovery, sleep and workout', () => {
    const rows = mapWhoopRecords({
      cycles: [{ id: 7, start: '2026-12-01T23:30:00.000Z', end: '2026-12-02T07:00:00.000Z', score: { strain: 10.4, average_heart_rate: 68, max_heart_rate: 140 } }],
      recoveries: [{ cycle_id: 7, score: { recovery_score: 72, resting_heart_rate: 48, hrv_rmssd_milli: 62.4 } }],
      sleeps: [{ id: 'sleep-1', start: '2026-12-01T23:30:00.000Z', score: { sleep_performance_percentage: 85, stage_summary: { total_light_sleep_time_milli: 3_600_000, total_slow_wave_sleep_time_milli: 3_600_000, total_rem_sleep_time_milli: 1_800_000 } } }],
      workouts: [{ id: 'wo-1', start: '2026-12-01T07:40:00Z', end: '2026-12-01T08:07:30Z', sport_name: 'running', score: { strain: 8.1, average_heart_rate: 142, max_heart_rate: 168, distance_meter: 5020, altitude_gain_meter: 40 } }],
    });
    const cycle = rows.find((row) => row.kind === 'cycle');
    expect(cycle?.recoveryPct).toBe(72);
    expect(cycle?.hrvMs).toBe(62);
    expect(cycle?.restingHr).toBe(48);
    expect(cycle?.strain).toBe(10.4);
    expect(rows.find((row) => row.kind === 'sleep')?.sleepMinutes).toBe(150);
    const run = rows.find((row) => row.kind === 'run');
    expect(run?.distanceMetres).toBe(5020);
    expect(run?.averageHr).toBe(142);
  });

  it('does not double count a Strava run and a Garmin CSV of the same run', () => {
    const csv = parseGarminActivitiesCsv('Activity Type,Date,Title,Distance,Time,Avg HR\nRunning,2026-12-01 07:40:00,Easy,5.02,00:27:30,142\n');
    const strava = mapStravaActivity({ id: 5, name: 'Easy', type: 'Run', start_date: '2026-12-01T07:40:00Z', distance: 5100, moving_time: 1660, average_heartrate: 142 });
    const merged = mergeActivities(csv, strava ? [strava] : []);
    expect(merged.activities.filter((item) => item.kind === 'run')).toHaveLength(1);
    expect(merged.added).toBe(0);
    expect(merged.activities[0]?.aliasKeys).toContain('strava:5');
    expect(merged.activities[0]?.distanceMetres).toBe(5020);
  });

  it('drops a removed Strava key without deleting a merged Garmin row', () => {
    const csv = parseGarminActivitiesCsv('Activity Type,Date,Title,Distance,Time\nRunning,2026-12-01 07:40:00,Easy,5.02,00:27:30\n');
    const strava = mapStravaActivity({ id: 5, name: 'Easy', type: 'Run', start_date: '2026-12-01T07:40:00Z', distance: 5020, moving_time: 1650 });
    const merged = mergeActivities(csv, strava ? [strava] : []).activities;
    const next = applySyncResult(merged, [], ['strava:5']);
    expect(next).toHaveLength(1);
    expect(next[0]?.aliasKeys ?? []).not.toContain('strava:5');
    expect(applySyncResult([{ ...strava!, aliasKeys: [] }], [], ['strava:5'])).toHaveLength(0);
  });
});

describe('sync worker', () => {
  it('rejects a missing access token and a foreign origin is not echoed', async () => {
    const store = createMemorySyncStore();
    const denied = await handleSyncRequest(request('/status'), store, secrets);
    expect(denied.status).toBe(401);
    const foreignHeaders = new Headers({ Authorization: 'Bearer app-secret', Origin: 'https://evil.example' });
    const foreign = await handleSyncRequest(request('/status', { headers: foreignHeaders }), store, secrets);
    expect(foreign.headers.get('Access-Control-Allow-Origin')).toBeNull();
    const allowed = await handleSyncRequest(authed('/status'), store, secrets);
    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe('https://trystan-f.github.io');
  });

  it('connects Strava, refreshes an expired token, and stores the run', async () => {
    const store = createMemorySyncStore();
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url === 'https://www.strava.com/oauth/token') {
        const body = String(init?.body ?? '');
        if (body.includes('authorization_code')) {
          return Response.json({ access_token: 'old', refresh_token: 'refresh', expires_at: 1, athlete: { id: 42 } });
        }
        return Response.json({ access_token: 'new', refresh_token: 'refresh-2', expires_in: 3600 });
      }
      if (url.includes('/athlete/activities')) {
        return Response.json([{ id: 7, name: 'Park', sport_type: 'Run', start_date: '2026-12-01T08:00:00Z', distance: 5000, moving_time: 1600, average_cadence: 80 }]);
      }
      if (url.includes('/laps')) return Response.json([{ lap_index: 1, distance: 1000, moving_time: 300, average_heartrate: 140 }]);
      if (url.includes('/streams')) return Response.json({ heartrate: { data: [140, 150] }, time: { data: [0, 300] }, distance: { data: [0, 1000] } });
      return new Response('missing', { status: 404 });
    };
    const started = await handleSyncRequest(authed('/oauth/strava/start', { method: 'POST' }), store, secrets, fetchImpl);
    const startedBody = (await started.json()) as { authorizeUrl: string };
    const state = new URL(startedBody.authorizeUrl).searchParams.get('state') ?? '';
    expect(startedBody.authorizeUrl).toContain('activity%3Aread_all');
    const callback = await handleSyncRequest(request(`/oauth/strava/callback?code=abc&state=${state}`), store, secrets, fetchImpl);
    expect(callback.headers.get('Location')).toContain('connected=strava');
    await store.putToken({ ...(await store.getToken('strava'))!, expiresAt: 1 });
    const synced = await handleSyncRequest(authed('/sync', { method: 'POST', body: JSON.stringify({ since: '2026-11-30' }) }), store, secrets, fetchImpl);
    const body = (await synced.json()) as { activities: { dedupeKey: string; splits?: unknown[] }[]; warnings: string[] };
    expect(body.activities.map((item) => item.dedupeKey)).toContain('strava:7');
    expect(body.activities[0]?.splits).toHaveLength(1);
    expect(calls.some((call) => call.includes('grant_type') || call.startsWith('POST https://www.strava.com/oauth/token'))).toBe(true);
    const token = await store.getToken('strava');
    expect(token?.accessToken).toBe('new');
  });

  it('answers the Strava webhook challenge and deletes an activity', async () => {
    const store = createMemorySyncStore();
    const challenge = await handleSyncRequest(request('/strava/webhook?hub.mode=subscribe&hub.challenge=plain&hub.verify_token=verify-me'), store, secrets);
    expect(await challenge.json()).toEqual({ 'hub.challenge': 'plain' });
    const bad = await handleSyncRequest(request('/strava/webhook?hub.mode=subscribe&hub.challenge=plain&hub.verify_token=nope'), store, secrets);
    expect(bad.status).toBe(403);
    await store.upsertActivity({ id: 'strava-9', dedupeKey: 'strava:9', source: 'strava', kind: 'run', date: '2026-12-01', name: 'x', sport: 'Run' });
    const event = await handleSyncRequest(request('/strava/webhook', { method: 'POST', body: JSON.stringify({ object_type: 'activity', aspect_type: 'delete', object_id: 9 }) }), store, secrets);
    expect(event.status).toBe(200);
    expect(await store.listActivities(null)).toHaveLength(0);
    expect(await store.listRemovals()).toContain('strava:9');
  });

  it('checks the WHOOP webhook signature before fetching', async () => {
    const raw = JSON.stringify({ id: 'sleep-1', type: 'sleep.updated' });
    const timestamp = '1700000000000';
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secrets.whoopWebhookSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}${raw}`));
    const signature = btoa(String.fromCharCode(...new Uint8Array(mac)));
    expect(await whoopSignatureValid(secrets.whoopWebhookSecret, timestamp, raw, signature)).toBe(true);
    const store = createMemorySyncStore();
    const denied = await handleSyncRequest(request('/whoop/webhook', { method: 'POST', body: raw, headers: { 'X-WHOOP-Signature': 'nope', 'X-WHOOP-Signature-Timestamp': timestamp } }), store, secrets);
    expect(denied.status).toBe(403);
  });
});
