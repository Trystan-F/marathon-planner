import type { StoredActivity } from '../imports/activity';

export type Provider = 'strava' | 'whoop';

export type TokenRow = {
  provider: Provider;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  athleteId: string | null;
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
  cursor(provider: Provider): Promise<string | null>;
  putCursor(provider: Provider, at: string): Promise<void>;
}

export function createMemorySyncStore(): SyncStore {
  const tokens = new Map<Provider, TokenRow>();
  const activities = new Map<string, StoredActivity>();
  const removals = new Set<string>();
  const states = new Map<string, Provider>();
  const cursors = new Map<Provider, string>();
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
    async cursor(provider) {
      return cursors.get(provider) ?? null;
    },
    async putCursor(provider, at) {
      cursors.set(provider, at);
    },
  };
}
