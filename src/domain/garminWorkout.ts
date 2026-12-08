import { RUN_LABEL } from './labels';
import { estimateWorkout } from './workout';
import type { PlannedSession, WorkoutBlock, WorkoutStep } from './types';

/**
 * Garmin Connect workout JSON, matching the shape used by the
 * python-garminconnect workout models (workout-service).
 * Pace targets are metres per second: targetValueOne is the slower pace,
 * targetValueTwo is the faster pace.
 */
export type GarminSport = {
  sportTypeId: number;
  sportTypeKey: 'running';
  displayOrder: number;
};

export type GarminDictionary = {
  [key: string]: string | number | boolean | null | GarminDictionary | GarminDictionary[];
};

export type GarminExecutableStep = {
  type: 'ExecutableStepDTO';
  stepOrder: number;
  stepType: { stepTypeId: number; stepTypeKey: string; displayOrder: number };
  endCondition: { conditionTypeId: number; conditionTypeKey: string; displayOrder: number; displayable: boolean };
  endConditionValue: number;
  targetType: { workoutTargetTypeId: number; workoutTargetTypeKey: string; displayOrder: number };
  targetValueOne?: number;
  targetValueTwo?: number;
  description?: string;
};

export type GarminRepeatGroup = {
  type: 'RepeatGroupDTO';
  stepOrder: number;
  stepType: { stepTypeId: number; stepTypeKey: 'repeat'; displayOrder: number };
  numberOfIterations: number;
  skipLastRestStep: boolean;
  endCondition: { conditionTypeId: number; conditionTypeKey: 'iterations'; displayOrder: number; displayable: boolean };
  endConditionValue: number;
  workoutSteps: GarminStep[];
};

export type GarminStep = GarminExecutableStep | GarminRepeatGroup;

export type GarminWorkout = {
  workoutName: string;
  description: string;
  sportType: GarminSport;
  estimatedDurationInSecs: number;
  workoutSegments: [
    {
      segmentOrder: 1;
      sportType: GarminSport;
      workoutSteps: GarminStep[];
    },
  ];
};

const RUNNING: GarminSport = { sportTypeId: 1, sportTypeKey: 'running', displayOrder: 1 };

const STEP_TYPE = {
  warmup: { stepTypeId: 1, stepTypeKey: 'warmup', displayOrder: 1 },
  cooldown: { stepTypeId: 2, stepTypeKey: 'cooldown', displayOrder: 2 },
  interval: { stepTypeId: 3, stepTypeKey: 'interval', displayOrder: 3 },
  recovery: { stepTypeId: 4, stepTypeKey: 'recovery', displayOrder: 4 },
  repeat: { stepTypeId: 6, stepTypeKey: 'repeat' as const, displayOrder: 6 },
};

const END_TIME = { conditionTypeId: 2, conditionTypeKey: 'time', displayOrder: 2, displayable: true };
const END_DISTANCE = { conditionTypeId: 3, conditionTypeKey: 'distance', displayOrder: 3, displayable: true };
const END_LAP = { conditionTypeId: 1, conditionTypeKey: 'lap.button', displayOrder: 1, displayable: true };
const END_ITERATIONS = { conditionTypeId: 7, conditionTypeKey: 'iterations' as const, displayOrder: 7, displayable: false };

const NO_TARGET = { workoutTargetTypeId: 1, workoutTargetTypeKey: 'no.target', displayOrder: 1 };
const PACE_TARGET = { workoutTargetTypeId: 6, workoutTargetTypeKey: 'pace.zone', displayOrder: 6 };

/** Seconds per kilometre to metres per second. */
export function paceSecondsToMetresPerSecond(secPerKm: number): number {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0) {
    throw new Error('Pace must be a positive number of seconds per kilometre.');
  }
  return 1000 / secPerKm;
}

