import type { StoredActivity } from '../imports/activity';

export type ConnectionStatus = {
  garmin: {
    configured: boolean;
    connected: boolean;
    needsCode: boolean;
    lastSyncedAt: string | null;
    lastError: string | null;
  };
  whoop: { connected: boolean; lastSyncedAt: string | null; lastError: string | null };
};

export type SyncPull = {
  activities: StoredActivity[];
  removedKeys: string[];
  warnings: string[];
  syncedAt: string;
};

function endpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/$/, '')}${path}`;
}

function headers(accessToken: string): HeadersInit {
  return { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
}

export async function fetchSyncStatus(baseUrl: string, accessToken: string): Promise<ConnectionStatus> {
  const response = await fetch(endpoint(baseUrl, '/status'), { headers: headers(accessToken) });
  if (!response.ok) throw new Error('The sync worker refused the access token.');
  return (await response.json()) as ConnectionStatus;
}

export async function startWhoopConnect(baseUrl: string, accessToken: string): Promise<string> {
  const response = await fetch(endpoint(baseUrl, '/oauth/whoop/start'), { method: 'POST', headers: headers(accessToken) });
  if (!response.ok) throw new Error('WHOOP connect did not start.');
  const body = (await response.json()) as { authorizeUrl?: string };
  if (!body.authorizeUrl) throw new Error('The worker did not return a connect link.');
  return body.authorizeUrl;
}

export type GarminSendResponse =
  | { ok: true; workoutId: number; workoutScheduleId: number | null; date: string; updated?: boolean; replaced?: boolean }
  | { ok: false; code?: 'mfa_required'; method?: string; error: string };

export type GarminSendPayload = {
  key: string;
  workout: unknown;
  date: string;
  workoutId?: number;
  scheduleId?: number | null;
  scheduledDate?: string;
};

export type GarminBatchResponse =
  | { ok: false; code?: 'mfa_required'; method?: string; error: string }
  | {
      ok: true;
      results: (
        | { ok: true; key: string; workoutId: number; workoutScheduleId: number | null; date: string; updated?: boolean; replaced?: boolean }
        | { ok: false; key: string; error: string }
      )[];
    };

export async function sendGarminWorkout(
  baseUrl: string,
  accessToken: string,
  workout: unknown,
  date: string,
  existing?: { workoutId: number; scheduleId: number | null; scheduledDate: string },
): Promise<{ status: number; body: GarminSendResponse }> {
  const response = await fetch(endpoint(baseUrl, '/garmin/workout'), {
    method: 'POST',
    headers: headers(accessToken),
    body: JSON.stringify({
      workout,
      date,
      ...(existing ? { workoutId: existing.workoutId, scheduleId: existing.scheduleId, scheduledDate: existing.scheduledDate } : {}),
    }),
  });
  const body = (await response.json().catch(() => null)) as GarminSendResponse | null;
  return { status: response.status, body: body ?? { ok: false, error: `Garmin send failed (${response.status}).` } };
}

export async function sendGarminWorkouts(
  baseUrl: string,
  accessToken: string,
  items: readonly GarminSendPayload[],
): Promise<{ status: number; body: GarminBatchResponse }> {
  const response = await fetch(endpoint(baseUrl, '/garmin/workouts'), {
    method: 'POST',
    headers: headers(accessToken),
    body: JSON.stringify({ items }),
  });
  const body = (await response.json().catch(() => null)) as GarminBatchResponse | null;
  return { status: response.status, body: body ?? { ok: false, error: `Garmin send failed (${response.status}).` } };
}

export async function submitGarminCode(baseUrl: string, accessToken: string, code: string): Promise<void> {
  const response = await fetch(endpoint(baseUrl, '/garmin/code'), {
    method: 'POST',
    headers: headers(accessToken),
    body: JSON.stringify({ code }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? 'Garmin did not accept that code.');
  }
}

export async function disconnectProvider(baseUrl: string, accessToken: string, provider: 'garmin' | 'whoop'): Promise<void> {
  const response = await fetch(endpoint(baseUrl, '/disconnect'), {
    method: 'POST',
    headers: headers(accessToken),
    body: JSON.stringify({ provider }),
  });
  if (!response.ok) throw new Error('Disconnect failed.');
}

export async function pullSync(baseUrl: string, accessToken: string, since: string): Promise<SyncPull> {
  const response = await fetch(endpoint(baseUrl, '/sync'), {
    method: 'POST',
    headers: headers(accessToken),
    body: JSON.stringify({ since }),
  });
  if (!response.ok) throw new Error('Sync failed.');
  return (await response.json()) as SyncPull;
}
