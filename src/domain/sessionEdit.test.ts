import { describe, expect, it } from 'vitest';
import { undoChange } from './adapt';
import { parseBackup } from './backup';
import { fuelBand } from './fuel';
import { sessionToGarminWorkout } from './garminWorkout';
import { createInitialData } from './initial';
import { buildAddedRun, distanceEditAllowed, rescaleSessionDistance } from './sessionEdit';
import { plannedMetresFor, summariseWeek } from './schedule';
import type { PlanChange, PlannedSession, WorkoutStep } from './types';

function distanceOf(session: PlannedSession, idPart: string): number {
  const found = session.steps.flatMap((block) => (block.kind === 'repeat' ? block.steps : [block]));
  const step = found.find((item) => item.id.includes(idPart) && item.duration.kind === 'distance');
  return step && step.duration.kind === 'distance' ? step.duration.metres : 0;
}

function workMetres(session: PlannedSession): number {
  let metres = 0;
  for (const block of session.steps) {
    if (block.kind !== 'repeat') continue;
    for (let rep = 0; rep < block.count; rep += 1) {
      for (const step of block.steps) {
        if (step.kind !== 'work' || step.duration.kind !== 'distance') continue;
        metres += step.duration.metres;
      }
    }
  }
  return metres;
}

describe('planned distance edits', () => {
  it('scales an easy run and leaves a logged session alone', () => {
    const data = createInitialData();
    const easy = data.sessions.find((session) => session.id === '2026-12-07-tue');
    expect(easy?.plannedMetres).toBe(5000);
    if (!easy) return;
    const scaled = rescaleSessionDistance(easy, 8000);
    expect(scaled.ok).toBe(true);
    if (!scaled.ok) return;
    expect(scaled.session.plannedMetres).toBe(8000);
    expect(distanceOf(scaled.session, 'easy')).toBe(8000);
    const long = data.sessions.find((session) => session.id === '2026-12-07-long');
    const grown = long ? rescaleSessionDistance(long, 22_000) : null;
    expect(grown?.ok).toBe(true);
    if (grown?.ok) expect(fuelBand(grown.session.plannedMetres ?? 0).label).toBe('22–24 km');
    const logged = distanceEditAllowed(easy, '2026-12-01', [{ id: 'log', sessionId: easy.id, date: easy.date, actualMetres: 5000, elapsedSeconds: 1800 }]);
    expect(logged.ok).toBe(false);
    const past = distanceEditAllowed({ ...easy, date: '2026-11-01' }, '2026-12-01', []);
    expect(past.ok).toBe(false);
  });

  it('keeps threshold reps and grows the cool-down, and refuses a total shorter than the work', () => {
    const data = createInitialData();
    const session = data.sessions.find((item) => item.id === '2026-12-07-wed');
    expect(session).toBeTruthy();
    if (!session) return;
    const beforeWork = workMetres(session);
    expect(beforeWork).toBe(4500);
    const longer = rescaleSessionDistance(session, 10_000);
    expect(longer.ok).toBe(true);
    if (!longer.ok) return;
    expect(workMetres(longer.session)).toBe(4500);
    expect(distanceOf(longer.session, 'wu')).toBe(2000);
    expect(distanceOf(longer.session, 'cd')).toBe(3500);
    expect(longer.session.plannedMetres).toBe(10_000);
    expect(longer.session.distanceIsEstimate).toBe(true);
    const workout = sessionToGarminWorkout(longer.session);
    const flat = workout.workoutSegments[0].workoutSteps.flatMap((step) => (step.type === 'RepeatGroupDTO' ? step.workoutSteps : [step]));
    const work = flat.filter((step) => step.type === 'ExecutableStepDTO' && step.stepType.stepTypeKey === 'interval' && step.endCondition.conditionTypeKey === 'distance');
    expect(work.every((step) => step.type === 'ExecutableStepDTO' && step.endConditionValue === 1500)).toBe(true);
    const shorter = rescaleSessionDistance(session, 4000);
    expect(shorter.ok).toBe(false);
    if (shorter.ok) return;
    expect(shorter.reason).toMatch(/4.5 km/);
    expect(session.plannedMetres).toBe(8000);
  });

  it('marks a session that was already sent as needing another send', () => {
    const data = createInitialData();
    const easy = data.sessions.find((session) => session.id === '2026-12-07-tue');
    if (!easy) return;
    easy.garminSend = { sent: true, needsResend: false };
    const scaled = rescaleSessionDistance(easy, 6000);
    expect(scaled.ok).toBe(true);
    if (!scaled.ok) return;
    expect(scaled.session.garminSend).toEqual({ sent: true, needsResend: true });
  });
});

