import { describe, expect, it } from 'vitest';
import { estimatedSessionSeconds, tickSession, untickSession } from './completion';
import { createInitialData } from './initial';
import { plannedMetresFor, summariseWeek } from './schedule';
import type { RunLog } from './types';

describe('tick and untick', () => {
  it('records the planned distance as the actual and does not change the plan', () => {
    const data = createInitialData();
    const id = '2026-11-30-wed';
    const before = data.sessions.find((session) => session.id === id)!;
    const planned = before.plannedMetres;
    const result = tickSession(data.sessions, data.logs, id, 'log-tick');
    const after = result.sessions.find((session) => session.id === id)!;
    expect(after.status).toBe('completed');
    expect(after.plannedMetres).toBe(planned);
    expect(result.logs).toHaveLength(1);
    expect(result.logs[0]).toMatchObject({
      id: 'log-tick',
      sessionId: id,
      date: before.date,
      actualMetres: planned,
      elapsedSeconds: estimatedSessionSeconds(before),
      autoCompleted: true,
    });
    const summary = summariseWeek('2026-11-30', result.sessions, result.logs, [], 3);
    expect(summary.actualRunningMetres).toBe(planned);
    expect(summary.plannedMetres).toBe(plannedMetresFor(result.sessions.filter((session) => session.weekId === '2026-11-30')));
    expect(plannedMetresFor(data.sessions.filter((session) => session.weekId === '2026-11-30'))).toBe(summary.plannedMetres);
  });

  it('removes only the automatic log when unticked', () => {
    const data = createInitialData();
    const id = '2026-11-30-tue';
    const ticked = tickSession(data.sessions, [], id, 'log-tick');
    const undone = untickSession(ticked.sessions, ticked.logs, id);
    const session = undone.sessions.find((item) => item.id === id)!;
    expect(session.status).toBe('planned');
    expect(session.plannedMetres).toBe(5000);
    expect(undone.logs).toEqual([]);
  });

  it('keeps a hand-edited log and still clears the done mark', () => {
    const data = createInitialData();
    const id = '2026-11-30-wed';
    const ticked = tickSession(data.sessions, [], id, 'log-tick');
    const edited: RunLog = {
      id: 'log-tick',
      sessionId: id,
      date: '2026-12-02',
      actualMetres: 6500,
      elapsedSeconds: 2400,
      rpe: 4,
    };
    const undone = untickSession(ticked.sessions, [edited], id);
    expect(undone.logs).toEqual([edited]);
    expect(undone.sessions.find((session) => session.id === id)?.status).toBe('planned');
    expect(undone.sessions.find((session) => session.id === id)?.plannedMetres).toBe(7000);
  });

  it('restores a two-run skip instead of putting the optional run back on the plan', () => {
    const data = createInitialData();
    const id = '2026-11-30-tue';
    const skipped = data.sessions.map((session) =>
      session.id === id ? { ...session, status: 'skipped' as const, skipReason: 'frequency' as const } : session,
    );
    const ticked = tickSession(skipped, [], id, 'log-tick');
    expect(ticked.sessions.find((session) => session.id === id)?.status).toBe('completed');
    const undone = untickSession(ticked.sessions, ticked.logs, id);
    expect(undone.sessions.find((session) => session.id === id)?.status).toBe('skipped');
    expect(undone.logs).toEqual([]);
  });

  it('does not stack a second automatic log if one already exists', () => {
    const data = createInitialData();
    const id = '2026-11-30-wed';
    const once = tickSession(data.sessions, [], id, 'log-tick');
    const twice = tickSession(once.sessions, once.logs, id, 'log-again');
    expect(twice.logs).toHaveLength(1);
    expect(twice.logs[0]?.id).toBe('log-tick');
  });
});
