import { formatDuration, formatKmhRange, formatKm, formatPaceRangeLabel } from './format';
import type { Duration, WorkoutBlock, WorkoutStep } from './types';

export type TreadmillCue = {
  id: string;
  title: string;
  detail: string;
  pace: string | null;
  speed: string | null;
};

function durationLabel(duration: Duration): string {
  if (duration.kind === 'distance') return `${formatKm(duration.metres, 2)} km`;
  if (duration.kind === 'lap-button') return 'Lap button';
  return formatDuration(duration.seconds);
}

function titleFor(step: WorkoutStep): string {
  if (step.kind === 'warm-up') return 'Warm-up';
  if (step.kind === 'cool-down') return 'Cool-down';
  if (step.kind === 'work') return 'Work';
  if (step.kind === 'recovery') return 'Recovery';
  if (step.kind === 'strides') return 'Strides';
  if (step.kind === 'race') return 'Race';
  return 'Easy';
}

function cue(step: WorkoutStep, id: string, title: string): TreadmillCue {
  return {
    id,
    title,
    detail: durationLabel(step.duration),
    pace: step.pace ? formatPaceRangeLabel(step.pace.fastSecPerKm, step.pace.slowSecPerKm) : null,
    speed: step.pace ? formatKmhRange(step.pace.fastSecPerKm, step.pace.slowSecPerKm) : null,
  };
}

/** Ordered treadmill cues. A repeat's final recovery is omitted when the workout says so. */
export function treadmillSteps(blocks: readonly WorkoutBlock[]): TreadmillCue[] {
  const rows: TreadmillCue[] = [];
  for (const block of blocks) {
    if (block.kind !== 'repeat') {
      rows.push(cue(block, block.id, titleFor(block)));
      continue;
    }
    const count = Math.max(0, Math.floor(block.count));
    for (let rep = 0; rep < count; rep += 1) {
      const last = rep === count - 1;
      for (const step of block.steps) {
        if (block.omitFinalRecovery && last && step.kind === 'recovery') continue;
        rows.push(cue(step, `${block.id}-${rep}-${step.id}`, `${titleFor(step)} · ${rep + 1} of ${count}`));
      }
    }
  }
  return rows;
}
