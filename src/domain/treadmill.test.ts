import { describe, expect, it } from 'vitest';
import { treadmillSteps } from './treadmill';
import type { WorkoutBlock } from './types';

const blocks: WorkoutBlock[] = [
  {
    id: 'wu',
    kind: 'warm-up',
    duration: { kind: 'distance', metres: 1500 },
    pace: { fastSecPerKm: 330, slowSecPerKm: 350 },
  },
  {
    id: 'reps',
    kind: 'repeat',
    count: 2,
    omitFinalRecovery: true,
    steps: [
      { id: 'work', kind: 'work', duration: { kind: 'distance', metres: 2000 }, pace: { fastSecPerKm: 260, slowSecPerKm: 270 } },
      { id: 'rec', kind: 'recovery', duration: { kind: 'time', seconds: 120 }, recoveryMethod: 'jog' },
    ],
  },
];

describe('treadmill steps', () => {
  it('lists pace and km/h, and skips the recovery after the last rep', () => {
    const steps = treadmillSteps(blocks);
    expect(steps.map((step) => step.title)).toEqual(['Warm-up', 'Work · 1 of 2', 'Recovery · 1 of 2', 'Work · 2 of 2']);
    expect(steps[0]?.pace).toBe('5:30–5:50/km');
    expect(steps[0]?.speed).toBe('10.9–10.3 km/h');
    expect(steps[2]?.detail).toBe('2:00');
    expect(steps[2]?.speed).toBeNull();
  });
});
