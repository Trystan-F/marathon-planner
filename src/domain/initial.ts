import type {
  AppData,
  AvailabilityOverride,
  Commitment,
  PacePresets,
  Phase,
  PlannedSession,
  Priority,
  RaceResult,
  WeekPlan,
  WorkoutBlock,
  WorkoutStep,
} from './types';
import { addDays } from './dates';
import { defaultPacePresets } from './pace';
import { workoutHasTimeBasedStep } from './workout';

export const PLAN_START = '2026-11-30';
export const RACE_DATE = '2027-03-14';
export const RACE_WEEK = '2027-03-08';
export const PRIMARY_GOAL_SECONDS = 3 * 3600 + 29 * 60 + 59;
export const SECONDARY_GOAL_SECONDS = 3 * 3600 + 35 * 60;
export const FALLBACK_GOAL_SECONDS = 3 * 3600 + 40 * 60;

type Wednesday =
  | { kind: 'steady'; km: number }
  | { kind: 'easy'; km: number; strides?: boolean }
  | { kind: 'threshold'; km: number; reps: number; repKm: number }
  | { kind: 'marathon-pace'; km: number; blockKm: number; reps?: number };

type LongRun = {
  km: number;
  maxKm?: number;
  day: 'sat' | 'sun';
  mpKm?: number;
  race?: boolean;
};

type WeekTemplate = {
  start: string;
  phase: Phase;
  tue: number | null;
  tueNote?: string;
  wed: Wednesday;
  long: LongRun;
  note?: string;
};

const WEEKS: readonly WeekTemplate[] = [
  { start: '2026-11-30', phase: 'build', tue: 5, wed: { kind: 'steady', km: 7 }, long: { km: 14, day: 'sat' } },
  {
    start: '2026-12-07',
    phase: 'build',
    tue: 5,
    wed: { kind: 'threshold', km: 8, reps: 3, repKm: 1.5 },
    long: { km: 16, day: 'sat' },
  },
  {
    start: '2026-12-14',
    phase: 'build',
    tue: 6,
    wed: { kind: 'marathon-pace', km: 9, blockKm: 5 },
    long: { km: 18, day: 'sat' },
  },
  {
    start: '2026-12-21',
    phase: 'cutback',
    tue: 5,
    tueNote: 'Upper target 5 km. Anywhere from 0–5 km is enough, and skipping it is fine.',
    wed: { kind: 'easy', km: 7 },
    long: { km: 14, day: 'sat' },
    note: 'Cutback week. Distance comes down so the previous weeks can sink in.',
  },
  {
    start: '2026-12-28',
    phase: 'build',
    tue: 6,
    wed: { kind: 'threshold', km: 9, reps: 2, repKm: 2 },
    long: { km: 20, day: 'sat' },
  },
  {
    start: '2027-01-04',
    phase: 'build',
    tue: 6,
    wed: { kind: 'marathon-pace', km: 10, blockKm: 6 },
    long: { km: 22, day: 'sat' },
  },
  {
    start: '2027-01-11',
    phase: 'cutback',
    tue: 6,
    tueNote: 'Upper target 6 km. Anywhere from 0–6 km is enough.',
    wed: { kind: 'easy', km: 8 },
    long: { km: 16, day: 'sat' },
    note: 'Cutback week.',
  },
  {
    start: '2027-01-18',
    phase: 'build',
    tue: 7,
    wed: { kind: 'marathon-pace', km: 10, blockKm: 2, reps: 3 },
    long: { km: 24, day: 'sat' },
  },
  {
    start: '2027-01-25',
    phase: 'build',
    tue: 7,
    wed: { kind: 'threshold', km: 10, reps: 2, repKm: 2 },
    long: { km: 26, day: 'sat' },
  },
  {
    start: '2027-02-01',
    phase: 'cutback',
    tue: 6,
    wed: { kind: 'easy', km: 8 },
    long: { km: 20, day: 'sat', mpKm: 5 },
    note: 'Cutback. The marathon-pace piece inside the long run replaces midweek intensity. Skip it and run easy if you are not ready.',
  },
  {
    start: '2027-02-08',
    phase: 'build',
    tue: 7,
    wed: { kind: 'marathon-pace', km: 10, blockKm: 6 },
    long: { km: 28, day: 'sat' },
  },
  {
    start: '2027-02-15',
    phase: 'peak',
    tue: 6,
    wed: { kind: 'easy', km: 8 },
    long: { km: 28, maxKm: 30, day: 'sat' },
    note: 'Conditional peak. 28–30 km is not a pass mark for the time goal.',
  },
  {
    start: '2027-02-22',
    phase: 'taper',
    tue: 5,
    wed: { kind: 'marathon-pace', km: 8, blockKm: 4 },
    long: { km: 20, day: 'sat' },
    note: 'Taper. No catch-up mileage and no fitness test.',
  },
  {
    start: '2027-03-01',
    phase: 'taper',
    tue: 5,
    wed: { kind: 'marathon-pace', km: 6, blockKm: 3 },
    long: { km: 12, day: 'sat' },
    note: 'Taper. Keep the legs fresh.',
  },
  {
    start: '2027-03-08',
    phase: 'race',
    tue: null,
    wed: { kind: 'easy', km: 5, strides: true },
    long: { km: 42.195, day: 'sun', race: true },
    note: 'Race week. The marathon is the session. Nothing earlier in the week is a dress rehearsal for suffering.',
  },
];

