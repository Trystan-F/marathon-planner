import type { StoredActivity } from '../../src/domain/imports/activity';
import type { MfaPending } from '../../src/domain/sync/garminLogin';
import { handleSyncRequest, syncAll, type SyncSecrets } from '../../src/domain/sync/handle';
import type { Provider, SyncState, SyncStore, TokenRow } from '../../src/domain/sync/store';

type D1Result<T> = { results?: T[] };

interface Prepared {
  bind(...values: unknown[]): Prepared;
  all<T>(): Promise<D1Result<T>>;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
}

interface SyncDb {
  prepare(sql: string): Prepared;
}

type Env = {
  SYNC_DB: SyncDb;
  ACCESS_TOKEN: string;
  GARMIN_EMAIL: string;
  GARMIN_PASSWORD: string;
  WHOOP_CLIENT_ID: string;
  WHOOP_CLIENT_SECRET: string;
  WHOOP_WEBHOOK_SECRET: string;
};

function secrets(env: Env): SyncSecrets {
  return {
    accessToken: env.ACCESS_TOKEN ?? '',
    garminEmail: env.GARMIN_EMAIL ?? '',
    garminPassword: env.GARMIN_PASSWORD ?? '',
    whoopClientId: env.WHOOP_CLIENT_ID ?? '',
    whoopClientSecret: env.WHOOP_CLIENT_SECRET ?? '',
    whoopWebhookSecret: env.WHOOP_WEBHOOK_SECRET ?? '',
  };
}

function d1Store(db: SyncDb): SyncStore {
  return {
    async getToken(provider) {
      const row = await db.prepare('SELECT access_token, refresh_token, expires_at, athlete_id, client_id FROM tokens WHERE provider = ?').bind(provider).first<{ access_token: string; refresh_token: string; expires_at: number; athlete_id: string | null; client_id: string | null }>();
      if (!row) return null;
      return { provider, accessToken: row.access_token, refreshToken: row.refresh_token, expiresAt: row.expires_at, athleteId: row.athlete_id, clientId: row.client_id };
    },
    async putToken(row: TokenRow) {
      await db.prepare('INSERT INTO tokens (provider, access_token, refresh_token, expires_at, athlete_id, client_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(provider) DO UPDATE SET access_token = excluded.access_token, refresh_token = excluded.refresh_token, expires_at = excluded.expires_at, athlete_id = excluded.athlete_id, client_id = excluded.client_id, updated_at = excluded.updated_at').bind(row.provider, row.accessToken, row.refreshToken, row.expiresAt, row.athleteId, row.clientId, new Date().toISOString()).run();
    },
    async deleteToken(provider) {
      await db.prepare('DELETE FROM tokens WHERE provider = ?').bind(provider).run();
    },
    async upsertActivity(activity: StoredActivity) {
      await db.prepare('INSERT INTO activities (dedupe_key, provider, payload, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(dedupe_key) DO UPDATE SET payload = excluded.payload, provider = excluded.provider, updated_at = excluded.updated_at').bind(activity.dedupeKey, activity.source, JSON.stringify(activity), new Date().toISOString()).run();
    },
    async listActivities(since) {
      const query = since
        ? db.prepare('SELECT payload FROM activities WHERE json_extract(payload, \'$.date\') >= ?').bind(since)
        : db.prepare('SELECT payload FROM activities');
      const rows = await query.all<{ payload: string }>();
      return (rows.results ?? []).map((row) => JSON.parse(row.payload) as StoredActivity);
    },
    async deleteProviderActivities(provider) {
      await db.prepare('DELETE FROM activities WHERE provider = ?').bind(provider).run();
    },
    async deleteActivity(dedupeKey) {
      await db.prepare('DELETE FROM activities WHERE dedupe_key = ?').bind(dedupeKey).run();
    },
    async rememberRemoval(dedupeKey) {
      await db.prepare('INSERT INTO removals (dedupe_key, removed_at) VALUES (?, ?) ON CONFLICT(dedupe_key) DO UPDATE SET removed_at = excluded.removed_at').bind(dedupeKey, new Date().toISOString()).run();
    },
    async listRemovals() {
      const rows = await db.prepare('SELECT dedupe_key FROM removals').all<{ dedupe_key: string }>();
      return (rows.results ?? []).map((row) => row.dedupe_key);
    },
    async putState(state, provider) {
      await db.prepare('INSERT INTO oauth_states (state, provider, created_at) VALUES (?, ?, ?)').bind(state, provider, Date.now()).run();
    },
    async takeState(state) {
      const row = await db.prepare('SELECT provider FROM oauth_states WHERE state = ?').bind(state).first<{ provider: Provider }>();
      await db.prepare('DELETE FROM oauth_states WHERE state = ?').bind(state).run();
      return row?.provider ?? null;
    },
    async getSyncState(provider) {
      const row = await db.prepare('SELECT synced_at, last_error, needs_code FROM sync_state WHERE provider = ?').bind(provider).first<{ synced_at: string | null; last_error: string | null; needs_code: number }>();
      return { lastSyncedAt: row?.synced_at ?? null, lastError: row?.last_error ?? null, needsCode: row?.needs_code === 1 };
    },
    async putSyncState(provider, state: SyncState) {
      await db.prepare('INSERT INTO sync_state (provider, synced_at, last_error, needs_code) VALUES (?, ?, ?, ?) ON CONFLICT(provider) DO UPDATE SET synced_at = excluded.synced_at, last_error = excluded.last_error, needs_code = excluded.needs_code').bind(provider, state.lastSyncedAt, state.lastError, state.needsCode ? 1 : 0).run();
    },
    async getMfa() {
      const row = await db.prepare('SELECT payload FROM mfa WHERE provider = ?').bind('garmin').first<{ payload: string }>();
      return row ? (JSON.parse(row.payload) as MfaPending) : null;
    },
    async putMfa(pending) {
      if (!pending) {
        await db.prepare('DELETE FROM mfa WHERE provider = ?').bind('garmin').run();
        return;
      }
      await db.prepare('INSERT INTO mfa (provider, payload) VALUES (?, ?) ON CONFLICT(provider) DO UPDATE SET payload = excluded.payload').bind('garmin', JSON.stringify(pending)).run();
    },
  };
}

function sinceSixMonths(): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - 183);
  return date.toISOString().slice(0, 10);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleSyncRequest(request, d1Store(env.SYNC_DB), secrets(env), fetch, 2000);
  },
  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<void> {
    ctx.waitUntil(syncAll(d1Store(env.SYNC_DB), secrets(env), fetch, sinceSixMonths()));
  },
};
