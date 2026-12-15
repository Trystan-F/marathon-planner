import { estimateStepMetres, estimateWorkout } from './workout';
import type { PacePresets, PaceRange, PlannedSession, StepKind, WorkoutBlock, WorkoutStep } from './types';

const MAX_STEP_METRES = 45_000;
const MAX_STEP_SECONDS = 3 * 60 * 60;
const MAX_REPS = 20;
const MAX_BLOCKS = 12;
const MAX_SESSION_METRES = 50_000;

export type EditorStep = {
  id: string;
  kind: StepKind;
  mode: 'distance' | 'time';
  /** Kilometres or seconds, as typed. */
  amount: string;
  recoveryMethod?: WorkoutStep['recoveryMethod'];
  pace?: PaceRange;
  rpe?: [number, number];
  notes?: string;
};

export type EditorBlock =
  | { kind: 'step'; step: EditorStep }
  | { kind: 'repeat'; id: string; count: string; omitFinalRecovery: boolean; steps: EditorStep[] };

export type StepEditResult =
  | { ok: true; steps: WorkoutBlock[]; metres: number; estimated: boolean }
  | { ok: false; reason: string };

export function stepsToEditor(steps: readonly WorkoutBlock[]): EditorBlock[] {
  return steps.map((block) => {
    if (block.kind === 'repeat') {
      return {
        kind: 'repeat' as const,
        id: block.id,
        count: String(block.count),
        omitFinalRecovery: block.omitFinalRecovery,
        steps: block.steps.map(toEditorStep),
      };
    }
    return { kind: 'step' as const, step: toEditorStep(block) };
  });
}

export function editorToSessionSteps(blocks: readonly EditorBlock[]): StepEditResult {
  if (blocks.length === 0) return { ok: false, reason: 'Add at least one step.' };
  if (blocks.length > MAX_BLOCKS) return { ok: false, reason: 'That is more blocks than this session can hold. Remove one first.' };
  const steps: WorkoutBlock[] = [];
  for (const block of blocks) {
    if (block.kind === 'repeat') {
      const count = parseCount(block.count);
      if (count == null) return { ok: false, reason: 'Reps need to be a whole number from 1 to 20.' };
      if (block.steps.length === 0) return { ok: false, reason: 'A repeat needs at least one step.' };
      const children: WorkoutStep[] = [];
      for (const step of block.steps) {
        const built = editorStepToWorkout(step);
        if (!built.ok) return built;
        children.push(built.step);
      }
      steps.push({
        kind: 'repeat',
        id: block.id,
        count,
        omitFinalRecovery: block.omitFinalRecovery,
        steps: children,
      });
      continue;
    }
    const built = editorStepToWorkout(block.step);
    if (!built.ok) return built;
    steps.push(built.step);
  }
  return summarise(steps);
}

export function applyEditedSteps(session: PlannedSession, steps: readonly WorkoutBlock[]): { ok: true; session: PlannedSession } | { ok: false; reason: string } {
  const checked = summarise(steps);
  if (!checked.ok) return checked;
  const next: PlannedSession = JSON.parse(JSON.stringify(session)) as PlannedSession;
  next.steps = JSON.parse(JSON.stringify(checked.steps)) as WorkoutBlock[];
  next.plannedMetres = checked.metres;
  delete next.plannedMetresMax;
  next.distanceIsEstimate = checked.estimated;
  next.planVersion += 1;
  if (next.garminSend?.sent) next.garminSend = { sent: true, needsResend: true };
  return { ok: true, session: next };
}

export function withDurationMode(step: WorkoutStep, mode: 'distance' | 'time'): WorkoutStep {
  if (step.duration.kind === mode) return step;
  if (step.duration.kind === 'lap-button') {
    return mode === 'distance'
      ? { ...step, duration: { kind: 'distance', metres: 1000 } }
      : { ...step, duration: { kind: 'time', seconds: 60 } };
  }
  if (mode === 'distance' && step.duration.kind === 'time') {
    const estimate = step.recoveryMethod === 'rest' ? 200 : estimateStepMetres(step).metres;
    const metres = Math.min(MAX_STEP_METRES, Math.max(100, Math.round(estimate / 100) * 100 || 1000));
    return { ...step, duration: { kind: 'distance', metres } };
  }
  if (mode === 'time' && step.duration.kind === 'distance') {
    const pace = step.pace ? (step.pace.fastSecPerKm + step.pace.slowSecPerKm) / 2 : step.kind === 'recovery' ? 360 : 330;
    const seconds = Math.min(MAX_STEP_SECONDS, Math.max(10, Math.round((step.duration.metres / 1000) * pace)));
    return { ...step, duration: { kind: 'time', seconds } };
  }
  return step;
}

