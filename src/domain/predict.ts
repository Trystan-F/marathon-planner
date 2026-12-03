import { addDays } from './dates';
import type { StoredActivity } from './imports/activity';
import { formatPaceWithSpeed } from './format';
import { paceSecondsPerKm } from './pace';
import type { LocalDate, RunLog } from './types';

const RIEGEL = 1.06;
export const MARATHON_METRES = 42_195;

export type Effort = {
  date: LocalDate;
  metres: number;
  seconds: number;
  label: string;
};

export type RaceEstimate = {
  seconds: number;
  effort: Effort;
  method: 'riegel';
};

export type Vo2Estimate = {
  seconds: number;
  vo2: number;
  date: LocalDate;
};

/** T2 = T1 × (D2 / D1) ^ 1.06. Returns null for empty or non-finite inputs. */
export function riegelSeconds(seconds: number, fromMetres: number, toMetres: number): number | null {
  if (!Number.isFinite(seconds) || !Number.isFinite(fromMetres) || !Number.isFinite(toMetres)) return null;
  if (seconds <= 0 || fromMetres <= 0 || toMetres <= 0) return null;
  const estimate = seconds * (toMetres / fromMetres) ** RIEGEL;
  return Number.isFinite(estimate) ? Math.round(estimate) : null;
}

/**
 * Coarse marathon time from a Garmin VO2 max estimate.
 * Anchored on two published-style points (VO2 40 ≈ 3:50, VO2 50 ≈ 3:10) and interpolated.
 * It is not a promise and it is not Garmin's own race predictor.
 */
export function vo2MarathonSeconds(vo2: number): number | null {
  if (!Number.isFinite(vo2) || vo2 < 30 || vo2 > 75) return null;
  const at40 = 3 * 3600 + 50 * 60;
  const at50 = 3 * 3600 + 10 * 60;
  const seconds = at40 + ((vo2 - 40) * (at50 - at40)) / 10;
  return Math.round(seconds);
}

function usable(metres: number, seconds: number): boolean {
  if (metres < 5_000 || metres > 32_000 || seconds <= 0) return false;
  const pace = paceSecondsPerKm(seconds, metres);
  return pace != null && pace >= 180 && pace <= 450;
}

export function effortsFrom(logs: readonly RunLog[], activities: readonly StoredActivity[], today: LocalDate): Effort[] {
  const start = addDays(today, -16 * 7);
  const rows: Effort[] = [];
  for (const log of logs) {
    if (log.date < start || log.date > today) continue;
    if (!usable(log.actualMetres, log.elapsedSeconds)) continue;
    rows.push({ date: log.date, metres: log.actualMetres, seconds: log.elapsedSeconds, label: 'Logged run' });
  }
  for (const activity of activities) {
    if (activity.source !== 'garmin' || activity.kind !== 'run') continue;
    if (activity.date < start || activity.date > today) continue;
    if (activity.distanceMetres == null || activity.durationSeconds == null) continue;
    if (!usable(activity.distanceMetres, activity.durationSeconds)) continue;
    rows.push({ date: activity.date, metres: activity.distanceMetres, seconds: activity.durationSeconds, label: activity.name || 'Garmin run' });
  }
  return rows;
}

/** The recent effort whose Riegel marathon time is the fastest. Null when nothing qualifies. */
export function bestMarathonEstimate(efforts: readonly Effort[]): RaceEstimate | null {
  let best: RaceEstimate | null = null;
  for (const effort of efforts) {
    const seconds = riegelSeconds(effort.seconds, effort.metres, MARATHON_METRES);
    if (seconds == null) continue;
    if (best == null || seconds < best.seconds) best = { seconds, effort, method: 'riegel' };
  }
  return best;
}

export function latestVo2Estimate(activities: readonly StoredActivity[], today: LocalDate): Vo2Estimate | null {
  const run = activities
    .filter((item) => item.source === 'garmin' && item.vo2Max != null && item.date <= today)
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  if (run?.vo2Max == null) return null;
  const seconds = vo2MarathonSeconds(run.vo2Max);
  if (seconds == null) return null;
  return { seconds, vo2: run.vo2Max, date: run.date };
}

export function estimateCaveat(goalPace: string): string {
  return `This is not a forecast of your marathon and it is not a probability. A short or downhill effort makes the Riegel number look too fast. Garmin VO2 max, when it is present, is the watch's estimate from runs, not a lab test. Your goal pace on the plan is ${goalPace}. Use the long runs you have actually finished as the evidence.`;
}

export function goalPaceLabel(goalSeconds: number, distanceMetres: number): string {
  const pace = paceSecondsPerKm(goalSeconds, distanceMetres);
  return pace == null ? '—' : formatPaceWithSpeed(pace);
}

export type PredictPoint = { label: string; seconds: number | null };

/** One Riegel estimate per Monday, using only efforts on or before that Monday. */
export function predictionTrend(efforts: readonly Effort[], mondays: readonly LocalDate[]): PredictPoint[] {
  return mondays.map((monday) => {
    const available = efforts.filter((effort) => effort.date <= monday);
    const best = bestMarathonEstimate(available);
    return { label: monday, seconds: best?.seconds ?? null };
  });
}
