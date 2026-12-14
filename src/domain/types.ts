import type { ActivityApplication, StoredActivity } from './imports/activity';

/** Local calendar date in Europe/London, stored as YYYY-MM-DD. Never a UTC instant. */
export type LocalDate = string;

export type RunType =
  | 'easy'
  | 'recovery'
  | 'steady'
  | 'threshold'
  | 'marathon-pace'
  | 'intervals'
  | 'long'
  | 'race';

export type SessionStatus =
  | 'planned'
  | 'completed'
  | 'partial'
  | 'skipped'
  | 'rescheduled'
  | 'cancelled';

export type Priority = 'core' | 'optional';

export type ExerciseGuidance = 'unknown' | 'pending' | 'cleared' | 'restricted' | 'not-cleared';

export type Phase = 'build' | 'cutback' | 'peak' | 'taper' | 'race';

export type PaceRange = { fastSecPerKm: number; slowSecPerKm: number };

export type Duration =
  | { kind: 'distance'; metres: number }
  | { kind: 'time'; seconds: number }
  | { kind: 'lap-button' };

export type StepKind = 'warm-up' | 'easy' | 'work' | 'recovery' | 'cool-down' | 'strides' | 'race';

export type WorkoutStep = {
  id: string;
  kind: StepKind;
  duration: Duration;
  pace?: PaceRange;
  rpe?: [number, number];
  recoveryMethod?: 'walk' | 'jog' | 'rest';
  notes?: string;
};

export type RepeatGroup = {
  kind: 'repeat';
  id: string;
  count: number;
  steps: WorkoutStep[];
  /** When true, recovery steps are between reps only and are omitted after the last rep. */
  omitFinalRecovery: boolean;
};

export type WorkoutBlock = WorkoutStep | RepeatGroup;

export type SkipReason = 'frequency' | 'user' | 'blocked' | 'safety';

export type PlannedSession = {
  id: string;
  date: LocalDate;
  originalDate: LocalDate;
  weekId: string;
  type: RunType;
  priority: Priority;
  status: SessionStatus;
  plannedMetres?: number;
  plannedMetresMax?: number;
  distanceIsEstimate: boolean;
  steps: WorkoutBlock[];
  purpose: string;
  notes?: string;
  planVersion: number;
  skipReason?: SkipReason;
  /** True when the athlete added this run. Only those runs can be deleted. */
  userAdded?: boolean;
  /** Set after a successful send. A later distance edit asks for another send and does not push. */
  garminSend?: { sent: boolean; needsResend: boolean };
};

export type Symptom =
  | 'chest-pain'
  | 'fainting'
  | 'near-fainting'
  | 'severe-breathlessness'
  | 'palpitations'
  | 'exertional-dizziness';

export type PainReport = {
  severity?: number;
  location: string;
  notes: string;
  worsening?: boolean;
  alteredGait?: boolean;
  atRest?: boolean;
  swelling?: boolean;
  boneTenderness?: boolean;
};

export type Feel = 'strong' | 'normal' | 'tired' | 'struggling';

export type RunLog = {
  id: string;
  sessionId?: string;
  date: LocalDate;
  actualMetres: number;
  elapsedSeconds: number;
  movingSeconds?: number;
  averageHR?: number;
  maxHR?: number;
  rpe?: number;
  feel?: Feel;
  pain?: PainReport;
  symptoms?: Symptom[];
  notes?: string;
  reps?: { metres: number; seconds: number; recoverySeconds?: number; notes?: string }[];
  fuel?: {
    carbGrams?: number;
    fluidMl?: number;
    tolerance?: string;
    /** When the gels were taken, in the athlete's words. */
    timing?: string;
    gi?: 'fine' | 'uneasy' | 'stopped';
  };
  shoeId?: string;
  terrainNotes?: string;
  /** True when the log was created by ticking the session done, using planned distance and time. */
  autoCompleted?: boolean;
};

export type PacePresetName = 'recovery' | 'easy' | 'steady' | 'marathon' | 'threshold' | 'intervals';

export type PacePreset = {
  pace: PaceRange;
  rpe: [number, number];
  cue: string;
};

export type PacePresets = Record<PacePresetName, PacePreset>;

export type AthleteProfile = {
  displayName: string;
  /** Entered on device. Never seeded. */
  ageYears: number | null;
  heightCm: number | null;
  weightKg: number | null;
  guidance: ExerciseGuidance;
  guidanceDate: LocalDate | null;
  guidanceNotes: string;
  restrictions: string;
  injuryNotes: string;
  minimumRunsPerWeek: 2;
  preferredRunsPerWeek: 2 | 3;
  allowFourthRun: boolean;
  /** Self-reported recent long run, not a logged workout. Null if the athlete clears it. */
  recentToleratedLongRunMetres: number | null;
  pacePresets: PacePresets;
  gelCarbGrams: number | null;
  preferredProducts: string;
  waterCarry: string;
  breakfastNotes: string;
  speedSessionNotes: string;
  /** Garmin runs without a shoe pick this up. Null until one is chosen. */
  defaultShoeId: string | null;
};

export type Race = {
  name: string;
  date: LocalDate;
  distanceMetres: number;
  primaryGoalSeconds: number;
  secondaryGoalSeconds: number;
  fallbackGoalSeconds: number;
  fallbackLabel: string;
};

