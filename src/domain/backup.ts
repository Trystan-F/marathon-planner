import { isValidDate } from './dates';
import type { AppData, ExerciseGuidance } from './types';
import { GUIDANCE_VALUES, RUN_TYPES, SCHEMA_VERSION, SESSION_STATUSES } from './types';

export type Validation = { ok: true; data: AppData } | { ok: false; error: string };

const RUN_TYPE_SET = new Set<string>(RUN_TYPES);
const STATUS_SET = new Set<string>(SESSION_STATUSES);
const GUIDANCE_SET = new Set<string>(GUIDANCE_VALUES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(error: string): Validation {
  return { ok: false, error };
}

export function validateAppData(value: unknown): Validation {
  if (!isRecord(value)) return fail('Backup must be a JSON object.');
  if (value.schemaVersion !== SCHEMA_VERSION) {
    return fail(`Unsupported schema version. This app reads version ${SCHEMA_VERSION} only.`);
  }
  if (value.checkIns === undefined) value.checkIns = [];
  if (value.activities === undefined) value.activities = [];
  if (value.activityApplications === undefined) value.activityApplications = [];
  if (value.dismissedActivityMatches === undefined) value.dismissedActivityMatches = [];
  if (value.shoes === undefined) value.shoes = [];
  if (isRecord(value.profile) && value.profile.defaultShoeId === undefined) value.profile.defaultShoeId = null;
  if (value.sync === undefined) value.sync = { workerUrl: '', accessToken: '', lastSyncedAt: null };
  if (!isRecord(value.sync) || typeof value.sync.workerUrl !== 'string' || typeof value.sync.accessToken !== 'string') {
    return fail('sync settings are incomplete.');
  }
  if (value.sync.lastSyncedAt != null && typeof value.sync.lastSyncedAt !== 'string') return fail('sync lastSyncedAt is invalid.');
  if (typeof value.onboarded !== 'boolean') return fail('onboarded must be true or false.');
  if (!isRecord(value.profile)) return fail('profile is missing.');
  if (!GUIDANCE_SET.has(String(value.profile.guidance))) return fail('profile.guidance is not a known value.');
  if (!bodyNumberOrNull(value.profile.ageYears)) return fail('profile.ageYears must be a number or null.');
  if (!bodyNumberOrNull(value.profile.heightCm)) return fail('profile.heightCm must be a number or null.');
  if (!bodyNumberOrNull(value.profile.weightKg)) return fail('profile.weightKg must be a number or null.');
  if (typeof value.profile.allowFourthRun !== 'boolean') return fail('profile.allowFourthRun must be true or false.');
  if (!isRecord(value.race)) return fail('race is missing.');
  if (!isValidDate(String(value.race.date))) return fail('race.date must be YYYY-MM-DD.');
  if (!finiteNumber(value.race.distanceMetres) || Number(value.race.distanceMetres) <= 0) {
    return fail('race.distanceMetres must be a positive number.');
  }
  const sessions = value.sessions;
  const logs = value.logs;
  const raceResults = value.raceResults;
  const collections: { key: string; value: unknown }[] = [
    { key: 'weeks', value: value.weeks },
    { key: 'sessions', value: sessions },
    { key: 'logs', value: logs },
    { key: 'commitments', value: value.commitments },
    { key: 'overrides', value: value.overrides },
    { key: 'crossTraining', value: value.crossTraining },
    { key: 'checkIns', value: value.checkIns },
    { key: 'raceResults', value: raceResults },
    { key: 'changes', value: value.changes },
    { key: 'dismissedProposalIds', value: value.dismissedProposalIds },
    { key: 'activities', value: value.activities },
    { key: 'activityApplications', value: value.activityApplications },
    { key: 'dismissedActivityMatches', value: value.dismissedActivityMatches },
  ];
  for (const collection of collections) {
    if (!Array.isArray(collection.value)) return fail(`${collection.key} must be an array.`);
  }
  if (!Array.isArray(sessions) || !Array.isArray(logs) || !Array.isArray(raceResults)) {
    return fail('sessions, logs and race results must be arrays.');
  }
  for (const session of sessions) {
    if (!isRecord(session)) return fail('A session is not an object.');
    if (typeof session.id !== 'string' || session.id.length === 0) return fail('A session is missing an id.');
    if (!isValidDate(String(session.date)) || !isValidDate(String(session.originalDate))) {
      return fail(`Session ${session.id} has a bad date.`);
    }
    if (!RUN_TYPE_SET.has(String(session.type))) return fail(`Session ${session.id} has a bad type.`);
    if (!STATUS_SET.has(String(session.status))) return fail(`Session ${session.id} has a bad status.`);
    if (session.priority !== 'core' && session.priority !== 'optional') return fail(`Session ${session.id} has a bad priority.`);
    if (typeof session.distanceIsEstimate !== 'boolean') return fail(`Session ${session.id} is missing distanceIsEstimate.`);
    if (!Array.isArray(session.steps)) return fail(`Session ${session.id} is missing steps.`);
    if (typeof session.purpose !== 'string') return fail(`Session ${session.id} is missing a purpose.`);
    if (typeof session.planVersion !== 'number' || !Number.isFinite(session.planVersion)) {
      return fail(`Session ${session.id} has a bad plan version.`);
    }
    if (session.plannedMetres !== undefined && !nonNegative(session.plannedMetres)) {
      return fail(`Session ${session.id} has a bad planned distance.`);
    }
    if (session.userAdded !== undefined && typeof session.userAdded !== 'boolean') {
      return fail(`Session ${session.id} has a bad userAdded flag.`);
    }
    if (session.garminSend !== undefined && !validGarminSend(session.garminSend)) {
      return fail(`Session ${session.id} has a bad Garmin send mark.`);
    }
  }
  if (Array.isArray(value.changes)) {
    for (const change of value.changes) {
      if (!isRecord(change)) return fail('A plan change is not an object.');
      if (change.addedSessionIds !== undefined && !stringList(change.addedSessionIds)) {
        return fail('A plan change has a bad added-session list.');
      }
    }
  }
  for (const log of logs) {
    if (!isRecord(log)) return fail('A log is not an object.');
    if (typeof log.id !== 'string') return fail('A log is missing an id.');
    if (!isValidDate(String(log.date))) return fail(`Log ${log.id} has a bad date.`);
    if (!nonNegative(log.actualMetres) || !nonNegative(log.elapsedSeconds)) {
      return fail(`Log ${log.id} has a bad distance or duration.`);
    }
    for (const key of ['movingSeconds', 'averageHR', 'maxHR', 'rpe'] as const) {
      if (log[key] !== undefined && !nonNegative(log[key])) return fail(`Log ${log.id} has a bad ${key}.`);
    }
  }
  if (!Array.isArray(value.activities) || !Array.isArray(value.activityApplications) || !Array.isArray(value.dismissedActivityMatches)) {
    return fail('Imported activities must be arrays.');
  }
  for (const activity of value.activities) {
    if (!isRecord(activity)) return fail('An imported activity is not an object.');
    if (typeof activity.id !== 'string' || typeof activity.dedupeKey !== 'string') return fail('An imported activity is missing an id.');
    if (!isValidDate(String(activity.date))) return fail(`Activity ${String(activity.id)} has a bad date.`);
    if (activity.source !== 'garmin' && activity.source !== 'whoop' && activity.source !== 'strava') return fail(`Activity ${String(activity.id)} has a bad source.`);
  }
  for (const application of value.activityApplications) {
    if (!isRecord(application)) return fail('An activity link is not an object.');
    if (typeof application.id !== 'string' || typeof application.activityId !== 'string' || typeof application.sessionId !== 'string') {
      return fail('An activity link is incomplete.');
    }
    if (typeof application.undone !== 'boolean') return fail(`Activity link ${application.id} is missing undone.`);
  }
  for (const result of raceResults) {
    if (!isRecord(result)) return fail('A race result is not an object.');
    if (typeof result.id !== 'string' || !isValidDate(String(result.date))) return fail('A race result is incomplete.');
    if (result.chipSeconds != null && !nonNegative(result.chipSeconds)) return fail(`Result ${result.id} has a bad chip time.`);
    if (result.gpsSeconds != null && !nonNegative(result.gpsSeconds)) return fail(`Result ${result.id} has a bad GPS time.`);
  }
  return { ok: true, data: value as AppData };
}

function bodyNumberOrNull(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0);
}

