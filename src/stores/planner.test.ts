import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryStore } from '../domain/storage';
import { setPlannerStorage, usePlanner } from './planner';

describe('planner store', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    setPlannerStorage(createMemoryStore());
  });

  it('records a run while guidance is pending and reloads it', async () => {
    const planner = usePlanner();
    await planner.hydrate();
    planner.data.profile.guidance = 'pending';
    planner.data.profile.restrictions = 'Easy running only';
    planner.saveLog(
      {
        id: 'log-pending',
        date: '2026-12-02',
        actualMetres: 7_000,
        elapsedSeconds: 2_700,
        rpe: 4,
        notes: 'Logged without a wearable',
      },
      undefined,
    );
    await planner.flush();

    setActivePinia(createPinia());
    const reloaded = usePlanner();
    await reloaded.hydrate();
    expect(reloaded.data.logs).toHaveLength(1);
    expect(reloaded.data.logs[0]?.actualMetres).toBe(7_000);
    expect(reloaded.data.profile.guidance).toBe('pending');
    expect(reloaded.data.profile.restrictions).toBe('Easy running only');
    expect(reloaded.data.profile.ageYears).toBeNull();
  });

  it('keeps an edited distance and an added run across reload, and undo puts them back', async () => {
    const planner = usePlanner();
    await planner.hydrate();
    const easy = planner.data.sessions.find((session) => session.id === '2027-01-18-tue');
    expect(easy).toBeTruthy();
    if (!easy) return;
    expect(planner.setSessionDistance(easy.id, 9000)).toBeNull();
    expect(planner.addPlannedRun({ date: '2027-01-21', type: 'easy', metres: 6000, notes: 'Extra' }, true).ok).toBe(true);
    await planner.flush();

    setActivePinia(createPinia());
    const reloaded = usePlanner();
    await reloaded.hydrate();
    expect(reloaded.data.sessions.find((session) => session.id === easy.id)?.plannedMetres).toBe(9000);
    const added = reloaded.data.sessions.find((session) => session.userAdded && session.date === '2027-01-21');
    expect(added?.plannedMetres).toBe(6000);
    const distanceChange = reloaded.data.changes.find((change) => change.summary.includes('9000') || change.summary.includes('9.0'));
    expect(distanceChange).toBeTruthy();
    if (!distanceChange || !added) return;
    reloaded.undo(distanceChange.id);
    expect(reloaded.data.sessions.find((session) => session.id === easy.id)?.plannedMetres).toBe(easy.plannedMetres);
    const addChange = reloaded.data.changes.find((change) => change.addedSessionIds?.includes(added.id));
    expect(addChange).toBeTruthy();
    if (!addChange) return;
    reloaded.undo(addChange.id);
    expect(reloaded.data.sessions.some((session) => session.id === added.id)).toBe(false);
  });
});