export type WeekPlan = {
  id: string;
  weekStart: LocalDate;
  phase: Phase;
  mode: 2 | 3;
  notes?: string;
};

export type CommitmentKind = 'tennis' | 'padel' | 'gym' | 'travel' | 'other';

export type Commitment = {
  id: string;
  label: string;
  kind: CommitmentKind;
  /** 0 Monday … 6 Sunday. Recurring when set. */
  weekday?: number;
  date?: LocalDate;
  intensity: 'easy' | 'moderate' | 'hard' | 'unknown';
  lowerBody: boolean;
  blocksRunning: boolean;
  notes?: string;
};

export type AvailabilityOverride = {
  id: string;
  start: LocalDate;
  end: LocalDate;
  kind: 'holiday' | 'travel' | 'ski' | 'unavailable';
  notes: string;
};

export type CrossKind = 'tennis' | 'padel' | 'gym' | 'hike' | 'ski' | 'other';

export type CrossTrainingLog = {
  id: string;
  date: LocalDate;
  kind: CrossKind;
  durationMinutes: number;
  intensity: 'easy' | 'moderate' | 'hard';
  lowerBody: boolean;
  /** Not running mileage. Hiking and skiing kilometres stay here. */
  distanceMetres?: number;
  notes?: string;
};

export type RecoveryCheckIn = {
  id: string;
  date: LocalDate;
  sleep: 'poor' | 'ok' | 'good' | null;
  soreness: number | null;
  feel: 'fresh' | 'ok' | 'tired' | 'unwell';
  symptoms: Symptom[];
  symptomStatus: 'none' | 'current' | 'resolved';
  notes: string;
};

export type RaceResult = {
  id: string;
  name: string;
  date: LocalDate;
  distanceMetres: number;
  /** Official chip time. Null when there is no confirmed chip result. */
  chipSeconds: number | null;
  /** GPS time or GPS split. Kept separate from the chip time. */
  gpsSeconds: number | null;
  notes: string;
};

export type PlanChange = {
  id: string;
  at: string;
  summary: string;
  reason: string;
  proposalId?: string;
  sessionSnapshots: PlannedSession[];
  raceSnapshot?: Race;
  /** Sessions created by this change. Undo removes them when they are still unlogged. */
  addedSessionIds?: string[];
  undone: boolean;
};

export type SessionChange = {
  sessionId: string;
  before: PlannedSession;
  after: PlannedSession;
};

export type ProposalRule =
  | 'safety'
  | 'guidance'
  | 'injury'
  | 'availability'
  | 'long-run'
  | 'intensity'
  | 'recovery'
  | 'taper'
  | 'goal';

export type GoalReview = {
  status: 'uncertain' | 'conservative';
  message: string;
  suggestedGoalSeconds?: number;
};

export type Proposal = {
  id: string;
  rule: ProposalRule;
  title: string;
  reason: string;
  needsMedicalConfirmation: boolean;
  safety?: { level: 'emergency' | 'urgent'; message: string };
  changes: SessionChange[];
  unchanged: { id: string; date: LocalDate; label: string }[];
  projectedMetres: number;
  goalReview?: GoalReview;
};

export type Shoe = {
  id: string;
  name: string;
  limitMetres: number;
  retired: boolean;
};

export type AppData = {
  schemaVersion: 1;
  onboarded: boolean;
  profile: AthleteProfile;
  race: Race;
  weeks: WeekPlan[];
  sessions: PlannedSession[];
  logs: RunLog[];
  commitments: Commitment[];
  overrides: AvailabilityOverride[];
  crossTraining: CrossTrainingLog[];
  /** Kept so older saves still load. The daily check-in screen no longer writes these. */
  checkIns: RecoveryCheckIn[];
  raceResults: RaceResult[];
  changes: PlanChange[];
  dismissedProposalIds: string[];
  activities: StoredActivity[];
  activityApplications: ActivityApplication[];
  /** `${activityId}:${sessionId}` pairs the athlete dismissed. */
  dismissedActivityMatches: string[];
  /** Pairs of shoes. Missing on older saves, which load as an empty list. */
  shoes: Shoe[];
  /** Worker address and the shared access token. Empty until the athlete fills them in. */
  sync: SyncSettings;
};

export type SyncSettings = {
  workerUrl: string;
  accessToken: string;
  lastSyncedAt: string | null;
};

export const SCHEMA_VERSION = 1 as const;

export const RUN_TYPES: readonly RunType[] = [
  'easy',
  'recovery',
  'steady',
  'threshold',
  'marathon-pace',
  'intervals',
  'long',
  'race',
];

export const SESSION_STATUSES: readonly SessionStatus[] = [
  'planned',
  'completed',
  'partial',
  'skipped',
  'rescheduled',
  'cancelled',
];

export const SYMPTOMS: readonly Symptom[] = [
  'chest-pain',
  'fainting',
  'near-fainting',
  'severe-breathlessness',
  'palpitations',
  'exertional-dizziness',
];

export const GUIDANCE_VALUES: readonly ExerciseGuidance[] = [
  'unknown',
  'pending',
  'cleared',
  'restricted',
  'not-cleared',
];
