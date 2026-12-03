import type { StoredActivity } from '../imports/activity';

export type ConnectionStatus = {
  strava: { connected: boolean; lastSyncedAt: string | null; athleteId: string | null };
  whoop: { connected: boolean; lastSyncedAt: string | null };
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

export async function startProviderConnect(baseUrl: string, accessToken: string, provider: 'strava' | 'whoop'): Promise<string> {
  const response = await fetch(endpoint(baseUrl, `/oauth/${provider}/start`), { method: 'POST', headers: headers(accessToken) });
  if (!response.ok) throw new Error(provider === 'strava' ? 'Strava connect did not start.' : 'WHOOP connect did not start.');
  const body = (await response.json()) as { authorizeUrl?: string };
  if (!body.authorizeUrl) throw new Error('The worker did not return a connect link.');
  return body.authorizeUrl;
}

export async function disconnectProvider(baseUrl: string, accessToken: string, provider: 'strava' | 'whoop'): Promise<void> {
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
