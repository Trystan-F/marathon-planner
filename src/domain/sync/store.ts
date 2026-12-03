import type { StoredActivity } from '../imports/activity';
import type { MfaPending } from './garminLogin';

export type Provider = 'garmin' | 'whoop';

export type TokenRow = {
  provider: Provider;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  athleteId: string | null;
  clientId: string | null;
};

export type SyncState = {
  lastSyncedAt: string | null;
  lastError: string | null;
  needsCode: boolean;
};

export interface SyncStore {
  getToken(provider: Provider): Promise<TokenRow | null>;
  putToken(row: TokenRow): Promise<void>;
  deleteToken(provider: Provider): Promise<void>;
  upsertActivity(activity: StoredActivity): Promise<void>;
  listActivities(since: string | null): Promise<StoredActivity[]>;
  deleteProviderActivities(provider: Provider): Promise<void>;
  deleteActivity(dedupeKey: string): Promise<void>;
  rememberRemoval(dedupeKey: string): Promise<void>;
  listRemovals(): Promise<string[]>;
  putState(state: string, provider: Provider): Promise<void>;
  takeState(state: string): Promise<Provider | null>;
  getSyncState(provider: Provider): Promise<SyncState>;
  putSyncState(provider: Provider, state: SyncState): Promise<void>;
  getMfa(): Promise<MfaPending | null>;
  putMfa(pending: MfaPending | null): Promise<void>;
}

const emptyState = (): SyncState => ({ lastSyncedAt: null, lastError: null, needsCode: false });

export function createMemorySyncStore(): SyncStore {
  const tokens = new Map<Provider, TokenRow>();
  const activities = new Map<string, StoredActivity>();
  const removals = new Set<string>();
  const states = new Map<string, Provider>();
  const syncState = new Map<Provider, SyncState>();
  let mfa: MfaPending | null = null;
  return {
    async getToken(provider) {
      return tokens.get(provider) ?? null;
    },
    async putToken(row) {
      tokens.set(row.provider, { ...row });
    },
    async deleteToken(provider) {
      tokens.delete(provider);
    },
    async upsertActivity(activity) {
      activities.set(activity.dedupeKey, JSON.parse(JSON.stringify(activity)) as StoredActivity);
    },
    async listActivities(since) {
      return [...activities.values()].filter((activity) => since == null || activity.date >= since);
    },
    async deleteProviderActivities(provider) {
      for (const [key, activity] of activities) {
        if (activity.source === provider) activities.delete(key);
      }
    },
    async deleteActivity(dedupeKey) {
      activities.delete(dedupeKey);
    },
    async rememberRemoval(dedupeKey) {
      removals.add(dedupeKey);
    },
    async listRemovals() {
      return [...removals];
    },
    async putState(state, provider) {
      states.set(state, provider);
    },
    async takeState(state) {
      const provider = states.get(state) ?? null;
      states.delete(state);
      return provider;
    },
    async getSyncState(provider) {
      return syncState.get(provider) ?? emptyState();
    },
    async putSyncState(provider, state) {
      syncState.set(provider, { ...state });
    },
    async getMfa() {
      return mfa ? { ...mfa, cookies: { ...mfa.cookies }, loginParams: { ...mfa.loginParams } } : null;
    },
    async putMfa(pending) {
      mfa = pending ? { ...pending, cookies: { ...pending.cookies }, loginParams: { ...pending.loginParams } } : null;
    },
  };
}