function metres(km: number): number {
  return Math.round(km * 1000);
}

function step(partial: WorkoutStep): WorkoutStep {
  return partial;
}

function easyStep(id: string, kind: WorkoutStep['kind'], distanceMetres: number, presets: PacePresets, notes: string): WorkoutStep {
  return step({
    id,
    kind,
    duration: { kind: 'distance', metres: distanceMetres },
    pace: presets.easy.pace,
    rpe: presets.easy.rpe,
    notes,
  });
}

function buildWednesday(id: string, spec: Wednesday, presets: PacePresets): { steps: WorkoutBlock[]; planned: number; estimate: boolean; purpose: string; notes?: string } {
  if (spec.kind === 'easy' && spec.strides) {
    const steps: WorkoutBlock[] = [
      easyStep(`${id}-easy`, 'easy', 4000, presets, 'Relaxed. The strides are optional.'),
      {
        kind: 'repeat',
        id: `${id}-strides`,
        count: 4,
        omitFinalRecovery: true,
        steps: [
          step({
            id: `${id}-stride`,
            kind: 'strides',
            duration: { kind: 'time', seconds: 20 },
            pace: presets.intervals.pace,
            rpe: [5, 6],
            notes: 'Relaxed strides, not a sprint.',
          }),
          step({
            id: `${id}-float`,
            kind: 'recovery',
            duration: { kind: 'time', seconds: 45 },
            recoveryMethod: 'walk',
            notes: 'Walk back. Easy.',
          }),
        ],
      },
      easyStep(`${id}-cd`, 'cool-down', 1000, presets, 'Jog it home.'),
    ];
    return {
      steps,
      planned: 5000,
      estimate: true,
      purpose: 'Short easy run with optional relaxed strides. Keep the week light before the race.',
      notes: '5 km easy is the target. Strides are timed, so the step total is an estimate. Skip the strides if you want a plain easy run.',
    };
  }
  if (spec.kind === 'easy') {
    return {
      steps: [easyStep(`${id}-easy`, 'easy', metres(spec.km), presets, 'Conversational. Slow down rather than chasing pace.')],
      planned: metres(spec.km),
      estimate: false,
      purpose: 'Priority easy day. Keep it light so the long run stays the endurance session.',
    };
  }
  if (spec.kind === 'steady') {
    const total = metres(spec.km);
    const warm = 1500;
    const cool = 1500;
    const work = total - warm - cool;
    if (work < 1000) throw new Error(`Steady session ${id} is too short to build.`);
    return {
      steps: [
        easyStep(`${id}-wu`, 'warm-up', warm, presets, 'Ease in.'),
        step({
          id: `${id}-steady`,
          kind: 'work',
          duration: { kind: 'distance', metres: work },
          pace: presets.steady.pace,
          rpe: presets.steady.rpe,
          notes: 'Controlled. Hills and heat are a reason to slow down.',
        }),
        easyStep(`${id}-cd`, 'cool-down', cool, presets, 'Jog easy to finish.'),
      ],
      planned: total,
      estimate: false,
      purpose: 'Priority steady run. Controlled effort, not a threshold session.',
    };
  }
  if (spec.kind === 'threshold') {
    const workMetres = Math.round(spec.reps * spec.repKm * 1000);
    const warm = 2000;
    const cool = metres(spec.km) - warm - workMetres;
    if (cool < 1000) throw new Error(`Threshold session ${id} has no room for a cool-down.`);
    const steps: WorkoutBlock[] = [
      easyStep(`${id}-wu`, 'warm-up', warm, presets, 'At least 2 km easy before the reps.'),
      {
        kind: 'repeat',
        id: `${id}-reps`,
        count: spec.reps,
        omitFinalRecovery: true,
        steps: [
          step({
            id: `${id}-work`,
            kind: 'work',
            duration: { kind: 'distance', metres: Math.round(spec.repKm * 1000) },
            pace: presets.threshold.pace,
            rpe: presets.threshold.rpe,
            notes: 'Hard but controlled. Subject to clinician guidance.',
          }),
          step({
            id: `${id}-rec`,
            kind: 'recovery',
            duration: { kind: 'time', seconds: 120 },
            recoveryMethod: 'jog',
            rpe: [2, 3],
            notes: '2 min easy jog between reps only.',
          }),
        ],
      },
      easyStep(`${id}-cd`, 'cool-down', cool, presets, 'Easy running to close the session.'),
    ];
    return {
      steps,
      planned: metres(spec.km),
      estimate: workoutHasTimeBasedStep(steps),
      purpose: `Priority session: ${spec.reps} × ${spec.repKm} km threshold inside ${spec.km} km. One quality run this week.`,
      notes: 'Use RPE and the talk test with the pace range. Do not force the pace in heat, on hills, when tired, or in pain. Recoveries are timed, so total distance is an estimate.',
    };
  }
  const reps = spec.reps ?? 1;
  const repMetres = metres(spec.blockKm);
  const workMetres = repMetres * reps;
  const warm = reps > 1 ? 2000 : 1500;
  const cool = metres(spec.km) - warm - workMetres;
  if (cool < 1000) throw new Error(`Marathon-pace session ${id} has no room for a cool-down.`);
  const workStep = step({
    id: `${id}-mp`,
    kind: 'work',
    duration: { kind: 'distance', metres: repMetres },
    pace: presets.marathon.pace,
    rpe: presets.marathon.rpe,
    notes: 'Marathon pace, controlled. Skip the block and run easy if the day is off.',
  });
  const steps: WorkoutBlock[] = [
    easyStep(`${id}-wu`, 'warm-up', warm, presets, 'Easy warm-up.'),
  ];
  if (reps > 1) {
    steps.push({
      kind: 'repeat',
      id: `${id}-reps`,
      count: reps,
      omitFinalRecovery: true,
      steps: [
        workStep,
        step({
          id: `${id}-rec`,
          kind: 'recovery',
          duration: { kind: 'time', seconds: 120 },
          recoveryMethod: 'jog',
          notes: '2 min easy jog between reps only.',
        }),
      ],
    });
  } else {
    steps.push(workStep);
  }
  steps.push(easyStep(`${id}-cd`, 'cool-down', cool, presets, 'Easy to the planned distance.'));
  const shape = reps > 1 ? `${reps} × ${spec.blockKm} km marathon pace` : `${spec.blockKm} km marathon pace`;
  return {
    steps,
    planned: metres(spec.km),
    estimate: workoutHasTimeBasedStep(steps),
    purpose: `Priority session: ${shape} inside ${spec.km} km.`,
    notes: 'Marathon pace is a tool for the goal, not a pass mark. It is not required if guidance is still open or the day feels heavy.',
  };
}

