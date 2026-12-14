import { addDays, isWithin, weekStartMonday, weekdayIndex } from './dates';
import { formatKm } from './format';
import type { StoredActivity } from './imports/activity';
import { INJURY_STOP_MESSAGE, RUN_LABEL, safetyCopy } from './labels';
import { recoverySignal } from './recoverySignal';
import { hardSportOn } from './sportLoad';
import type {
  AppData,
  LocalDate,
  PainReport,
  PlanChange,
  PlannedSession,
  Proposal,
  Race,
  RunLog,
  RunType,
  SessionChange,
  Symptom,
  WeekPlan,
  WorkoutBlock,
  WorkoutStep,
} from './types';

export type EngineInput = {
  today: LocalDate;
  profile: AppData['profile'];
  race: Race;
  weeks: WeekPlan[];
  sessions: PlannedSession[];
  logs: RunLog[];
  commitments: AppData['commitments'];
  overrides: AppData['overrides'];
  crossTraining: AppData['crossTraining'];
  checkIns: AppData['checkIns'];
  activities: readonly StoredActivity[];
};

export function toEngineInput(data: AppData, today: LocalDate): EngineInput {
  return {
    today,
    profile: data.profile,
    race: data.race,
    weeks: data.weeks,
    sessions: data.sessions,
    logs: data.logs,
    commitments: data.commitments,
    overrides: data.overrides,
    crossTraining: data.crossTraining,
    checkIns: Array.isArray(data.checkIns) ? data.checkIns : [],
    activities: Array.isArray(data.activities) ? data.activities : [],
  };
}

const STRENUOUS: ReadonlySet<RunType> = new Set(['steady', 'threshold', 'marathon-pace', 'intervals', 'long', 'race']);
const QUALITY: ReadonlySet<RunType> = new Set(['threshold', 'marathon-pace', 'intervals']);
const DEMANDING: ReadonlySet<RunType> = new Set(['steady', 'threshold', 'marathon-pace', 'intervals']);
const RECOVERY_TARGETS: ReadonlySet<RunType> = new Set(['steady', 'threshold', 'marathon-pace', 'intervals', 'long']);

export type ActiveFlags = { symptoms: Symptom[]; level: 'emergency' | 'urgent'; message: string };

export function findActiveFlags(input: EngineInput): ActiveFlags | null {
  type Event = { date: LocalDate; symptoms: Symptom[]; resolved: boolean };
  const events: Event[] = [];
  for (const log of input.logs) {
    const symptoms = (log.symptoms ?? []).filter(isKnownSymptom);
    if (symptoms.length > 0) events.push({ date: log.date, symptoms, resolved: false });
  }
  // Daily check-ins are no longer collected. Stored rows stay on the device and are ignored,
  // so a missing check-in, or an old one, does not change prescriptions or safety flags.
  events.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.resolved === b.resolved) return 0;
    return a.resolved ? 1 : -1;
  });
  let active: Symptom[] = [];
  for (const event of events) {
    active = event.resolved ? [] : [...new Set([...active, ...event.symptoms])];
  }
  if (active.length === 0) return null;
  const copy = safetyCopy(active);
  return { symptoms: active, level: copy.level, message: copy.message };
}

function isKnownSymptom(value: string): value is Symptom {
  return (
    value === 'chest-pain' ||
    value === 'fainting' ||
    value === 'near-fainting' ||
    value === 'severe-breathlessness' ||
    value === 'palpitations' ||
    value === 'exertional-dizziness'
  );
}

function futureSessions(input: EngineInput): PlannedSession[] {
  return input.sessions.filter(
    (session) => session.date >= input.today && (session.status === 'planned' || session.status === 'rescheduled'),
  );
}

function cloneSession(session: PlannedSession): PlannedSession {
  return JSON.parse(JSON.stringify(session)) as PlannedSession;
}

function phaseOf(input: EngineInput, session: PlannedSession): WeekPlan['phase'] {
  return input.weeks.find((week) => week.id === session.weekId)?.phase ?? 'build';
}

function labelSession(session: PlannedSession): string {
  const distance = session.plannedMetres != null ? `${formatKm(session.plannedMetres)} km` : 'no distance';
  return `${RUN_LABEL[session.type]} ${distance}`;
}

