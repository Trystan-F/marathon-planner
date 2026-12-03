import { mergeActivities } from '../imports/merge';
import type { StoredActivity } from '../imports/activity';

export function applySyncResult(existing: readonly StoredActivity[], incoming: readonly StoredActivity[], removedKeys: readonly string[]): StoredActivity[] {
  const kept = existing.flatMap((activity) => {
    if (removedKeys.includes(activity.dedupeKey)) return [];
    const aliases = activity.aliasKeys?.filter((key) => !removedKeys.includes(key));
    if (aliases && activity.aliasKeys && aliases.length !== activity.aliasKeys.length) {
      return [{ ...activity, aliasKeys: aliases }];
    }
    return [activity];
  });
  return mergeActivities(kept, incoming).activities;
}
