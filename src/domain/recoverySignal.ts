import { addDays } from './dates';
import type { StoredActivity } from './imports/activity';
import type { LocalDate } from './types';

export type RecoverySignal = {
  /** Stable bits so a proposal id changes when the evidence changes. */
  key: string;
  reason: string;
};

const RED_RECOVERY = 34;
const POOR_SLEEP_PCT = 70;
const POOR_SLEEP_MINUTES = 360;
const HRV_DROP = 0.9;

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  return total / values.length;
}

function onOrJustBefore(activity: StoredActivity, today: LocalDate): boolean {
  return activity.date === today || activity.date === addDays(today, -1);
}

/** Red WHOOP recovery, a low HRV week against the 30-day baseline, or a poor night. */
export function recoverySignal(activities: readonly StoredActivity[], today: LocalDate): RecoverySignal | null {
  const parts: string[] = [];
  const keys: string[] = [];

  const cycle = activities
    .filter((item) => item.source === 'whoop' && item.kind === 'cycle' && item.recoveryPct != null && onOrJustBefore(item, today))
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  if (cycle?.recoveryPct != null && cycle.recoveryPct < RED_RECOVERY) {
    parts.push(`WHOOP recovery is ${Math.round(cycle.recoveryPct)}%, in the red band (under ${RED_RECOVERY}%).`);
    keys.push(`red:${Math.round(cycle.recoveryPct)}`);
  }

  const recentStart = addDays(today, -6);
  const baseStart = addDays(today, -29);
  const hrvRows = activities.filter((item) => item.source === 'whoop' && item.kind === 'cycle' && item.hrvMs != null && item.date >= baseStart && item.date <= today);
  const week = hrvRows.filter((item) => item.date >= recentStart).map((item) => item.hrvMs ?? 0);
  const base = hrvRows.map((item) => item.hrvMs ?? 0);
  const weekMean = mean(week);
  const baseMean = mean(base);
  if (week.length >= 3 && base.length >= 7 && weekMean != null && baseMean != null && baseMean > 0 && weekMean <= baseMean * HRV_DROP) {
    parts.push(`HRV over 7 days is ${Math.round(weekMean)} ms, against ${Math.round(baseMean)} ms over 30 days.`);
    keys.push(`hrv:${Math.round(weekMean)}:${Math.round(baseMean)}`);
  }

  const sleep = activities
    .filter((item) => item.source === 'whoop' && item.kind === 'sleep' && onOrJustBefore(item, today))
    .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const poorPerformance = sleep?.sleepPerformancePct != null && sleep.sleepPerformancePct < POOR_SLEEP_PCT;
  const shortNight = sleep?.sleepMinutes != null && sleep.sleepMinutes < POOR_SLEEP_MINUTES;
  if (sleep && (poorPerformance || shortNight)) {
    const bits = [
      sleep.sleepPerformancePct != null ? `${Math.round(sleep.sleepPerformancePct)}% performance` : null,
      sleep.sleepMinutes != null ? `${Math.round(sleep.sleepMinutes)} min asleep` : null,
    ].filter((item): item is string => item != null);
    parts.push(`Last sleep was poor (${bits.join(', ')}).`);
    keys.push(`sleep:${sleep.sleepPerformancePct ?? 'na'}:${sleep.sleepMinutes ?? 'na'}`);
  }

  if (parts.length === 0) return null;
  return {
    key: keys.join('+'),
    reason: `${parts.join(' ')} That is a reason to ease a quality or long run today or tomorrow, not to add mileage.`,
  };
}
