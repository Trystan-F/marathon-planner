import { daysBetween } from '../dates';
import type { LocalDate, PlannedSession, RunLog, SessionStatus } from '../types';
import type { ActivityApplication, MatchSuggestion, StoredActivity } from './activity';

const RUN_SPORT = /run|trail|treadmill|track/i;
/** How far a missed or still-planned session can sit from the run before it is not offered. */
const NEARBY_DAYS = 3;

export function suggestMatches(
  activities: readonly StoredActivity[],
  sessions: readonly PlannedSession[],
  applications: readonly ActivityApplication[],
  dismissed: readonly string[],
): MatchSuggestion[] {
  const usedSessions = new Set(
    applications.filter((item) => !item.undone).map((item) => item.sessionId),
  );
  const dismissedSet = new Set(dismissed);
  const runs = activities
    .filter((activity) => isRunning(activity) && (activity.distanceMetres ?? 0) > 0)
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (b.distanceMetres ?? 0) - (a.distanceMetres ?? 0)));
  const suggestions: MatchSuggestion[] = [];
  for (const activity of runs) {
    if (applications.some((item) => item.activityId === activity.id && !item.undone)) continue;
    const sameDay = sessions.filter(
      (session) =>
        session.date === activity.date &&
        session.status !== 'cancelled' &&
        !usedSessions.has(session.id),
    );
    let session = closestSession(sameDay, activity.distanceMetres ?? 0);
    let dayGap = 0;
    if (!session) {
      const nearby = sessions.filter((item) => {
        if (usedSessions.has(item.id) || !isOpenSession(item)) return false;
        const gap = Math.abs(daysBetween(item.date, activity.date));
        return gap >= 1 && gap <= NEARBY_DAYS;
      });
      session = closestNearby(nearby, activity);
      if (session) dayGap = daysBetween(session.date, activity.date);
    }
    if (!session) continue;
    const key = matchKey(activity.id, session.id);
    if (dismissedSet.has(key)) continue;
    usedSessions.add(session.id);
    suggestions.push({ activity, session, plannedMetres: session.plannedMetres ?? null, dayGap });
  }
  return suggestions;
}

export function matchKey(activityId: string, sessionId: string): string {
  return `${activityId}:${sessionId}`;
}

export function applyActivityMatch(input: {
  sessions: readonly PlannedSession[];
  logs: readonly RunLog[];
  activity: StoredActivity;
  sessionId: string;
  logId: string;
  at: string;
  applicationId: string;
}): { sessions: PlannedSession[]; logs: RunLog[]; application: ActivityApplication } | null {
  const session = input.sessions.find((item) => item.id === input.sessionId);
  if (!session || session.status === 'cancelled') return null;
  const previous = input.logs.find((log) => log.sessionId === session.id) ?? null;
  const distance = input.activity.distanceMetres ?? previous?.actualMetres ?? 0;
  const seconds = input.activity.durationSeconds ?? previous?.elapsedSeconds ?? 0;
  const planned = session.plannedMetres ?? 0;
  const status: SessionStatus = planned > 0 && distance < planned * 0.8 ? 'partial' : 'completed';
  const log: RunLog = {
    ...(previous ?? {
      id: input.logId,
      sessionId: session.id,
      date: session.date,
      actualMetres: distance,
      elapsedSeconds: seconds,
    }),
    id: previous?.id ?? input.logId,
    sessionId: session.id,
    date: session.date,
    actualMetres: distance,
    elapsedSeconds: seconds,
    autoCompleted: false,
  };
  if (input.activity.averageHr != null) log.averageHR = input.activity.averageHr;
  if (input.activity.maxHr != null) log.maxHR = input.activity.maxHr;
  if (input.activity.splits && input.activity.splits.length > 0) {
    log.reps = input.activity.splits.map((split) => ({
      metres: split.distanceMetres,
      seconds: split.elapsedSeconds,
      ...(split.paceSecPerKm != null ? { notes: `${split.paceSecPerKm} s/km` } : {}),
    }));
  }
  const note = `Imported ${input.activity.source} ${input.activity.name}. Planned distance was left unchanged.`;
  log.notes = previous?.notes ? `${previous.notes} ${note}` : note;
  const logs = previous
    ? input.logs.map((item) => (item.id === previous.id ? log : item))
    : [...input.logs, log];
  return {
    sessions: input.sessions.map((item) => (item.id === session.id ? { ...item, status, plannedMetres: item.plannedMetres } : item)),
    logs,
    application: {
      id: input.applicationId,
      activityId: input.activity.id,
      sessionId: session.id,
      at: input.at,
      previousStatus: session.status,
      previousLog: previous ? { ...previous } : null,
      logId: log.id,
      undone: false,
    },
  };
}

export function undoActivityApplication(
  sessions: readonly PlannedSession[],
  logs: readonly RunLog[],
  application: ActivityApplication,
): { sessions: PlannedSession[]; logs: RunLog[] } {
  const nextSessions = sessions.map((session) =>
    session.id === application.sessionId ? { ...session, status: application.previousStatus } : session,
  );
  const logsWithout = logs.filter((log) => log.id !== application.logId);
  const nextLogs = application.previousLog ? [...logsWithout.filter((log) => log.id !== application.previousLog?.id), { ...application.previousLog }] : logsWithout;
  return { sessions: nextSessions, logs: nextLogs };
}

function isOpenSession(session: PlannedSession): boolean {
  return session.status === 'planned' || session.status === 'skipped' || session.status === 'rescheduled';
}

function closestSession(sessions: readonly PlannedSession[], metres: number): PlannedSession | null {
  if (sessions.length === 0) return null;
  return [...sessions].sort((a, b) => {
    const gapA = Math.abs((a.plannedMetres ?? metres) - metres);
    const gapB = Math.abs((b.plannedMetres ?? metres) - metres);
    return gapA - gapB;
  })[0] ?? null;
}

function closestNearby(sessions: readonly PlannedSession[], activity: StoredActivity): PlannedSession | null {
  if (sessions.length === 0) return null;
  const metres = activity.distanceMetres ?? 0;
  return [...sessions].sort((a, b) => {
    const dayA = Math.abs(daysBetween(a.date, activity.date));
    const dayB = Math.abs(daysBetween(b.date, activity.date));
    if (dayA !== dayB) return dayA - dayB;
    const gapA = Math.abs((a.plannedMetres ?? metres) - metres);
    const gapB = Math.abs((b.plannedMetres ?? metres) - metres);
    if (gapA !== gapB) return gapA - gapB;
    if (a.priority !== b.priority) return a.priority === 'core' ? -1 : 1;
    return a.id < b.id ? -1 : 1;
  })[0] ?? null;
}

export function isRunning(activity: StoredActivity): boolean {
  if (activity.kind === 'run') return true;
  return activity.kind !== 'cycle' && activity.kind !== 'sleep' && RUN_SPORT.test(`${activity.sport} ${activity.name}`);
}

export function runsOn(activities: readonly StoredActivity[], date: LocalDate): StoredActivity[] {
  return activities.filter((activity) => activity.date === date && isRunning(activity));
}
