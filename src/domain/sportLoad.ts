import type { StoredActivity } from './imports/activity';
import type { LocalDate } from './types';

export type SportLoad = {
  id: string;
  date: LocalDate;
  name: string;
  strain: number | null;
  hard: boolean;
};

const HARD_STRAIN = 12;

/** WHOOP workouts that are not runs. Strain of 12 or more counts as a hard day for scheduling. */
export function sportLoads(activities: readonly StoredActivity[], date?: LocalDate): SportLoad[] {
  return activities
    .filter((item) => item.source === 'whoop' && item.kind === 'workout' && !/run/i.test(`${item.sport} ${item.name}`))
    .filter((item) => date == null || item.date === date)
    .map((item) => ({
      id: item.id,
      date: item.date,
      name: item.name || item.sport,
      strain: item.strain ?? null,
      hard: (item.strain ?? 0) >= HARD_STRAIN,
    }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

export function hardSportOn(activities: readonly StoredActivity[], dates: readonly LocalDate[]): boolean {
  const wanted = new Set(dates);
  return sportLoads(activities).some((item) => item.hard && wanted.has(item.date));
}
