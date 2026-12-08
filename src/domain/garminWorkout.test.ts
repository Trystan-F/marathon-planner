import { describe, expect, it } from 'vitest';
import { createInitialData } from './initial';
import { collectPaceTargets, paceSecondsToMetresPerSecond, sessionToGarminWorkout } from './garminWorkout';
import type { PlannedSession, WorkoutBlock } from './types';

function sessionWith(steps: WorkoutBlock[], notes?: string): PlannedSession {
  return {
    id: 'sample',
    date: '2026-12-09',
    originalDate: '2026-12-09',
    weekId: '2026-12-07',
    type: 'threshold',
    priority: 'core',
    status: 'planned',
    plannedMetres: 8000,
    distanceIsEstimate: true,
    purpose: 'Threshold practice.',
    ...(notes ? { notes } : {}),
    planVersion: 1,
    steps,
  };
}

describe('session to Garmin workout', () => {
  it('converts seconds per kilometre into metres per second, slower first', () => {
    expect(paceSecondsToMetresPerSecond(300)).toBeCloseTo(1000 / 300, 8);
    expect(() => paceSecondsToMetresPerSecond(0)).toThrow();
    expect(() => paceSecondsToMetresPerSecond(Number.NaN)).toThrow();
  });

  it('maps a threshold repeat, paces, and the omitted final recovery', () => {
    const data = createInitialData();
    const session = data.sessions.find((item) => item.id === '2026-12-07-wed');
    expect(session).toBeTruthy();
    const workout = sessionToGarminWorkout(session!);
    expect(workout.sportType).toEqual({ sportTypeId: 1, sportTypeKey: 'running', displayOrder: 1 });
    expect(workout.workoutName).toContain('Threshold');
    expect(workout.estimatedDurationInSecs).toBeGreaterThan(0);

    const steps = workout.workoutSegments[0].workoutSteps;
    expect(steps[0]).toMatchObject({ type: 'ExecutableStepDTO', stepType: { stepTypeKey: 'warmup' } });
    expect(steps[0]).toMatchObject({ endCondition: { conditionTypeKey: 'distance' }, endConditionValue: 2000 });
    const repeat = steps[1];
    expect(repeat?.type).toBe('RepeatGroupDTO');
    if (repeat?.type !== 'RepeatGroupDTO') throw new Error('expected a repeat');
    expect(repeat.numberOfIterations).toBe(3);
    expect(repeat.skipLastRestStep).toBe(true);
    expect(repeat.workoutSteps.map((step) => step.type === 'ExecutableStepDTO' && step.stepType.stepTypeKey)).toEqual([
      'interval',
      'recovery',
    ]);
    const recovery = repeat.workoutSteps[1];
    expect(recovery).toMatchObject({ endCondition: { conditionTypeKey: 'time' }, endConditionValue: 120 });
    expect(steps[2]).toMatchObject({ stepType: { stepTypeKey: 'cooldown' } });

    const work = repeat.workoutSteps[0];
    if (work?.type !== 'ExecutableStepDTO') throw new Error('expected work');
    expect(work.targetValueOne).toBeCloseTo(1000 / 270, 6);
    expect(work.targetValueTwo).toBeCloseTo(1000 / 260, 6);
    expect(work.targetValueOne!).toBeLessThan(work.targetValueTwo!);

    const orders = [
      ...steps.map((step) => step.stepOrder),
      ...repeat.workoutSteps.map((step) => step.stepOrder),
    ];
    expect(new Set(orders).size).toBe(orders.length);
    expect(JSON.stringify(workout)).not.toMatch(/NaN|Infinity|km\/h/);
  });

  it('keeps a recovery after the last rep when the session says so', () => {
    const workout = sessionToGarminWorkout(sessionWith([
      {
        kind: 'repeat',
        id: 'reps',
        count: 2,
        omitFinalRecovery: false,
        steps: [
          {
            id: 'work',
            kind: 'work',
            duration: { kind: 'distance', metres: 1000 },
            pace: { fastSecPerKm: 260, slowSecPerKm: 270 },
          },
          {
            id: 'rec',
            kind: 'recovery',
            duration: { kind: 'time', seconds: 90 },
            recoveryMethod: 'jog',
          },
        ],
      },
    ]));
    const repeat = workout.workoutSegments[0].workoutSteps[0];
    expect(repeat).toMatchObject({ type: 'RepeatGroupDTO', skipLastRestStep: false, numberOfIterations: 2 });
  });

  it('uses the lap button and leaves pace off when a step has none', () => {
    const workout = sessionToGarminWorkout(sessionWith([
      {
        id: 'open',
        kind: 'easy',
        duration: { kind: 'lap-button' },
      },
    ]));
    expect(workout.workoutSegments[0].workoutSteps[0]).toMatchObject({
      endCondition: { conditionTypeKey: 'lap.button' },
      targetType: { workoutTargetTypeKey: 'no.target' },
    });
    expect(collectPaceTargets(workout)).toEqual([]);
  });
});
