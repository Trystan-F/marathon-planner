import type { LocalDate, RunLog } from './types';

export type FuelInput = {
  durationSeconds: number | null;
  distanceMetres: number | null;
  carbGramsPerHour: number | null;
  gelCarbGrams: number | null;
  otherCarbGrams: number | null;
  paceSecPerKm?: number | null;
};

export type FuelEstimate = {
  ok: boolean;
  message: string;
  durationSeconds: number | null;
  durationIsEstimate: boolean;
  carbGramsPerHourTarget: number | null;
  exactGels: number | null;
  gels: number | null;
  gelTimingSeconds: number[] | null;
  actualCarbGrams: number | null;
  actualGramsPerHour: number | null;
  roundingNote: string;
};

export type FuelBand = {
  label: string;
  practice: string;
  carbMin: number | null;
  carbMax: number | null;
  suggestedGramsPerHour: number | null;
};

const EASY_PACE_SEC = 330;

function finiteOrNull(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

function emptyEstimate(message: string, ok = false): FuelEstimate {
  return {
    ok,
    message,
    durationSeconds: null,
    durationIsEstimate: false,
    carbGramsPerHourTarget: null,
    exactGels: null,
    gels: null,
    gelTimingSeconds: null,
    actualCarbGrams: null,
    actualGramsPerHour: null,
    roundingNote: '',
  };
}

export function fuelBand(distanceMetres: number): FuelBand {
  const km = distanceMetres / 1000;
  if (km >= 42) {
    return {
      label: 'Marathon',
      practice: '60–75 g carbohydrate per hour if you have practised it and it sits well.',
      carbMin: 60,
      carbMax: 75,
      suggestedGramsPerHour: 65,
    };
  }
  if (km >= 26) {
    return {
      label: '26–30 km',
      practice: '50–70 g/hour if tolerated.',
      carbMin: 50,
      carbMax: 70,
      suggestedGramsPerHour: 60,
    };
  }
  if (km >= 22) {
    return {
      label: '22–24 km',
      practice: '40–50 g/hour.',
      carbMin: 40,
      carbMax: 50,
      suggestedGramsPerHour: 45,
    };
  }
  if (km >= 18) {
    return {
      label: '18–20 km',
      practice: '30–40 g carbohydrate per hour.',
      carbMin: 30,
      carbMax: 40,
      suggestedGramsPerHour: 35,
    };
  }
  if (km >= 14) {
    return {
      label: '14–16 km',
      practice: 'Practise 1–2 gels, as tolerated. There is no need to hit a high hourly target yet.',
      carbMin: null,
      carbMax: null,
      suggestedGramsPerHour: null,
    };
  }
  return {
    label: 'Under 14 km',
    practice: 'Fuelling practice is optional at this distance. Use the session to check what you carry.',
    carbMin: null,
    carbMax: null,
    suggestedGramsPerHour: null,
  };
}

export function gelTimings(count: number, durationSeconds: number): number[] {
  if (!Number.isFinite(count) || !Number.isFinite(durationSeconds) || count <= 0 || durationSeconds <= 0) return [];
  const gels = Math.floor(count);
  const start = Math.min(20 * 60, durationSeconds / 2);
  if (gels === 1) return [Math.round(start)];
  const end = Math.max(start, durationSeconds - Math.min(10 * 60, durationSeconds / 5));
  const step = (end - start) / (gels - 1);
  return Array.from({ length: gels }, (_, index) => Math.round(start + step * index));
}

/**
 * Carbohydrate reminder from duration and gel size.
 * Zero, empty, and non-finite inputs return a message and finite numbers or null — never NaN or Infinity.
 */
export function estimateFuel(input: FuelInput): FuelEstimate {
  let duration = finiteOrNull(input.durationSeconds);
  let durationIsEstimate = false;
  if (duration !== null && duration <= 0) return emptyEstimate('Duration must be greater than zero.');
  if (duration === null) {
    const distance = finiteOrNull(input.distanceMetres);
    const pace = finiteOrNull(input.paceSecPerKm) ?? EASY_PACE_SEC;
    if (distance === null || distance <= 0) {
      return emptyEstimate('Add a duration or a distance to estimate fuelling.');
    }
    if (pace <= 0) return emptyEstimate('Pace must be greater than zero.');
    duration = (distance / 1000) * pace;
    durationIsEstimate = true;
  }

  const target = finiteOrNull(input.carbGramsPerHour);
  if (target === null || target < 0) return emptyEstimate('Carbohydrate target is missing or invalid.');
  const otherRaw = finiteOrNull(input.otherCarbGrams);
  const other = otherRaw ?? 0;
  if (other < 0) return emptyEstimate('Other carbohydrate cannot be negative.');
  const hours = duration / 3600;
  if (!Number.isFinite(hours) || hours <= 0) return emptyEstimate('Duration must be greater than zero.');

  if (target === 0) {
    const actual = other;
    return {
      ok: true,
      message: 'No carbohydrate planned. Do not force fuel.',
      durationSeconds: duration,
      durationIsEstimate,
      carbGramsPerHourTarget: 0,
      exactGels: 0,
      gels: 0,
      gelTimingSeconds: [],
      actualCarbGrams: actual,
      actualGramsPerHour: actual / hours,
      roundingNote: 'Target is 0 g/hour.',
    };
  }

  const gel = finiteOrNull(input.gelCarbGrams);
  const totalCarb = target * hours;
  const fromGels = Math.max(0, totalCarb - other);
  if (gel === null || gel <= 0) {
    return {
      ok: true,
      message: 'Enter the carbohydrate in one gel to estimate a count.',
      durationSeconds: duration,
      durationIsEstimate,
      carbGramsPerHourTarget: target,
      exactGels: null,
      gels: null,
      gelTimingSeconds: null,
      actualCarbGrams: other,
      actualGramsPerHour: other / hours,
      roundingNote: 'Gel size is missing, so no count is shown.',
    };
  }

  const exact = fromGels / gel;
  const gels = Math.max(0, Math.round(exact));
  const actualCarb = gels * gel + other;
  const actualPerHour = actualCarb / hours;
  const rounded = Math.abs(exact - gels) < 0.05
    ? `Exact gel count is ${exact.toFixed(1)}. ${gels} × ${gel} g, plus ${other} g from other sources, is ${actualPerHour.toFixed(0)} g/hour.`
    : `Rounded to ${gels} gels from ${exact.toFixed(1)}. That is ${actualPerHour.toFixed(0)} g/hour against a ${target} g/hour target. More is not automatically better.`;

  return {
    ok: true,
    message: durationIsEstimate
      ? 'Duration is estimated from distance and easy pace. Adjust it if you know your time.'
      : 'A reminder of what to practise, not a prescription. Stop if your stomach protests.',
    durationSeconds: duration,
    durationIsEstimate,
    carbGramsPerHourTarget: target,
    exactGels: exact,
    gels,
    gelTimingSeconds: gelTimings(gels, duration),
    actualCarbGrams: actualCarb,
    actualGramsPerHour: actualPerHour,
    roundingNote: rounded,
  };
}

/** What has actually sat well on long runs. It never tells you to eat more. */
export function fuelPractice(logs: readonly RunLog[]): { headline: string; detail: string } {
  const rows = logs.filter((log) => log.actualMetres >= 14_000 && log.fuel && (log.fuel.carbGrams != null || log.fuel.gi));
  if (rows.length === 0) {
    return {
      headline: 'No long-run fuel logged yet.',
      detail: 'On runs of 14 km or more, record the grams, the fluid, when you took it, and how your stomach felt.',
    };
  }
  const settled = rows.filter((log) => log.fuel?.gi === 'fine' && log.fuel.carbGrams != null && log.elapsedSeconds > 0);
  if (settled.length === 0) {
    return {
      headline: `${rows.length} long run${rows.length === 1 ? '' : 's'} have fuel notes.`,
      detail: 'None are marked as sitting well. Keep uneasy or stopped practices off race day.',
    };
  }
  const perHour = settled.map((log) => (log.fuel?.carbGrams ?? 0) / (log.elapsedSeconds / 3600));
  const average = perHour.reduce((sum, value) => sum + value, 0) / perHour.length;
  if (!Number.isFinite(average)) {
    return { headline: 'Fuel notes are incomplete.', detail: 'A duration is needed before grams per hour can be shown.' };
  }
  return {
    headline: `About ${Math.round(average)} g/hour sat well.`,
    detail: `That comes from ${settled.length} long run${settled.length === 1 ? '' : 's'} you marked as fine. It is a record of practice, not a target to beat.`,
  };
}

export function waterReminder(): string {
  return 'Drink to thirst and the conditions. The planner does not set a fixed fluid volume. Test gels and drinks in training, not on race morning for the first time.';
}

export function breakfastReminder(notes: string, raceDate: LocalDate): string {
  const custom = notes.trim();
  const base = custom.length > 0
    ? custom
    : 'A familiar breakfast you have already tried: plain bagel, banana, honey, electrolyte drink.';
  return `${base} Time it for ${raceDate} and for what you tolerate. This is a reminder, not nutrition advice.`;
}
