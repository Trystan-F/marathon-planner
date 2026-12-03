import FitParser from 'fit-file-parser';
import { todayIso } from '../dates';
import type { ActivitySplit, StoredActivity } from './activity';

type FitLap = {
  total_elapsed_time?: number;
  total_timer_time?: number;
  total_distance?: number;
  avg_heart_rate?: number;
  avg_speed?: number;
};

type FitSession = {
  start_time?: string | Date;
  timestamp?: string | Date;
  sport?: string;
  total_elapsed_time?: number;
  total_timer_time?: number;
  total_distance?: number;
  avg_heart_rate?: number;
  max_heart_rate?: number;
  avg_cadence?: number;
  total_ascent?: number;
  total_training_effect?: number;
  training_load_peak?: number;
  avg_speed?: number;
  laps?: FitLap[];
};

type FitFile = {
  sessions?: FitSession[];
  laps?: FitLap[];
};

const parser = new FitParser({
  force: true,
  lengthUnit: 'm',
  speedUnit: 'm/s',
  mode: 'list',
});

export async function parseGarminFit(bytes: ArrayBuffer, name: string, idFor: (key: string) => string = (key) => key): Promise<StoredActivity[]> {
  const data = (await parser.parseAsync(bytes)) as FitFile;
  const sessions = data.sessions ?? [];
  const looseLaps = data.laps ?? [];
  return sessions.flatMap((session, index) => {
    const started = session.start_time ?? session.timestamp;
    if (!started) return [];
    const instant = started instanceof Date ? started : new Date(started);
    if (Number.isNaN(instant.getTime())) return [];
    const date = todayIso(instant);
    const sport = session.sport || 'activity';
    const distance = finite(session.total_distance);
    const duration = finite(session.total_timer_time) ?? finite(session.total_elapsed_time);
    const dedupeKey = `garmin-fit:${instant.toISOString()}:${sport}:${distance == null ? 0 : Math.round(distance)}`;
    const laps = (session.laps && session.laps.length > 0 ? session.laps : index === 0 ? looseLaps : []) ?? [];
    const activity: StoredActivity = {
      id: idFor(dedupeKey),
      dedupeKey,
      source: 'garmin',
      kind: /run/i.test(sport) ? 'run' : 'other',
      date,
      name: name.replace(/\.fit$/i, '') || sport,
      sport,
    };
    if (distance != null) activity.distanceMetres = Math.round(distance);
    if (duration != null) activity.durationSeconds = Math.round(duration);
    if (session.avg_heart_rate != null) activity.averageHr = Math.round(session.avg_heart_rate);
    if (session.max_heart_rate != null) activity.maxHr = Math.round(session.max_heart_rate);
    if (session.avg_cadence != null) activity.cadenceSpm = Math.round(session.avg_cadence);
    if (session.total_ascent != null) activity.elevationGainMetres = Math.round(session.total_ascent);
    if (session.total_training_effect != null) activity.trainingEffect = session.total_training_effect;
    if (session.training_load_peak != null) activity.trainingLoad = session.training_load_peak;
    const pace = paceFrom(distance, duration, session.avg_speed);
    if (pace != null) activity.avgPaceSecPerKm = pace;
    const splits = lapsToSplits(laps);
    if (splits.length > 0) activity.splits = splits;
    return [activity];
  });
}

function lapsToSplits(laps: readonly FitLap[]): ActivitySplit[] {
  return laps.flatMap((lap, index) => {
    const distance = finite(lap.total_distance);
    const seconds = finite(lap.total_timer_time) ?? finite(lap.total_elapsed_time);
    if (distance == null && seconds == null) return [];
    const split: ActivitySplit = {
      index: index + 1,
      distanceMetres: Math.round(distance ?? 0),
      elapsedSeconds: Math.round(seconds ?? 0),
    };
    if (lap.avg_heart_rate != null) split.averageHr = Math.round(lap.avg_heart_rate);
    const pace = paceFrom(distance, seconds, lap.avg_speed);
    if (pace != null) split.paceSecPerKm = pace;
    return [split];
  });
}

function paceFrom(distance: number | undefined, seconds: number | undefined, speed: number | undefined): number | undefined {
  if (distance != null && seconds != null && distance > 0) return Math.round(seconds / (distance / 1000));
  if (speed != null && speed > 0) return Math.round(1000 / speed);
  return undefined;
}

function finite(value: number | undefined): number | undefined {
  return value != null && Number.isFinite(value) ? value : undefined;
}
