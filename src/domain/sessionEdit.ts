import { weekStartMonday } from './dates';
import { formatKm } from './format';
import { defaultPacePresets } from './pace';
import { workoutHasTimeBasedStep } from './workout';
import type { LocalDate, PacePresets, PaceRange, PlannedSession, RunLog, WorkoutBlock, WorkoutStep } from './types';

const MIN_ADDED_METRES = 1000;
const MAX_ADDED_METRES = 45_000;
const QUALITY_FLOOR_METRES = 4000;

export type AddedRunType = 'easy' | 'long' | 'steady' | 'threshold';

type Slot = {
  kind: WorkoutStep['kind'];
  role: 'locked' | 'flexible';
  times: number;
  metres: number;
  pace?: PaceRange;
  rpe?: [number, number];
  apply: (metres: number) => void;
};

export function distanceEditAllowed(
  session: PlannedSession,
  today: LocalDate,
  logs: readonly RunLog[],
): { ok: true } | { ok: false; reason: string } {
  if (session.type === 'race') {
    return { ok: false, reason: 'The race stays 42.195 km.' };
  }
  if (session.status === 'completed' || session.status === 'partial' || logs.some((log) => log.sessionId === session.id)) {
    return { ok: false, reason: 'This session already has a log. The planned distance and the logged run stay as they are.' };
  }
  if (session.date < today) {
    return { ok: false, reason: 'Past sessions stay as they were. Edit a session from today onward.' };
  }
  if (session.status === 'cancelled') {
    return { ok: false, reason: 'This session is cancelled.' };
  }
  return { ok: true };
}

/**
 * Sets the planned distance. Work, strides and race steps keep their distance.
 * Warm-up stays unless the new total cannot hold it, and the cool-down or easy
 * filler takes the rest. A total shorter than the work is refused.
 */
export function rescaleSessionDistance(session: PlannedSession, metres: number): { ok: true; session: PlannedSession } | { ok: false; reason: string } {
  if (!Number.isFinite(metres) || metres <= 0) {
    return { ok: false, reason: 'Enter a distance above 0 km.' };
  }
  const target = Math.round(metres);
  const next: PlannedSession = JSON.parse(JSON.stringify(session)) as PlannedSession;
  const found = slotsOf(next.steps);
  const locked = found.filter((slot) => slot.role === 'locked').reduce((sum, slot) => sum + slot.metres * slot.times, 0);
  if (target < locked) {
    return {
      ok: false,
      reason: `The work steps are ${formatKm(locked)} km. ${formatKm(target)} km is shorter than that, so the session was left as it is.`,
    };
  }
  if (locked === 0) scaleFlexible(found.filter((slot) => slot.role === 'flexible'), target);
  else fitAroundWork(next, found, target - locked);
  next.steps = next.steps.filter((block) => {
    if (block.kind === 'repeat') return true;
    return !(block.duration.kind === 'distance' && flexibleKind(block.kind) && block.duration.metres <= 0);
  });
  next.plannedMetres = target;
  delete next.plannedMetresMax;
  next.distanceIsEstimate = workoutHasTimeBasedStep(next.steps);
  next.planVersion += 1;
  if (next.garminSend?.sent) next.garminSend = { sent: true, needsResend: true };
  return { ok: true, session: next };
}

export function buildAddedRun(input: {
  id: string;
  date: LocalDate;
  type: AddedRunType;
  metres: number;
  notes?: string;
  presets?: PacePresets;
}): { ok: true; session: PlannedSession } | { ok: false; reason: string } {
  const metres = Math.round(input.metres);
  if (!Number.isFinite(metres) || metres < MIN_ADDED_METRES || metres > MAX_ADDED_METRES) {
    return { ok: false, reason: 'Enter a distance from 1 km to 45 km.' };
  }
  const presets = input.presets ?? defaultPacePresets();
  const notes = input.notes?.trim() ?? '';
  if (input.type === 'steady' || input.type === 'threshold') {
    if (metres < QUALITY_FLOOR_METRES) {
      return { ok: false, reason: 'A steady or threshold run needs at least 4 km so the warm-up, the work and the cool-down all fit.' };
    }
    const warm = 1500;
    const cool = 1500;
    const work = metres - warm - cool;
    const preset = input.type === 'threshold' ? presets.threshold : presets.steady;
    const steps: WorkoutBlock[] = [
      easyDistance(`${input.id}-wu`, 'warm-up', warm, presets.easy.pace, presets.easy.rpe, 'Ease in.'),
      {
        id: `${input.id}-work`,
        kind: 'work',
        duration: { kind: 'distance', metres: work },
        pace: preset.pace,
        rpe: preset.rpe,
        notes: input.type === 'threshold' ? 'Hard but controlled.' : 'Controlled. Not a race effort.',
      },
      easyDistance(`${input.id}-cd`, 'cool-down', cool, presets.easy.pace, presets.easy.rpe, 'Jog easy to finish.'),
    ];
    return {
      ok: true,
      session: finishAdded(input.id, input.date, input.type, metres, steps, notes, input.type === 'threshold'
        ? 'Threshold run you added. One quality session is enough this week.'
        : 'Steady run you added. Controlled effort, not a second hard day.'),
    };
  }
  const preset = presets.easy;
  const steps = [
    easyDistance(
      `${input.id}-easy`,
      'easy',
      metres,
      preset.pace,
      preset.rpe,
      input.type === 'long' ? 'Conversational. This is the endurance run.' : 'Genuinely easy. Shorter than the target is fine.',
    ),
  ];
  return {
    ok: true,
    session: finishAdded(
      input.id,
      input.date,
      input.type,
      metres,
      steps,
      notes,
      input.type === 'long' ? 'Long run you added.' : 'Easy run you added. It is not a quality session.',
    ),
  };
}