function buildLong(id: string, spec: LongRun, presets: PacePresets, phase: Phase): { steps: WorkoutBlock[]; planned: number; max?: number; estimate: boolean; purpose: string; notes?: string; type: PlannedSession['type'] } {
  if (spec.race) {
    return {
      type: 'race',
      steps: [
        step({
          id: `${id}-race`,
          kind: 'race',
          duration: { kind: 'distance', metres: 42195 },
          pace: { fastSecPerKm: presets.marathon.pace.fastSecPerKm, slowSecPerKm: presets.easy.pace.slowSecPerKm },
          notes: 'Start conservatively. A goal time is a plan, not a promise. Walk aid stations if you need to.',
        }),
      ],
      planned: 42195,
      estimate: false,
      purpose: 'Race day. The marathon is the session.',
      notes: 'Chip time and GPS time are different things. Record both if you have them, and do not treat either as proof of fitness or safety.',
    };
  }
  const total = metres(spec.km);
  if (spec.mpKm && spec.mpKm > 0) {
    const mp = metres(spec.mpKm);
    const easy = total - mp;
    const before = Math.round(easy / 2);
    const after = easy - before;
    return {
      type: 'long',
      steps: [
        easyStep(`${id}-before`, 'easy', before, presets, 'Settle in. The marathon-pace block is optional.'),
        step({
          id: `${id}-mp`,
          kind: 'work',
          duration: { kind: 'distance', metres: mp },
          pace: presets.marathon.pace,
          rpe: presets.marathon.rpe,
          notes: 'Up to this distance at marathon pace, only if you are ready. Otherwise stay easy.',
        }),
        easyStep(`${id}-after`, 'easy', after, presets, 'Finish easy.'),
      ],
      planned: total,
      estimate: false,
      purpose: 'Cutback long run with an optional marathon-pace piece. This replaces midweek intensity rather than adding a second hard session.',
      notes: 'If the pace block is not appropriate, run the whole distance easy.',
    };
  }
  const taperNote = phase === 'taper' || phase === 'race' ? ' Taper: do not turn this into a test.' : '';
  const peakNote = spec.maxKm ? ` You can extend toward ${spec.maxKm} km only if recent long runs have felt steady. It is not mandatory.` : '';
  return {
    type: 'long',
    steps: [
      easyStep(
        `${id}-long`,
        'easy',
        total,
        presets,
        'Conversational. Walk the hills if you need to. Fuel practice matters once you are out past about 75 minutes.',
      ),
    ],
    planned: total,
    max: spec.maxKm ? metres(spec.maxKm) : undefined,
    estimate: false,
    purpose: 'Priority long run. Time on feet, easy enough to finish feeling you could have continued.',
    notes: `Easy throughout.${peakNote}${taperNote}`.trim(),
  };
}

