import type { StoredActivity } from './activity';

export type MergeCounts = {
  activities: StoredActivity[];
  added: number;
  updated: number;
  skipped: number;
};

/** Keep the first id. Fill blanks from a later import of the same key. */
export function mergeActivities(existing: readonly StoredActivity[], incoming: readonly StoredActivity[]): MergeCounts {
  const activities = existing.map((item) => ({ ...item }));
  const index = new Map(activities.map((item, position) => [item.dedupeKey, position]));
  let added = 0;
  let updated = 0;
  let skipped = 0;
  for (const next of incoming) {
    const at = index.get(next.dedupeKey);
    if (at == null) {
      activities.push({ ...next, splits: next.splits ? [...next.splits] : undefined });
      index.set(next.dedupeKey, activities.length - 1);
      added += 1;
      continue;
    }
    const current = activities[at];
    if (!current) continue;
    const merged = fillBlanks(current, next);
    if (sameActivity(current, merged)) {
      skipped += 1;
      continue;
    }
    activities[at] = merged;
    updated += 1;
  }
  return { activities, added, updated, skipped };
}

function fillBlanks(current: StoredActivity, next: StoredActivity): StoredActivity {
  const merged: StoredActivity = { ...current };
  const keys = [
    'distanceMetres',
    'durationSeconds',
    'averageHr',
    'maxHr',
    'avgPaceSecPerKm',
    'cadenceSpm',
    'elevationGainMetres',
    'trainingEffect',
    'trainingLoad',
    'recoveryPct',
    'hrvMs',
    'restingHr',
    'strain',
    'sleepMinutes',
    'sleepPerformancePct',
  ] as const;
  for (const key of keys) {
    if (merged[key] == null && next[key] != null) merged[key] = next[key];
  }
  if ((merged.splits == null || merged.splits.length === 0) && next.splits && next.splits.length > 0) {
    merged.splits = next.splits.map((split) => ({ ...split }));
  }
  if (!merged.name && next.name) merged.name = next.name;
  return merged;
}

function sameActivity(a: StoredActivity, b: StoredActivity): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
