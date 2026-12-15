import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { applyProposal, evaluate, findActiveFlags, toEngineInput, undoChange } from '../domain/adapt';
import { parseBackup } from '../domain/backup';
import { addDays, todayIso, weekStartMonday } from '../domain/dates';
import { formatKm } from '../domain/format';
import { uid } from '../domain/ids';
import { createInitialData } from '../domain/initial';
import { assessReadiness } from '../domain/readiness';
import { tickSession, untickSession } from '../domain/completion';
import type { ImportFile } from '../domain/imports/activity';
import { applyActivityMatch, matchKey, suggestMatches, undoActivityApplication } from '../domain/imports/match';
import { mergeActivities } from '../domain/imports/merge';
import { assignDefaultShoe } from '../domain/shoes';
import { buildAddedRun, distanceEditAllowed, rescaleSessionDistance, type AddedRunType } from '../domain/sessionEdit';
import { applyEditedSteps } from '../domain/stepEdit';
import { addOptionalEasyRun, moveWarnings, setWeekMode } from '../domain/schedule';
import { applySyncResult } from '../domain/sync/apply';
import { disconnectProvider, pullSync, startWhoopConnect, submitGarminCode } from '../domain/sync/client';
import { createBrowserStore, readAppData, writeAppData, type KeyValueStore } from '../domain/storage';
import type {
  AppData,
  AvailabilityOverride,
  Commitment,
  CrossTrainingLog,
  ExerciseGuidance,
  LocalDate,
  PlanChange,
  Proposal,
  RaceResult,
  RunLog,
  WorkoutBlock,
} from '../domain/types';

function clonePlain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

let kv: KeyValueStore | null = null;

export function setPlannerStorage(store: KeyValueStore): void {
  kv = store;
}

function bucket(): KeyValueStore {
  if (!kv) kv = createBrowserStore();
  return kv;
}

export type OnboardingInput = {
  displayName: string;
  raceName: string;
  raceDate: LocalDate;
  distanceMetres: number;
  primaryGoalSeconds: number;
  secondaryGoalSeconds: number;
  fallbackGoalSeconds: number;
  fallbackLabel: string;
  guidance: ExerciseGuidance;
  guidanceNotes: string;
  restrictions: string;
  ageYears: number | null;
  heightCm: number | null;
  weightKg: number | null;
  preferredRunsPerWeek: 2 | 3;
  recentToleratedLongRunMetres: number | null;
};

