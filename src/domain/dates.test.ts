import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, isValidDate, todayIso, weekStartMonday, weekdayIndex } from './dates';

describe('local dates', () => {
  it('rejects impossible calendar dates', () => {
    expect(isValidDate('2026-02-31')).toBe(false);
    expect(isValidDate('2026-11-30')).toBe(true);
  });

  it('adds days without shifting across a month or year boundary', () => {
    expect(addDays('2026-11-30', 7)).toBe('2026-12-07');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-08', 6)).toBe('2027-03-14');
  });

  it('uses Monday-start weeks', () => {
    expect(weekdayIndex('2026-11-30')).toBe(0);
    expect(weekdayIndex('2027-03-14')).toBe(6);
    expect(weekStartMonday('2026-12-01')).toBe('2026-11-30');
    expect(daysBetween('2026-12-01', '2027-03-14')).toBe(103);
  });

  it('resolves Europe/London calendar dates across BST and GMT', () => {
    expect(todayIso(new Date('2026-07-01T23:30:00Z'))).toBe('2026-07-02');
    expect(todayIso(new Date('2026-01-15T00:30:00Z'))).toBe('2026-01-15');
    expect(todayIso(new Date('2026-12-01T12:00:00Z'))).toBe('2026-12-01');
  });
});
