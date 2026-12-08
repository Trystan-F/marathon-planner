import { describe, expect, it } from 'vitest';
import { FitBaseType, FitEncoder } from 'fit-file-parser';
import { findActiveFlags, evaluate, toEngineInput } from '../adapt';
import { parseBackup, validateAppData } from '../backup';
import { createInitialData } from '../initial';
import garminCsv from './fixtures/garmin-activities.csv?raw';
import whoopCycles from './fixtures/whoop-cycles.csv?raw';
import whoopSleeps from './fixtures/whoop-sleeps.csv?raw';
import whoopWorkouts from './fixtures/whoop-workouts.csv?raw';
import { parseGarminFit } from './garminFit';
import { mergeActivities } from './merge';
import { applyActivityMatch, suggestMatches } from './match';
import { readImportFiles } from './readFiles';
import { collectRuns, summaryTiles, weeklyDistance } from './stats';

describe('activity import', () => {
  it('reads Garmin and WHOOP fixtures and skips a second import', async () => {
    const first = await readImportFiles([
      { name: 'garmin-activities.csv', text: garminCsv },
      { name: 'whoop-cycles.csv', text: whoopCycles },
      { name: 'whoop-sleeps.csv', text: whoopSleeps },
      { name: 'whoop-workouts.csv', text: whoopWorkouts },
    ]);
    const run = first.activities.find((item) => item.dedupeKey.startsWith('garmin-csv') && item.kind === 'run');
    expect(run?.date).toBe('2026-12-08');
    expect(run?.distanceMetres).toBe(5020);
    expect(run?.durationSeconds).toBe(1650);
    expect(run?.averageHr).toBe(142);
    expect(run?.maxHr).toBe(168);
    expect(run?.avgPaceSecPerKm).toBe(329);
    expect(run?.cadenceSpm).toBe(172);
    expect(run?.elevationGainMetres).toBe(42);
    expect(run?.trainingEffect).toBe(3.2);
    expect(run?.trainingLoad).toBe(45);
    expect(first.activities.filter((item) => item.kind === 'run' && item.source === 'garmin')).toHaveLength(1);
    const cycle = first.activities.find((item) => item.kind === 'cycle');
    expect(cycle?.date).toBe('2026-12-07');
    expect(cycle?.recoveryPct).toBe(72);
    expect(cycle?.hrvMs).toBe(62);
    expect(cycle?.restingHr).toBe(48);
    expect(cycle?.strain).toBe(10.4);
    expect(cycle?.sleepMinutes).toBe(430);
    expect(first.activities.some((item) => item.kind === 'sleep' && item.sleepPerformancePct === 85)).toBe(true);
    expect(first.activities.some((item) => item.name.startsWith('WHOOP') && item.strain === 8.1)).toBe(true);

    const again = mergeActivities(first.activities, first.activities);
    expect(again.added).toBe(0);
    expect(again.skipped).toBe(first.activities.length);
    expect(again.activities).toHaveLength(first.activities.length);
  });

  it('parses a FIT session and its lap', async () => {
    const start = new Date('2026-12-08T07:40:00Z');
    const ts = FitEncoder.toFitTimestamp(start);
    const encoder = new FitEncoder();
    encoder.writeMessage(18, [
      { number: 253, size: 4, baseType: FitBaseType.Uint32, value: ts + 1650 },
      { number: 2, size: 4, baseType: FitBaseType.Uint32, value: ts },
      { number: 5, size: 1, baseType: FitBaseType.Enum, value: 1 },
      { number: 7, size: 4, baseType: FitBaseType.Uint32, value: 1_650_000 },
      { number: 9, size: 4, baseType: FitBaseType.Uint32, value: 502_000 },
      { number: 16, size: 1, baseType: FitBaseType.Uint8, value: 142 },
      { number: 17, size: 1, baseType: FitBaseType.Uint8, value: 168 },
      { number: 18, size: 1, baseType: FitBaseType.Uint8, value: 172 },
      { number: 22, size: 2, baseType: FitBaseType.Uint16, value: 42 },
      { number: 24, size: 1, baseType: FitBaseType.Uint8, value: 32 },
    ]);
    encoder.writeMessage(19, [
      { number: 254, size: 2, baseType: FitBaseType.Uint16, value: 0 },
      { number: 2, size: 4, baseType: FitBaseType.Uint32, value: ts },
      { number: 7, size: 4, baseType: FitBaseType.Uint32, value: 330_000 },
      { number: 9, size: 4, baseType: FitBaseType.Uint32, value: 100_000 },
      { number: 15, size: 1, baseType: FitBaseType.Uint8, value: 140 },
    ], 1);
    const bytes = encoder.close();
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const activities = await parseGarminFit(buffer, 'easy.fit');
    expect(activities).toHaveLength(1);
    expect(activities[0]?.date).toBe('2026-12-08');
    expect(activities[0]?.distanceMetres).toBe(5020);
    expect(activities[0]?.durationSeconds).toBe(1650);
    expect(activities[0]?.averageHr).toBe(142);
    expect(activities[0]?.trainingEffect).toBe(3.2);
    expect(activities[0]?.splits?.[0]?.distanceMetres).toBe(1000);
    expect(activities[0]?.splits?.[0]?.averageHr).toBe(140);
  });

  it('suggests a same-day session and does not change the planned distance', () => {
    const data = createInitialData();
    data.activities.push({
      id: 'act-1',
      dedupeKey: 'garmin-csv:2026-12-08:running:5020:1650',
      source: 'garmin',
      kind: 'run',
      date: '2026-12-08',
      name: 'Easy shakeout',
      sport: 'Running',
      distanceMetres: 5020,
      durationSeconds: 1650,
      averageHr: 142,
    });
    const matches = suggestMatches(data.activities, data.sessions, [], []);
    expect(matches).toHaveLength(1);
    const match = matches[0];
    expect(match?.session.date).toBe('2026-12-08');
    const planned = match?.session.plannedMetres;
    const applied = applyActivityMatch({
      sessions: data.sessions,
      logs: data.logs,
      activity: match!.activity,
      sessionId: match!.session.id,
      logId: 'log-import',
      at: '2026-12-08T12:00:00.000Z',
      applicationId: 'link-1',
    });
    expect(applied?.sessions.find((session) => session.id === match?.session.id)?.plannedMetres).toBe(planned);
    expect(applied?.sessions.find((session) => session.id === match?.session.id)?.status).toBe('completed');
    expect(applied?.logs.find((log) => log.id === 'log-import')?.actualMetres).toBe(5020);
    expect(matches[0]?.dayGap).toBe(0);
    expect(suggestMatches(data.activities, applied!.sessions, [applied!.application], []).length).toBe(0);
  });

  it('offers a nearby missed session without moving it or adding distance to the run day', () => {
    const data = createInitialData();
    const wednesday = data.sessions.find((session) => session.id === '2026-12-07-wed');
    expect(wednesday?.date).toBe('2026-12-09');
    if (!wednesday) return;
    wednesday.status = 'skipped';
    wednesday.skipReason = 'user';
    data.activities.push({
      id: 'act-thu',
      dedupeKey: 'garmin:thu',
      source: 'garmin',
      kind: 'run',
      date: '2026-12-10',
      name: 'Thursday',
      sport: 'Running',
      distanceMetres: 8000,
      durationSeconds: 2700,
    });
    const matches = suggestMatches(data.activities, data.sessions, [], []);
    expect(matches).toHaveLength(1);
    expect(matches[0]?.session.id).toBe('2026-12-07-wed');
    expect(matches[0]?.dayGap).toBe(1);
    const count = data.sessions.length;
    const applied = applyActivityMatch({
      sessions: data.sessions,
      logs: data.logs,
      activity: matches[0]!.activity,
      sessionId: wednesday.id,
      logId: 'log-thu',
      at: '2026-12-10T12:00:00.000Z',
      applicationId: 'link-thu',
    });
    const linked = applied?.sessions.find((session) => session.id === wednesday.id);
    expect(linked?.date).toBe('2026-12-09');
    expect(linked?.plannedMetres).toBe(wednesday.plannedMetres);
    expect(linked?.status).toBe('completed');
    expect(applied?.sessions).toHaveLength(count);
    expect(applied?.sessions.some((session) => session.date === '2026-12-10')).toBe(false);
    expect(applied?.logs.find((log) => log.id === 'log-thu')?.actualMetres).toBe(8000);
  });

  it('keeps a same-day session ahead of a nearby one, and ignores a session more than three days away', () => {
    const data = createInitialData();
    const wednesday = data.sessions.find((session) => session.id === '2026-12-07-wed');
    if (!wednesday) return;
    data.activities.push({
      id: 'act-wed',
      dedupeKey: 'garmin:wed',
      source: 'garmin',
      kind: 'run',
      date: wednesday.date,
      name: 'Wednesday',
      sport: 'Running',
      distanceMetres: wednesday.plannedMetres ?? 8000,
      durationSeconds: 2400,
    });
    const sameDay = suggestMatches(data.activities, data.sessions, [], []);
    expect(sameDay[0]?.session.id).toBe(wednesday.id);
    expect(sameDay[0]?.dayGap).toBe(0);
    data.activities[0]!.date = '2026-10-01';
    expect(suggestMatches(data.activities, data.sessions, [], [])).toHaveLength(0);
  });

  it('builds weekly distance and tiles from imported runs', () => {
    const samples = collectRuns(
      [
        {
          id: 'a',
          dedupeKey: 'k',
          source: 'garmin',
          kind: 'run',
          date: '2026-12-08',
          name: 'Easy',
          sport: 'Running',
          distanceMetres: 5020,
          durationSeconds: 1650,
          averageHr: 142,
          avgPaceSecPerKm: 329,
        },
      ],
      [],
      '2026-12-10',
      '4w',
      300,
    );
    expect(samples[0]?.effort).toBe('easy');
    const tiles = summaryTiles(samples, '2026-12-10');
    expect(tiles[0]?.value).toBe('5.0 km');
    const weeks = weeklyDistance(samples, [], '2026-12-10', '4w');
    expect(weeks.some((week) => (week.values[1] ?? 0) > 0)).toBe(true);
  });
});

