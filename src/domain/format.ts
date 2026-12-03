import { weekdayIndex } from './dates';
import type { LocalDate } from './types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export function formatUkDate(iso: LocalDate): string {
  const [y, m, d] = iso.split('-').map(Number);
  const month = MONTHS[(m ?? 1) - 1] ?? '';
  return `${d} ${month} ${y}`;
}

/** Day and month, without the year. Charts and week rows use this. */
export function formatUkShort(iso: LocalDate): string {
  const [, m, d] = iso.split('-').map(Number);
  const month = MONTHS[(m ?? 1) - 1] ?? '';
  return `${d} ${month}`;
}

export function weekdayLong(iso: LocalDate): string {
  return WEEKDAYS[weekdayIndex(iso)] ?? 'Monday';
}

export function weekdayShort(iso: LocalDate): string {
  return WEEKDAYS_SHORT[weekdayIndex(iso)] ?? 'Mon';
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

/** Pace as m:ss, or m:ss.d when decimals is 1. Rounds to the nearest second when decimals is 0. */
export function formatPace(secPerKm: number, decimals = 0): string {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0) return '—';
  if (decimals <= 0) {
    const total = Math.round(secPerKm);
    const m = Math.floor(total / 60);
    const s = total - m * 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }
  const m = Math.floor(secPerKm / 60);
  const s = secPerKm - m * 60;
  const width = 2 + 1 + decimals;
  return `${m}:${s.toFixed(decimals).padStart(width, '0')}`;
}

/**
 * Kilometres per hour from seconds per kilometre.
 * km/h = 60 / minutes-per-km, rounded to one decimal.
 */
export function kmhFromSecPerKm(secPerKm: number): number | null {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0) return null;
  const kmh = 60 / (secPerKm / 60);
  if (!Number.isFinite(kmh) || kmh <= 0) return null;
  return Math.round(kmh * 10) / 10;
}

export function formatKmh(secPerKm: number): string | null {
  const kmh = kmhFromSecPerKm(secPerKm);
  return kmh == null ? null : `${kmh.toFixed(1)} km/h`;
}

/** Pace range as printed, fast end then slow end: 5:30–5:50/km. */
export function formatPaceRangeLabel(fastSecPerKm: number, slowSecPerKm: number): string {
  return `${formatPace(fastSecPerKm)}–${formatPace(slowSecPerKm)}/km`;
}

/**
 * Speed for the same ends as the pace range. 5:30–5:50/km is 10.9–10.3 km/h,
 * so each speed sits with the pace it came from.
 */
export function formatKmhRange(fastSecPerKm: number, slowSecPerKm: number): string | null {
  const fast = kmhFromSecPerKm(fastSecPerKm);
  const slow = kmhFromSecPerKm(slowSecPerKm);
  if (fast == null || slow == null) return null;
  if (fast === slow) return `${fast.toFixed(1)} km/h`;
  return `${fast.toFixed(1)}–${slow.toFixed(1)} km/h`;
}

/** Tooltip and other plain-text pace lines. Invalid pace stays as an em dash. */
export function formatPaceWithSpeed(secPerKm: number): string {
  const pace = formatPace(secPerKm);
  const speed = formatKmh(secPerKm);
  if (pace === '—') return '—';
  return speed == null ? `${pace}/km` : `${pace}/km · ${speed}`;
}

export function formatKm(metres: number, digits = 1): string {
  if (!Number.isFinite(metres)) return '—';
  return (metres / 1000).toFixed(digits);
}

export function parseClock(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(':').map((part) => Number(part));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 3) {
    const [h, m, s] = parts;
    if (h === undefined || m === undefined || s === undefined) return null;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const [m, s] = parts;
    if (m === undefined || s === undefined) return null;
    return m * 60 + s;
  }
  return null;
}

export function parseKm(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 1000);
}

export function countdownLabel(days: number): string {
  if (days > 1) return `${days} days to the start line`;
  if (days === 1) return 'Tomorrow';
  if (days === 0) return 'Race day';
  return 'Race day has passed';
}