function unchangedFor(sessions: readonly PlannedSession[], changes: readonly SessionChange[]): Proposal['unchanged'] {
  const ids = new Set(changes.map((change) => change.sessionId));
  const weeks = new Set(changes.map((change) => weekStartMonday(change.before.date)));
  return sessions
    .filter((session) => weeks.has(weekStartMonday(session.date)) && !ids.has(session.id))
    .map((session) => ({ id: session.id, date: session.date, label: labelSession(session) }));
}

function projectedMetres(sessions: readonly PlannedSession[], changes: readonly SessionChange[], today: LocalDate): number {
  const weeks = new Set(
    changes.length > 0 ? changes.map((change) => weekStartMonday(change.after.date)) : [weekStartMonday(today)],
  );
  const map = new Map(changes.map((change) => [change.sessionId, change.after]));
  return sessions.reduce((sum, session) => {
    const current = map.get(session.id) ?? session;
    if (!weeks.has(weekStartMonday(current.date))) return sum;
    if (current.status === 'skipped' || current.status === 'cancelled') return sum;
    return sum + (current.plannedMetres ?? 0);
  }, 0);
}

function proposal(args: {
  id: string;
  rule: Proposal['rule'];
  title: string;
  reason: string;
  needsMedicalConfirmation: boolean;
  safety?: Proposal['safety'];
  changes: SessionChange[];
  sessions: readonly PlannedSession[];
  today: LocalDate;
  goalReview?: Proposal['goalReview'];
}): Proposal | null {
  if (args.changes.length === 0 && !args.goalReview) return null;
  return {
    id: args.id,
    rule: args.rule,
    title: args.title,
    reason: args.reason,
    needsMedicalConfirmation: args.needsMedicalConfirmation,
    ...(args.safety ? { safety: args.safety } : {}),
    changes: args.changes,
    unchanged: args.changes.length > 0 ? unchangedFor(args.sessions, args.changes) : weekUnchanged(args.sessions, args.today),
    projectedMetres: projectedMetres(args.sessions, args.changes, args.today),
    ...(args.goalReview ? { goalReview: args.goalReview } : {}),
  };
}

function weekUnchanged(sessions: readonly PlannedSession[], today: LocalDate): Proposal['unchanged'] {
  const start = weekStartMonday(today);
  const end = addDays(start, 6);
  return sessions
    .filter((session) => session.date >= start && session.date <= end)
    .map((session) => ({ id: session.id, date: session.date, label: labelSession(session) }));
}

function cancelSession(session: PlannedSession, reason: PlannedSession['skipReason'], note: string): PlannedSession {
  const next = cloneSession(session);
  next.status = 'cancelled';
  next.skipReason = reason;
  next.planVersion += 1;
  next.notes = [session.notes, note].filter(Boolean).join(' ');
  return next;
}

function easyReplacement(session: PlannedSession, metres: number, type: RunType, note: string, input: EngineInput): PlannedSession {
  const capped = Math.min(session.plannedMetres ?? metres, metres);
  const steps: WorkoutBlock[] = [
    {
      id: `${session.id}-easy`,
      kind: 'easy',
      duration: { kind: 'distance', metres: capped },
      pace: input.profile.pacePresets.easy.pace,
      rpe: input.profile.pacePresets.easy.rpe,
      notes: 'Easy and conversational.',
    },
  ];
  const next = cloneSession(session);
  next.type = type;
  next.plannedMetres = capped;
  delete next.plannedMetresMax;
  next.distanceIsEstimate = false;
  next.steps = steps;
  next.planVersion += 1;
  next.notes = note;
  return next;
}

function change(before: PlannedSession, after: PlannedSession): SessionChange | null {
  if (
    before.status === after.status &&
    before.type === after.type &&
    before.date === after.date &&
    before.plannedMetres === after.plannedMetres &&
    before.steps.length === after.steps.length &&
    !stepsDiffer(before.steps, after.steps)
  ) {
    return null;
  }
  if ((after.plannedMetres ?? 0) > (before.plannedMetres ?? 0)) {
    after.plannedMetres = before.plannedMetres;
  }
  return { sessionId: before.id, before: cloneSession(before), after };
}

function stepsDiffer(a: readonly WorkoutBlock[], b: readonly WorkoutBlock[]): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}

function severePain(pain: PainReport | undefined): boolean {
  if (!pain) return false;
  return Boolean(pain.worsening || pain.alteredGait || pain.atRest || pain.swelling || pain.boneTenderness);
}