function finishAdded(
  id: string,
  date: LocalDate,
  type: AddedRunType,
  metres: number,
  steps: WorkoutBlock[],
  notes: string,
  purpose: string,
): PlannedSession {
  return {
    id,
    date,
    originalDate: date,
    weekId: weekStartMonday(date),
    type,
    priority: type === 'easy' ? 'optional' : 'core',
    status: 'planned',
    plannedMetres: metres,
    distanceIsEstimate: workoutHasTimeBasedStep(steps),
    purpose,
    ...(notes ? { notes } : {}),
    planVersion: 1,
    userAdded: true,
    steps,
  };
}

function easyDistance(
  id: string,
  kind: 'warm-up' | 'cool-down' | 'easy',
  metres: number,
  pace: PaceRange,
  rpe: [number, number],
  notes: string,
): WorkoutStep {
  return { id, kind, duration: { kind: 'distance', metres }, pace, rpe, notes };
}

function flexibleKind(kind: WorkoutStep['kind']): boolean {
  return kind === 'warm-up' || kind === 'cool-down' || kind === 'easy';
}

function slotsOf(blocks: WorkoutBlock[]): Slot[] {
  const slots: Slot[] = [];
  blocks.forEach((block, blockIndex) => {
    if (block.kind === 'repeat') {
      const reps = Math.max(0, Math.floor(block.count));
      block.steps.forEach((step, stepIndex) => {
        if (step.duration.kind !== 'distance') return;
        const times = block.omitFinalRecovery && step.kind === 'recovery' ? Math.max(0, reps - 1) : reps;
        if (times === 0) return;
        slots.push({
          kind: step.kind,
          role: flexibleKind(step.kind) ? 'flexible' : 'locked',
          times,
          metres: step.duration.metres,
          pace: step.pace,
          rpe: step.rpe,
          apply: (metres) => {
            const current = block.steps[stepIndex];
            if (current && current.duration.kind === 'distance') current.duration = { kind: 'distance', metres };
          },
        });
      });
      return;
    }
    if (block.duration.kind !== 'distance') return;
    slots.push({
      kind: block.kind,
      role: flexibleKind(block.kind) ? 'flexible' : 'locked',
      times: 1,
      metres: block.duration.metres,
      pace: block.pace,
      rpe: block.rpe,
      apply: (metres) => {
        const current = blocks[blockIndex];
        if (current && current.kind !== 'repeat' && current.duration.kind === 'distance') {
          current.duration = { kind: 'distance', metres };
        }
      },
    });
  });
  return slots;
}

function scaleFlexible(slots: Slot[], target: number): void {
  const flexible = slots.filter((slot) => slot.role === 'flexible' && slot.times > 0);
  if (flexible.length === 0) return;
  const current = flexible.reduce((sum, slot) => sum + slot.metres * slot.times, 0);
  if (current <= 0) {
    flexible[0]?.apply(Math.round(target / flexible[0].times));
    return;
  }
  let used = 0;
  flexible.forEach((slot, index) => {
    if (index === flexible.length - 1) {
      const remaining = target - used;
      slot.apply(Math.max(0, Math.round(remaining / slot.times)));
      return;
    }
    const share = Math.round((slot.metres * slot.times / current) * target);
    const per = Math.round(share / slot.times);
    slot.apply(per);
    used += per * slot.times;
  });
}

function fitAroundWork(session: PlannedSession, slots: Slot[], remainder: number): void {
  const flexible = slots.filter((slot) => slot.role === 'flexible' && slot.times === 1);
  const warms = flexible.filter((slot) => slot.kind === 'warm-up');
  const fillers = flexible.filter((slot) => slot.kind === 'cool-down' || slot.kind === 'easy');
  const warmNow = warms.reduce((sum, slot) => sum + slot.metres, 0);
  const warmKeep = Math.min(warmNow, remainder);
  const fillerKeep = remainder - warmKeep;
  if (warms.length === 0 && fillers.length === 0) {
    if (remainder > 0) session.steps = [...session.steps, fillerStep(session.id, remainder, undefined, undefined)];
    return;
  }
  warms.forEach((slot, index) => slot.apply(index === 0 ? warmKeep : 0));
  if (fillers.length === 0) {
    if (fillerKeep > 0) session.steps = [...session.steps, fillerStep(session.id, fillerKeep, warms[0]?.pace, warms[0]?.rpe)];
    return;
  }
  fillers.forEach((slot, index) => slot.apply(index === fillers.length - 1 ? fillerKeep : 0));
}

function fillerStep(sessionId: string, metres: number, pace: PaceRange | undefined, rpe: [number, number] | undefined): WorkoutStep {
  return {
    id: `${sessionId}-filler`,
    kind: 'cool-down',
    duration: { kind: 'distance', metres },
    ...(pace ? { pace } : {}),
    rpe: rpe ?? [2, 3],
    notes: 'Easy running to make the distance.',
  };
}
