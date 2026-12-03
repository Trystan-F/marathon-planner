import { isValidDate, todayIso } from '../dates';
import type { LocalDate } from '../types';

/** Calendar date in Europe/London. A timestamp with no zone keeps its written date. */
export function toLondonDate(value: string): LocalDate | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/[zZ]$/.test(trimmed) || /[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    const instant = new Date(trimmed);
    if (Number.isNaN(instant.getTime())) return null;
    return todayIso(instant);
  }
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const date = `${iso[1]}-${iso[2]}-${iso[3]}`;
    return isValidDate(date) ? date : null;
  }
  const uk = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (uk) {
    const day = uk[1] ?? '';
    const month = uk[2] ?? '';
    const year = uk[3] ?? '';
    const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    return isValidDate(date) ? date : null;
  }
  const named = trimmed.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/);
  if (named) {
    const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const month = monthNames.indexOf((named[1] ?? '').slice(0, 3).toLowerCase()) + 1;
    const day = named[2] ?? '';
    const year = named[3] ?? '';
    if (month > 0) {
      const date = `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
      return isValidDate(date) ? date : null;
    }
  }
  return null;
}
