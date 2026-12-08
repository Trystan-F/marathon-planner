import { describe, expect, it } from 'vitest';
import { parseBackup } from './backup';
import { sessionsForGarminWeek } from './garminWeek';
import { createInitialData } from './initial';
import { compareSplits } from './splitCompare';
import type { WorkoutBlock } from './types';

const blocks: WorkoutBlock[] = [
  {
    id: 'warm',
    kind: 'warm-up',
    duration: { kind: 'distance', metres: 1500 },
    pace: { fastSecPerKm: 315, slowSecPerKm: 345 },
  },
  {
    kind: 'repeat',
    id: 'reps',
    count: 2,
    omitFinalRecovery: true,
    steps: [
      {
        id: 'work',
        kind: 'work',
        duration: { kind: 'distance', metres: 1500 },
        pace: { fastSecPerKm: 260, slowSecPerKm: 270 },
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

describe('planned steps against Garmin laps', () => {
  it('lines laps up in step order and marks pace against the range', () => {
    const compared = compareSplits(blocks, [
      { index: 1, distanceMetres: 1500, elapsedSeconds: 495, paceSecPerKm: 330 },
      { index: 2, distanceMetres: 1500, elapsedSeconds: 390, paceSecPerKm: 260 },
      { index: 3, distanceMetres: 333, elapsedSeconds: 120, paceSecPerKm: 360 },
      { index: 4, distanceMetres: 1500, elapsedSeconds: 420, paceSecPerKm: 280 },
      { index: 5, distanceMetres: 200, elapsedSeconds: 60, paceSecPerKm: 300 },
    ]);
    expect(compared.rows.map((row) => row.label)).toEqual(['Warm-up', 'Work · rep 1', 'Recovery · rep 1', 'Work · rep 2', 'Extra lap']);
    expect(compared.rows.map((row) => row.verdict)).toEqual(['on-pace', 'on-pace', 'no-target', 'slower', 'no-target']);
    expect(compared.note).toMatch(/order/);
  });

  it('leaves a step without a lap when Garmin recorded fewer splits', () => {
    const compared = compareSplits(blocks, [
      { index: 1, distanceMetres: 1500, elapsedSeconds: 400, paceSecPerKm: 250 },
    ]);
    expect(compared.rows[0]?.verdict).toBe('faster');
    expect(compared.rows[1]?.split).toBeNull();
    expect(compared.rows).toHaveLength(4);
  });
});

describe('week send selection', () => {
  it('sends planned runs and leaves a skipped session out', () => {
    const data = createInitialData();
    const tuesday = data.sessions.find((session) => session.id === '2026-12-07-tue');
    expect(tuesday).toBeTruthy();
    if (!tuesday) return;
    tuesday.status = 'skipped';
    tuesday.skipReason = 'frequency';
    const selected = sessionsForGarminWeek(data.sessions, '2026-12-07').map((session) => session.id);
    expect(selected).not.toContain('2026-12-07-tue');
    expect(selected).toContain('2026-12-07-wed');
    expect(selected).toContain('2026-12-07-long');
  });
});

describe('garmin link on a saved plan', () => {
  it('loads a plan with no Garmin link, and rejects a broken one', () => {
    const data = createInitialData();
    const saved = parseBackup(JSON.stringify(data));
    expect(saved.ok).toBe(true);
    const session = data.sessions[0];
    if (!session) return;
    session.garmin = { workoutId: 42, scheduleId: 7, scheduledDate: session.date };
    const withLink = parseBackup(JSON.stringify(data));
    expect(withLink.ok).toBe(true);
    if (withLink.ok) expect(withLink.data.sessions[0]?.garmin?.workoutId).toBe(42);
    session.garmin = { workoutId: 0, scheduleId: null, scheduledDate: session.date };
    expect(parseBackup(JSON.stringify(data)).ok).toBe(false);
  });
});
