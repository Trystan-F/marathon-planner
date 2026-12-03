import { todayIso } from '../dates';
import type { ActivitySplit, StoredActivity } from '../imports/activity';
import { toLondonDate } from '../imports/time';

export type GarminActivity = {
  activityId?: number;
  activityName?: string;
  activityType?: { typeKey?: string };
  startTimeGMT?: string;
  distance?: number;
  duration?: number;
  movingDuration?: number;
  averageHR?: number;
  maxHR?: number;
  averageRunningCadenceInStepsPerMinute?: number;
  averageCadence?: number;
  elevationGain?: number;
  aerobicTrainingEffect?: number;
  activityTrainingLoad?: number;
  vO2MaxValue?: number;
};

export type GarminSplit = {
  lapIndex?: number;
  distance?: number;
  duration?: number;
  movingDuration?: number;
  averageHR?: number;
  averageSpeed?: number;
};

export type WhoopCycle = {
  id?: number;
  start?: string;
  end?: string;
  score?: { strain?: number; average_heart_rate?: number; max_heart_rate?: number } | null;
};

export type WhoopRecovery = {
  cycle_id?: number;
  sleep_id?: string;
  score?: { recovery_score?: number; resting_heart_rate?: number; hrv_rmssd_milli?: number } | null;
};

export type WhoopSleep = {
  id?: string;
  cycle_id?: number;
  start?: string;
  end?: string;
  score?: {
    sleep_performance_percentage?: number;
    stage_summary?: {
      total_light_sleep_time_milli?: number;
      total_slow_wave_sleep_time_milli?: number;
      total_rem_sleep_time_milli?: number;
    };
  } | null;
};

export type WhoopWorkout = {
  id?: string;
  start?: string;
  end?: string;
  sport_name?: string;
  score?: {
    strain?: number;
    average_heart_rate?: number;
    max_heart_rate?: number;
    distance_meter?: number;
    altitude_gain_meter?: number;
  } | null;
};

export function mapGarminActivity(activity: GarminActivity, laps: readonly GarminSplit[] = []): StoredActivity | null {
  if (activity.activityId == null || !Number.isFinite(activity.activityId)) return null;
  const started = garminInstant(activity.startTimeGMT);
  if (!started) return null;
  const date = toLondonDate(started);
  if (!date) return null;
  const sport = activity.activityType?.typeKey || 'activity';
  if (!/run|trail|treadmill|track/i.test(sport)) return null;
  const distance = finite(activity.distance);
  const duration = finite(activity.movingDuration) ?? finite(activity.duration);
  const row: StoredActivity = {
    id: `garmin-${activity.activityId}`,
    dedupeKey: `garmin:${activity.activityId}`,
    source: 'garmin',
    kind: 'run',
    date,
    startedAt: started,
    name: activity.activityName?.trim() || 'Run',
    sport,
  };
  if (distance != null) row.distanceMetres = Math.round(distance);
  if (duration != null) row.durationSeconds = Math.round(duration);
  if (finite(activity.averageHR) != null) row.averageHr = Math.round(activity.averageHR ?? 0);
  if (finite(activity.maxHR) != null) row.maxHr = Math.round(activity.maxHR ?? 0);
  const steps = finite(activity.averageRunningCadenceInStepsPerMinute);
  const rawCadence = finite(activity.averageCadence);
  if (steps != null) row.cadenceSpm = Math.round(steps);
  else if (rawCadence != null) row.cadenceSpm = Math.round(rawCadence < 120 ? rawCadence * 2 : rawCadence);
  if (finite(activity.elevationGain) != null) row.elevationGainMetres = Math.round(activity.elevationGain ?? 0);
  if (finite(activity.aerobicTrainingEffect) != null) row.trainingEffect = activity.aerobicTrainingEffect;
  if (finite(activity.activityTrainingLoad) != null) row.trainingLoad = activity.activityTrainingLoad;
  if (finite(activity.vO2MaxValue) != null) row.vo2Max = activity.vO2MaxValue;
  if (distance != null && duration != null && distance > 0) row.avgPaceSecPerKm = Math.round(duration / (distance / 1000));
  const splits = garminSplits(laps);
  if (splits.length > 0) row.splits = splits;
  return row;
}

