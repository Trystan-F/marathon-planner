import type { LocalDate, PlannedSession, RunLog, SessionStatus } from '../types';

/** Where a row came from. Live ids are reserved for a later sync. */
export type ActivitySourceId = 'garmin-file' | 'whoop-file' | 'garmin-live' | 'whoop-live';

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
  /** Other keys for the same run, such as a WHOOP workout merged into a Garmin run. */
  aliasKeys?: string[];
  source: ActivityOrigin;
  kind: ActivityKind;
  date: LocalDate;
  /** UTC start, when the export includes one. Used to match a WHOOP workout to a Garmin run. */
  startedAt?: string;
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
  /** From a Garmin run, when the activity includes one. Not a daily wellness score. */
  vo2Max?: number;
  recoveryPct?: number;
  hrvMs?: number;
  restingHr?: number;
  strain?: number;
  sleepMinutes?: number;
  sleepPerformancePct?: number;
  splits?: ActivitySplit[];
  /** Set on Garmin runs when a default shoe exists. Editable per run. */
  shoeId?: string;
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
 * File import, plus a slot for the worker sync.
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
  /** Activity date minus session date, in calendar days. Zero means the same day. */
  dayGap: number;
};
