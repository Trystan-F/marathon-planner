import { describe, expect, it } from 'vitest';
import { formatPace } from './format';
import { MARATHON_METRES, paceSecondsPerKm } from './pace';

describe('goal pace', () => {
  it('derives about 4:59/km from 3:29:59 and the full 42.195 km', () => {
    const goal = 3 * 3600 + 29 * 60 + 59;
    const pace = paceSecondsPerKm(goal, MARATHON_METRES);
    expect(pace).not.toBeNull();
    expect(pace).toBeCloseTo(goal / 42.195, 8);
    expect(formatPace(pace as number)).toBe('4:59');
    expect(formatPace(pace as number, 1)).toBe('4:58.6');

    const shortened = paceSecondsPerKm(goal, 42_000);
    expect(shortened).not.toBeNull();
    expect(Math.abs((pace as number) - (shortened as number))).toBeGreaterThan(1);
    expect(formatPace(shortened as number)).toBe('5:00');
  });

  it('returns null for empty or non-finite inputs', () => {
    expect(paceSecondsPerKm(0, MARATHON_METRES)).toBeNull();
    expect(paceSecondsPerKm(3600, 0)).toBeNull();
    expect(paceSecondsPerKm(Number.NaN, MARATHON_METRES)).toBeNull();
    expect(paceSecondsPerKm(3600, Number.POSITIVE_INFINITY)).toBeNull();
  });
});
