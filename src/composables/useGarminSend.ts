import { ref } from 'vue';
import { sessionsForGarminWeek } from '../domain/garminWeek';
import { sessionToGarminWorkout } from '../domain/garminWorkout';
import { formatUkDate, weekdayShort } from '../domain/format';
import { RUN_LABEL } from '../domain/labels';
import { sendGarminWorkouts, submitGarminCode, type GarminBatchResponse, type GarminSendPayload } from '../domain/sync/client';
import { usePlanner } from '../stores/planner';
import type { LocalDate, PlannedSession } from '../domain/types';

type SendStatus = '' | 'sending' | 'done' | 'error' | 'partial' | 'mfa';

type OkRow = Extract<Extract<GarminBatchResponse, { ok: true }>['results'][number], { ok: true }>;

export function useGarminSend() {
  const planner = usePlanner();
  const status = ref<SendStatus>('');
  const message = ref('');
  const lines = ref<string[]>([]);
  const mfaCode = ref('');
  const mfaMethod = ref('email');
  let retryIds: string[] | null = null;

  function connection(): { base: string; token: string } | null {
    const base = planner.data.sync.workerUrl.trim();
    const token = planner.data.sync.accessToken.trim();
    if (!base.startsWith('https://') || !token) {
      status.value = 'error';
      message.value = 'Add the worker URL and access token in Settings → Connections before sending.';
      lines.value = [];
      return null;
    }
    return { base, token };
  }

  async function deliver(targets: readonly PlannedSession[]): Promise<void> {
    const link = connection();
    if (!link) return;
    if (targets.length === 0) {
      status.value = 'error';
      message.value = 'This week has no planned runs to send. Rest days and skipped sessions are left out.';
      lines.value = [];
      return;
    }
    const items: GarminSendPayload[] = [];
    const localLines: string[] = [];
    for (const session of targets) {
      try {
        items.push(payloadFor(session));
      } catch (error) {
        localLines.push(`${labelFor(session)}: ${error instanceof Error ? error.message : 'This session could not be mapped.'}`);
      }
    }
    if (items.length === 0) {
      status.value = 'error';
      message.value = 'Nothing could be sent.';
      lines.value = localLines;
      return;
    }
    status.value = 'sending';
    message.value = '';
    lines.value = [];
    try {
      const result = await sendGarminWorkouts(link.base, link.token, items);
      if (!result.body.ok && result.body.code === 'mfa_required') {
        retryIds = targets.map((session) => session.id);
        status.value = 'mfa';
        mfaMethod.value = result.body.method || 'email';
        message.value = result.body.error;
        lines.value = localLines;
        return;
      }
      if (!result.body.ok) {
        status.value = 'error';
        message.value = result.body.error ?? 'Garmin send failed.';
        lines.value = localLines;
        return;
      }
      const sent = result.body.results;
      if (targets.length === 1 && localLines.length === 0 && sent.length === 1 && sent[0] && !sent[0].ok) {
        status.value = 'error';
        message.value = sent[0].error;
        lines.value = [];
        return;
      }
      const detail = [...localLines];
      let failed = localLines.length;
      let saved = 0;
      for (const row of sent) {
        const session = targets.find((item) => item.id === row.key);
        const label = session ? labelFor(session) : row.key;
        if (!row.ok) {
          failed += 1;
          detail.push(`${label}: ${row.error}`);
          continue;
        }
        saved += 1;
        planner.rememberGarmin(row.key, {
          workoutId: row.workoutId,
          scheduleId: row.workoutScheduleId,
          scheduledDate: row.date,
        });
        detail.push(describe(label, row, targets.length === 1 && localLines.length === 0));
      }
      const single = targets.length === 1 && localLines.length === 0 && sent.length === 1 && sent[0]?.ok;
      lines.value = single ? [] : detail;
      message.value = single ? (detail[0] ?? '') : failed === 0 ? `Sent ${saved}.` : `Sent ${saved}. ${failed} failed.`;
      status.value = failed === 0 ? 'done' : saved === 0 ? 'error' : 'partial';
    } catch {
      status.value = 'error';
      message.value = 'The worker could not be reached. Check the URL in Settings → Connections.';
      lines.value = localLines;
    }
  }

  async function sendSession(session: PlannedSession): Promise<void> {
    retryIds = null;
    await deliver([session]);
  }

  async function sendWeek(weekStart: LocalDate): Promise<void> {
    retryIds = null;
    await deliver(sessionsForGarminWeek(planner.data.sessions, weekStart));
  }

  async function afterMove(sessionId: string, previousDate: LocalDate): Promise<void> {
    const session = planner.data.sessions.find((item) => item.id === sessionId);
    if (!session?.garmin || session.date === previousDate) return;
    retryIds = null;
    await deliver([session]);
    if (status.value === 'error' || status.value === 'partial') {
      message.value = `Moved on the plan to ${formatUkDate(session.date)}. ${message.value}`;
    } else if (status.value === 'done') {
      message.value = `Moved on the plan. ${message.value}`;
    } else if (status.value === 'mfa') {
      message.value = `Moved on the plan to ${formatUkDate(session.date)}. ${message.value}`;
    }
  }

  async function submitCode(): Promise<void> {
    const link = connection();
    const code = mfaCode.value.trim();
    if (!link || !code) return;
    status.value = 'sending';
    try {
      await submitGarminCode(link.base, link.token, code);
    } catch (error) {
      status.value = 'mfa';
      message.value = error instanceof Error ? error.message : 'Garmin did not accept that verification code.';
      return;
    }
    mfaCode.value = '';
    const ids = retryIds ?? [];
    const targets = ids
      .map((id) => planner.data.sessions.find((session) => session.id === id))
      .filter((session): session is PlannedSession => session != null);
    await deliver(targets);
  }

  return { status, message, lines, mfaCode, mfaMethod, sendSession, sendWeek, afterMove, submitCode };
}

function payloadFor(session: PlannedSession): GarminSendPayload {
  return {
    key: session.id,
    workout: sessionToGarminWorkout(session),
    date: session.date,
    ...(session.garmin
      ? { workoutId: session.garmin.workoutId, scheduleId: session.garmin.scheduleId, scheduledDate: session.garmin.scheduledDate }
      : {}),
  };
}

function labelFor(session: PlannedSession): string {
  return `${weekdayShort(session.date)} ${RUN_LABEL[session.type]}`;
}

function describe(label: string, row: OkRow, single: boolean): string {
  const when = formatUkDate(row.date);
  if (row.replaced) {
    return single
      ? `The earlier Garmin workout was no longer there, so this send created a new one. Workout ${row.workoutId} is on ${when} in Garmin Connect. Sync the watch, or use Send to device in Garmin Connect.`
      : `${label}: the earlier workout was gone, so workout ${row.workoutId} was created for ${when}.`;
  }
  if (row.updated) {
    return single
      ? `Updated. Workout ${row.workoutId} is on ${when} in Garmin Connect. Sync the watch, or use Send to device in Garmin Connect.`
      : `${label}: updated workout ${row.workoutId} on ${when}.`;
  }
  return single
    ? `Sent. Workout ${row.workoutId} is on ${when} in Garmin Connect. Sync the watch, or use Send to device in Garmin Connect.`
    : `${label}: sent workout ${row.workoutId} on ${when}.`;
}
