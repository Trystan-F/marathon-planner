import { describe, expect, it } from 'vitest';
import { addDays, weekdayIndex } from './dates';
import { createInitialData, PLAN_START, RACE_DATE } from './initial';
import { formatDuration } from './format';
import {
  addOptionalEasyRun,
  modeChangeSummary,
  moveWarnings,
  plannedMetresFor,
  runningTotals,
  setWeekMode,
  summariseWeek,
  withMovedSession,
} from './schedule';

const TWO_AND_THREE: Record<string, [number, number]> = {
  '2026-11-30': [21_000, 26_000],
  '2026-12-07': [24_000, 29_000],
  '2026-12-14': [27_000, 33_000],
  '2026-12-21': [21_000, 26_000],
  '2026-12-28': [29_000, 35_000],
  '2027-01-04': [32_000, 38_000],
  '2027-01-11': [24_000, 30_000],
  '2027-01-18': [34_000, 41_000],
  '2027-01-25': [36_000, 43_000],
  '2027-02-01': [28_000, 34_000],
  '2027-02-08': [38_000, 45_000],
  '2027-02-15': [36_000, 42_000],
  '2027-02-22': [28_000, 33_000],
  '2027-03-01': [18_000, 23_000],
  '2027-03-08': [47_195, 47_195],
};

describe('seeded plan', () => {
  const data = createInitialData();

  it('has 15 Monday weeks from 30 Nov 2026 through 8 Mar 2027 and one marathon', () => {
    expect(data.weeks).toHaveLength(15);
    expect(data.weeks[0]?.weekStart).toBe(PLAN_START);
    expect(data.weeks[14]?.weekStart).toBe('2027-03-08');
    data.weeks.forEach((week, index) => {
      expect(weekdayIndex(week.weekStart)).toBe(0);
      if (index > 0) expect(week.weekStart).toBe(addDays(data.weeks[index - 1]!.weekStart, 7));
      const runs = data.sessions.filter((session) => session.weekId === week.id);
      expect(runs.length).toBeLessThanOrEqual(3);
    });
    const races = data.sessions.filter((session) => session.type === 'race' || session.date === RACE_DATE);
    expect(races).toHaveLength(1);
    expect(races[0]?.date).toBe('2027-03-14');
    expect(races[0]?.plannedMetres).toBe(42_195);
    expect(weekdayIndex('2027-03-14')).toBe(6);
  });

  it('matches the two-run and three-run weekly totals', () => {
    for (const [weekId, [two, three]] of Object.entries(TWO_AND_THREE)) {
      const sessions = data.sessions.filter((session) => session.weekId === weekId);
      expect(plannedMetresFor(sessions)).toBe(three);
      const core = sessions.filter((session) => session.priority === 'core');
      expect(plannedMetresFor(core)).toBe(two);
    }
    const peak = data.sessions.find((session) => session.id === '2027-02-15-long');
    expect(peak?.plannedMetres).toBe(28_000);
    expect(peak?.plannedMetresMax).toBe(30_000);
    expect(data.weeks.find((week) => week.id === '2027-02-15')?.phase).toBe('peak');
    expect(data.weeks.find((week) => week.id === '2027-02-22')?.phase).toBe('taper');
    expect(data.weeks.find((week) => week.id === '2026-12-21')?.phase).toBe('cutback');
  });

  it('keeps body metrics and medical notes empty until the athlete enters them', () => {
    expect(data.profile.ageYears).toBeNull();
    expect(data.profile.heightCm).toBeNull();
    expect(data.profile.weightKg).toBeNull();
    expect(data.profile.injuryNotes).toBe('');
    expect(data.profile.guidanceNotes).toBe('');
    expect(data.profile.restrictions).toBe('');
    expect(data.profile.guidance).toBe('unknown');
    expect(data.profile.allowFourthRun).toBe(false);
  });

  it('keeps chip time and GPS time apart', () => {
    const greenham = data.raceResults.find((result) => result.name.includes('Greenham'));
    const newbury = data.raceResults.find((result) => result.name.includes('Newbury'));
    expect(greenham?.chipSeconds).toBe(44 * 60 + 30);
    expect(greenham?.gpsSeconds).toBe(43 * 60 + 53);
    expect(greenham?.chipSeconds).not.toBe(greenham?.gpsSeconds);
    expect(formatDuration(greenham?.chipSeconds ?? 0)).toBe('44:30');
    expect(formatDuration(greenham?.gpsSeconds ?? 0)).toBe('43:53');
    expect(newbury?.chipSeconds).toBeNull();
    expect(newbury?.gpsSeconds).toBe(44 * 60 + 59);
  });
});

