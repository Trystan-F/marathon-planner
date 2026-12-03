import { describe, expect, it } from 'vitest';
import { estimateFuel, fuelBand, fuelPractice, waterReminder } from './fuel';
import type { RunLog } from './types';

function assertFiniteTree(value: unknown): void {
  if (typeof value === 'number') {
    expect(Number.isFinite(value)).toBe(true);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach(assertFiniteTree);
    return;
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach(assertFiniteTree);
  }
}

describe('fuel estimates', () => {
  it('uses duration and gel carbohydrate, and shows rounding', () => {
    const result = estimateFuel({
      durationSeconds: 90 * 60,
      distanceMetres: 18_000,
      carbGramsPerHour: 60,
      gelCarbGrams: 30,
      otherCarbGrams: 0,
    });
    expect(result.ok).toBe(true);
    expect(result.exactGels).toBeCloseTo(3, 5);
    expect(result.gels).toBe(3);
    expect(result.actualGramsPerHour).toBeCloseTo(60, 5);
    expect(result.gelTimingSeconds).toHaveLength(3);
    expect(result.roundingNote.length).toBeGreaterThan(0);
    assertFiniteTree(result);
  });

  it('does not divide by zero when the gel size is empty or zero', () => {
    for (const gelCarbGrams of [null, 0]) {
      const result = estimateFuel({
        durationSeconds: 3600,
        distanceMetres: 15_000,
        carbGramsPerHour: 40,
        gelCarbGrams,
        otherCarbGrams: 10,
      });
      expect(result.ok).toBe(true);
      expect(result.gels).toBeNull();
      expect(result.actualGramsPerHour).toBeCloseTo(10, 5);
      assertFiniteTree(result);
    }
  });

  it('rejects empty, negative, NaN and infinite inputs without producing non-finite numbers', () => {
    const cases = [
      estimateFuel({
        durationSeconds: null,
        distanceMetres: null,
        carbGramsPerHour: null,
        gelCarbGrams: null,
        otherCarbGrams: null,
      }),
      estimateFuel({
        durationSeconds: 0,
        distanceMetres: 0,
        carbGramsPerHour: 40,
        gelCarbGrams: 25,
        otherCarbGrams: 0,
      }),
      estimateFuel({
        durationSeconds: -10,
        distanceMetres: 10_000,
        carbGramsPerHour: 40,
        gelCarbGrams: 25,
        otherCarbGrams: 0,
      }),
      estimateFuel({
        durationSeconds: Number.NaN,
        distanceMetres: Number.NaN,
        carbGramsPerHour: Number.NaN,
        gelCarbGrams: Number.NaN,
        otherCarbGrams: Number.NaN,
      }),
      estimateFuel({
        durationSeconds: 3600,
        distanceMetres: 10_000,
        carbGramsPerHour: Number.POSITIVE_INFINITY,
        gelCarbGrams: Number.POSITIVE_INFINITY,
        otherCarbGrams: -5,
      }),
    ];
    for (const result of cases) {
      expect(result.ok).toBe(false);
      assertFiniteTree(result);
    }
  });

  it('picks the practice band from distance and reminds that fluid is to thirst', () => {
    expect(fuelBand(15_000).label).toBe('14–16 km');
    expect(fuelBand(18_000).suggestedGramsPerHour).toBe(35);
    expect(fuelBand(22_000).carbMin).toBe(40);
    expect(fuelBand(28_000).carbMax).toBe(70);
    expect(fuelBand(42_195).carbMin).toBe(60);
    expect(waterReminder()).toMatch(/thirst/i);
    expect(waterReminder()).not.toMatch(/NaN|Infinity/);
    const settled: RunLog = {
      id: 'long',
      date: '2026-12-05',
      actualMetres: 16_000,
      elapsedSeconds: 5400,
      fuel: { carbGrams: 40, gi: 'fine', timing: 'At 40 min', fluidMl: 200 },
    };
    expect(fuelPractice([settled]).headline).toBe('About 27 g/hour sat well.');
    expect(fuelPractice([]).headline).toMatch(/No long-run fuel/);
  });
});
