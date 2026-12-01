import type { PlannedSession, RunLog, SessionStatus } from './types';
import type { WorkoutBlock, WorkoutStep } from './types';

/** Seconds implied by the planned steps. Distance steps use the step's pace midpoint, or 5:30/km. */
export function estimatedSessionSeconds(session: PlannedSession): number {
  let seconds = 0;
  const add = (step: WorkoutStep): void => {
    if (step.duration.kind === 'time') seconds += step.duration.seconds;
    else if (step.duration.kind === 'distance') {
      const pace = step.pace ? (step.pace.fastSecPerKm + step.pace.slowSecPerKm) / 2 : 330;
      seconds += (step.duration.metres / 1000) * pace;
    }
  };
  const walk = (block: WorkoutBlock): void => {
    if (block.kind !== 'repeat') {
      add(block);
      return;
    }
    for (let rep = 0; rep < Math.max(0, block.count); rep += 1) {
      const omit = block.omitFinalRecovery && rep === block.count - 1;
      for (const step of block.steps) {
        if (omit && step.kind === 'recovery') continue;
        add(step);
      }
    }
  };
  for (const block of session.steps) walk(block);
  return Math.max(0, Math.round(seconds));
}

export function isDone(session: PlannedSession): boolean {
  return session.status === 'completed' || session.status === 'partial';
}

function restoredStatus(session: PlannedSession): SessionStatus {
  if (session.skipReason === 'frequency') return 'skipped';
  if (session.date !== session.originalDate) return 'rescheduled';
  return 'planned';
}

/**
 * Mark a session done using its planned distance and estimated duration.
 * An existing log is left as-is so a hand-entered actual is not overwritten.
 * Planned distance on the session is never changed.
 */
export function tickSession(
  sessions: readonly PlannedSession[],
  logs: readonly RunLog[],
  sessionId: string,
  logId: string,
): { sessions: PlannedSession[]; logs: RunLog[] } {
  const session = sessions.find((item) => item.id === sessionId);
  if (!session || session.status === 'cancelled' || isDone(session)) {
    return { sessions: [...sessions], logs: [...logs] };
  }
  const hasLog = logs.some((log) => log.sessionId === sessionId);
  const nextLogs = hasLog
    ? [...logs]
    : [
        ...logs,
        {
          id: logId,
          sessionId,
          date: session.date,
          actualMetres: session.plannedMetres ?? 0,
          elapsedSeconds: estimatedSessionSeconds(session),
          autoCompleted: true,
        },
      ];
  return {
    sessions: sessions.map((item) => (item.id === sessionId ? { ...item, status: 'completed' } : item)),
    logs: nextLogs,
  };
}

/**
 * Clear the done mark. A tick-created log is removed. A log the athlete edited stays,
 * so actual history is not erased, while the session returns to planned, moved, or skipped.
 */
export function untickSession(
  sessions: readonly PlannedSession[],
  logs: readonly RunLog[],
  sessionId: string,
): { sessions: PlannedSession[]; logs: RunLog[] } {
  const session = sessions.find((item) => item.id === sessionId);
  if (!session || !isDone(session)) {
    return { sessions: [...sessions], logs: [...logs] };
  }
  const nextLogs = logs.filter((log) => !(log.sessionId === sessionId && log.autoCompleted === true));
  const status = restoredStatus(session);
  return {
    sessions: sessions.map((item) => (item.id === sessionId ? { ...item, status } : item)),
    logs: nextLogs,
  };
}
