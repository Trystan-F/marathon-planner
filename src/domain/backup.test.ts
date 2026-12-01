import { describe, expect, it } from 'vitest';
import { parseBackup, serializeAppData, validateAppData, workoutsCsv } from './backup';
import { createInitialData } from './initial';
import { createMemoryStore, readAppData, writeAppData } from './storage';

describe('backup and storage', () => {
  it('round-trips edits, logs, settings and change history', async () => {
    const data = createInitialData();
    data.onboarded = true;
    data.profile.displayName = 'Alex';
    data.profile.weightKg = 70;
    data.profile.guidance = 'cleared';
    data.profile.pacePresets.easy.pace.fastSecPerKm = 320;
    data.logs.push({
      id: 'log-1',
      sessionId: '2026-11-30-tue',
      date: '2026-12-01',
      actualMetres: 5_200,
      elapsedSeconds: 1_860,
      rpe: 3,
      notes: 'Easy and fine',
    });
    data.changes.push({
      id: 'change-1',
      at: '2026-12-01T10:00:00.000Z',
      summary: 'Held the long run',
      reason: 'Based on the last tolerated distance',
      sessionSnapshots: [],
      undone: false,
    });
    const raw = serializeAppData(data);
    const parsed = parseBackup(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.data).toEqual(data);

    const memory = createMemoryStore();
    await writeAppData(memory, data);
    const loaded = await readAppData(memory);
    expect(loaded.status).toBe('ok');
    if (loaded.status === 'ok') expect(loaded.data).toEqual(data);
  });

  it('rejects the wrong schema and incomplete objects', () => {
    expect(parseBackup('not json').ok).toBe(false);
    expect(parseBackup('[]').ok).toBe(false);
    expect(validateAppData({ schemaVersion: 2 }).ok).toBe(false);
    expect(validateAppData({ schemaVersion: 1 }).ok).toBe(false);
    const broken = createInitialData();
    const tampered = { ...broken, sessions: [{ id: 'x', date: 'bad' }] };
    const result = validateAppData(tampered);
    expect(result.ok).toBe(false);
  });

  it('keeps chip, GPS and hiking rows distinct in the CSV', () => {
    const data = createInitialData();
    data.crossTraining.push({
      id: 'hike',
      date: '2026-12-06',
      kind: 'hike',
      durationMinutes: 90,
      intensity: 'moderate',
      lowerBody: true,
      distanceMetres: 7_000,
      notes: 'Hill walk',
    });
    const csv = workoutsCsv(data);
    const greenham = csv.split('\n').find((line) => line.includes('Greenham'));
    expect(greenham).toContain('2670');
    expect(greenham).toContain('2633');
    expect(csv).toContain('cross,2026-12-06,hike');
    const runLines = csv.split('\n').filter((line) => line.startsWith('run,'));
    expect(runLines.some((line) => line.includes('hike'))).toBe(false);
  });
});
