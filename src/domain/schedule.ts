import { addDays, isWithin, weekStartMonday, weekdayIndex } from './dates';
import { formatKm, formatUkDate, weekdayLong } from './format';
import { RUN_LABEL } from './labels';
import { defaultPacePresets } from './pace';
import type {
  AppData,
  AvailabilityOverride,
  Commitment,
  CrossTrainingLog,
  LocalDate,
  PlannedSession,
  Priority,
  RunLog,
  WeekPlan,
} from './types';

const ACTIVE = new Set(['planned', 'rescheduled', 'completed', 'partial']);

export type WeekSummary = {
  weekStart: LocalDate;
  plannedMetres: number;
  actualRunningMetres: number;
  crossTrainingMetres: number;
  plannedRunCount: number;
  completedRunCount: number;
  minimumRuns: number;
  targetRuns: number;
};

export function sessionsOnDate(sessions: readonly PlannedSession[], date: LocalDate): PlannedSession[] {
  return sessions.filter((session) => session.date === date);
}

export function sessionsInWeek(sessions: readonly PlannedSession[], weekStart: LocalDate): PlannedSession[] {
  const end = addDays(weekStart, 6);
  return sessions.filter((session) => session.date >= weekStart && session.date <= end);
}

export function isCounted(session: PlannedSession): boolean {
  return ACTIVE.has(session.status);
}

export function plannedMetresFor(sessions: readonly PlannedSession[]): number {
  return sessions.reduce((sum, session) => {
    if (!isCounted(session)) return sum;
    return sum + (session.plannedMetres ?? 0);
  }, 0);
}

export function activeWeekStart(today: LocalDate, weeks: readonly WeekPlan[]): LocalDate {
  if (weeks.length === 0) return weekStartMonday(today);
  const first = weeks[0]?.weekStart ?? weekStartMonday(today);
  const last = weeks[weeks.length - 1]?.weekStart ?? first;
  if (today < first) return first;
  if (today > addDays(last, 6)) return last;
  return weekStartMonday(today);
}

export function nextSession(sessions: readonly PlannedSession[], today: LocalDate): PlannedSession | null {
  const upcoming = sessions
    .filter((session) => (session.status === 'planned' || session.status === 'rescheduled') && session.date >= today)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return priorityRank(a.priority) - priorityRank(b.priority);
    });
  return upcoming[0] ?? null;
}

function priorityRank(priority: Priority): number {
  return priority === 'core' ? 0 : 1;
}

export function setWeekMode(sessions: readonly PlannedSession[], weekId: string, mode: 2 | 3): PlannedSession[] {
  return sessions.map((session) => {
    if (session.weekId !== weekId || session.priority !== 'optional') return session;
    if (session.status === 'completed' || session.status === 'partial') return session;
    if (session.skipReason === 'user' || session.skipReason === 'safety' || session.skipReason === 'blocked') {
      return session;
    }
    if (mode === 2) {
      if (session.status === 'cancelled') return session;
      return { ...session, status: 'skipped', skipReason: 'frequency' };
    }
    if (session.status === 'skipped' && session.skipReason === 'frequency') {
      const status = session.date === session.originalDate ? 'planned' : 'rescheduled';
      const restored: PlannedSession = { ...session, status };
      delete restored.skipReason;
      return restored;
    }
    return session;
  });
}

export function modeChangeSummary(sessions: readonly PlannedSession[], weekId: string, mode: 2 | 3): string[] {
  const next = setWeekMode(sessions, weekId, mode);
  const lines: string[] = [];
  for (const before of sessions) {
    const after = next.find((session) => session.id === before.id);
    if (!after || after.status === before.status) continue;
    lines.push(
      `${weekdayLong(before.date)} ${formatUkDate(before.date)} ${RUN_LABEL[before.type]} ${formatKm(before.plannedMetres ?? 0)} km: ${before.status} → ${after.status}`,
    );
  }
  if (lines.length === 0) {
    lines.push(
      mode === 2
        ? 'No optional run left to remove this week. Completed logs stay as they are.'
        : 'Nothing to restore. A run you skipped yourself stays skipped.',
    );
  }
  return lines;
}

export function withMovedSession(
  sessions: readonly PlannedSession[],
  sessionId: string,
  newDate: LocalDate,
): PlannedSession[] {
  return sessions.map((session) => {
    if (session.id !== sessionId) return session;
    if (session.status === 'completed' || session.status === 'partial') return session;
    const weekId = weekStartMonday(newDate);
    const status = newDate === session.originalDate ? 'planned' : 'rescheduled';
    const moved: PlannedSession = { ...session, date: newDate, weekId, status, planVersion: session.planVersion + 1 };
    if (session.skipReason === 'frequency' || session.skipReason === 'user') delete moved.skipReason;
    return moved;
  });
}

const HARD_TYPES = new Set(['steady', 'threshold', 'marathon-pace', 'intervals', 'long', 'race']);

