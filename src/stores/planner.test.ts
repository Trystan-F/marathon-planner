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
});