function recentPain(input: EngineInput): PainReport | null {
  const from = addDays(input.today, -14);
  const logs = input.logs
    .filter((log) => log.pain && log.date >= from && log.date <= input.today)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  return logs[0]?.pain ?? null;
}

type Tolerated = { metres: number; source: 'log' | 'profile'; date: LocalDate | null; rpe: number | null };

function longLogs(input: EngineInput): { log: RunLog; session: PlannedSession | undefined }[] {
  return input.logs
    .map((log) => ({ log, session: input.sessions.find((session) => session.id === log.sessionId) }))
    .filter((item) => item.session?.type === 'long' || item.session?.type === 'race')
    .sort((a, b) => (a.log.date < b.log.date ? 1 : a.log.date > b.log.date ? -1 : 0));
}

export function lastToleratedLongRun(input: EngineInput): Tolerated | null {
  for (const item of longLogs(input)) {
    if ((item.log.rpe ?? 0) >= 8) continue;
    if (item.log.feel === 'struggling') continue;
    if (severePain(item.log.pain)) continue;
    if ((item.log.symptoms ?? []).length > 0) continue;
    return { metres: item.log.actualMetres, source: 'log', date: item.log.date, rpe: item.log.rpe ?? null };
  }
  const recent = input.profile.recentToleratedLongRunMetres;
  if (recent != null && recent > 0) return { metres: recent, source: 'profile', date: null, rpe: null };
  return null;
}

function mostRecentLongLog(input: EngineInput): RunLog | null {
  return longLogs(input)[0]?.log ?? null;
}

function snapDown(metres: number): number {
  if (!Number.isFinite(metres) || metres <= 0) return 0;
  return Math.floor(metres / 1000) * 1000;
}

function missedLongSince(input: EngineInput, toleratedDate: LocalDate | null): boolean {
  return input.sessions.some(
    (session) =>
      session.type === 'long' &&
      session.date < input.today &&
      (session.status === 'skipped' || session.status === 'cancelled') &&
      (toleratedDate === null || session.date > toleratedDate),
  );
}

function hasFastFinish(session: PlannedSession): boolean {
  return session.steps.some((block) => {
    if (block.kind === 'repeat') return block.steps.some((step) => step.kind === 'work');
    return (block as WorkoutStep).kind === 'work';
  });
}

function onBlock(input: EngineInput, date: LocalDate): boolean {
  return input.overrides.some((override) => isWithin(date, override.start, override.end));
}

function nextAdjustableLongRun(input: EngineInput): PlannedSession | null {
  const upcoming = futureSessions(input)
    .filter((session) => session.type === 'long' && !onBlock(input, session.date))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  return upcoming[0] ?? null;
}

function guidanceOpen(input: EngineInput): boolean {
  return input.profile.guidance !== 'cleared';
}

export function evaluate(input: EngineInput): Proposal[] {
  const future = futureSessions(input);
  const flags = findActiveFlags(input);
  if (flags) {
    const safety = safetyProposal(input, future, flags);
    return safety ? [safety] : [];
  }
  const pain = recentPain(input);
  if (pain && severePain(pain)) {
    const injury = injuryStopProposal(input, future, pain);
    return injury ? [injury] : [];
  }

  const proposals: Proposal[] = [];
  const guidance = guidanceOpen(input) ? guidanceProposal(input, future) : null;
  if (guidance) proposals.push(guidance);

  const blocked = blockProposal(input, future);
  if (blocked) proposals.push(blocked);

  if (!guidanceOpen(input)) {
    const intensity = intensityProposal(input, future);
    if (intensity) proposals.push(intensity);
    const friday = fridayProposal(input, future);
    if (friday) proposals.push(friday);
    const recovery = recoveryProposal(input, future, claimed(proposals));
    if (recovery) proposals.push(recovery);
    const longRun = longRunProposal(input, claimed([...proposals, ...(recovery ? [recovery] : [])]));
    if (longRun) proposals.push(longRun);
  }

  if (pain && !severePain(pain)) {
    const mild = mildInjuryProposal(input, future);
    if (mild) proposals.push(mild);
  }

  const goal = goalProposal(input);
  if (goal) proposals.push(goal);
  return proposals;
}

