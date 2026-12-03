import { addDays } from '../dates';
import type { LocalDate } from '../types';
import type { StoredActivity } from './activity';

/**
 * Garmin activity Training Load, summed over the seven local days ending today.
 * The ring fills to this value; a larger sum stays full and the number is unchanged.
 */
export const SEVEN_DAY_LOAD_SCALE = 500;

/** Below this, the week is light for the current two- or three-run block. */
export const LOAD_LIGHT_BELOW = 150;

/** Up to this, the week is steady for that block. Above it, the week is heavier than usual. */
export const LOAD_STEADY_MAX = 400;

export type LoadBand = 'none' | 'light' | 'steady' | 'heavy';

export type LoadActivity = {
  id: string;
  date: LocalDate;
  name: string;
  trainingLoad: number;
};

export type SevenDayLoad = {
  total: number | null;
  activities: LoadActivity[];
  from: LocalDate;
  to: LocalDate;
  /** 0–100 ring fill, or null when no Garmin Training Load was recorded. */
  percent: number | null;
  band: LoadBand;
};

export function formatLoad(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function loadBandCopy(band: LoadBand): string {
  switch (band) {
    case 'none':
      return 'No Garmin training load yet';
    case 'light':
      return 'Light for this plan';
    case 'steady':
      return 'Steady for 2–3 runs';
    case 'heavy':
      return 'Heavier than a usual week';
  }
}

function usableLoad(activity: StoredActivity): number | null {
  if (activity.source !== 'garmin') return null;
  const load = activity.trainingLoad;
  if (typeof load !== 'number' || !Number.isFinite(load) || load <= 0) return null;
  return load;
}

/** Sum Garmin activity Training Load for today and the previous six local days. WHOOP strain is ignored. */
export function sevenDayTrainingLoad(activities: readonly StoredActivity[], today: LocalDate): SevenDayLoad {
  const from = addDays(today, -6);
  const counted: LoadActivity[] = [];
  for (const activity of activities) {
    const trainingLoad = usableLoad(activity);
    if (trainingLoad == null || activity.date < from || activity.date > today) continue;
    counted.push({ id: activity.id, date: activity.date, name: activity.name, trainingLoad });
  }
  counted.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name)));
  if (counted.length === 0) {
    return { total: null, activities: [], from, to: today, percent: null, band: 'none' };
  }
  const raw = counted.reduce((sum, activity) => sum + activity.trainingLoad, 0);
  const total = Math.round(raw * 10) / 10;
  const percent = Math.max(0, Math.min(100, Math.round((total / SEVEN_DAY_LOAD_SCALE) * 100)));
  const band: LoadBand = total < LOAD_LIGHT_BELOW ? 'light' : total <= LOAD_STEADY_MAX ? 'steady' : 'heavy';
  return { total, activities: counted, from, to: today, percent, band };
}
