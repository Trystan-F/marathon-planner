/** RFC-style CSV. Garmin and WHOOP exports quote fields that contain commas. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (char === ',') {
      row.push(cell.trim());
      cell = '';
      continue;
    }
    if (char === '\n') {
      row.push(cell.trim());
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    cell += char;
  }
  row.push(cell.trim());
  if (row.some((value) => value.length > 0)) rows.push(row);
  return rows;
}

export function csvObjects(text: string): Record<string, string>[] {
  const rows = parseCsv(text);
  const header = rows[0];
  if (!header || header.length === 0) return [];
  return rows.slice(1).map((row) => {
    const record: Record<string, string> = {};
    header.forEach((name, index) => {
      record[normalizeHeader(name)] = row[index] ?? '';
    });
    return record;
  });
}

export function normalizeHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/®/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function pick(row: Record<string, string>, names: readonly string[]): string {
  for (const name of names) {
    const value = row[normalizeHeader(name)];
    if (value != null && value.trim() !== '') return value.trim();
  }
  return '';
}

export function parseNumber(value: string | undefined): number | undefined {
  if (value == null) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '--' || trimmed === '—') return undefined;
  const cleaned = trimmed.replace(/[^\d,.-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return undefined;
  const normalized = cleaned.includes('.') ? cleaned.replace(/,/g, '') : cleaned.replace(',', '.');
  const number = Number(normalized);
  return Number.isFinite(number) ? number : undefined;
}

/** m:ss, h:mm:ss, or a bare number of minutes when the header says so. */
export function parseDurationSeconds(value: string, unit: 'clock' | 'minutes' | 'seconds' = 'clock'): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.includes(':')) {
    const parts = trimmed.split(':').map((part) => Number(part));
    if (parts.some((part) => !Number.isFinite(part) || part < 0)) return undefined;
    if (parts.length === 3) return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
    if (parts.length === 2) return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
    return undefined;
  }
  const number = parseNumber(trimmed);
  if (number == null) return undefined;
  if (unit === 'minutes') return Math.round(number * 60);
  if (unit === 'seconds') return Math.round(number);
  return number < 20 ? Math.round(number * 60) : Math.round(number);
}

export function parsePaceSecPerKm(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '--') return undefined;
  if (trimmed.includes(':')) return parseDurationSeconds(trimmed, 'clock');
  const number = parseNumber(trimmed);
  if (number == null || number <= 0) return undefined;
  return number < 20 ? Math.round(number * 60) : Math.round(number);
}
