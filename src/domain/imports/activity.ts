import type { LocalDate, PlannedSession, RunLog, SessionStatus } from '../types';

/** Where a row came from. Live ids are reserved for a later sync. */
export type ActivitySourceId = 'garmin-file' | 'whoop-file' | 'garmin-live' | 'whoop-live' | 'strava-live';

export type ActivityOrigin = 'garmin' | 'whoop' | 'strava';

export type ActivityKind = 'run' | 'cycle' | 'sleep' | 'workout' | 'other';

export type ActivitySplit = {
  index: number;
  distanceMetres: number;
  elapsedSeconds: number;
  averageHr?: number;
  paceSecPerKm?: number;
};

/** One imported Garmin or WHOOP row. Stored on the device with the plan. */
export type StoredActivity = {
  id: string;
  /** Stable across re-imports of the same export. */
  dedupeKey: string;
  /** Other keys for the same run, such as a Strava id and a Garmin file of that run. */
  aliasKeys?: string[];
  source: ActivityOrigin;
  kind: ActivityKind;
  date: LocalDate;
  name: string;
  sport: string;
  distanceMetres?: number;
  durationSeconds?: number;
  averageHr?: number;
  maxHr?: number;
  avgPaceSecPerKm?: number;
  cadenceSpm?: number;
  elevationGainMetres?: number;
  trainingEffect?: number;
  trainingLoad?: number;
  recoveryPct?: number;
  hrvMs?: number;
  restingHr?: number;
  strain?: number;
  sleepMinutes?: number;
  sleepPerformancePct?: number;
  splits?: ActivitySplit[];
};

export type ImportFile = {
  name: string;
  text?: string;
  bytes?: ArrayBuffer;
};

export type ImportResult = {
  activities: StoredActivity[];
  warnings: string[];
};

/**
 * File import today. `pull` is the slot a live Garmin, WHOOP or Strava sync would use.
 * Nothing in the app calls `pull`.
 */
export interface ActivitySourceAdapter {
  readonly id: ActivitySourceId;
  readonly label: string;
  readFiles?(files: readonly ImportFile[]): Promise<ImportResult>;
  pull?(since: LocalDate): Promise<ImportResult>;
}

export type ActivityApplication = {
  id: string;
  activityId: string;
  sessionId: string;
  at: string;
  previousStatus: SessionStatus;
  previousLog: RunLog | null;
  logId: string;
  undone: boolean;
};

export type MatchSuggestion = {
  activity: StoredActivity;
  session: PlannedSession;
  /** Planned distance is not part of the change. */
  plannedMetres: number | null;
};
