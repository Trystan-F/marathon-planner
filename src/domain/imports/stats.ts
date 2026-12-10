import { addDays, weekStartMonday } from '../dates';
import { formatKm, formatKmh, formatPace, formatUkShort } from '../format';
import type { LocalDate, PlannedSession, RunLog } from '../types';
import type { ActivitySplit, StoredActivity } from './activity';
import { isRunning } from './match';

export type RangeId = '4w' | '12w' | 'all';

export type RunSample = {
  id: string;
  date: LocalDate;
  metres: number;
  seconds: number;
  averageHr?: number;
  paceSecPerKm: number;
  effort: 'easy' | 'tempo' | 'long';
  /** Garmin or FIT laps, in lap order. Logged runs have none and only count as a whole run. */
  splits?: ActivitySplit[];
};

type PaceHit = {
  date: LocalDate;
  paceSecPerKm: number;
  /** Full run distance when the pace is a stretch inside a longer run. */
  withinMetres: number | null;
};

export type StatTile = { label: string; value: string; hint: string; speed?: string };

export type ChartPoint = { label: string; values: (number | null)[] };

export function rangeStart(today: LocalDate, range: RangeId): LocalDate | null {
  if (range === '4w') return addDays(today, -27);
  if (range === '12w') return addDays(today, -83);
  return null;
}

export function inRange(date: LocalDate, today: LocalDate, range: RangeId): boolean {
  const start = rangeStart(today, range);
  if (!start) return true;
  return date >= start && date <= today;
}

