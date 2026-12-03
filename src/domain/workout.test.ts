import { describe, expect, it } from 'vitest';
import type { WorkoutBlock } from './types';
import { estimateWorkout, workoutToPlainText } from './workout';
import { createInitialData } from './initial';

function repeat(count: number, omitFinalRecovery: boolean): WorkoutBlock[] {
  return [
    {
      kind: 'repeat',
      id: 'reps',
      count,
      omitFinalRecovery,
      steps: [
        {
          id: 'work',
          kind: 'work',
          duration: { kind: 'distance', metres: 2000 },
        },
        {
          id: 'rec',
          kind: 'recovery',
          duration: { kind: 'time', seconds: 120 },
          recoveryMethod: 'jog',
        },
      ],
    },
  ];
}

describe('workout arithmetic', () => {
  it('omits the recovery after the last rep and estimates timed jog distance', () => {
    const omitted = estimateWorkout(repeat(2, true));
    expect(omitted.estimated).toBe(true);
    expect(omitted.recoveryCount).toBe(1);
    expect(omitted.workMetres).toBe(4000);
    expect(omitted.recoveryMetres).toBeCloseTo((120 / 360) * 1000, 5);
    expect(omitted.totalMetres).toBeCloseTo(4000 + (120 / 360) * 1000, 5);

    const kept = estimateWorkout(repeat(2, false));
    expect(kept.recoveryCount).toBe(2);
    expect(kept.totalMetres).toBeCloseTo(4000 + 2 * (120 / 360) * 1000, 5);
  });

  it('keeps a distance-only session exact', () => {
    const data = createInitialData();
    const steady = data.sessions.find((session) => session.id === '2026-11-30-wed');
    expect(steady?.distanceIsEstimate).toBe(false);
    expect(estimateWorkout(steady?.steps ?? []).totalMetres).toBe(7000);
  });

  it('labels timed recoveries as an estimate in the copy text', () => {
    const data = createInitialData();
    const threshold = data.sessions.find((session) => session.id === '2026-12-07-wed');
    expect(threshold?.distanceIsEstimate).toBe(true);
    const text = workoutToPlainText(threshold!);
    expect(text).toMatch(/estimate/i);
    expect(text).toMatch(/between reps only/i);
    expect(text).toMatch(/Nothing is sent to a watch/i);
    expect(text).not.toMatch(/km\/h/);
    expect(text).toMatch(/4:20–4:30\/km/);
    const totals = estimateWorkout(threshold?.steps ?? []);
    expect(totals.recoveryCount).toBe(2);
    expect(totals.recoveryMetres).toBeCloseTo(2 * (120 / 360) * 1000, 5);
  });
});