export function garminInstant(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/[zZ]$/.test(trimmed) || /[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  const local = trimmed.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (!local) return null;
  const parsed = new Date(`${local[1]}T${local[2]}Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function mapWhoopRecords(input: {
  cycles?: readonly WhoopCycle[];
  recoveries?: readonly WhoopRecovery[];
  sleeps?: readonly WhoopSleep[];
  workouts?: readonly WhoopWorkout[];
}): StoredActivity[] {
  const recoveryByCycle = new Map<number, WhoopRecovery>();
  for (const recovery of input.recoveries ?? []) {
    if (recovery.cycle_id != null) recoveryByCycle.set(recovery.cycle_id, recovery);
  }
  const activities: StoredActivity[] = [];
  for (const cycle of input.cycles ?? []) {
    const mapped = mapCycle(cycle, cycle.id != null ? recoveryByCycle.get(cycle.id) : undefined);
    if (mapped) activities.push(mapped);
  }
  for (const sleep of input.sleeps ?? []) {
    const mapped = mapSleep(sleep);
    if (mapped) activities.push(mapped);
  }
  for (const workout of input.workouts ?? []) {
    const mapped = mapWorkout(workout);
    if (mapped) activities.push(mapped);
  }
  return activities;
}

function mapCycle(cycle: WhoopCycle, recovery: WhoopRecovery | undefined): StoredActivity | null {
  if (cycle.id == null || !cycle.start) return null;
  const date = toLondonDate(cycle.start);
  if (!date) return null;
  const row: StoredActivity = {
    id: `whoop-cycle-${cycle.id}`,
    dedupeKey: `whoop-api:cycle:${cycle.id}`,
    source: 'whoop',
    kind: 'cycle',
    date,
    name: 'Physiological cycle',
    sport: 'recovery',
  };
  if (cycle.score?.strain != null) row.strain = cycle.score.strain;
  if (cycle.score?.average_heart_rate != null) row.averageHr = Math.round(cycle.score.average_heart_rate);
  if (cycle.score?.max_heart_rate != null) row.maxHr = Math.round(cycle.score.max_heart_rate);
  applyRecovery(row, recovery);
  const seconds = between(cycle.start, cycle.end);
  if (seconds != null) row.durationSeconds = seconds;
  return row;
}

function mapSleep(sleep: WhoopSleep): StoredActivity | null {
  if (!sleep.id || !sleep.start) return null;
  const date = toLondonDate(sleep.start);
  if (!date) return null;
  const stages = sleep.score?.stage_summary;
  const asleep = (stages?.total_light_sleep_time_milli ?? 0) + (stages?.total_slow_wave_sleep_time_milli ?? 0) + (stages?.total_rem_sleep_time_milli ?? 0);
  const row: StoredActivity = {
    id: `whoop-sleep-${sleep.id}`,
    dedupeKey: `whoop-api:sleep:${sleep.id}`,
    source: 'whoop',
    kind: 'sleep',
    date,
    name: 'Sleep',
    sport: 'sleep',
  };
  if (asleep > 0) row.sleepMinutes = Math.round(asleep / 60000);
  if (sleep.score?.sleep_performance_percentage != null) row.sleepPerformancePct = sleep.score.sleep_performance_percentage;
  return row;
}

function mapWorkout(workout: WhoopWorkout): StoredActivity | null {
  if (!workout.id || !workout.start) return null;
  const date = toLondonDate(workout.start);
  if (!date) return null;
  const sport = workout.sport_name || 'Workout';
  const running = /run/i.test(sport);
  const row: StoredActivity = {
    id: `whoop-workout-${workout.id}`,
    dedupeKey: `whoop-api:workout:${workout.id}`,
    source: 'whoop',
    kind: running ? 'run' : 'workout',
    date,
    startedAt: new Date(workout.start).toISOString(),
    name: sport,
    sport,
  };
  const distance = workout.score?.distance_meter;
  if (distance != null && Number.isFinite(distance)) row.distanceMetres = Math.round(distance);
  const seconds = between(workout.start, workout.end);
  if (seconds != null) row.durationSeconds = seconds;
  if (workout.score?.strain != null) row.strain = workout.score.strain;
  if (workout.score?.average_heart_rate != null) row.averageHr = Math.round(workout.score.average_heart_rate);
  if (workout.score?.max_heart_rate != null) row.maxHr = Math.round(workout.score.max_heart_rate);
  if (workout.score?.altitude_gain_meter != null) row.elevationGainMetres = Math.round(workout.score.altitude_gain_meter);
  if (row.distanceMetres != null && row.durationSeconds != null && row.distanceMetres > 0) {
    row.avgPaceSecPerKm = Math.round(row.durationSeconds / (row.distanceMetres / 1000));
  }
  return row;
}

function applyRecovery(row: StoredActivity, recovery: WhoopRecovery | undefined): void {
  const score = recovery?.score;
  if (!score) return;
  if (score.recovery_score != null) row.recoveryPct = score.recovery_score;
  if (score.resting_heart_rate != null) row.restingHr = Math.round(score.resting_heart_rate);
  if (score.hrv_rmssd_milli != null) row.hrvMs = Math.round(score.hrv_rmssd_milli);
}

function garminSplits(laps: readonly GarminSplit[]): ActivitySplit[] {
  return laps.flatMap((lap, index) => {
    const distance = finite(lap.distance);
    const seconds = finite(lap.movingDuration) ?? finite(lap.duration);
    if (distance == null && seconds == null) return [];
    const split: ActivitySplit = {
      index: lap.lapIndex ?? index + 1,
      distanceMetres: Math.round(distance ?? 0),
      elapsedSeconds: Math.round(seconds ?? 0),
    };
    if (finite(lap.averageHR) != null) split.averageHr = Math.round(lap.averageHR ?? 0);
    if ((distance ?? 0) > 0 && (seconds ?? 0) > 0) split.paceSecPerKm = Math.round((seconds ?? 0) / ((distance ?? 1) / 1000));
    else if (finite(lap.averageSpeed) != null && (lap.averageSpeed ?? 0) > 0) split.paceSecPerKm = Math.round(1000 / (lap.averageSpeed ?? 1));
    return [split];
  });
}

function between(start: string | undefined, end: string | undefined): number | undefined {
  if (!start || !end) return undefined;
  const seconds = (Date.parse(end) - Date.parse(start)) / 1000;
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : undefined;
}

function finite(value: number | undefined): number | undefined {
  return value != null && Number.isFinite(value) ? value : undefined;
}

/** London date used when a test needs a stable conversion of a UTC instant. */
export function londonDate(iso: string): string | null {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return todayIso(parsed);
}