function safetyProposal(input: EngineInput, future: PlannedSession[], flags: ActiveFlags): Proposal | null {
  const changes: SessionChange[] = [];
  for (const session of future) {
    const pauseEasy = flags.level === 'emergency';
    const pauseHard = STRENUOUS.has(session.type);
    if (!pauseEasy && !pauseHard) continue;
    const note = flags.level === 'emergency'
      ? 'Not prescribed. Recorded symptoms need urgent medical help before any training.'
      : 'Hard and long sessions are paused pending medical guidance. This is not a clearance to train.';
    const after = cancelSession(session, 'safety', note);
    const next = change(session, after);
    if (next) changes.push(next);
  }
  return proposal({
    id: `safety:${flags.level}:${flags.symptoms.join('+')}`,
    rule: 'safety',
    title: flags.level === 'emergency' ? 'Stop and get urgent help' : 'Pause hard and long sessions',
    reason: flags.message,
    needsMedicalConfirmation: true,
    safety: { level: flags.level, message: flags.message },
    changes,
    sessions: input.sessions,
    today: input.today,
  });
}

function injuryStopProposal(input: EngineInput, future: PlannedSession[], pain: PainReport): Proposal | null {
  const where = pain.location ? ` (${pain.location})` : '';
  const changes = future.flatMap((session) => {
    const after = cancelSession(
      session,
      'safety',
      `Paused after a pain report${where}. Get it assessed before this session is back on the plan.`,
    );
    const next = change(session, after);
    return next ? [next] : [];
  });
  return proposal({
    id: `injury:stop:${pain.location}:${pain.severity ?? 'na'}`,
    rule: 'injury',
    title: 'Stop the aggravating runs',
    reason: `${INJURY_STOP_MESSAGE} Current note${where}.`,
    needsMedicalConfirmation: true,
    changes,
    sessions: input.sessions,
    today: input.today,
  });
}

function guidanceProposal(input: EngineInput, future: PlannedSession[]): Proposal | null {
  const tolerated = lastToleratedLongRun(input);
  const changes: SessionChange[] = [];
  let cappedLong = false;
  for (const session of future) {
    if (session.type === 'race') continue;
    if (session.type === 'long') {
      if (!tolerated || cappedLong) continue;
      const cap = snapDown(Math.min(session.plannedMetres ?? tolerated.metres, tolerated.metres));
      const over = (session.plannedMetres ?? 0) > tolerated.metres;
      const fast = hasFastFinish(session);
      if (!over && !fast) continue;
      const note = `Held at ${formatKm(cap)} km until clinician guidance allows progression. The later baseline stays on the calendar and is not a prescription.`;
      const after = easyReplacement(session, cap, 'long', note, input);
      const next = change(session, after);
      if (next) changes.push(next);
      cappedLong = true;
      continue;
    }
    if (!QUALITY.has(session.type)) continue;
    const note = 'Easy until you record clinician guidance that allows harder running. The baseline quality session is not prescribed.';
    const after = easyReplacement(session, session.plannedMetres ?? 0, 'easy', note, input);
    const next = change(session, after);
    if (next) changes.push(next);
  }
  const restriction = input.profile.restrictions.trim();
  const status = input.profile.guidance;
  const reason = restriction
    ? `Exercise guidance is ${status}. Recorded restriction: ${restriction}. Strenuous sessions and endurance progression stay off until that guidance changes. You can still log what you actually did.`
    : `Exercise guidance is ${status}. Strenuous sessions and endurance progression are not prescribed until you record a clearance. You can still log runs and plan inside what you have been told is allowed.`;
  return proposal({
    id: `guidance:${status}:${changes.map((item) => item.sessionId).join(',')}`,
    rule: 'guidance',
    title: 'Hold strenuous work',
    reason,
    needsMedicalConfirmation: true,
    changes,
    sessions: input.sessions,
    today: input.today,
  });
}

function blockProposal(input: EngineInput, future: PlannedSession[]): Proposal | null {
  if (input.overrides.length === 0) return null;
  const changes: SessionChange[] = [];
  for (const session of future) {
    const covered = onBlock(input, session.date);
    const weekOverlaps = input.overrides.some((override) => {
      const weekEnd = addDays(session.weekId, 6);
      return !(override.end < session.weekId || override.start > weekEnd);
    });
    const dropOptional = session.priority === 'optional' && weekOverlaps;
    if (!covered && !dropOptional) continue;
    const override = input.overrides.find((item) => isWithin(session.date, item.start, item.end));
    const kind = override?.kind ?? 'travel';
    const after = cancelSession(
      session,
      'blocked',
      `${kind} block. Cutback week — the missed distance is not added to a later run.`,
    );
    const next = change(session, after);
    if (next) changes.push(next);
  }
  if (changes.length === 0) return null;
  return proposal({
    id: `availability:${changes.map((item) => item.sessionId).join(',')}`,
    rule: 'availability',
    title: 'Cut back for travel or skiing',
    reason:
      'Blocked days come off the plan, optional runs in that week go first, and nothing is stacked afterwards. Start again from the running you have actually done.',
    needsMedicalConfirmation: false,
    changes,
    sessions: input.sessions,
    today: input.today,
  });
}

