import { addDays } from './dates';
import { formatKm, formatPaceWithSpeed } from './format';
import { paceSecondsPerKm } from './pace';
import type { EngineInput } from './adapt';
import { lastToleratedLongRun } from './adapt';
import type { LocalDate } from './types';

export type Readiness = {
  status: 'held' | 'building' | 'steady' | 'caution' | 'race-week';
  headline: string;
  detail: string;
  missing: string[];
};

export function assessReadiness(input: EngineInput): Readiness {
  const missing: string[] = [];
  if (input.logs.length === 0) missing.push('No runs logged yet.');
  if (!input.logs.some((log) => log.rpe != null)) missing.push('No effort (RPE) on a logged run.');
  if (!input.logs.some((log) => input.sessions.find((session) => session.id === log.sessionId)?.type === 'long')) {
    missing.push('No long run logged. The recent-history distance is only a starting figure.');
  }
  if (input.profile.guidance === 'unknown' || input.profile.guidance === 'pending') {
    missing.push('Clinician guidance is not confirmed.');
  }
  if (input.profile.gelCarbGrams == null) missing.push('Gel carbohydrate is blank, so fuel counts stay incomplete.');

  const tolerated = lastToleratedLongRun(input);
  const guidanceHeld = input.profile.guidance !== 'cleared';
  const raceWeek = input.weeks.some(
    (week) => week.phase === 'race' && input.today >= week.weekStart && input.today <= addDays(week.weekStart, 6),
  );

  if (guidanceHeld && input.profile.guidance === 'not-cleared') {
    return {
      status: 'held',
      headline: 'Training is held to what you have been told is allowed.',
      detail: input.profile.restrictions.trim() || 'Guidance is marked not cleared. The planner will not progress hard or long work.',
      missing,
    };
  }
  if (guidanceHeld) {
    return {
      status: 'held',
      headline: 'Strenuous progression waits on clinician guidance.',
      detail: 'Easy plans and logging still work. Hard sessions and long-run jumps stay suggestions until you record a clearance.',
      missing,
    };
  }
  if (raceWeek) {
    return {
      status: 'race-week',
      headline: 'Race week. Keep what is fresh and do not add work.',
      detail: 'The time goal is a plan for the day, not a result the calendar can guarantee.',
      missing,
    };
  }

  const recentLong = tolerated?.source === 'log' ? tolerated.metres : null;
  const shortHistory = recentLong != null && recentLong < 18000 && input.today >= '2027-02-01';
  if (shortHistory || missing.includes('No long run logged. The recent-history distance is only a starting figure.')) {
    return {
      status: 'building',
      headline: 'Endurance is still being built from what you have actually run.',
      detail: recentLong != null
        ? `The longest tolerated long run on record is ${formatKm(recentLong)} km. Later baseline distances stay conditional.`
        : 'Log a long run before treating the baseline distances as something you have absorbed.',
      missing,
    };
  }

  const tired = input.logs.some((log) => log.date >= addDays(input.today, -14) && ((log.rpe ?? 0) >= 8 || log.feel === 'struggling'));
  if (tired) {
    return {
      status: 'caution',
      headline: 'Recent runs have been very hard. Hold or repeat before you add distance.',
      detail: 'A fast split or a low average pace does not by itself mean the next week should be bigger.',
      missing,
    };
  }

  return {
    status: 'steady',
    headline: 'The block is progressing from completed work, not from the calendar alone.',
    detail: 'Keep the two priority runs, treat the third as optional, and practise fuel on the long runs you are already doing.',
    missing,
  };
}

export type ComparableEasy = {
  date: LocalDate;
  paceLabel: string;
  averageHR: number | null;
  rpe: number | null;
  caveat: string;
};

export function comparableEasyRuns(input: EngineInput, caveat: string): ComparableEasy[] {
  return input.logs
    .filter((log) => {
      const session = input.sessions.find((item) => item.id === log.sessionId);
      const easy = session ? session.type === 'easy' || session.type === 'long' || session.type === 'recovery' : log.actualMetres >= 5000;
      return easy && log.elapsedSeconds > 0;
    })
    .map((log) => {
      const pace = paceSecondsPerKm(log.elapsedSeconds, log.actualMetres);
      return {
        date: log.date,
        paceLabel: pace == null ? '—' : formatPaceWithSpeed(pace),
        averageHR: log.averageHR ?? null,
        rpe: log.rpe ?? null,
        caveat,
      };
    });
}
