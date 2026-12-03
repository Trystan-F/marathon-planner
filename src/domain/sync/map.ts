import { todayIso } from '../dates';
import type { ActivitySplit, StoredActivity } from '../imports/activity';
import { toLondonDate } from '../imports/time';

export type StravaActivity = {
  id: number;
  name?: string;
  type?: string;
  sport_type?: string;
  start_date?: string;
  distance?: number;
  moving_time?: number;
  elapsed_time?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number;
  total_elevation_gain?: number;
  suffer_score?: number;
};

export type StravaLap = {
  lap_index?: number;
  distance?: number;
  elapsed_time?: number;
  moving_time?: number;
  average_heartrate?: number;
};

export type StravaStreams = {
  heartrate?: number[];
  distance?: number[];
  time?: number[];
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

export function mapStravaActivity(activity: StravaActivity, laps: readonly StravaLap[] = [], streams?: StravaStreams): StoredActivity | null {
  if (!Number.isFinite(activity.id) || !activity.start_date) return null;
  const date = toLondonDate(activity.start_date);
  if (!date) return null;
  const sport = activity.sport_type || activity.type || 'Activity';
  const running = /run/i.test(sport);
  const distance = finite(activity.distance);
  const duration = finite(activity.moving_time) ?? finite(activity.elapsed_time);
  const hearts = heartStats(streams?.heartrate);
  const row: StoredActivity = {
    id: `strava-${activity.id}`,
    dedupeKey: `strava:${activity.id}`,
    source: 'strava',
    kind: running ? 'run' : 'other',
    date,
    name: activity.name?.trim() || sport,
    sport,
  };
  if (distance != null) row.distanceMetres = Math.round(distance);
  if (duration != null) row.durationSeconds = Math.round(duration);
  const average = finite(activity.average_heartrate) ?? hearts?.average;
  const max = finite(activity.max_heartrate) ?? hearts?.max;
  if (average != null) row.averageHr = Math.round(average);
  if (max != null) row.maxHr = Math.round(max);
  if (activity.average_cadence != null && Number.isFinite(activity.average_cadence)) {
    const cadence = activity.average_cadence;
    row.cadenceSpm = Math.round(running && cadence < 120 ? cadence * 2 : cadence);
  }
  if (activity.total_elevation_gain != null && Number.isFinite(activity.total_elevation_gain)) {
    row.elevationGainMetres = Math.round(activity.total_elevation_gain);
  }
  if (distance != null && duration != null && distance > 0) row.avgPaceSecPerKm = Math.round(duration / (distance / 1000));
  if (activity.suffer_score != null && Number.isFinite(activity.suffer_score)) row.trainingLoad = activity.suffer_score;
  const fromLaps = lapSplits(laps);
  const fromStreams = streams ? kilometreSplits(streams.distance ?? [], streams.time ?? [], streams.heartrate) : [];
  const splits = fromLaps.length > 0 ? fromLaps : fromStreams;
  if (splits.length > 0) row.splits = splits;
  return row;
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

export function kilometreSplits(distance: readonly number[], time: readonly number[], heart?: readonly number[]): ActivitySplit[] {
  if (distance.length === 0 || distance.length !== time.length) return [];
  const splits: ActivitySplit[] = [];
  let nextKm = 1000;
  let index = 1;
  let previousDistance = 0;
  let previousTime = 0;
  for (let i = 0; i < distance.length; i += 1) {
    const metres = distance[i] ?? 0;
    const seconds = time[i] ?? 0;
    while (metres >= nextKm) {
      const span = metres - previousDistance;
      const fraction = span <= 0 ? 1 : (nextKm - previousDistance) / span;
      const elapsed = previousTime + (seconds - previousTime) * fraction;
      const split: ActivitySplit = {
        index,
        distanceMetres: 1000,
        elapsedSeconds: Math.max(1, Math.round(elapsed - (splits[splits.length - 1]?.elapsedSeconds ?? 0))),
      };
      const hr = heart?.[i];
      if (hr != null && hr > 0) split.averageHr = Math.round(hr);
      if (split.elapsedSeconds > 0) split.paceSecPerKm = split.elapsedSeconds;
      splits.push(split);
      index += 1;
      nextKm += 1000;
    }
    previousDistance = metres;
    previousTime = seconds;
  }
  return splits;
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

function lapSplits(laps: readonly StravaLap[]): ActivitySplit[] {
  return laps.flatMap((lap, index) => {
    const distance = finite(lap.distance);
    const seconds = finite(lap.moving_time) ?? finite(lap.elapsed_time);
    if (distance == null && seconds == null) return [];
    const split: ActivitySplit = {
      index: lap.lap_index ?? index + 1,
      distanceMetres: Math.round(distance ?? 0),
      elapsedSeconds: Math.round(seconds ?? 0),
    };
    if (lap.average_heartrate != null && Number.isFinite(lap.average_heartrate)) split.averageHr = Math.round(lap.average_heartrate);
    if ((distance ?? 0) > 0 && (seconds ?? 0) > 0) split.paceSecPerKm = Math.round((seconds ?? 0) / ((distance ?? 1) / 1000));
    return [split];
  });
}

function heartStats(samples: readonly number[] | undefined): { average: number; max: number } | null {
  const values = (samples ?? []).filter((sample) => Number.isFinite(sample) && sample > 0);
  if (values.length === 0) return null;
  return {
    average: Math.round(values.reduce((sum, sample) => sum + sample, 0) / values.length),
    max: Math.round(Math.max(...values)),
  };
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
