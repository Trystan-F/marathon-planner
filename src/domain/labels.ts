import type { Phase, Priority, RunType, SessionStatus, SkipReason, Symptom } from './types';

export const RUN_LABEL: Record<RunType, string> = {
  easy: 'Easy',
  recovery: 'Recovery',
  steady: 'Steady',
  threshold: 'Threshold',
  'marathon-pace': 'Marathon pace',
  intervals: 'Intervals',
  long: 'Long run',
  race: 'Marathon',
};

export const PHASE_LABEL: Record<Phase, string> = {
  build: 'Build',
  cutback: 'Cutback',
  peak: 'Peak',
  taper: 'Taper',
  race: 'Race week',
};

export function sessionStatusLabel(status: SessionStatus, skipReason?: SkipReason): string {
  if (status === 'skipped' && skipReason === 'frequency') return 'Not this week';
  return STATUS_LABEL[status];
}

export const STATUS_LABEL: Record<SessionStatus, string> = {
  planned: 'Planned',
  completed: 'Done',
  partial: 'Partial',
  skipped: 'Skipped',
  rescheduled: 'Moved',
  cancelled: 'Not prescribed',
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  core: 'Core',
  optional: 'Optional',
};

export const SYMPTOM_LABEL: Record<Symptom, string> = {
  'chest-pain': 'Chest pain',
  fainting: 'Fainting',
  'near-fainting': 'Near-fainting',
  'severe-breathlessness': 'Severe unusual breathlessness',
  palpitations: 'Sustained palpitations',
  'exertional-dizziness': 'Dizziness during or after effort',
};

export const EMERGENCY_SYMPTOMS: ReadonlySet<Symptom> = new Set([
  'chest-pain',
  'fainting',
  'near-fainting',
  'severe-breathlessness',
]);

export function safetyCopy(symptoms: readonly Symptom[]): { level: 'emergency' | 'urgent'; message: string } {
  const emergency = symptoms.some((symptom) => EMERGENCY_SYMPTOMS.has(symptom));
  if (emergency) {
    return {
      level: 'emergency',
      message:
        'Stop. If you have chest pain, fainting, near-fainting, or severe breathlessness now, call 999. This app cannot assess medical safety and will not prescribe further training while these symptoms are recorded.',
    };
  }
  return {
    level: 'urgent',
    message:
      'Pause hard sessions and long runs, and get medical advice before you train again. If you feel unsafe right now, call 999. This app cannot tell you that you are clear to exercise.',
  };
}

export const INJURY_STOP_MESSAGE =
  'Pain that is worsening, changing your gait, present at rest, or linked with swelling or focal bone tenderness is a reason to stop the aggravating activity and get it assessed. The planner will not suggest pushing through.';

export const HR_CAVEAT =
  'Heart rate you type in is context for that run, alongside route, weather and effort. Optical readings are not a rhythm check, a safety clearance, or a fitness ceiling.';

export const NOT_A_DEVICE =
  'This is a training planner. It does not diagnose, clear you to train, or promise a finishing time.';
