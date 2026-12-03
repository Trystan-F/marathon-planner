import { addDays, daysBetween } from './dates';
import type { StoredActivity } from './imports/activity';
import type { LocalDate } from './types';

export type FitnessPoint = {
  date: LocalDate;
  /** Sum of Garmin activity Training Load. WHOOP strain is not included. */
  garminLoad: number;
  /** WHOOP strain on a day with no Garmin Training Load. Null when Garmin load is present. */
  whoopStrain: number | null;
  fitness: number;
  fatigue: number;
  form: number;
};

const FITNESS_DAYS = 42;
const FATIGUE_DAYS = 7;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Banister-style fitness, fatigue and form from Garmin Training Load.
 * Fitness is a 42-day average, fatigue a 7-day average, form is fitness minus fatigue.
 * WHOOP strain is reported beside those days and is not mixed into the averages.
 */
export function fitnessSeries(activities: readonly StoredActivity[], from: LocalDate, to: LocalDate): FitnessPoint[] {
  if (from > to) return [];
  const span = daysBetween(from, to);
  if (!Number.isFinite(span) || span < 0 || span > 400) return [];
  let fitness = 0;
  let fatigue = 0;
  const points: FitnessPoint[] = [];
  for (let offset = 0; offset <= span; offset += 1) {
    const date = addDays(from, offset);
    const garminLoad = activities
      .filter((item) => item.source === 'garmin' && item.date === date && item.trainingLoad != null && item.trainingLoad > 0)
      .reduce((sum, item) => sum + (item.trainingLoad ?? 0), 0);
    const strain = activities
      .filter((item) => item.source === 'whoop' && item.date === date && item.strain != null && item.strain > 0)
      .reduce((sum, item) => sum + (item.strain ?? 0), 0);
    fitness += (garminLoad - fitness) / FITNESS_DAYS;
    fatigue += (garminLoad - fatigue) / FATIGUE_DAYS;
    points.push({
      date,
      garminLoad: round1(garminLoad),
      whoopStrain: garminLoad > 0 || strain <= 0 ? null : round1(strain),
      fitness: round1(fitness),
      fatigue: round1(fatigue),
      form: round1(fitness - fatigue),
    });
  }
  return points;
}
