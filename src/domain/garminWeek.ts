import { sessionsInWeek } from './schedule';
import type { LocalDate, PlannedSession } from './types';

/** Planned and moved runs only. Rest days have no session. Skipped and cancelled runs stay off the watch. */
export function sessionsForGarminWeek(sessions: readonly PlannedSession[], weekStart: LocalDate): PlannedSession[] {
  return sessionsInWeek(sessions, weekStart)
    .filter((session) => session.steps.length > 0 && (session.status === 'planned' || session.status === 'rescheduled'))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
}
