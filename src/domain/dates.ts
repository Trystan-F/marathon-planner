import type { LocalDate } from './types';

const DAY_MS = 86_400_000;

export function isValidDate(iso: string): iso is LocalDate {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  if (y === undefined || m === undefined || d === undefined) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parts(iso: LocalDate): { y: number; m: number; d: number } {
  if (!isValidDate(iso)) throw new Error(`Invalid local date: ${iso}`);
  const [y, m, d] = iso.split('-').map(Number);
  return { y: y as number, m: m as number, d: d as number };
}

export function addDays(iso: LocalDate, days: number): LocalDate {
  const { y, m, d } = parts(iso);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** 0 Monday … 6 Sunday, from the calendar date, not the host timezone. */
export function weekdayIndex(iso: LocalDate): number {
  const { y, m, d } = parts(iso);
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (js + 6) % 7;
}

export function weekStartMonday(iso: LocalDate): LocalDate {
  return addDays(iso, -weekdayIndex(iso));
}

export function daysBetween(from: LocalDate, to: LocalDate): number {
  const a = parts(from);
  const b = parts(to);
  const da = Date.UTC(a.y, a.m - 1, a.d);
  const db = Date.UTC(b.y, b.m - 1, b.d);
  return Math.round((db - da) / DAY_MS);
}

export function isWithin(date: LocalDate, start: LocalDate, end: LocalDate): boolean {
  return date >= start && date <= end;
}

/** Calendar date in Europe/London for an instant. */
export function todayIso(now: Date = new Date()): LocalDate {
  const formatted = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  if (!isValidDate(formatted)) throw new Error(`Could not resolve London date from ${now.toISOString()}`);
  return formatted;
}

export function compareDates(a: LocalDate, b: LocalDate): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}