function hardCrossBefore(input: EngineInput, date: LocalDate): boolean {
  const from = addDays(date, -1);
  const logged = input.crossTraining.some(
    (item) => item.date >= from && item.date <= date && item.intensity === 'hard',
  );
  return logged || hardSportOn(input.activities, [from, date]);
}

function shorten(session: PlannedSession): number {
  const planned = session.plannedMetres ?? 5000;
  const scaled = Math.round((planned * 0.6) / 1000) * 1000;
  return Math.min(planned, Math.max(5000, scaled));
}

function intensityProposal(input: EngineInput, future: PlannedSession[]): Proposal | null {
  const changes: SessionChange[] = [];
  for (const session of future) {
    if (!DEMANDING.has(session.type)) continue;
    const hard = hardCrossBefore(input, session.date);
    if (!hard) continue;
    const metres = shorten(session);
    const why = 'Padel, tennis or gym was logged as hard around this session.';
    const note = `${why} It becomes an easy ${formatKm(metres)} km rather than a quality session. The long run stays on its own day.`;
    const after = easyReplacement(session, metres, 'easy', note, input);
    after.date = session.date;
    const next = change(session, after);
    if (next) changes.push(next);
  }
  return proposal({
    id: `intensity:${changes.map((item) => `${item.sessionId}:${item.after.plannedMetres}`).join(',')}`,
    rule: 'intensity',
    title: 'Make the quality day easy',
    reason:
      'One hard running session is enough in a week, and it should not follow a hard padel or tennis day. This does not move the hard work to Friday.',
    needsMedicalConfirmation: false,
    changes,
    sessions: input.sessions,
    today: input.today,
  });
}

function fridayProposal(input: EngineInput, future: PlannedSession[]): Proposal | null {
  const changes: SessionChange[] = [];
  for (const session of future) {
    if (!DEMANDING.has(session.type)) continue;
    if (weekdayIndex(session.date) !== 4) continue;
    const saturday = addDays(session.date, 1);
    const longNext = input.sessions.some(
      (item) => item.date === saturday && (item.type === 'long' || item.type === 'race') && item.status !== 'cancelled' && item.status !== 'skipped',
    );
    if (!longNext) continue;
    const metres = shorten(session);
    const after = easyReplacement(
      session,
      metres,
      'easy',
      'Friday stays easy so it does not stack a hard session in front of the long run.',
      input,
    );
    after.date = session.date;
    const next = change(session, after);
    if (next) changes.push(next);
  }
  return proposal({
    id: `intensity:friday:${changes.map((item) => item.sessionId).join(',')}`,
    rule: 'intensity',
    title: 'Keep Friday easy',
    reason: 'A hard Friday plus a Saturday long run is too much. Friday becomes easy. The quality session is not moved onto that day.',
    needsMedicalConfirmation: false,
    changes,
    sessions: input.sessions,
    today: input.today,
  });
}

function claimed(proposals: readonly Proposal[]): Set<string> {
  return new Set(proposals.flatMap((item) => item.changes.map((change) => change.sessionId)));
}

function recoveryProposal(input: EngineInput, future: PlannedSession[], taken: ReadonlySet<string>): Proposal | null {
  const signal = recoverySignal(input.activities, input.today);
  if (!signal) return null;
  const tomorrow = addDays(input.today, 1);
  const changes: SessionChange[] = [];
  for (const session of future) {
    if (taken.has(session.id)) continue;
    if (session.date !== input.today && session.date !== tomorrow) continue;
    if (!RECOVERY_TARGETS.has(session.type) || session.type === 'race') continue;
    const taper = phaseOf(input, session) === 'taper' || phaseOf(input, session) === 'race';
    const metres = session.type === 'long' ? Math.min(session.plannedMetres ?? shorten(session), shorten(session)) : shorten(session);
    const note = taper
      ? `${signal.reason} Taper stays downward: this is shorter, and the missed distance is not added later.`
      : `${signal.reason} It becomes easier on the same day. It is not moved onto the day before a long run, and nothing is added to catch up.`;
    const after = easyReplacement(session, metres, session.type === 'long' ? 'long' : 'easy', note, input);
    after.date = session.date;
    const next = change(session, after);
    if (next) changes.push(next);
  }
  return proposal({
    id: `recovery:${signal.key}:${changes.map((item) => item.sessionId).join(',')}`,
    rule: 'recovery',
    title: 'Ease today or tomorrow',
    reason: signal.reason,
    needsMedicalConfirmation: false,
    changes,
    sessions: input.sessions,
    today: input.today,
  });
}