export function buildSeedPlan(presets: PacePresets = defaultPacePresets()): { weeks: WeekPlan[]; sessions: PlannedSession[] } {
  const weeks: WeekPlan[] = [];
  const sessions: PlannedSession[] = [];
  for (const template of WEEKS) {
    weeks.push({
      id: template.start,
      weekStart: template.start,
      phase: template.phase,
      mode: 3,
      ...(template.note ? { notes: template.note } : {}),
    });
    if (template.tue != null) {
      const id = `${template.start}-tue`;
      const planned = metres(template.tue);
      sessions.push({
        id,
        date: addDays(template.start, 1),
        originalDate: addDays(template.start, 1),
        weekId: template.start,
        type: 'easy',
        priority: 'optional',
        status: 'planned',
        plannedMetres: planned,
        distanceIsEstimate: false,
        planVersion: 1,
        purpose: 'Optional easy run. Drop this first in a two-run week. It is not a second quality session.',
        notes: template.tueNote ?? 'Keep it genuinely easy. Skip it when padel or the day has already been enough.',
        steps: [easyStep(`${id}-easy`, 'easy', planned, presets, 'Conversational. Shorter than the target is fine.')],
      });
    }
    const wednesday = buildWednesday(`${template.start}-wed`, template.wed, presets);
    sessions.push({
      id: `${template.start}-wed`,
      date: addDays(template.start, 2),
      originalDate: addDays(template.start, 2),
      weekId: template.start,
      type: template.wed.kind === 'threshold'
        ? 'threshold'
        : template.wed.kind === 'marathon-pace'
          ? 'marathon-pace'
          : template.wed.kind === 'steady'
            ? 'steady'
            : 'easy',
      priority: 'core',
      status: 'planned',
      plannedMetres: wednesday.planned,
      distanceIsEstimate: wednesday.estimate,
      planVersion: 1,
      purpose: wednesday.purpose,
      ...(wednesday.notes ? { notes: wednesday.notes } : {}),
      steps: wednesday.steps,
    });
    const longId = template.long.race ? `${RACE_DATE}-race` : `${template.start}-long`;
    const longDate = addDays(template.start, template.long.day === 'sat' ? 5 : 6);
    const long = buildLong(longId, template.long, presets, template.phase);
    sessions.push({
      id: longId,
      date: longDate,
      originalDate: longDate,
      weekId: template.start,
      type: long.type,
      priority: 'core' satisfies Priority,
      status: 'planned',
      plannedMetres: long.planned,
      ...(long.max ? { plannedMetresMax: long.max } : {}),
      distanceIsEstimate: long.estimate,
      planVersion: 1,
      purpose: long.purpose,
      ...(long.notes ? { notes: long.notes } : {}),
      steps: long.steps,
    });
  }
  return { weeks, sessions };
}