describe('adding and removing a run', () => {
  it('adds a run into the weekly total and undo removes it without touching another day', () => {
    const data = createInitialData();
    const week = '2026-12-07';
    const before = summariseWeek(week, data.sessions, data.logs, [], 3);
    const added = buildAddedRun({ id: 'added-1', date: '2026-12-10', type: 'easy', metres: 7000, notes: 'Extra' });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const sessions = [...data.sessions, added.session];
    const after = summariseWeek(week, sessions, data.logs, [], 3);
    expect(after.plannedMetres - before.plannedMetres).toBe(7000);
    expect(after.plannedRunCount - before.plannedRunCount).toBe(1);
    expect(plannedMetresFor(sessions.filter((session) => session.date === '2026-12-10'))).toBe(7000);
    const change: PlanChange = {
      id: 'change-add',
      at: '2026-12-01T00:00:00.000Z',
      summary: 'Added',
      reason: 'You added a run.',
      sessionSnapshots: [],
      addedSessionIds: ['added-1'],
      undone: false,
    };
    const undone = undoChange(sessions, change, '2026-12-01', []);
    expect(undone.some((session) => session.id === 'added-1')).toBe(false);
    expect(undone).toHaveLength(data.sessions.length);
  });

  it('refuses a short threshold and restores a deleted run on undo', () => {
    const refused = buildAddedRun({ id: 'short', date: '2026-12-11', type: 'threshold', metres: 3000 });
    expect(refused.ok).toBe(false);
    const added = buildAddedRun({ id: 'added-2', date: '2026-12-11', type: 'long', metres: 18_000 });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const step = added.session.steps[0] as WorkoutStep;
    expect(step.duration).toEqual({ kind: 'distance', metres: 18_000 });
    const change: PlanChange = {
      id: 'change-delete',
      at: '2026-12-01T00:00:00.000Z',
      summary: 'Removed',
      reason: 'You removed a run you had added.',
      sessionSnapshots: [added.session],
      undone: false,
    };
    const restored = undoChange([], change, '2026-12-01', []);
    expect(restored).toHaveLength(1);
    expect(restored[0]?.plannedMetres).toBe(18_000);
    expect(restored[0]?.userAdded).toBe(true);
  });

  it('undo restores the previous distance', () => {
    const data = createInitialData();
    const easy = data.sessions.find((session) => session.id === '2026-12-07-tue');
    if (!easy) return;
    const scaled = rescaleSessionDistance(easy, 9000);
    expect(scaled.ok).toBe(true);
    if (!scaled.ok) return;
    const change: PlanChange = {
      id: 'change-distance',
      at: '2026-12-01T00:00:00.000Z',
      summary: 'Distance',
      reason: 'You changed the planned distance.',
      sessionSnapshots: [easy],
      undone: false,
    };
    const undone = undoChange([scaled.session], change, '2026-12-01', []);
    expect(undone[0]?.plannedMetres).toBe(5000);
  });
});

describe('older saves', () => {
  it('loads a plan that has no added-run fields', () => {
    const data = createInitialData();
    const raw = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
    const parsed = parseBackup(JSON.stringify(raw));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.sessions[0]?.userAdded).toBeUndefined();
    expect(parsed.data.sessions[0]?.garminSend).toBeUndefined();
  });
});