export function moveWarnings(args: {
  session: PlannedSession;
  newDate: LocalDate;
  sessions: readonly PlannedSession[];
  commitments: readonly Commitment[];
  overrides: readonly AvailabilityOverride[];
}): string[] {
  const warnings: string[] = [];
  const { session, newDate, sessions, commitments, overrides } = args;
  const others = sessions.filter((item) => item.id !== session.id && item.date === newDate && isCounted(item));
  if (others.length > 0) {
    warnings.push(`Another run is already on ${formatUkDate(newDate)}. Stacking two runs on one day is a conflict.`);
  }

  const dayBefore = addDays(newDate, -1);
  const dayAfter = addDays(newDate, 1);
  const neighbours = sessions.filter(
    (item) =>
      item.id !== session.id &&
      (item.date === dayBefore || item.date === dayAfter) &&
      isCounted(item) &&
      HARD_TYPES.has(item.type) &&
      HARD_TYPES.has(session.type),
  );
  if (neighbours.length > 0) {
    warnings.push('This sits next to another hard or long session.');
  }

  const weekday = weekdayIndex(newDate);
  if (weekday === 4 && HARD_TYPES.has(session.type) && session.type !== 'long') {
    const saturday = addDays(weekStartMonday(newDate), 5);
    const longSaturday = sessions.some(
      (item) => item.date === saturday && (item.type === 'long' || item.type === 'race') && isCounted(item),
    );
    if (longSaturday) {
      warnings.push('Friday would be a hard run immediately before the Saturday long run.');
    }
  }

  if (session.type === 'long' && weekday === 6) {
    warnings.push('Sunday long run: Monday is usually a coaching day. Leave room to recover into next week.');
  }

  for (const commitment of commitments) {
    const hits = commitment.date === newDate || (commitment.date === undefined && commitment.weekday === weekday);
    if (!hits) continue;
    const load = commitment.intensity === 'unknown' ? 'load varies' : `${commitment.intensity} intensity`;
    warnings.push(`${commitment.label} is on this day (${load}). Coaching and padel are not automatically easy.`);
    if (commitment.blocksRunning) warnings.push(`${commitment.label} is marked as blocking a run.`);
  }

  for (const override of overrides) {
    if (isWithin(newDate, override.start, override.end)) {
      warnings.push(`${override.kind} block ${formatUkDate(override.start)}–${formatUkDate(override.end)}. Treat it as a cutback, not a week to catch up.`);
    }
  }

  return warnings;
}

export function summariseWeek(
  weekStart: LocalDate,
  sessions: readonly PlannedSession[],
  logs: readonly RunLog[],
  crossTraining: readonly CrossTrainingLog[],
  targetRuns: number,
  minimumRuns = 2,
): WeekSummary {
  const end = addDays(weekStart, 6);
  const inWeek = sessionsInWeek(sessions, weekStart);
  const planned = inWeek.filter(isCounted);
  const weekLogs = logs.filter((log) => log.date >= weekStart && log.date <= end);
  const cross = crossTraining.filter((item) => item.date >= weekStart && item.date <= end);
  return {
    weekStart,
    plannedMetres: planned.reduce((sum, session) => sum + (session.plannedMetres ?? 0), 0),
    actualRunningMetres: weekLogs.reduce((sum, log) => sum + log.actualMetres, 0),
    crossTrainingMetres: cross.reduce((sum, item) => sum + (item.distanceMetres ?? 0), 0),
    plannedRunCount: planned.length,
    completedRunCount: weekLogs.length,
    minimumRuns,
    targetRuns,
  };
}

export function runningTotals(logs: readonly RunLog[], crossTraining: readonly CrossTrainingLog[]): {
  runningMetres: number;
  crossMetres: number;
} {
  return {
    runningMetres: logs.reduce((sum, log) => sum + log.actualMetres, 0),
    crossMetres: crossTraining.reduce((sum, item) => sum + (item.distanceMetres ?? 0), 0),
  };
}

export function addOptionalEasyRun(
  data: Pick<AppData, 'profile' | 'sessions'>,
  date: LocalDate,
): { ok: true; session: PlannedSession } | { ok: false; reason: string } {
  if (!data.profile.allowFourthRun) {
    return { ok: false, reason: 'A fourth run stays off until you turn it on in settings. Two priority runs and an optional easy run are the default.' };
  }
  const weekStart = weekStartMonday(date);
  const active = sessionsInWeek(data.sessions, weekStart).filter(isCounted);
  if (active.length >= 4) return { ok: false, reason: 'This week already has four runs.' };
  if (active.some((session) => session.date === date)) return { ok: false, reason: 'There is already a run on that day.' };
  const presets = data.profile.pacePresets ?? defaultPacePresets();
  const metres = 5000;
  const session: PlannedSession = {
    id: `extra-${date}`,
    date,
    originalDate: date,
    weekId: weekStart,
    type: 'easy',
    priority: 'optional',
    status: 'planned',
    plannedMetres: metres,
    distanceIsEstimate: false,
    purpose: 'Extra easy run you asked for. It is not a quality session and it is not expected.',
    planVersion: 1,
    steps: [
      {
        id: `extra-${date}-easy`,
        kind: 'easy',
        duration: { kind: 'distance', metres },
        pace: presets.easy.pace,
        rpe: presets.easy.rpe,
        notes: 'Keep it genuinely easy.',
      },
    ],
  };
  return { ok: true, session };
}

export function weekTarget(week: WeekPlan | undefined, preferred: 2 | 3): number {
  return week?.mode ?? preferred;
}
