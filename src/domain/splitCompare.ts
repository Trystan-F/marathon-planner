import type { ActivitySplit } from './imports/activity';
import { estimateStepMetres } from './workout';
import type { PaceRange, WorkoutBlock, WorkoutStep } from './types';

export type PlannedLap = {
  label: string;
  metres: number | null;
  pace: PaceRange | null;
};

export type PaceVerdict = 'on-pace' | 'faster' | 'slower' | 'no-target';

export type SplitComparisonRow = {
  label: string;
  plannedMetres: number | null;
  pace: PaceRange | null;
  split: ActivitySplit | null;
  verdict: PaceVerdict;
};

const STEP_LABEL: Record<WorkoutStep['kind'], string> = {
  'warm-up': 'Warm-up',
  easy: 'Easy',
  work: 'Work',
  recovery: 'Recovery',
  'cool-down': 'Cool-down',
  strides: 'Strides',
  race: 'Race',
};

/**
 * Expand the session the way the watch runs it: repeats are unrolled, and a
 * recovery after the last rep is left out when the session says so.
 * Laps are then paired in that order. Garmin auto-laps that ignore the steps
 * will not line up, so the screen says the pairing is by order.
 */
export function flattenPlannedLaps(blocks: readonly WorkoutBlock[]): PlannedLap[] {
  const laps: PlannedLap[] = [];
  for (const block of blocks) {
    if (block.kind === 'repeat') {
      const count = Math.max(0, Math.floor(block.count));
      for (let rep = 0; rep < count; rep += 1) {
        const omitRecovery = block.omitFinalRecovery && rep === count - 1;
        for (const step of block.steps) {
          if (omitRecovery && step.kind === 'recovery') continue;
          laps.push(lapFromStep(step, count > 1 ? rep + 1 : undefined));
        }
      }
      continue;
    }
    laps.push(lapFromStep(block));
  }
  return laps;
}

export function compareSplits(blocks: readonly WorkoutBlock[], splits: readonly ActivitySplit[]): {
  rows: SplitComparisonRow[];
  note: string;
} {
  const planned = flattenPlannedLaps(blocks);
  const ordered = [...splits].sort((a, b) => a.index - b.index);
  const count = Math.max(planned.length, ordered.length);
  const rows: SplitComparisonRow[] = [];
  for (let index = 0; index < count; index += 1) {
    const step = planned[index];
    const split = ordered[index] ?? null;
    if (step) {
      rows.push({
        label: step.label,
        plannedMetres: step.metres,
        pace: step.pace,
        split,
        verdict: verdictFor(step.pace, split?.paceSecPerKm),
      });
    } else if (split) {
      rows.push({
        label: 'Extra lap',
        plannedMetres: null,
        pace: null,
        split,
        verdict: 'no-target',
      });
    }
  }
  return {
    rows,
    note: 'Laps are lined up in order with the planned steps, warm-up through cool-down. A lap that does not follow those steps will sit against the wrong rep.',
  };
}

export function verdictLabel(verdict: PaceVerdict): string {
  if (verdict === 'on-pace') return 'On pace';
  if (verdict === 'faster') return 'Faster than the range';
  if (verdict === 'slower') return 'Slower than the range';
  return 'No pace target';
}

function lapFromStep(step: WorkoutStep, rep?: number): PlannedLap {
  const estimate = estimateStepMetres(step);
  const base = STEP_LABEL[step.kind];
  const repeated = rep != null && (step.kind === 'work' || step.kind === 'recovery' || step.kind === 'strides');
  return {
    label: repeated ? `${base} · rep ${rep}` : base,
    metres: estimate.metres > 0 ? estimate.metres : null,
    pace: step.pace ?? null,
  };
}

function verdictFor(pace: PaceRange | null, actual: number | undefined): PaceVerdict {
  if (!pace || actual == null || !Number.isFinite(actual)) return 'no-target';
  const fast = Math.min(pace.fastSecPerKm, pace.slowSecPerKm);
  const slow = Math.max(pace.fastSecPerKm, pace.slowSecPerKm);
  if (actual < fast) return 'faster';
  if (actual > slow) return 'slower';
  return 'on-pace';
}