function defaultCommitments(): Commitment[] {
  return [
    {
      id: 'mon-tennis',
      label: 'Tennis coaching',
      kind: 'tennis',
      weekday: 0,
      intensity: 'unknown',
      lowerBody: true,
      blocksRunning: false,
      notes: 'No run scheduled. Load varies — do not assume coaching is an easy day.',
    },
    {
      id: 'tue-padel',
      label: 'Padel',
      kind: 'padel',
      weekday: 1,
      intensity: 'unknown',
      lowerBody: true,
      blocksRunning: false,
      notes: 'Optional easy run only if you are fresh.',
    },
    {
      id: 'thu-tennis',
      label: 'Tennis coaching',
      kind: 'tennis',
      weekday: 3,
      intensity: 'unknown',
      lowerBody: true,
      blocksRunning: false,
      notes: 'No run scheduled by default.',
    },
    {
      id: 'sat-gym',
      label: 'Gym',
      kind: 'gym',
      weekday: 5,
      intensity: 'unknown',
      lowerBody: false,
      notes: 'Optional upper-body work after the long run, only if it is appropriate that day.',
      blocksRunning: false,
    },
  ];
}

function defaultResults(): RaceResult[] {
  return [
    {
      id: 'newbury-10k-2026-08-09',
      name: 'Newbury 10K',
      date: '2026-08-09',
      distanceMetres: 10000,
      chipSeconds: null,
      gpsSeconds: 44 * 60 + 59,
      notes: '44:59 GPS. Official result was not independently confirmed in the planning brief.',
    },
    {
      id: 'greenham-10k-2026-10-04',
      name: 'Greenham 10K',
      date: '2026-10-04',
      distanceMetres: 10000,
      chipSeconds: 44 * 60 + 30,
      gpsSeconds: 43 * 60 + 53,
      notes: '44:30 official chip. 43:53 is a GPS 10K split before the finish, not the chip time.',
    },
  ];
}

export function createInitialData(): AppData {
  const pacePresets = defaultPacePresets();
  const { weeks, sessions } = buildSeedPlan(pacePresets);
  return {
    schemaVersion: 1,
    onboarded: false,
    profile: {
      displayName: '',
      ageYears: null,
      heightCm: null,
      weightKg: null,
      guidance: 'unknown',
      guidanceDate: null,
      guidanceNotes: '',
      restrictions: '',
      injuryNotes: '',
      minimumRunsPerWeek: 2,
      preferredRunsPerWeek: 3,
      allowFourthRun: false,
      recentToleratedLongRunMetres: 12000,
      pacePresets,
      gelCarbGrams: null,
      preferredProducts: '',
      waterCarry: '',
      breakfastNotes: 'Plain bagel, banana, honey, electrolyte drink. Adjust the timing to the event and to what you tolerate.',
      speedSessionNotes:
        '5 × 1 km in 3:44, 4:03, 4:00, 3:56, 4:05 with 90 s recovery. 3 × 1.5 km at 3:50, 4:04 and 4:03 per km with 2 min walking recovery. A downhill first rep or a road crossing can make one split look faster than the effort was.',
      defaultShoeId: null,
    },
    race: {
      name: 'First marathon',
      date: RACE_DATE,
      distanceMetres: 42195,
      primaryGoalSeconds: PRIMARY_GOAL_SECONDS,
      secondaryGoalSeconds: SECONDARY_GOAL_SECONDS,
      fallbackGoalSeconds: FALLBACK_GOAL_SECONDS,
      fallbackLabel: '3:40:00 or a healthy finish',
    },
    weeks,
    sessions,
    logs: [],
    commitments: defaultCommitments(),
    overrides: [] as AvailabilityOverride[],
    crossTraining: [],
    checkIns: [],
    raceResults: defaultResults(),
    changes: [],
    dismissedProposalIds: [],
    activities: [],
    activityApplications: [],
    dismissedActivityMatches: [],
    shoes: [],
    sync: { workerUrl: '', accessToken: '', lastSyncedAt: null },
  };
}