describe('stored check-ins', () => {
  it('loads an older save that has check-ins and no activity list', () => {
    const data = createInitialData();
    const legacy = { ...data } as Record<string, unknown>;
    delete legacy.activities;
    delete legacy.activityApplications;
    delete legacy.dismissedActivityMatches;
    legacy.checkIns = [
      {
        id: 'old',
        date: '2026-12-08',
        sleep: 'poor',
        soreness: 3,
        feel: 'unwell',
        symptoms: ['chest-pain'],
        symptomStatus: 'current',
        notes: 'kept from the old screen',
      },
    ];
    const parsed = parseBackup(JSON.stringify(legacy));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.checkIns).toHaveLength(1);
    expect(parsed.data.activities).toEqual([]);
    const flags = findActiveFlags(toEngineInput(parsed.data, '2026-12-08'));
    expect(flags).toBeNull();
    const withCheck = evaluate(toEngineInput(parsed.data, '2026-12-08')).map((item) => item.id);
    const empty = { ...parsed.data, checkIns: [] };
    expect(evaluate(toEngineInput(empty, '2026-12-08')).map((item) => item.id)).toEqual(withCheck);
  });

  it('still rejects a future schema', () => {
    expect(validateAppData({ schemaVersion: 2 }).ok).toBe(false);
  });
});