function finiteNumber(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value);
}

function nonNegative(value: unknown): boolean {
  return finiteNumber(value) && Number(value) >= 0;
}

function validGarminSend(value: unknown): boolean {
  return isRecord(value) && typeof value.sent === 'boolean' && typeof value.needsResend === 'boolean';
}

function stringList(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function serializeAppData(data: AppData): string {
  return JSON.stringify(data, null, 2);
}

export function parseBackup(raw: string): Validation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return fail('That file is not valid JSON.');
  }
  return validateAppData(parsed);
}

function cell(value: string | number | null | undefined): string {
  if (value == null) return '';
  let text = String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function workoutsCsv(data: AppData): string {
  const header = ['kind', 'date', 'name', 'status', 'planned_km', 'actual_km', 'elapsed_seconds', 'rpe', 'chip_seconds', 'gps_seconds', 'notes'];
  const rows: string[][] = [header];
  for (const session of data.sessions) {
    const log = data.logs.find((item) => item.sessionId === session.id);
    rows.push([
      'run',
      session.date,
      session.type,
      session.status,
      session.plannedMetres != null ? (session.plannedMetres / 1000).toFixed(3) : '',
      log ? (log.actualMetres / 1000).toFixed(3) : '',
      log ? String(log.elapsedSeconds) : '',
      log?.rpe != null ? String(log.rpe) : '',
      '',
      '',
      session.notes ?? '',
    ]);
  }
  for (const log of data.logs.filter((item) => !item.sessionId)) {
    rows.push([
      'run',
      log.date,
      'unplanned',
      'completed',
      '',
      (log.actualMetres / 1000).toFixed(3),
      String(log.elapsedSeconds),
      log.rpe != null ? String(log.rpe) : '',
      '',
      '',
      log.notes ?? '',
    ]);
  }
  for (const cross of data.crossTraining) {
    rows.push([
      'cross',
      cross.date,
      cross.kind,
      cross.intensity,
      '',
      cross.distanceMetres != null ? (cross.distanceMetres / 1000).toFixed(3) : '',
      String(cross.durationMinutes * 60),
      '',
      '',
      '',
      cross.notes ?? 'Cross-training. Not running mileage.',
    ]);
  }
  for (const result of data.raceResults) {
    rows.push([
      'result',
      result.date,
      result.name,
      '',
      (result.distanceMetres / 1000).toFixed(3),
      '',
      '',
      '',
      result.chipSeconds == null ? '' : String(result.chipSeconds),
      result.gpsSeconds == null ? '' : String(result.gpsSeconds),
      result.notes,
    ]);
  }
  return rows.map((row) => row.map((value) => cell(value)).join(',')).join('\n');
}

export function guidanceLabel(guidance: ExerciseGuidance): string {
  switch (guidance) {
    case 'unknown':
      return 'Unknown';
    case 'pending':
      return 'Pending';
    case 'cleared':
      return 'Cleared, no reported restrictions';
    case 'restricted':
      return 'Cleared with restrictions';
    case 'not-cleared':
      return 'Not cleared';
    default:
      return guidance;
  }
}