function clip(text: string, max: number): string {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1)}…`;
}

function paceTarget(step: WorkoutStep): Pick<GarminExecutableStep, 'targetType' | 'targetValueOne' | 'targetValueTwo'> {
  if (!step.pace) return { targetType: NO_TARGET };
  const slower = paceSecondsToMetresPerSecond(step.pace.slowSecPerKm);
  const faster = paceSecondsToMetresPerSecond(step.pace.fastSecPerKm);
  return {
    targetType: PACE_TARGET,
    targetValueOne: Math.min(slower, faster),
    targetValueTwo: Math.max(slower, faster),
  };
}

function endOf(step: WorkoutStep): { endCondition: GarminExecutableStep['endCondition']; endConditionValue: number } {
  if (step.duration.kind === 'distance') {
    return { endCondition: END_DISTANCE, endConditionValue: step.duration.metres };
  }
  if (step.duration.kind === 'time') {
    return { endCondition: END_TIME, endConditionValue: step.duration.seconds };
  }
  return { endCondition: END_LAP, endConditionValue: 0 };
}

function stepTypeFor(kind: WorkoutStep['kind']): GarminExecutableStep['stepType'] {
  if (kind === 'warm-up') return STEP_TYPE.warmup;
  if (kind === 'cool-down') return STEP_TYPE.cooldown;
  if (kind === 'recovery') return STEP_TYPE.recovery;
  return STEP_TYPE.interval;
}

function executable(step: WorkoutStep, stepOrder: number): GarminExecutableStep {
  const built: GarminExecutableStep = {
    type: 'ExecutableStepDTO',
    stepOrder,
    stepType: stepTypeFor(step.kind),
    ...endOf(step),
    ...paceTarget(step),
  };
  if (step.notes) built.description = clip(step.notes, 200);
  return built;
}

function convertBlocks(blocks: readonly WorkoutBlock[]): GarminStep[] {
  const steps: GarminStep[] = [];
  let order = 1;
  const take = (): number => {
    const current = order;
    order += 1;
    return current;
  };
  const walk = (block: WorkoutBlock): GarminStep => {
    if (block.kind === 'repeat') {
      const children = block.steps.map((step) => executable(step, take()));
      return {
        type: 'RepeatGroupDTO',
        stepOrder: take(),
        stepType: STEP_TYPE.repeat,
        numberOfIterations: block.count,
        skipLastRestStep: block.omitFinalRecovery,
        endCondition: END_ITERATIONS,
        endConditionValue: block.count,
        workoutSteps: children,
      };
    }
    return executable(block, take());
  };
  for (const block of blocks) steps.push(walk(block));
  return steps;
}

function durationSeconds(blocks: readonly WorkoutBlock[]): number {
  let seconds = 0;
  const add = (step: WorkoutStep): void => {
    if (step.duration.kind === 'time') seconds += step.duration.seconds;
    else if (step.duration.kind === 'distance') {
      const pace = step.pace ? (step.pace.fastSecPerKm + step.pace.slowSecPerKm) / 2 : 330;
      seconds += (step.duration.metres / 1000) * pace;
    }
  };
  for (const block of blocks) {
    if (block.kind !== 'repeat') {
      add(block);
      continue;
    }
    for (let rep = 0; rep < block.count; rep += 1) {
      const omit = block.omitFinalRecovery && rep === block.count - 1;
      for (const step of block.steps) {
        if (omit && step.kind === 'recovery') continue;
        add(step);
      }
    }
  }
  return Math.max(1, Math.round(seconds));
}

export function sessionToGarminWorkout(session: PlannedSession): GarminWorkout {
  if (session.steps.length === 0) {
    throw new Error('This session has no steps to send.');
  }
  const totals = estimateWorkout(session.steps);
  if (!Number.isFinite(totals.totalMetres)) {
    throw new Error('This session does not have a finite distance.');
  }
  const name = clip(`${session.date} ${RUN_LABEL[session.type]}`, 50);
  const description = clip(
    `${session.purpose}${session.notes ? ` ${session.notes}` : ''} Planned in Marathon Planner. This does not promise a result.`,
    400,
  );
  return {
    workoutName: name,
    description,
    sportType: RUNNING,
    estimatedDurationInSecs: durationSeconds(session.steps),
    workoutSegments: [
      {
        segmentOrder: 1,
        sportType: RUNNING,
        workoutSteps: convertBlocks(session.steps),
      },
    ],
  };
}

export function isGarminRunningWorkout(value: unknown): value is GarminWorkout {
  if (!value || typeof value !== 'object') return false;
  const workout = value as GarminWorkout;
  if (workout.sportType?.sportTypeKey !== 'running' || workout.sportType.sportTypeId !== 1) return false;
  const segment = workout.workoutSegments?.[0];
  if (!segment || workout.workoutSegments.length !== 1 || segment.sportType?.sportTypeKey !== 'running') return false;
  if (!Array.isArray(segment.workoutSteps) || segment.workoutSteps.length === 0) return false;
  return !JSON.stringify(workout).includes('km/h');
}

export function collectPaceTargets(workout: GarminWorkout): { slowMps: number; fastMps: number }[] {
  const found: { slowMps: number; fastMps: number }[] = [];
  const walk = (step: GarminStep): void => {
    if (step.type === 'RepeatGroupDTO') {
      step.workoutSteps.forEach(walk);
      return;
    }
    if (step.targetType.workoutTargetTypeKey === 'pace.zone' && step.targetValueOne != null && step.targetValueTwo != null) {
      found.push({ slowMps: step.targetValueOne, fastMps: step.targetValueTwo });
    }
  };
  workout.workoutSegments[0].workoutSteps.forEach(walk);
  return found;
}
