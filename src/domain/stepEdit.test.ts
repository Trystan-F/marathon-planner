import { describe, expect, it } from 'vitest';
import { undoChange } from './adapt';
import { sessionToGarminWorkout } from './garminWorkout';
import { createInitialData } from './initial';
import { summariseWeek } from './schedule';
import { applyEditedSteps, editorToSessionSteps, stepsToEditor, withDurationMode } from './stepEdit';
import { sessionToFitFile } from './fitWorkout';
import type { PlanChange, PlannedSession, WorkoutStep } from './types';

function threshold(): PlannedSession {
  const session = createInitialData().sessions.find((item) => item.id === '2026-12-07-wed');
  if (!session) throw new Error('missing threshold session');
  return session;
}

function workDistances(session: PlannedSession): number[] {
  const found: number[] = [];
  for (const block of session.steps) {
    if (block.kind !== 'repeat') continue;
    for (const step of block.steps) {
      if (step.kind === 'work' && step.duration.kind === 'distance') found.push(step.duration.metres);
    }
  }
  return found;
}

function recoverySeconds(session: PlannedSession): number | null {
  for (const block of session.steps) {
    if (block.kind !== 'repeat') continue;
    const recovery = block.steps.find((step) => step.kind === 'recovery');
    if (recovery?.duration.kind === 'time') return recovery.duration.seconds;
  }
  return null;
}

describe('step editor', () => {
  it('changes rep count, rep distance and recovery time, and keeps the final recovery dropped', () => {
    const session = threshold();
    const draft = stepsToEditor(session.steps);
    const repeat = draft.find((block) => block.kind === 'repeat');
    expect(repeat?.kind).toBe('repeat');
    if (!repeat || repeat.kind !== 'repeat') return;
    expect(repeat.omitFinalRecovery).toBe(true);
    repeat.count = '4';
    const work = repeat.steps.find((step) => step.kind === 'work');
    const recovery = repeat.steps.find((step) => step.kind === 'recovery');
    expect(work?.amount).toBe('1.5');
    expect(recovery?.mode).toBe('time');
    if (work) work.amount = '2';
    if (recovery) recovery.amount = '90';
    const built = editorToSessionSteps(draft);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const edited = applyEditedSteps(session, built.steps);
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(workDistances(edited.session)).toEqual([2000]);
    expect(recoverySeconds(edited.session)).toBe(90);
    const group = edited.session.steps.find((block) => block.kind === 'repeat');
    expect(group && group.kind === 'repeat' ? group.count : 0).toBe(4);
    expect(group && group.kind === 'repeat' ? group.omitFinalRecovery : false).toBe(true);
    expect(edited.session.plannedMetres).toBeGreaterThan(8000);
    const workout = sessionToGarminWorkout(edited.session);
    const repeatStep = workout.workoutSegments[0].workoutSteps.find((step) => step.type === 'RepeatGroupDTO');
    expect(repeatStep && repeatStep.type === 'RepeatGroupDTO' ? repeatStep.numberOfIterations : 0).toBe(4);
    expect(repeatStep && repeatStep.type === 'RepeatGroupDTO' ? repeatStep.skipLastRestStep : false).toBe(true);
    const intervals = repeatStep && repeatStep.type === 'RepeatGroupDTO'
      ? repeatStep.workoutSteps.filter((step) => step.type === 'ExecutableStepDTO' && step.endCondition.conditionTypeKey === 'distance')
      : [];
    expect(intervals).toHaveLength(1);
    expect(intervals[0]?.type === 'ExecutableStepDTO' ? intervals[0].endConditionValue : 0).toBe(2000);
    expect(sessionToFitFile(edited.session).byteLength).toBeGreaterThan(0);
    const weekBefore = summariseWeek('2026-12-07', [session], [], [], 3).plannedMetres;
    const weekAfter = summariseWeek('2026-12-07', [edited.session], [], [], 3).plannedMetres;
    expect(weekAfter).toBeGreaterThan(weekBefore);
  });

  it('refuses a zero step and a negative rep count without changing the session', () => {
    const session = threshold();
    const draft = stepsToEditor(session.steps);
    const warm = draft.find((block) => block.kind === 'step' && block.step.kind === 'warm-up');
    if (!warm || warm.kind !== 'step') return;
    warm.step.amount = '0';
    const zero = editorToSessionSteps(draft);
    expect(zero.ok).toBe(false);
    warm.step.amount = '-1';
    expect(editorToSessionSteps(draft).ok).toBe(false);
    const repeat = draft.find((block) => block.kind === 'repeat');
    if (repeat?.kind === 'repeat') repeat.count = '0';
    warm.step.amount = '2';
    expect(editorToSessionSteps(draft).ok).toBe(false);
    expect(session.plannedMetres).toBe(8000);
  });

  it('switches a timed recovery to distance and can add a steady block', () => {
    const session = threshold();
    const draft = stepsToEditor(session.steps);
    const repeat = draft.find((block) => block.kind === 'repeat');
    if (!repeat || repeat.kind !== 'repeat') return;
    const recovery = repeat.steps.find((step) => step.kind === 'recovery');
    expect(recovery).toBeTruthy();
    if (!recovery) return;
    const asWorkout = editorToSessionSteps([{ kind: 'step', step: recovery }]);
    expect(asWorkout.ok).toBe(true);
    if (!asWorkout.ok) return;
    const step = asWorkout.steps[0] as WorkoutStep;
    const switched = withDurationMode(step, 'distance');
    expect(switched.duration.kind).toBe('distance');
    if (switched.duration.kind === 'distance') expect(switched.duration.metres).toBeGreaterThan(0);
    expect(switched.pace).toEqual(step.pace);
    draft.push({
      kind: 'step',
      step: {
        id: 'steady-extra',
        kind: 'work',
        mode: 'distance',
        amount: '2',
        pace: { fastSecPerKm: 300, slowSecPerKm: 315 },
        rpe: [4, 5],
      },
    });
    const built = editorToSessionSteps(draft);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.metres).toBeGreaterThan(8000);
  });

  it('undo restores the previous steps and a sent session asks to be sent again', () => {
    const session = { ...threshold(), garminSend: { sent: true, needsResend: false } };
    const draft = stepsToEditor(session.steps);
    const repeat = draft.find((block) => block.kind === 'repeat');
    if (!repeat || repeat.kind !== 'repeat') return;
    repeat.count = '2';
    const built = editorToSessionSteps(draft);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const edited = applyEditedSteps(session, built.steps);
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.session.garminSend).toEqual({ sent: true, needsResend: true });
    const change: PlanChange = {
      id: 'change-steps',
      at: '2026-12-01T00:00:00.000Z',
      summary: 'Steps',
      reason: 'You edited the steps.',
      sessionSnapshots: [session],
      undone: false,
    };
    const undone = undoChange([edited.session], change, '2026-12-01', []);
    expect(undone[0]?.plannedMetres).toBe(8000);
    const group = undone[0]?.steps.find((block) => block.kind === 'repeat');
    expect(group && group.kind === 'repeat' ? group.count : 0).toBe(3);
  });
});