export function collectRuns(
  activities: readonly StoredActivity[],
  logs: readonly RunLog[],
  today: LocalDate,
  range: RangeId,
  easyFastSecPerKm: number,
): RunSample[] {
  const imported = activities.filter(
    (activity) => isRunning(activity) && (activity.distanceMetres ?? 0) > 0 && (activity.durationSeconds ?? 0) > 0 && inRange(activity.date, today, range),
  );
  const samples: RunSample[] = imported.map((activity) => toSample(activity, easyFastSecPerKm));
  for (const log of logs) {
    if (log.actualMetres <= 0 || log.elapsedSeconds <= 0) continue;
    if (!inRange(log.date, today, range)) continue;
    const covered = imported.some(
      (activity) => activity.date === log.date && Math.abs((activity.distanceMetres ?? 0) - log.actualMetres) < 300,
    );
    if (covered) continue;
    const pace = Math.round(log.elapsedSeconds / (log.actualMetres / 1000));
    samples.push({
      id: log.id,
      date: log.date,
      metres: log.actualMetres,
      seconds: log.elapsedSeconds,
      ...(log.averageHR != null ? { averageHr: log.averageHR } : {}),
      paceSecPerKm: pace,
      effort: classify(log.actualMetres, pace, 'run', easyFastSecPerKm),
    });
  }
  return samples.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function tileSpeed(paceSecPerKm: number | null): { speed: string } | Record<string, never> {
  if (paceSecPerKm == null) return {};
  const speed = formatKmh(paceSecPerKm);
  return speed ? { speed } : {};
}

export function summaryTiles(samples: readonly RunSample[], today: LocalDate): StatTile[] {
  const metres = samples.reduce((sum, sample) => sum + sample.metres, 0);
  const seconds = samples.reduce((sum, sample) => sum + sample.seconds, 0);
  const longest = samples.reduce<RunSample | null>((best, sample) => (best == null || sample.metres > best.metres ? sample : best), null);
  const five = fastestPace(samples, 5000, 400, 500);
  const ten = fastestPace(samples, 10000, 500, 1000);
  const streak = weekStreak(samples, today);
  return [
    { label: 'Distance', value: `${formatKm(metres)} km`, hint: `${samples.length} runs` },
    { label: 'Time', value: hours(seconds), hint: 'moving and elapsed as imported' },
    { label: 'Longest', value: longest ? `${formatKm(longest.metres)} km` : '—', hint: longest ? formatUkShort(longest.date) : 'No run in range' },
    { label: 'Fastest 5K', value: five ? `${formatPace(five.paceSecPerKm)}/km` : '—', ...tileSpeed(five?.paceSecPerKm ?? null), hint: five ? stretchHint(five) : 'No run of 5 km or more' },
    { label: 'Fastest 10K', value: ten ? `${formatPace(ten.paceSecPerKm)}/km` : '—', ...tileSpeed(ten?.paceSecPerKm ?? null), hint: ten ? stretchHint(ten) : 'No run of 10 km or more' },
    { label: 'Streak', value: `${streak.current} wks`, hint: `Best ${streak.best}` },
  ];
}

export function weeklyDistance(
  samples: readonly RunSample[],
  sessions: readonly PlannedSession[],
  today: LocalDate,
  range: RangeId,
): ChartPoint[] {
  const weeks = weekKeys(samples.map((sample) => sample.date).concat(sessions.map((session) => session.date)), today, range);
  return weeks.map((week) => {
    const end = addDays(week, 6);
    const actual = samples.filter((sample) => sample.date >= week && sample.date <= end).reduce((sum, sample) => sum + sample.metres, 0);
    const planned = sessions
      .filter((session) => session.date >= week && session.date <= end && session.status !== 'cancelled')
      .reduce((sum, session) => sum + (session.plannedMetres ?? 0), 0);
    return { label: formatUkShort(week), values: [roundKm(planned), roundKm(actual)] };
  });
}

export function seriesByDate(samples: readonly RunSample[], pick: (sample: RunSample) => number | null, digits = 0): ChartPoint[] {
  return samples.map((sample) => ({
    label: formatUkShort(sample.date),
    values: [round(pick(sample), digits)],
  }));
}

export function paceTrends(samples: readonly RunSample[]): { easy: ChartPoint[]; tempo: ChartPoint[] } {
  const dates = [...new Set(samples.map((sample) => sample.date))].sort();
  const point = (date: LocalDate, effort: 'easy' | 'tempo'): ChartPoint => {
    const matches = samples.filter((sample) => sample.date === date && sample.effort === effort);
    const pace = matches.length === 0 ? null : Math.round(matches.reduce((sum, sample) => sum + sample.paceSecPerKm, 0) / matches.length);
    return { label: formatUkShort(date), values: [pace] };
  };
  return {
    easy: dates.map((date) => point(date, 'easy')).filter((point) => point.values[0] != null),
    tempo: dates.map((date) => point(date, 'tempo')).filter((point) => point.values[0] != null),
  };
}

export function aligned(left: readonly ChartPoint[], right: readonly ChartPoint[]): ChartPoint[] {
  const labels = [...new Set([...left.map((point) => point.label), ...right.map((point) => point.label)])];
  return labels.map((label) => ({
    label,
    values: [left.find((point) => point.label === label)?.values[0] ?? null, right.find((point) => point.label === label)?.values[0] ?? null],
  }));
}

/** Latest WHOOP cycle recovery score. Garmin runs do not supply this. */
export function latestWhoopRecovery(activities: readonly StoredActivity[]): number | null {
  const latest = activities
    .filter((item) => item.source === 'whoop' && item.kind === 'cycle' && item.recoveryPct != null)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
  return latest?.recoveryPct ?? null;
}

export function recoverySeries(activities: readonly StoredActivity[], today: LocalDate, range: RangeId): ChartPoint[] {
  return activities
    .filter((activity) => activity.kind === 'cycle' && inRange(activity.date, today, range))
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((activity) => ({
      label: formatUkShort(activity.date),
      values: [activity.hrvMs ?? null, activity.restingHr ?? null, activity.recoveryPct ?? null],
    }));
}

export function sleepSeries(activities: readonly StoredActivity[], today: LocalDate, range: RangeId): ChartPoint[] {
  const sleeps = activities.filter((activity) => activity.kind === 'sleep' && activity.sleepMinutes != null && inRange(activity.date, today, range));
  const source = sleeps.length > 0
    ? sleeps
    : activities.filter((activity) => activity.kind === 'cycle' && activity.sleepMinutes != null && inRange(activity.date, today, range));
  return source
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((activity) => ({
      label: formatUkShort(activity.date),
      values: [activity.sleepMinutes == null ? null : Math.round((activity.sleepMinutes / 60) * 10) / 10, activity.sleepPerformancePct ?? null],
    }));
}

export function strainSeries(activities: readonly StoredActivity[], today: LocalDate, range: RangeId): ChartPoint[] {
  return activities
    .filter((activity) => activity.kind === 'cycle' && inRange(activity.date, today, range))
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((activity) => ({
      label: formatUkShort(activity.date),
      values: [activity.strain ?? null, activity.recoveryPct ?? null],
    }));
}

export function loadSeries(activities: readonly StoredActivity[], today: LocalDate, range: RangeId): { points: ChartPoint[]; label: string } {
  const inWindow = activities.filter((activity) => inRange(activity.date, today, range));
  const hasLoad = inWindow.some((activity) => activity.trainingLoad != null);
  const hasEffect = inWindow.some((activity) => activity.trainingEffect != null);
  const weeks = weekKeys(inWindow.map((activity) => activity.date), today, range);
  const points = weeks.map((week) => {
    const end = addDays(week, 6);
    const rows = inWindow.filter((activity) => activity.date >= week && activity.date <= end);
    let total = 0;
    if (hasLoad) total = rows.reduce((sum, activity) => sum + (activity.trainingLoad ?? 0), 0);
    else if (hasEffect) total = rows.reduce((sum, activity) => sum + (activity.trainingEffect ?? 0), 0);
    else total = rows.reduce((sum, activity) => sum + (activity.kind === 'workout' || activity.kind === 'run' ? activity.strain ?? 0 : 0), 0);
    return { label: formatUkShort(week), values: [Math.round(total * 10) / 10] };
  });
  const label = hasLoad ? 'Training load' : hasEffect ? 'Aerobic training effect' : 'Workout strain';
  return { points, label };
}

function toSample(activity: StoredActivity, easyFast: number): RunSample {
  const metres = activity.distanceMetres ?? 0;
  const seconds = activity.durationSeconds ?? 0;
  const pace = activity.avgPaceSecPerKm ?? (metres > 0 ? Math.round(seconds / (metres / 1000)) : 0);
  const splits = activity.splits?.filter((split) => split.index != null);
  return {
    id: activity.id,
    date: activity.date,
    metres,
    seconds,
    ...(activity.averageHr != null ? { averageHr: activity.averageHr } : {}),
    paceSecPerKm: pace,
    effort: classify(metres, pace, `${activity.sport} ${activity.name}`, easyFast),
    ...(splits && splits.length > 0 ? { splits: [...splits].sort((a, b) => a.index - b.index) } : {}),
  };
}

function classify(metres: number, pace: number, name: string, easyFast: number): 'easy' | 'tempo' | 'long' {
  if (metres >= 15_000 || /long/.test(name.toLowerCase())) return 'long';
  if (/tempo|threshold|interval|fartlek|race/.test(name.toLowerCase())) return 'tempo';
  if (pace > 0 && pace < easyFast - 5) return 'tempo';
  return 'easy';
}

/**
 * Fastest pace at or above `target` metres.
 * A whole run within `wholeTolerance` counts. A run with laps can also count
 * its shortest contiguous stretch that reaches the target, when that stretch
 * is at most `overshoot` metres longer than the target. Shorter than the
 * target is never scaled up.
 */
function fastestPace(samples: readonly RunSample[], target: number, wholeTolerance: number, overshoot: number): PaceHit | null {
  let best: PaceHit | null = null;
  const keep = (hit: PaceHit): void => {
    if (best == null || hit.paceSecPerKm < best.paceSecPerKm) best = hit;
  };
  for (const sample of samples) {
    if (sample.paceSecPerKm > 0 && Math.abs(sample.metres - target) <= wholeTolerance) {
      keep({ date: sample.date, paceSecPerKm: sample.paceSecPerKm, withinMetres: null });
    }
    const window = fastestWindow(sample.splits, target, overshoot);
    if (!window) continue;
    const partial = window.metres < sample.metres - 1;
    keep({
      date: sample.date,
      paceSecPerKm: window.paceSecPerKm,
      withinMetres: partial ? sample.metres : null,
    });
  }
  return best;
}

function fastestWindow(
  splits: readonly ActivitySplit[] | undefined,
  target: number,
  overshoot: number,
): { metres: number; paceSecPerKm: number } | null {
  if (!splits || splits.length === 0) return null;
  let best: { metres: number; paceSecPerKm: number } | null = null;
  let segment: ActivitySplit[] = [];
  const consider = (): void => {
    const found = shortestWindows(segment, target, overshoot);
    if (found && (best == null || found.paceSecPerKm < best.paceSecPerKm)) best = found;
    segment = [];
  };
  for (const split of splits) {
    if (split.distanceMetres > 0 && split.elapsedSeconds > 0) segment.push(split);
    else consider();
  }
  consider();
  return best;
}

function shortestWindows(
  laps: readonly ActivitySplit[],
  target: number,
  overshoot: number,
): { metres: number; paceSecPerKm: number } | null {
  let best: { metres: number; paceSecPerKm: number } | null = null;
  for (let start = 0; start < laps.length; start += 1) {
    let metres = 0;
    let seconds = 0;
    for (let end = start; end < laps.length; end += 1) {
      const lap = laps[end];
      if (!lap || lap.distanceMetres <= 0 || lap.elapsedSeconds <= 0) break;
      metres += lap.distanceMetres;
      seconds += lap.elapsedSeconds;
      if (metres < target) continue;
      if (metres <= target + overshoot && seconds > 0) {
        const paceSecPerKm = Math.round(seconds / (metres / 1000));
        if (paceSecPerKm > 0 && (best == null || paceSecPerKm < best.paceSecPerKm)) best = { metres, paceSecPerKm };
      }
      break;
    }
  }
  return best;
}

function stretchHint(hit: PaceHit): string {
  const date = formatUkShort(hit.date);
  return hit.withinMetres != null ? `${date} · within ${formatKm(hit.withinMetres)} km` : date;
}

function weekStreak(samples: readonly RunSample[], today: LocalDate): { current: number; best: number } {
  const weeks = new Set(samples.map((sample) => weekStartMonday(sample.date)));
  let cursor = weekStartMonday(today);
  let current = 0;
  while (weeks.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -7);
  }
  const ordered = [...weeks].sort();
  let best = 0;
  let run = 0;
  let previous: LocalDate | null = null;
  for (const week of ordered) {
    run = previous && addDays(previous, 7) === week ? run + 1 : 1;
    best = Math.max(best, run);
    previous = week;
  }
  return { current, best };
}

function weekKeys(dates: readonly LocalDate[], today: LocalDate, range: RangeId): LocalDate[] {
  const sorted = dates.slice().sort();
  const start = rangeStart(today, range) ?? sorted[0] ?? today;
  const last = sorted[sorted.length - 1];
  const end = range === 'all' && last != null && last > today ? weekStartMonday(last) : weekStartMonday(today);
  const keys: LocalDate[] = [];
  let cursor = weekStartMonday(start);
  while (cursor <= end) {
    keys.push(cursor);
    cursor = addDays(cursor, 7);
  }
  return keys;
}

function roundKm(metres: number): number {
  return Math.round((metres / 1000) * 10) / 10;
}

function round(value: number | null, digits: number): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function hours(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