describe('week mode, moves and mileage', () => {
  it('drops only the optional run when switching to two, and leaves a completed log alone', () => {
    const data = createInitialData();
    const week = '2026-12-14';
    const logged = data.sessions.map((session) =>
      session.id === `${week}-tue` ? { ...session, status: 'completed' as const } : session,
    );
    const keptLog = { id: 'log-1', actualMetres: 5_000 };
    const switched = setWeekMode(logged, week, 2);
    expect(switched.find((session) => session.id === `${week}-tue`)?.status).toBe('completed');
    expect(keptLog.actualMetres).toBe(5_000);

    const planned = setWeekMode(data.sessions, week, 2);
    expect(planned.find((session) => session.id === `${week}-tue`)).toMatchObject({
      status: 'skipped',
      skipReason: 'frequency',
    });
    expect(planned.find((session) => session.id === `${week}-wed`)?.status).toBe('planned');
    expect(planned.find((session) => session.id === `${week}-long`)?.status).toBe('planned');
    expect(plannedMetresFor(planned.filter((session) => session.weekId === week))).toBe(27_000);
    expect(modeChangeSummary(data.sessions, week, 2).join(' ')).toMatch(/optional|Easy/i);

    const userSkipped = data.sessions.map((session) =>
      session.id === `${week}-tue` ? { ...session, status: 'skipped' as const, skipReason: 'user' as const } : session,
    );
    const restored = setWeekMode(setWeekMode(planned, week, 3), week, 3);
    expect(restored.find((session) => session.id === `${week}-tue`)?.status).toBe('planned');
    expect(setWeekMode(userSkipped, week, 3).find((session) => session.id === `${week}-tue`)?.skipReason).toBe('user');
  });

  it('keeps the session id when a run moves across a week boundary and updates both summaries', () => {
    const data = createInitialData();
    const id = '2026-12-07-long';
    const beforeOld = summariseWeek('2026-12-07', data.sessions, [], [], 3);
    const beforeNew = summariseWeek('2026-12-14', data.sessions, [], [], 3);
    const moved = withMovedSession(data.sessions, id, '2026-12-14');
    const session = moved.find((item) => item.id === id);
    expect(session?.id).toBe(id);
    expect(session?.originalDate).toBe('2026-12-12');
    expect(session?.date).toBe('2026-12-14');
    expect(session?.weekId).toBe('2026-12-14');
    expect(session?.status).toBe('rescheduled');
    const afterOld = summariseWeek('2026-12-07', moved, [], [], 3);
    const afterNew = summariseWeek('2026-12-14', moved, [], [], 3);
    expect(beforeOld.plannedMetres - afterOld.plannedMetres).toBe(16_000);
    expect(afterNew.plannedMetres - beforeNew.plannedMetres).toBe(16_000);

    const log = [{ id: 'hist', sessionId: id, date: '2026-12-12', actualMetres: 15_000, elapsedSeconds: 5400 }];
    expect(log[0]?.sessionId).toBe(session?.id);
    const warnings = moveWarnings({
      session: data.sessions.find((item) => item.id === id)!,
      newDate: '2026-12-14',
      sessions: data.sessions,
      commitments: data.commitments,
      overrides: [],
    });
    expect(warnings.some((warning) => /tennis|coaching/i.test(warning))).toBe(true);

    const friday = moveWarnings({
      session: data.sessions.find((item) => item.id === '2026-12-07-wed')!,
      newDate: '2026-12-11',
      sessions: data.sessions,
      commitments: data.commitments,
      overrides: [],
    });
    expect(friday.some((warning) => /Friday/i.test(warning))).toBe(true);
  });

  it('does not count hiking kilometres as running, and blocks a fourth run unless asked', () => {
    const data = createInitialData();
    const hike = {
      id: 'hike',
      date: '2026-12-01',
      kind: 'hike' as const,
      durationMinutes: 120,
      intensity: 'moderate' as const,
      lowerBody: true,
      distanceMetres: 8_000,
    };
    const summary = summariseWeek('2026-11-30', data.sessions, [], [hike], 3);
    expect(summary.actualRunningMetres).toBe(0);
    expect(summary.crossTrainingMetres).toBe(8_000);
    expect(runningTotals([], [hike])).toEqual({ runningMetres: 0, crossMetres: 8_000 });
    expect(addOptionalEasyRun(data, '2026-12-04').ok).toBe(false);
    data.profile.allowFourthRun = true;
    const added = addOptionalEasyRun(data, '2026-12-04');
    expect(added.ok).toBe(true);
  });
});