export const usePlanner = defineStore('planner', () => {
  const data = ref<AppData>(createInitialData());
  const hydrated = ref(false);
  const syncing = ref(false);
  const syncMessage = ref<string | null>(null);
  const persistError = ref<string | null>(null);
  const corrupt = ref(false);
  const today = computed(() => todayIso());
  let allowPersist = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const engineInput = computed(() => toEngineInput(data.value, today.value));
  const proposals = computed(() =>
    evaluate(engineInput.value).filter(
      (item) => item.rule === 'safety' || !data.value.dismissedProposalIds.includes(item.id),
    ),
  );
  const flags = computed(() => findActiveFlags(engineInput.value));
  const readiness = computed(() => assessReadiness(engineInput.value));
  const activityMatches = computed(() =>
    suggestMatches(
      data.value.activities,
      data.value.sessions,
      data.value.activityApplications,
      data.value.dismissedActivityMatches,
    ),
  );

  watch(
    data,
    () => {
      if (!allowPersist) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        void flush();
      }, 200);
    },
    { deep: true },
  );

  async function flush(): Promise<void> {
    clearTimeout(timer);
    if (!allowPersist) return;
    try {
      await writeAppData(bucket(), clonePlain(data.value));
      persistError.value = null;
    } catch {
      persistError.value = 'Could not save on this device. The latest edit is still on screen.';
    }
  }

  async function hydrate(): Promise<void> {
    const result = await readAppData(bucket());
    if (result.status === 'ok') data.value = result.data;
    if (result.status === 'invalid') {
      corrupt.value = true;
      persistError.value = `Saved data could not be read (${result.error}). It has been left in place.`;
      hydrated.value = true;
      allowPersist = false;
      return;
    }
    hydrated.value = true;
    allowPersist = true;
  }

  function remember(
    summary: string,
    reason: string,
    snapshots: PlanChange['sessionSnapshots'],
    raceSnapshot?: AppData['race'],
    addedSessionIds?: string[],
  ): void {
    data.value.changes.unshift({
      id: uid('change'),
      at: new Date().toISOString(),
      summary,
      reason,
      sessionSnapshots: snapshots.map((session) => clonePlain(session)),
      ...(raceSnapshot ? { raceSnapshot: clonePlain(raceSnapshot) } : {}),
      ...(addedSessionIds && addedSessionIds.length > 0 ? { addedSessionIds: [...addedSessionIds] } : {}),
      undone: false,
    });
  }

  function completeOnboarding(input: OnboardingInput): void {
    data.value.profile.displayName = input.displayName.trim();
    data.value.profile.guidance = input.guidance;
    data.value.profile.guidanceNotes = input.guidanceNotes.trim();
    data.value.profile.restrictions = input.restrictions.trim();
    data.value.profile.ageYears = input.ageYears;
    data.value.profile.heightCm = input.heightCm;
    data.value.profile.weightKg = input.weightKg;
    data.value.profile.preferredRunsPerWeek = input.preferredRunsPerWeek;
    data.value.profile.recentToleratedLongRunMetres = input.recentToleratedLongRunMetres;
    data.value.race.name = input.raceName.trim() || 'First marathon';
    data.value.race.date = input.raceDate;
    data.value.race.distanceMetres = input.distanceMetres;
    data.value.race.primaryGoalSeconds = input.primaryGoalSeconds;
    data.value.race.secondaryGoalSeconds = input.secondaryGoalSeconds;
    data.value.race.fallbackGoalSeconds = input.fallbackGoalSeconds;
    data.value.race.fallbackLabel = input.fallbackLabel.trim() || 'A healthy finish';
    for (const week of data.value.weeks) {
      if (addDays(week.weekStart, 6) < today.value) continue;
      week.mode = input.preferredRunsPerWeek;
      data.value.sessions = setWeekMode(data.value.sessions, week.id, input.preferredRunsPerWeek);
    }
    data.value.onboarded = true;
  }

  function setMode(weekId: string, mode: 2 | 3): void {
    const week = data.value.weeks.find((item) => item.id === weekId);
    const before = data.value.sessions.filter((session) => session.weekId === weekId).map((session) => clonePlain(session));
    if (week) week.mode = mode;
    data.value.sessions = setWeekMode(data.value.sessions, weekId, mode);
    remember(`Set ${weekId} to ${mode} runs`, 'You chose the week frequency.', before);
  }

  function moveSession(sessionId: string, date: LocalDate): void {
    const current = data.value.sessions.find((session) => session.id === sessionId);
    if (!current || current.status === 'completed' || current.status === 'partial') return;
    const before = clonePlain(current);
    const weekId = weekStartMonday(date);
    current.date = date;
    current.weekId = weekId;
    current.status = date === current.originalDate ? 'planned' : 'rescheduled';
    current.planVersion += 1;
    if (current.skipReason === 'frequency' || current.skipReason === 'user') delete current.skipReason;
    remember(`Moved ${before.date} to ${date}`, 'You moved the session.', [before]);
  }

  function skipSession(sessionId: string): void {
    const current = data.value.sessions.find((session) => session.id === sessionId);
    if (!current || current.status === 'completed' || current.status === 'partial') return;
    const before = clonePlain(current);
    current.status = 'skipped';
    current.skipReason = 'user';
    current.planVersion += 1;
    remember(`Skipped ${before.date}`, 'You skipped the session. Its distance is not added to another day.', [before]);
  }

  function updateNotes(sessionId: string, notes: string): void {
    const current = data.value.sessions.find((session) => session.id === sessionId);
    if (!current) return;
    current.notes = notes;
  }

  function setDone(sessionId: string, done: boolean): void {
    const result = done
      ? tickSession(data.value.sessions, data.value.logs, sessionId, uid('log'))
      : untickSession(data.value.sessions, data.value.logs, sessionId);
    data.value.sessions = result.sessions;
    data.value.logs = result.logs;
  }

  function saveLog(entry: RunLog, sessionStatus?: 'completed' | 'partial'): void {
    const index = data.value.logs.findIndex((log) => log.id === entry.id);
    if (index >= 0) data.value.logs[index] = entry;
    else data.value.logs.push(entry);
    if (entry.sessionId && sessionStatus) {
      const session = data.value.sessions.find((item) => item.id === entry.sessionId);
      if (session) session.status = sessionStatus;
    }
  }

  function deleteLog(logId: string): void {
    data.value.logs = data.value.logs.filter((log) => log.id !== logId);
  }

  function apply(item: Proposal): void {
    const beforeRace = clonePlain(data.value.race);
    if (item.goalReview?.suggestedGoalSeconds != null && item.changes.length === 0) {
      data.value.race.primaryGoalSeconds = item.goalReview.suggestedGoalSeconds;
    }
    const result = applyProposal(data.value.sessions, item, new Date().toISOString());
    data.value.sessions = result.sessions;
    if (item.goalReview?.suggestedGoalSeconds != null && item.changes.length === 0) {
      result.change.raceSnapshot = beforeRace;
    }
    data.value.changes.unshift(result.change);
    if (!data.value.dismissedProposalIds.includes(item.id)) data.value.dismissedProposalIds.push(item.id);
  }

  function dismiss(proposalId: string): void {
    if (!data.value.dismissedProposalIds.includes(proposalId)) data.value.dismissedProposalIds.push(proposalId);
  }

  function undo(changeId: string): void {
    const change = data.value.changes.find((item) => item.id === changeId);
    if (!change || change.undone) return;
    data.value.sessions = undoChange(data.value.sessions, change, today.value, data.value.logs);
    if (change.raceSnapshot) data.value.race = clonePlain(change.raceSnapshot);
    change.undone = true;
    if (change.proposalId) {
      data.value.dismissedProposalIds = data.value.dismissedProposalIds.filter((id) => id !== change.proposalId);
    }
  }

  function addOverride(override: AvailabilityOverride): void {
    data.value.overrides.push(override);
  }

  function removeOverride(id: string): void {
    data.value.overrides = data.value.overrides.filter((item) => item.id !== id);
  }

  function addCross(entry: CrossTrainingLog): void {
    data.value.crossTraining.push(entry);
  }

  function removeCross(id: string): void {
    data.value.crossTraining = data.value.crossTraining.filter((item) => item.id !== id);
  }

  async function importActivityFiles(files: readonly ImportFile[]): Promise<{ added: number; updated: number; skipped: number; warnings: string[] }> {
    const { readImportFiles } = await import('../domain/imports/readFiles');
    const result = await readImportFiles(files, (key) => uid(`act-${key.slice(0, 24)}`));
    const merged = mergeActivities(data.value.activities, result.activities);
    data.value.activities = assignDefaultShoe(merged.activities, data.value.profile.defaultShoeId);
    return { added: merged.added, updated: merged.updated, skipped: merged.skipped, warnings: result.warnings };
  }

  function confirmActivityMatch(activityId: string, sessionId: string): string | null {
    const activity = data.value.activities.find((item) => item.id === activityId);
    if (!activity) return 'That activity is not on this device.';
    const before = data.value.sessions.find((item) => item.id === sessionId)?.plannedMetres;
    const applied = applyActivityMatch({
      sessions: data.value.sessions,
      logs: data.value.logs,
      activity,
      sessionId,
      logId: uid('log'),
      at: new Date().toISOString(),
      applicationId: uid('link'),
    });
    if (!applied) return 'That session cannot take this run.';
    const after = applied.sessions.find((item) => item.id === sessionId)?.plannedMetres;
    if (before !== after) return 'The planned distance would have changed, so nothing was saved.';
    data.value.sessions = applied.sessions;
    data.value.logs = applied.logs;
    data.value.activityApplications.unshift(applied.application);
    return null;
  }

  function dismissActivityMatch(activityId: string, sessionId: string): void {
    const key = matchKey(activityId, sessionId);
    if (!data.value.dismissedActivityMatches.includes(key)) data.value.dismissedActivityMatches.push(key);
  }

  function undoActivityMatch(applicationId: string): void {
    const application = data.value.activityApplications.find((item) => item.id === applicationId);
    if (!application || application.undone) return;
    const restored = undoActivityApplication(data.value.sessions, data.value.logs, application);
    data.value.sessions = restored.sessions;
    data.value.logs = restored.logs;
    application.undone = true;
  }

  function addCommitment(entry: Commitment): void {
    data.value.commitments.push(entry);
  }

  function removeCommitment(id: string): void {
    data.value.commitments = data.value.commitments.filter((item) => item.id !== id);
  }

  function addResult(entry: RaceResult): void {
    data.value.raceResults.push(entry);
  }

  function removeResult(id: string): void {
    data.value.raceResults = data.value.raceResults.filter((item) => item.id !== id);
  }

  function addFourth(date: LocalDate): string | null {
    const result = addOptionalEasyRun(data.value, date);
    if (!result.ok) return result.reason;
    result.session.id = uid('extra');
    data.value.sessions.push(result.session);
    remember(
      `Added an optional easy run on ${date}`,
      'You added an extra easy run. It is not expected, and it is not catch-up mileage.',
      [],
      undefined,
      [result.session.id],
    );
    return null;
  }

  function setSessionDistance(sessionId: string, metres: number): string | null {
    const current = data.value.sessions.find((session) => session.id === sessionId);
    if (!current) return 'That session is not on this device.';
    const allowed = distanceEditAllowed(current, today.value, data.value.logs);
    if (!allowed.ok) return allowed.reason;
    const scaled = rescaleSessionDistance(current, metres);
    if (!scaled.ok) return scaled.reason;
    const before = clonePlain(current);
    const index = data.value.sessions.findIndex((session) => session.id === sessionId);
    data.value.sessions[index] = scaled.session;
    remember(
      `Changed ${before.date} from ${formatKm(before.plannedMetres ?? 0)} km to ${formatKm(metres)} km`,
      'You changed the planned distance. Logged runs were left as they are. If this session is already on Garmin, send it again. Nothing was pushed.',
      [before],
    );
    return null;
  }

  function setSessionSteps(sessionId: string, steps: readonly WorkoutBlock[]): string | null {
    const current = data.value.sessions.find((session) => session.id === sessionId);
    if (!current) return 'That session is not on this device.';
    const allowed = distanceEditAllowed(current, today.value, data.value.logs);
    if (!allowed.ok) return allowed.reason;
    const edited = applyEditedSteps(current, steps);
    if (!edited.ok) return edited.reason;
    const before = clonePlain(current);
    const index = data.value.sessions.findIndex((session) => session.id === sessionId);
    data.value.sessions[index] = edited.session;
    remember(
      `Edited the steps on ${before.date}`,
      'You edited the steps. Logged runs were left as they are. If this session is already on Garmin, send it again. Nothing was pushed.',
      [before],
    );
    return null;
  }

  function addPlannedRun(
    input: { date: LocalDate; type: AddedRunType; metres: number; notes?: string },
    anyway: boolean,
  ): { ok: true } | { ok: false; reason: string; warnings?: string[] } {
    const id = uid('added');
    const built = buildAddedRun({
      id,
      date: input.date,
      type: input.type,
      metres: input.metres,
      notes: input.notes,
      presets: data.value.profile.pacePresets,
    });
    if (!built.ok) return { ok: false, reason: built.reason };
    const warnings = moveWarnings({
      session: built.session,
      newDate: input.date,
      sessions: data.value.sessions,
      commitments: data.value.commitments,
      overrides: data.value.overrides,
    });
    if (warnings.length > 0 && !anyway) return { ok: false, reason: warnings[0] ?? 'Check this day first.', warnings };
    data.value.sessions.push(built.session);
    remember(
      `Added a ${built.session.type} run on ${input.date}`,
      'You added a run. It is not catch-up mileage from a missed session.',
      [],
      undefined,
      [built.session.id],
    );
    return { ok: true };
  }

  function deleteAddedRun(sessionId: string): string | null {
    const current = data.value.sessions.find((session) => session.id === sessionId);
    if (!current) return 'That session is not on this device.';
    if (!current.userAdded) return 'Only a run you added can be removed. Skip a planned session instead of deleting it.';
    const allowed = distanceEditAllowed(current, today.value, data.value.logs);
    if (!allowed.ok) return allowed.reason;
    const before = clonePlain(current);
    data.value.sessions = data.value.sessions.filter((session) => session.id !== sessionId);
    remember(
      `Removed the run on ${before.date}`,
      'You removed a run you had added. Its distance is not moved onto another day.',
      [before],
    );
    return null;
  }

  function markGarminSent(sessionId: string): void {
    const session = data.value.sessions.find((item) => item.id === sessionId);
    if (!session) return;
    session.garminSend = { sent: true, needsResend: false };
  }

  function importBackup(raw: string): string | null {
    const parsed = parseBackup(raw);
    if (!parsed.ok) return parsed.error;
    data.value = parsed.data;
    corrupt.value = false;
    allowPersist = true;
    return null;
  }

  async function syncConnections(force = false): Promise<void> {
    const settings = data.value.sync;
    if (!settings.workerUrl.trim() || !settings.accessToken.trim()) return;
    if (!force && settings.lastSyncedAt) {
      const age = Date.now() - Date.parse(settings.lastSyncedAt);
      if (Number.isFinite(age) && age >= 0 && age < 5 * 60 * 1000) return;
    }
    if (syncing.value) return;
    syncing.value = true;
    syncMessage.value = null;
    try {
      const since = data.value.weeks[0]?.weekStart ?? addDays(today.value, -183);
      const result = await pullSync(settings.workerUrl, settings.accessToken, since);
      data.value.activities = assignDefaultShoe(
        applySyncResult(data.value.activities, result.activities, result.removedKeys),
        data.value.profile.defaultShoeId,
      );
      data.value.sync.lastSyncedAt = result.syncedAt;
      const whoopWarning = result.warnings.find((item) => item.startsWith('WHOOP'));
      syncMessage.value = whoopWarning ?? result.warnings[0] ?? null;
    } catch (error) {
      syncMessage.value = error instanceof Error ? error.message : 'Sync failed.';
    } finally {
      syncing.value = false;
    }
  }

  async function connectWhoop(): Promise<string | null> {
    try {
      const url = await startWhoopConnect(data.value.sync.workerUrl, data.value.sync.accessToken);
      window.location.assign(url);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Connect failed.';
    }
  }

  async function sendGarminCode(code: string): Promise<string | null> {
    try {
      await submitGarminCode(data.value.sync.workerUrl, data.value.sync.accessToken, code);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Garmin did not accept that code.';
    }
  }

  async function disconnectSync(provider: 'garmin' | 'whoop'): Promise<string | null> {
    try {
      await disconnectProvider(data.value.sync.workerUrl, data.value.sync.accessToken, provider);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Disconnect failed.';
    }
  }

  function resetAll(): void {
    data.value = createInitialData();
    corrupt.value = false;
    persistError.value = null;
    allowPersist = true;
    void flush();
  }

  return {
    data,
    hydrated,
    syncing,
    syncMessage,
    persistError,
    corrupt,
    today,
    proposals,
    flags,
    readiness,
    activityMatches,
    hydrate,
    flush,
    completeOnboarding,
    setMode,
    moveSession,
    skipSession,
    updateNotes,
    setDone,
    saveLog,
    deleteLog,
    apply,
    dismiss,
    undo,
    addOverride,
    removeOverride,
    addCross,
    removeCross,
    setSessionDistance,
    setSessionSteps,
    addPlannedRun,
    deleteAddedRun,
    markGarminSent,
    importActivityFiles,
    confirmActivityMatch,
    dismissActivityMatch,
    undoActivityMatch,
    addCommitment,
    removeCommitment,
    addResult,
    removeResult,
    addFourth,
    importBackup,
    syncConnections,
    connectWhoop,
    sendGarminCode,
    disconnectSync,
    resetAll,
  };
});
