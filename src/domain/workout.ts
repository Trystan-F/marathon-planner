import { formatKm, formatPaceRangeLabel, formatUkDate, weekdayLong } from './format';
import { RUN_LABEL } from './labels';
import type { Duration, PaceRange, PlannedSession, WorkoutBlock, WorkoutStep } from './types';

/** Jog recovery estimate, 6:00/km. Walk 10:00/km. Strides 4:00/km. Easy default 5:30/km. */
const JOG_PACE = 360;
const WALK_PACE = 600;
const STRIDE_PACE = 240;
const EASY_PACE = 330;

export type WorkoutTotals = {
  totalMetres: number;
  estimated: boolean;
  workMetres: number;
  recoveryMetres: number;
  recoveryCount: number;
};

export function estimateStepMetres(step: WorkoutStep): { metres: number; estimated: boolean } {
  if (step.duration.kind === 'distance') {
    return { metres: finite(step.duration.metres), estimated: false };
  }
  if (step.duration.kind === 'lap-button') {
    return { metres: 0, estimated: true };
  }
  const seconds = finite(step.duration.seconds);
  if (step.recoveryMethod === 'rest') return { metres: 0, estimated: true };
  let pace = EASY_PACE;
  if (step.kind === 'strides') pace = STRIDE_PACE;
  else if (step.recoveryMethod === 'walk') pace = WALK_PACE;
  else if (step.recoveryMethod === 'jog') pace = JOG_PACE;
  else if (step.pace) pace = (step.pace.fastSecPerKm + step.pace.slowSecPerKm) / 2;
  if (!Number.isFinite(pace) || pace <= 0) return { metres: 0, estimated: true };
  return { metres: (seconds / pace) * 1000, estimated: true };
}

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

export function estimateWorkout(blocks: readonly WorkoutBlock[]): WorkoutTotals {
  let totalMetres = 0;
  let estimated = false;
  let workMetres = 0;
  let recoveryMetres = 0;
  let recoveryCount = 0;

  const add = (step: WorkoutStep): void => {
    const estimate = estimateStepMetres(step);
    totalMetres += estimate.metres;
    estimated = estimated || estimate.estimated;
    if (step.kind === 'recovery') {
      recoveryMetres += estimate.metres;
      recoveryCount += 1;
    } else if (step.kind === 'work' || step.kind === 'strides' || step.kind === 'race') {
      workMetres += estimate.metres;
    }
  };

  for (const block of blocks) {
    if (block.kind === 'repeat') {
      const count = Math.max(0, Math.floor(block.count));
      for (let rep = 0; rep < count; rep += 1) {
        const omitRecovery = block.omitFinalRecovery && rep === count - 1;
        for (const step of block.steps) {
          if (omitRecovery && step.kind === 'recovery') continue;
          add(step);
        }
      }
    } else {
      add(block);
    }
  }

  return { totalMetres, estimated, workMetres, recoveryMetres, recoveryCount };
}

export function workoutHasTimeBasedStep(blocks: readonly WorkoutBlock[]): boolean {
  return blocks.some((block) => {
    if (block.kind === 'repeat') return block.steps.some((step) => step.duration.kind !== 'distance');
    return block.duration.kind !== 'distance';
  });
}

function describeDuration(duration: Duration): string {
  if (duration.kind === 'distance') return `${formatKm(duration.metres, 2)} km`;
  if (duration.kind === 'lap-button') return 'lap button';
  const seconds = duration.seconds;
  const minutes = Math.floor(seconds / 60);
  const remain = seconds % 60;
  if (remain === 0) return `${minutes} min`;
  if (minutes === 0) return `${seconds} s`;
  return `${minutes} min ${remain} s`;
}

function stepKindLabel(step: WorkoutStep): string {
  if (step.kind === 'warm-up') return 'Warm-up';
  if (step.kind === 'cool-down') return 'Cool-down';
  if (step.kind === 'work') return 'Work';
  if (step.kind === 'recovery') return 'Recovery';
  if (step.kind === 'strides') return 'Strides';
  if (step.kind === 'race') return 'Race';
  return 'Easy';
}

export type StepParts = {
  lead: string;
  pace: PaceRange | null;
  tail: string;
};

/** Pieces of a step. Pace stays in min/km here; the screen adds km/h separately. */
export function stepParts(step: WorkoutStep, withNotes: boolean): StepParts {
  const tail: string[] = [];
  if (step.rpe) tail.push(`RPE ${step.rpe[0]}–${step.rpe[1]}`);
  if (step.recoveryMethod) tail.push(step.recoveryMethod);
  if (withNotes && step.notes) tail.push(step.notes);
  return {
    lead: `${stepKindLabel(step)}: ${describeDuration(step.duration)}`,
    pace: step.pace ?? null,
    tail: tail.join(' · '),
  };
}

export function describeStep(step: WorkoutStep): string {
  const parts = stepParts(step, true);
  const bits = [parts.lead];
  if (parts.pace) bits.push(formatPaceRangeLabel(parts.pace.fastSecPerKm, parts.pace.slowSecPerKm));
  if (parts.tail) bits.push(parts.tail);
  return bits.join(' · ');
}

/** Work or race pace when the session has one, otherwise the first paced step. */
export function primaryPace(blocks: readonly WorkoutBlock[]): PaceRange | null {
  let fallback: PaceRange | null = null;
  for (const block of blocks) {
    const steps = block.kind === 'repeat' ? block.steps : [block];
    for (const step of steps) {
      if (!step.pace) continue;
      if (step.kind === 'work' || step.kind === 'race') return step.pace;
      fallback ??= step.pace;
    }
  }
  return fallback;
}

/** Plain text for Garmin Connect. Pace stays in min/km; km/h is a screen-only treadmill hint. */
export function workoutToPlainText(session: PlannedSession): string {
  const totals = estimateWorkout(session.steps);
  const lines: string[] = [];
  lines.push(`${weekdayLong(session.date)} ${formatUkDate(session.date)} — ${RUN_LABEL[session.type]}`);
  lines.push(session.priority === 'optional' ? 'Optional session' : 'Priority session');
  lines.push(`Purpose: ${session.purpose}`);
  if (session.notes) lines.push(session.notes);
  lines.push('');
  let index = 1;
  for (const block of session.steps) {
    if (block.kind === 'repeat') {
      lines.push(`${index}. Repeat ${block.count} times:`);
      for (const step of block.steps) {
        const between = block.omitFinalRecovery && step.kind === 'recovery'
          ? ' (between reps only — skip this after the last rep)'
          : '';
        lines.push(`   - ${describeStep(step)}${between}`);
      }
      index += 1;
    } else {
      lines.push(`${index}. ${describeStep(block)}`);
      index += 1;
    }
  }
  lines.push('');
  const planned = session.plannedMetres != null ? `${formatKm(session.plannedMetres)} km planned` : 'no planned distance';
  if (totals.estimated || session.distanceIsEstimate) {
    lines.push(
      `Total distance: about ${formatKm(totals.totalMetres)} km (estimate, because a step is timed or uses the lap button). ${planned}.`,
    );
  } else {
    lines.push(`Total distance: ${formatKm(totals.totalMetres)} km.`);
  }
  lines.push('Copy these steps into Garmin Connect yourself. Nothing is sent to a watch.');
  return lines.join('\n');
}
