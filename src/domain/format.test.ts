import { describe, expect, it } from 'vitest';
import { formatKmh, formatKmhRange, formatPaceRangeLabel, formatPaceWithSpeed, kmhFromSecPerKm } from './format';

describe('treadmill speed', () => {
  it('converts seconds per km with km/h = 60 / minutes-per-km, to one decimal', () => {
    expect(kmhFromSecPerKm(330)).toBe(10.9);
    expect(kmhFromSecPerKm(350)).toBe(10.3);
    expect(formatKmh(330)).toBe('10.9 km/h');
    expect(60 / (330 / 60)).toBeCloseTo(10.909, 3);
    expect(kmhFromSecPerKm(330)).toBe(Math.round((60 / (330 / 60)) * 10) / 10);
  });

  it('keeps a pace range and its speed in the same end order', () => {
    expect(formatPaceRangeLabel(330, 350)).toBe('5:30–5:50/km');
    expect(formatKmhRange(330, 350)).toBe('10.9–10.3 km/h');
  });

  it('rejects empty, zero, and non-finite paces', () => {
    expect(kmhFromSecPerKm(0)).toBeNull();
    expect(kmhFromSecPerKm(-5)).toBeNull();
    expect(kmhFromSecPerKm(Number.NaN)).toBeNull();
    expect(kmhFromSecPerKm(Number.POSITIVE_INFINITY)).toBeNull();
    expect(formatKmh(0)).toBeNull();
    expect(formatKmhRange(330, 0)).toBeNull();
    expect(formatPaceWithSpeed(0)).toBe('—');
    expect(formatPaceWithSpeed(Number.NaN)).toBe('—');
  });

  it('prints one speed when both ends are the same', () => {
    expect(formatKmhRange(300, 300)).toBe('12.0 km/h');
    expect(formatPaceWithSpeed(299)).toBe('4:59/km · 12.0 km/h');
  });
});
