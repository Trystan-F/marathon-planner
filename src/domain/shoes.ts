import type { StoredActivity } from './imports/activity';
import type { RunLog, Shoe } from './types';

export const DEFAULT_SHOE_LIMIT_METRES = 600_000;

export type ShoeStatus = {
  shoe: Shoe;
  metres: number;
  level: 'ok' | 'near' | 'over';
};

/** Garmin runs for the pair, plus logged runs on days that do not already have one of those Garmin runs. */
export function shoeMetres(shoeId: string, activities: readonly StoredActivity[], logs: readonly RunLog[]): number {
  const garmin = activities.filter((item) => item.source === 'garmin' && item.kind === 'run' && item.shoeId === shoeId);
  const dates = new Set(garmin.map((item) => item.date));
  const logged = logs.filter((log) => log.shoeId === shoeId && !dates.has(log.date));
  const garminMetres = garmin.reduce((sum, item) => sum + (item.distanceMetres ?? 0), 0);
  const logMetres = logged.reduce((sum, log) => sum + log.actualMetres, 0);
  return garminMetres + logMetres;
}

export function shoeStatuses(shoes: readonly Shoe[], activities: readonly StoredActivity[], logs: readonly RunLog[]): ShoeStatus[] {
  return shoes.filter((shoe) => !shoe.retired).map((shoe) => {
    const metres = shoeMetres(shoe.id, activities, logs);
    const limit = shoe.limitMetres > 0 ? shoe.limitMetres : DEFAULT_SHOE_LIMIT_METRES;
    const level = metres >= limit ? 'over' : metres >= limit * 0.9 ? 'near' : 'ok';
    return { shoe, metres, level };
  });
}

export function assignDefaultShoe(activities: readonly StoredActivity[], defaultShoeId: string | null): StoredActivity[] {
  if (!defaultShoeId) return activities.slice();
  return activities.map((item) => {
    if (item.source !== 'garmin' || item.kind !== 'run' || item.shoeId) return item;
    return { ...item, shoeId: defaultShoeId };
  });
}

export function shoeWarning(statuses: readonly ShoeStatus[]): string | null {
  const over = statuses.find((item) => item.level === 'over');
  if (over) return `${over.shoe.name} is past its ${Math.round(over.shoe.limitMetres / 1000)} km limit.`;
  const near = statuses.find((item) => item.level === 'near');
  if (near) return `${near.shoe.name} is close to its ${Math.round(near.shoe.limitMetres / 1000)} km limit.`;
  return null;
}

