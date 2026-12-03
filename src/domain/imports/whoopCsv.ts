import type { StoredActivity } from './activity';
import { csvObjects, parseNumber, pick } from './csv';
import { toLondonDate } from './time';

export type WhoopKind = 'cycle' | 'sleep' | 'workout' | 'unknown';

export function detectWhoopKind(text: string): WhoopKind {
  const header = text.split(/\r?\n/, 1)[0]?.toLowerCase() ?? '';
  if (header.includes('recovery score') || header.includes('heart rate variability')) return 'cycle';
  if (header.includes('workout start') || header.includes('activity strain')) return 'workout';
  if (header.includes('asleep duration') || header.includes('sleep onset') || header.includes('sleep performance')) return 'sleep';
  return 'unknown';
}

export function parseWhoopCsv(text: string, idFor: (key: string) => string = (key) => key): StoredActivity[] {
  const kind = detectWhoopKind(text);
  if (kind === 'cycle') return parseCycles(text, idFor);
  if (kind === 'sleep') return parseSleeps(text, idFor);
  if (kind === 'workout') return parseWorkouts(text, idFor);
  return [];
}

function parseCycles(text: string, idFor: (key: string) => string): StoredActivity[] {
  return csvObjects(text).flatMap((row) => {
    const start = pick(row, ['Cycle start time', 'Cycle start']);
    const date = toLondonDate(start);
    if (!date || !start) return [];
    const dedupeKey = `whoop-cycle:${start}`;
    const activity: StoredActivity = {
      id: idFor(dedupeKey),
      dedupeKey,
      source: 'whoop',
      kind: 'cycle',
      date,
      name: 'Physiological cycle',
      sport: 'recovery',
    };
    assignCycle(activity, row);
    return [activity];
  });
}

function parseSleeps(text: string, idFor: (key: string) => string): StoredActivity[] {
  return csvObjects(text).flatMap((row) => {
    const start = pick(row, ['Sleep onset', 'Cycle start time', 'Sleep start']);
    const date = toLondonDate(start);
    if (!date || !start) return [];
    const dedupeKey = `whoop-sleep:${start}`;
    const activity: StoredActivity = {
      id: idFor(dedupeKey),
      dedupeKey,
      source: 'whoop',
      kind: 'sleep',
      date,
      name: 'Sleep',
      sport: 'sleep',
    };
    const minutes = parseNumber(pick(row, ['Asleep duration (min)', 'Asleep duration']));
    const performance = parseNumber(pick(row, ['Sleep performance %', 'Sleep performance']));
    if (minutes != null) activity.sleepMinutes = Math.round(minutes);
    if (performance != null) activity.sleepPerformancePct = performance;
    return [activity];
  });
}

function parseWorkouts(text: string, idFor: (key: string) => string): StoredActivity[] {
  return csvObjects(text).flatMap((row) => {
    const start = pick(row, ['Workout start time', 'Workout start']);
    const date = toLondonDate(start);
    if (!date || !start) return [];
    const name = pick(row, ['Activity name', 'Activity', 'Sport']) || 'Workout';
    const dedupeKey = `whoop-workout:${start}:${name.toLowerCase()}`;
    const activity: StoredActivity = {
      id: idFor(dedupeKey),
      dedupeKey,
      source: 'whoop',
      kind: /run/i.test(name) ? 'run' : 'workout',
      date,
      name,
      sport: name,
    };
    const minutes = parseNumber(pick(row, ['Duration (min)', 'Duration']));
    const strain = parseNumber(pick(row, ['Activity Strain', 'Strain']));
    const avg = parseNumber(pick(row, ['Average HR (bpm)', 'Average HR']));
    const max = parseNumber(pick(row, ['Max HR (bpm)', 'Max HR']));
    if (minutes != null) activity.durationSeconds = Math.round(minutes * 60);
    if (strain != null) activity.strain = strain;
    if (avg != null) activity.averageHr = Math.round(avg);
    if (max != null) activity.maxHr = Math.round(max);
    return [activity];
  });
}

function assignCycle(activity: StoredActivity, row: Record<string, string>): void {
  const recovery = parseNumber(pick(row, ['Recovery score %', 'Recovery score']));
  const hrv = parseNumber(pick(row, ['Heart rate variability (ms)', 'Heart rate variability']));
  const resting = parseNumber(pick(row, ['Resting heart rate (bpm)', 'Resting heart rate']));
  const strain = parseNumber(pick(row, ['Day Strain', 'Strain']));
  const sleep = parseNumber(pick(row, ['Asleep duration (min)', 'Asleep duration']));
  const performance = parseNumber(pick(row, ['Sleep performance %', 'Sleep performance']));
  if (recovery != null) activity.recoveryPct = recovery;
  if (hrv != null) activity.hrvMs = hrv;
  if (resting != null) activity.restingHr = Math.round(resting);
  if (strain != null) activity.strain = strain;
  if (sleep != null) activity.sleepMinutes = Math.round(sleep);
  if (performance != null) activity.sleepPerformancePct = performance;
}
