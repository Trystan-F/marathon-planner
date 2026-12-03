import { describe, expect, it } from 'vitest';
import { applyProposal, evaluate, toEngineInput } from './adapt';
import { fitnessSeries } from './fitness';
import { createInitialData } from './initial';
import type { StoredActivity } from './imports/activity';
import { bestMarathonEstimate, effortsFrom, riegelSeconds, vo2MarathonSeconds } from './predict';
import { recoverySignal } from './recoverySignal';

function cycle(partial: Partial<StoredActivity> & Pick<StoredActivity, 'id' | 'date'>): StoredActivity {
  return {
    dedupeKey: partial.id,
    source: 'whoop',
    kind: 'cycle',
    name: 'Cycle',
    sport: 'recovery',
    ...partial,
  };
}

describe('recovery nudges', () => {
  it('proposes an easier session for tomorrow and does not apply it', () => {
    const data = createInitialData();
    data.profile.guidance = 'cleared';
    data.activities = [cycle({ id: 'c1', date: '2026-12-01', recoveryPct: 20 })];
    const before = data.sessions.map((session) => session.plannedMetres);
    const input = toEngineInput(data, '2026-12-01');
    const proposal = evaluate(input).find((item) => item.rule === 'recovery');
    expect(proposal).toBeTruthy();
    expect(proposal?.changes.every((change) => (change.after.plannedMetres ?? 0) <= (change.before.plannedMetres ?? 0))).toBe(true);
    expect(proposal?.changes.some((change) => change.after.type === 'easy')).toBe(true);
    expect(data.sessions.map((session) => session.plannedMetres)).toEqual(before);
    const applied = applyProposal(data.sessions, proposal!, '2026-12-01T12:00:00.000Z');
    expect(applied.change.undone).toBe(false);
    expect(applied.sessions.find((session) => session.id === proposal?.changes[0]?.sessionId)?.type).toBe('easy');
  });

  it('stays quiet when recovery is fine', () => {
    const data = createInitialData();
    data.profile.guidance = 'cleared';
    data.activities = [cycle({ id: 'c1', date: '2026-12-01', recoveryPct: 80, hrvMs: 60 })];
    expect(recoverySignal(data.activities, '2026-12-01')).toBeNull();
    expect(evaluate(toEngineInput(data, '2026-12-01')).some((item) => item.rule === 'recovery')).toBe(false);
  });

  it('flags a 7-day HRV that is well under the 30-day baseline', () => {
    const rows: StoredActivity[] = [];
    for (let day = 1; day <= 30; day += 1) {
      const date = `2026-11-${String(day).padStart(2, '0')}`;
      rows.push(cycle({ id: `h${day}`, date, hrvMs: day >= 24 ? 40 : 60, recoveryPct: 70 }));
    }
    const signal = recoverySignal(rows, '2026-11-30');
    expect(signal?.key).toMatch(/hrv:/);
  });
});

describe('fitness and fatigue', () => {
  it('lets a steady Garmin load pull fitness toward that load and ignores WHOOP strain', () => {
    const activities: StoredActivity[] = [];
    for (let offset = 0; offset < 42; offset += 1) {
      const day = offset + 1;
      const date = day <= 30 ? `2026-11-${String(day).padStart(2, '0')}` : `2026-12-${String(day - 30).padStart(2, '0')}`;
      activities.push({
        id: `g${offset}`,
        dedupeKey: `g${offset}`,
        source: 'garmin',
        kind: 'run',
        date,
        name: 'Run',
        sport: 'Running',
        trainingLoad: 100,
      });
      activities.push(cycle({ id: `s${offset}`, date, strain: 18 }));
    }
    const series = fitnessSeries(activities, '2026-11-01', '2026-12-12');
    const last = series.at(-1);
    expect(last?.fitness).toBeGreaterThan(60);
    expect(last?.fatigue).toBeGreaterThan(last?.fitness ?? 0);
    expect(series.every((point) => point.whoopStrain == null)).toBe(true);
    expect(series.every((point) => Number.isFinite(point.form))).toBe(true);
  });

  it('keeps WHOOP strain visible only on days without Garmin load', () => {
    const series = fitnessSeries(
      [cycle({ id: 'strain', date: '2026-12-01', strain: 14, kind: 'cycle' })],
      '2026-12-01',
      '2026-12-01',
    );
    expect(series[0]?.garminLoad).toBe(0);
    expect(series[0]?.whoopStrain).toBe(14);
    expect(series[0]?.fitness).toBe(0);
  });
});

describe('race estimate', () => {
  it('uses Riegel and keeps the fastest recent effort', () => {
    const fromTen = riegelSeconds(44 * 60 + 30, 10_000, 42_195);
    expect(fromTen).toBe(Math.round((44 * 60 + 30) * (42_195 / 10_000) ** 1.06));
    const efforts = effortsFrom(
      [],
      [
        { id: 'slow', dedupeKey: 'slow', source: 'garmin', kind: 'run', date: '2026-11-01', name: 'Long', sport: 'Running', distanceMetres: 10_000, durationSeconds: 50 * 60 },
        { id: 'fast', dedupeKey: 'fast', source: 'garmin', kind: 'run', date: '2026-11-20', name: '10K', sport: 'Running', distanceMetres: 10_000, durationSeconds: 44 * 60 + 30 },
      ],
      '2026-12-01',
    );
    expect(bestMarathonEstimate(efforts)?.effort.label).toBe('10K');
    expect(vo2MarathonSeconds(40)).toBe(3 * 3600 + 50 * 60);
    expect(vo2MarathonSeconds(50)).toBe(3 * 3600 + 10 * 60);
    expect(vo2MarathonSeconds(10)).toBeNull();
    expect(riegelSeconds(0, 10_000, 42_195)).toBeNull();
  });
});
