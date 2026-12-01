import type { PacePresetName, PacePresets, PaceRange } from './types';

export const MARATHON_METRES = 42_195;

export const PACE_PRESET_ORDER: readonly PacePresetName[] = [
  'recovery',
  'easy',
  'steady',
  'marathon',
  'threshold',
  'intervals',
];

export const PACE_PRESET_LABEL: Record<PacePresetName, string> = {
  recovery: 'Recovery',
  easy: 'Easy / long',
  steady: 'Steady',
  marathon: 'Marathon pace',
  threshold: 'Threshold',
  intervals: 'Faster intervals',
};

/** Seconds per kilometre. Uses the distance you pass — 42.195 km for a marathon, not 42. */
export function paceSecondsPerKm(durationSeconds: number, distanceMetres: number): number | null {
  if (!Number.isFinite(durationSeconds) || !Number.isFinite(distanceMetres)) return null;
  if (durationSeconds <= 0 || distanceMetres <= 0) return null;
  return durationSeconds / (distanceMetres / 1000);
}

export function defaultPacePresets(): PacePresets {
  return {
    recovery: {
      pace: { fastSecPerKm: 335, slowSecPerKm: 360 },
      rpe: [2, 3],
      cue: 'Very relaxed.',
    },
    easy: {
      pace: { fastSecPerKm: 315, slowSecPerKm: 345 },
      rpe: [3, 4],
      cue: 'Conversational. Slower is fine.',
    },
    steady: {
      pace: { fastSecPerKm: 300, slowSecPerKm: 315 },
      rpe: [4, 5],
      cue: 'Controlled. Not a grind.',
    },
    marathon: {
      pace: { fastSecPerKm: 295, slowSecPerKm: 300 },
      rpe: [5, 6],
      cue: 'Goal-specific. Not required early, and not a medical threshold.',
    },
    threshold: {
      pace: { fastSecPerKm: 260, slowSecPerKm: 270 },
      rpe: [6, 7],
      cue: 'Hard but controlled. Only with clinician guidance that allows it.',
    },
    intervals: {
      pace: { fastSecPerKm: 235, slowSecPerKm: 250 },
      rpe: [8, 9],
      cue: 'Faster structured work. Not the focus of this block.',
    },
  };
}

export function formatPaceRange(range: PaceRange, format: (sec: number) => string): string {
  const fast = format(range.fastSecPerKm);
  const slow = format(range.slowSecPerKm);
  return `${fast}–${slow}/km`;
}

export function paceRangeIsSane(range: PaceRange): boolean {
  return (
    Number.isFinite(range.fastSecPerKm) &&
    Number.isFinite(range.slowSecPerKm) &&
    range.fastSecPerKm > 0 &&
    range.slowSecPerKm > 0 &&
    range.fastSecPerKm <= range.slowSecPerKm
  );
}