export function blankStep(id: string, kind: StepKind, presets: PacePresets, paceName?: keyof PacePresets): WorkoutStep {
  const preset = presets[paceName ?? (kind === 'recovery' ? 'recovery' : kind === 'work' ? 'steady' : 'easy')];
  if (kind === 'recovery') {
    return {
      id,
      kind,
      duration: { kind: 'time', seconds: 120 },
      recoveryMethod: 'jog',
      rpe: preset.rpe,
      notes: 'Easy jog.',
    };
  }
  if (kind === 'strides') {
    return {
      id,
      kind,
      duration: { kind: 'time', seconds: 20 },
      pace: presets.intervals.pace,
      rpe: [5, 6],
      notes: 'Relaxed strides, not a sprint.',
    };
  }
  return {
    id,
    kind,
    duration: { kind: 'distance', metres: 1000 },
    pace: preset.pace,
    rpe: preset.rpe,
    notes: kind === 'work' ? 'Controlled.' : 'Easy.',
  };
}

export function blankRepeat(id: string, presets: PacePresets): EditorBlock {
  return {
    kind: 'repeat',
    id,
    count: '3',
    omitFinalRecovery: true,
    steps: [
      toEditorStep(blankStep(`${id}-work`, 'work', presets, 'threshold')),
      toEditorStep(blankStep(`${id}-rec`, 'recovery', presets)),
    ],
  };
}

function toEditorStep(step: WorkoutStep): EditorStep {
  if (step.duration.kind === 'time') {
    return baseEditor(step, 'time', String(step.duration.seconds));
  }
  if (step.duration.kind === 'distance') {
    const km = step.duration.metres / 1000;
    const amount = String(Math.round(km * 1000) / 1000);
    return baseEditor(step, 'distance', amount);
  }
  return baseEditor(step, 'distance', '1');
}

function baseEditor(step: WorkoutStep, mode: 'distance' | 'time', amount: string): EditorStep {
  return {
    id: step.id,
    kind: step.kind,
    mode,
    amount,
    ...(step.recoveryMethod ? { recoveryMethod: step.recoveryMethod } : {}),
    ...(step.pace ? { pace: { ...step.pace } } : {}),
    ...(step.rpe ? { rpe: [...step.rpe] as [number, number] } : {}),
    ...(step.notes ? { notes: step.notes } : {}),
  };
}

function editorStepToWorkout(step: EditorStep): { ok: true; step: WorkoutStep } | { ok: false; reason: string } {
  if (step.mode === 'distance') {
    const metres = parseDistance(step.amount);
    if (metres == null) return { ok: false, reason: 'Each distance needs to be above 0 km and at most 45 km.' };
    return { ok: true, step: finishStep(step, { kind: 'distance', metres }) };
  }
  const seconds = parseSeconds(step.amount);
  if (seconds == null) return { ok: false, reason: 'Each time needs to be a whole number of seconds, from 1 to 3 hours.' };
  return { ok: true, step: finishStep(step, { kind: 'time', seconds }) };
}

function finishStep(step: EditorStep, duration: WorkoutStep['duration']): WorkoutStep {
  return {
    id: step.id,
    kind: step.kind,
    duration,
    ...(step.recoveryMethod ? { recoveryMethod: step.recoveryMethod } : {}),
    ...(step.pace ? { pace: step.pace } : {}),
    ...(step.rpe ? { rpe: step.rpe } : {}),
    ...(step.notes ? { notes: step.notes } : {}),
  };
}

function parseDistance(amount: string): number | null {
  const value = Number(amount.trim());
  if (!Number.isFinite(value) || value <= 0) return null;
  const metres = Math.round(value * 1000);
  if (metres <= 0 || metres > MAX_STEP_METRES) return null;
  return metres;
}

function parseSeconds(amount: string): number | null {
  const value = Number(amount.trim());
  if (!Number.isFinite(value) || value <= 0 || value > MAX_STEP_SECONDS) return null;
  return Math.round(value);
}

function parseCount(amount: string): number | null {
  const value = Number(amount.trim());
  if (!Number.isInteger(value) || value < 1 || value > MAX_REPS) return null;
  return value;
}

function summarise(steps: readonly WorkoutBlock[]): StepEditResult {
  if (steps.length === 0) return { ok: false, reason: 'Add at least one step.' };
  const totals = estimateWorkout(steps);
  if (!Number.isFinite(totals.totalMetres) || totals.totalMetres <= 0) {
    return { ok: false, reason: 'This session has no running distance. Give a step some distance or time.' };
  }
  if (totals.totalMetres > MAX_SESSION_METRES) {
    return { ok: false, reason: 'That session is longer than 50 km. Shorten a step or take off a rep.' };
  }
  return { ok: true, steps: [...steps], metres: Math.round(totals.totalMetres), estimated: totals.estimated };
}