function longRunProposal(input: EngineInput, taken: ReadonlySet<string> = new Set()): Proposal | null {
  const tolerated = lastToleratedLongRun(input);
  const next = nextAdjustableLongRun(input);
  if (!tolerated || !next || taken.has(next.id)) return null;
  const planned = next.plannedMetres ?? 0;
  const last = mostRecentLongLog(input);
  const rpeHigh = Boolean(last && (last.rpe ?? 0) >= 8);
  const missed = missedLongSince(input, tolerated.date);
  const skiBefore = input.overrides.some((override) => override.end < next.date && override.end >= addDays(next.date, -7));
  const hardBefore = input.crossTraining.some(
    (item) => item.intensity === 'hard' && item.date < next.date && item.date >= addDays(next.date, -2),
  );
  const taper = phaseOf(input, next) === 'taper' || phaseOf(input, next) === 'race';
  const source = tolerated.source === 'log'
    ? `the ${formatKm(tolerated.metres)} km you logged`
    : `the ${formatKm(tolerated.metres)} km recent-history figure in your profile`;

  let target = planned;
  let reason = '';
  if (rpeHigh && last) {
    target = snapDown(Math.min(planned, last.actualMetres));
    reason = `The last long run was RPE ${last.rpe}/10 and symptom-light. Repeat about ${formatKm(target)} km instead of stepping up, and drop any fast finish.`;
  } else if (missed || skiBefore || hardBefore || taper) {
    target = snapDown(Math.min(planned, tolerated.metres));
    if (missed) {
      reason = `The missed long run is not carried forward and its kilometres are not added to the next one. Hold at ${formatKm(target)} km, based on ${source}.`;
    } else if (skiBefore) {
      reason = `After travel or skiing, the next long run holds at ${formatKm(target)} km from ${source}, rather than jumping to the calendar target.`;
    } else if (taper) {
      reason = `Taper weeks do not catch up. The long run stays at or under ${formatKm(target)} km.`;
    } else {
      reason = `Hard cross-training sits close to this long run. Hold at ${formatKm(target)} km rather than extending.`;
    }
  } else if (planned > tolerated.metres + 2000) {
    target = snapDown(Math.min(planned, tolerated.metres + 2000));
    reason = `The last tolerated long run is ${formatKm(tolerated.metres)} (${source}). This proposes ${formatKm(target)} km rather than ${formatKm(planned)} km. Later weeks stay as a conditional baseline until this distance is actually completed. A fixed percentage is not assumed to be safe.`;
  } else {
    return null;
  }

  target = Math.min(planned, target);
  const strip = hasFastFinish(next) && (rpeHigh || missed || taper || skiBefore);
  if (target === planned && !strip) return null;
  const after = easyReplacement(next, target, 'long', reason, input);
  const nextChange = change(next, after);
  if (!nextChange) return null;
  return proposal({
    id: `long-run:${next.id}:${target}`,
    rule: taper ? 'taper' : 'long-run',
    title: taper ? 'Protect the taper' : 'Adjust the next long run',
    reason,
    needsMedicalConfirmation: false,
    changes: [nextChange],
    sessions: input.sessions,
    today: input.today,
  });
}

