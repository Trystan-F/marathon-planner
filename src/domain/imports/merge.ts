import type { StoredActivity } from './activity';

export type MergeCounts = {
  activities: StoredActivity[];
  added: number;
  updated: number;
  skipped: number;
};

/** Same calendar day and nearly the same distance and time. A Garmin file and a synced Garmin run count once. */
export function sameRun(a: StoredActivity, b: StoredActivity): boolean {
  if (!isRun(a) || !isRun(b) || a.date !== b.date) return false;
  const left = a.distanceMetres;
  const right = b.distanceMetres;
  if (left == null || right == null) return false;
  const gap = Math.abs(left - right);
  if (gap > 300 && gap / Math.max(left, right) > 0.02) return false;
  if (a.durationSeconds != null && b.durationSeconds != null) {
    const limit = Math.max(180, Math.min(a.durationSeconds, b.durationSeconds) * 0.05);
    if (Math.abs(a.durationSeconds - b.durationSeconds) > limit) return false;
  }
  return true;
}

/** Keep the first id. Fill blanks from a later import of the same key, or the same run from another source. */
export function mergeActivities(existing: readonly StoredActivity[], incoming: readonly StoredActivity[]): MergeCounts {
  const activities: StoredActivity[] = existing.map((item) => {
    const copy: StoredActivity = { ...item };
    if (item.aliasKeys) copy.aliasKeys = [...item.aliasKeys];
    return copy;
  });
  const index = new Map<string, number>();
  activities.forEach((item, position) => remember(index, item, position));
  let added = 0;
  let updated = 0;
  let skipped = 0;
  for (const next of incoming) {
    const paired = pairWhoopWithGarmin(activities, next);
    if (paired != null) {
      const current = activities[paired.index];
      if (!current) continue;
      const merged = paired.mode === 'strain' ? addWhoopStrain(current, next) : promoteGarmin(current, next);
      if (sameActivity(current, merged)) {
        skipped += 1;
        continue;
      }
      activities[paired.index] = merged;
      remember(index, merged, paired.index);
      updated += 1;
      continue;
    }
    const at = findMatch(activities, index, next);
    if (at == null) {
      const copy: StoredActivity = { ...next, splits: next.splits ? next.splits.map((split) => ({ ...split })) : undefined };
      if (next.aliasKeys) copy.aliasKeys = [...next.aliasKeys];
      if (copy.source === 'whoop' && copy.kind === 'run' && !copy.name.startsWith('WHOOP')) copy.name = `WHOOP · ${copy.name}`;
      activities.push(copy);
      remember(index, copy, activities.length - 1);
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
    remember(index, merged, at);
    updated += 1;
  }
  return { activities, added, updated, skipped };
}

function pairWhoopWithGarmin(activities: readonly StoredActivity[], next: StoredActivity): { index: number; mode: 'strain' | 'promote' } | null {
  if (next.kind !== 'run') return null;
  if (next.source === 'whoop') {
    const index = activities.findIndex((item) => item.source === 'garmin' && item.kind === 'run' && runsMatch(item, next));
    return index >= 0 ? { index, mode: 'strain' } : null;
  }
  if (next.source === 'garmin') {
    const index = activities.findIndex((item) => item.source === 'whoop' && item.kind === 'run' && runsMatch(item, next));
    return index >= 0 ? { index, mode: 'promote' } : null;
  }
  return null;
}

/** Overlapping start and a similar duration, or the same day and distance when a start time is missing. */
export function runsMatch(a: StoredActivity, b: StoredActivity): boolean {
  if (a.startedAt && b.startedAt && a.durationSeconds != null && b.durationSeconds != null) {
    const startA = Date.parse(a.startedAt);
    const startB = Date.parse(b.startedAt);
    if (Number.isFinite(startA) && Number.isFinite(startB)) {
      const endA = startA + a.durationSeconds * 1000;
      const endB = startB + b.durationSeconds * 1000;
      const overlaps = startA < endB && startB < endA;
      const limit = Math.max(180, Math.min(a.durationSeconds, b.durationSeconds) * 0.25);
      return overlaps && Math.abs(a.durationSeconds - b.durationSeconds) <= limit;
    }
  }
  return sameRun(a, b);
}

function addWhoopStrain(garmin: StoredActivity, whoop: StoredActivity): StoredActivity {
  const aliases = new Set([...(garmin.aliasKeys ?? []), whoop.dedupeKey]);
  const merged: StoredActivity = { ...garmin, aliasKeys: [...aliases] };
  if (whoop.strain != null) merged.strain = whoop.strain;
  return merged;
}

function promoteGarmin(whoop: StoredActivity, garmin: StoredActivity): StoredActivity {
  const merged: StoredActivity = { ...garmin, splits: garmin.splits ? garmin.splits.map((split) => ({ ...split })) : undefined };
  if (merged.strain == null && whoop.strain != null) merged.strain = whoop.strain;
  const aliases = new Set([...(whoop.aliasKeys ?? []), ...(garmin.aliasKeys ?? []), whoop.dedupeKey]);
  aliases.delete(merged.dedupeKey);
  if (aliases.size > 0) merged.aliasKeys = [...aliases];
  return merged;
}

function findMatch(activities: readonly StoredActivity[], index: Map<string, number>, next: StoredActivity): number | null {
  const direct = index.get(next.dedupeKey);
  if (direct != null) return direct;
  for (const alias of next.aliasKeys ?? []) {
    const at = index.get(alias);
    if (at != null) return at;
  }
  const fuzzy = activities.findIndex((item) => sameRun(item, next));
  return fuzzy >= 0 ? fuzzy : null;
}

function remember(index: Map<string, number>, activity: StoredActivity, position: number): void {
  index.set(activity.dedupeKey, position);
  for (const alias of activity.aliasKeys ?? []) index.set(alias, position);
}

function isRun(activity: StoredActivity): boolean {
  if (activity.kind === 'run') return true;
  return /run|trail|treadmill|track/i.test(`${activity.sport} ${activity.name}`);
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
  const aliases = new Set([...(current.aliasKeys ?? []), ...(next.aliasKeys ?? [])]);
  if (next.dedupeKey !== current.dedupeKey) aliases.add(next.dedupeKey);
  if (aliases.size > 0) merged.aliasKeys = [...aliases];
  return merged;
}

function sameActivity(a: StoredActivity, b: StoredActivity): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