function mildInjuryProposal(input: EngineInput, future: PlannedSession[]): Proposal | null {
  const changes: SessionChange[] = [];
  const quality = future.find((session) => DEMANDING.has(session.type));
  if (quality) {
    const after = easyReplacement(
      quality,
      shorten(quality),
      'easy',
      'Mild or uncertain pain: this becomes easy rather than progressing the quality work.',
      input,
    );
    const next = change(quality, after);
    if (next) changes.push(next);
  }
  const longRun = nextAdjustableLongRun(input);
  const tolerated = lastToleratedLongRun(input);
  if (longRun && tolerated && (longRun.plannedMetres ?? 0) > tolerated.metres) {
    const after = easyReplacement(
      longRun,
      snapDown(tolerated.metres),
      'long',
      'Mild symptoms: hold the long run at the last tolerated distance.',
      input,
    );
    const next = change(longRun, after);
    if (next) changes.push(next);
  }
  return proposal({
    id: `injury:ease:${changes.map((item) => item.sessionId).join(',')}`,
    rule: 'injury',
    title: 'Ease off while symptoms are unclear',
    reason: 'Mild or uncertain pain gets a conservative easy day and no long-run progression. It does not assume an old niggle is either gone or diagnosed.',
    needsMedicalConfirmation: false,
    changes,
    sessions: input.sessions,
    today: input.today,
  });
}

function goalProposal(input: EngineInput): Proposal | null {
  const missed = input.sessions.filter(
    (session) =>
      session.type === 'long' &&
      session.date < input.today &&
      (session.status === 'skipped' || session.status === 'cancelled'),
  ).length;
  const short = input.logs.filter((log) => {
    const session = input.sessions.find((item) => item.id === log.sessionId);
    if (!session || session.type !== 'long') return false;
    return (session.plannedMetres ?? 0) - log.actualMetres >= 2000;
  }).length;
  const problems = missed + short;
  if (problems < 2) return null;
  const suggested = problems >= 3 ? input.race.fallbackGoalSeconds : input.race.secondaryGoalSeconds;
  const review = {
    status: 'uncertain' as const,
    message:
      'Long runs have been missed or well short of the distance on the calendar. The primary time goal is uncertain. A more conservative finish is on offer. This is not a prediction and it is not a probability.',
    suggestedGoalSeconds: suggested,
  };
  return proposal({
    id: `goal:${problems}:${suggested}`,
    rule: 'goal',
    title: 'Review the time goal',
    reason: review.message,
    needsMedicalConfirmation: false,
    changes: [],
    sessions: input.sessions,
    today: input.today,
    goalReview: review,
  });
}

export function applyProposal(
  sessions: readonly PlannedSession[],
  proposalToApply: Proposal,
  at: string,
): { sessions: PlannedSession[]; change: PlanChange } {
  const snapshots = proposalToApply.changes.map((item) => cloneSession(item.before));
  const next = sessions.map((session) => {
    const update = proposalToApply.changes.find((item) => item.sessionId === session.id);
    if (!update) return session;
    const currentMatches =
      session.status === update.before.status &&
      session.date === update.before.date &&
      session.type === update.before.type &&
      session.plannedMetres === update.before.plannedMetres;
    return currentMatches ? cloneSession(update.after) : session;
  });
  return {
    sessions: next,
    change: {
      id: `change-${proposalToApply.id}-${at}`,
      at,
      summary: proposalToApply.changes
        .map((item) => `${item.before.date} ${labelSession(item.before)} → ${labelSession(item.after)}`)
        .join('; ') || proposalToApply.title,
      reason: proposalToApply.reason,
      proposalId: proposalToApply.id,
      sessionSnapshots: snapshots,
      undone: false,
    },
  };
}

export function undoChange(
  sessions: readonly PlannedSession[],
  changeRecord: PlanChange,
  today: LocalDate,
  logs: readonly RunLog[],
): PlannedSession[] {
  const snaps = new Map(changeRecord.sessionSnapshots.map((session) => [session.id, session]));
  const present = new Set(sessions.map((session) => session.id));
  const restored = changeRecord.sessionSnapshots.filter((snap) => !present.has(snap.id) && canRewind(snap, today, logs));
  const next = sessions.map((current) => {
    const snap = snaps.get(current.id);
    if (!snap) return current;
    if (!canRewind(current, today, logs)) return current;
    return cloneSession(snap);
  });
  const added = new Set(changeRecord.addedSessionIds ?? []);
  return [...next, ...restored.map((snap) => cloneSession(snap))].filter((session) => {
    if (!added.has(session.id)) return true;
    return !canRewind(session, today, logs);
  });
}

function canRewind(session: PlannedSession, today: LocalDate, logs: readonly RunLog[]): boolean {
  if (session.date < today) return false;
  return !logs.some((log) => log.sessionId === session.id && (session.status === 'completed' || session.status === 'partial'));
}

export function sessionShapeKey(session: PlannedSession): string {
  return `${session.id}:${session.status}:${session.type}:${session.plannedMetres ?? 0}:${session.date}`;
}
