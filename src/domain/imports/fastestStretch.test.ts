import { describe, expect, it } from 'vitest';
import type { StoredActivity } from './activity';
import { collectRuns, summaryTiles, type RunSample } from './stats';

const today = '2026-12-10';

function run(partial: Partial<StoredActivity> & Pick<StoredActivity, 'id' | 'date' | 'distanceMetres' | 'durationSeconds'>): StoredActivity {
  return {
    dedupeKey: partial.id,
    source: 'garmin',
    kind: 'run',
    name: 'Run',
    sport: 'Running',
    ...partial,
  };
}

function tilesFrom(activities: StoredActivity[], logs: { id: string; date: string; actualMetres: number; elapsedSeconds: number }[] = []) {
  const samples = collectRuns(activities, logs, today, 'all', 330);
  return summaryTiles(samples, today);
}

function tile(samples: RunSample[], label: string) {
  return summaryTiles(samples, today).find((item) => item.label === label);
}

describe('fastest 5K and 10K from part of a longer run', () => {
  it('uses the fastest ten consecutive 1 km laps inside a 14.1 km run', () => {
    const splits = [
      ...Array.from({ length: 4 }, (_, index) => ({ index: index + 1, distanceMetres: 1000, elapsedSeconds: 360 })),
      ...Array.from({ length: 10 }, (_, index) => ({ index: index + 5, distanceMetres: 1000, elapsedSeconds: 270 })),
      { index: 15, distanceMetres: 100, elapsedSeconds: 40 },
    ];
    const found = tilesFrom([
      run({
        id: 'long',
        date: '2026-12-05',
        name: 'Long',
        distanceMetres: 14_100,
        durationSeconds: 4 * 360 + 10 * 270 + 40,
        splits,
      }),
    ]);
    const ten = found.find((item) => item.label === 'Fastest 10K');
    const five = found.find((item) => item.label === 'Fastest 5K');
    expect(ten?.value).toBe('4:30/km');
    expect(ten?.speed).toBe('13.3 km/h');
    expect(ten?.hint).toBe('5 Dec · within 14.1 km');
    expect(five?.value).toBe('4:30/km');
    expect(five?.hint).toBe('5 Dec · within 14.1 km');
  });

  it('does not invent a 5K from three 1.5 km reps, and skips a window more than 500 m over', () => {
    const short = tilesFrom([
      run({
        id: 'reps',
        date: '2026-12-09',
        name: 'Threshold',
        distanceMetres: 4500,
        durationSeconds: 3 * 400,
        splits: [1, 2, 3].map((index) => ({ index, distanceMetres: 1500, elapsedSeconds: 400 })),
      }),
    ]);
    expect(short.find((item) => item.label === 'Fastest 5K')).toMatchObject({
      value: '—',
      hint: 'No run of 5 km or more',
    });

    const over = tilesFrom([
      run({
        id: 'reps-long',
        date: '2026-12-09',
        name: 'Threshold',
        distanceMetres: 6000,
        durationSeconds: 4 * 400,
        splits: [1, 2, 3, 4].map((index) => ({ index, distanceMetres: 1500, elapsedSeconds: 400 })),
      }),
    ]);
    expect(over.find((item) => item.label === 'Fastest 5K')?.value).toBe('—');
  });

  it('accepts a 5K window of 1.5 km reps when the overshoot stays within 500 m', () => {
    const found = tilesFrom([
      run({
        id: 'reps',
        date: '2026-12-09',
        name: 'Threshold',
        distanceMetres: 6800,
        durationSeconds: 2000 + 3 * 390,
        splits: [
          { index: 1, distanceMetres: 2000, elapsedSeconds: 700 },
          { index: 2, distanceMetres: 1600, elapsedSeconds: 420 },
          { index: 3, distanceMetres: 1600, elapsedSeconds: 416 },
          { index: 4, distanceMetres: 1600, elapsedSeconds: 424 },
        ],
      }),
    ]);
    const five = found.find((item) => item.label === 'Fastest 5K');
    // Three 1.6 km reps are 4.8 km, short of 5 km. The shortest window is the 2 km warm-up plus two reps: 5.2 km.
    expect(five?.value).toBe('4:55/km');
    expect(five?.hint).toBe('9 Dec · within 6.8 km');
  });

  it('ignores a long run with no laps and still counts a whole run near 10 km', () => {
    const bare = tilesFrom([
      run({ id: 'bare', date: '2026-12-05', distanceMetres: 14_100, durationSeconds: 5000 }),
    ]);
    expect(bare.find((item) => item.label === 'Fastest 10K')).toMatchObject({
      value: '—',
      hint: 'No run of 10 km or more',
    });

    const whole = tilesFrom([
      run({ id: 'ten', date: '2026-12-08', distanceMetres: 10_200, durationSeconds: 3060, avgPaceSecPerKm: 300 }),
      run({ id: 'bare', date: '2026-12-05', distanceMetres: 14_100, durationSeconds: 5000 }),
    ]);
    const ten = whole.find((item) => item.label === 'Fastest 10K');
    expect(ten?.value).toBe('5:00/km');
    expect(ten?.hint).toBe('8 Dec');
    expect(ten?.speed).toMatch(/km\/h/);
  });

  it('does not count a logged run twice when the Garmin run on that day is already in the samples', () => {
    const samples = collectRuns(
      [
        run({
          id: 'garmin',
          date: '2026-12-05',
          distanceMetres: 14_100,
          durationSeconds: 14 * 300 + 40,
          splits: [
            ...Array.from({ length: 14 }, (_, index) => ({ index: index + 1, distanceMetres: 1000, elapsedSeconds: 300 })),
            { index: 15, distanceMetres: 100, elapsedSeconds: 40 },
          ],
        }),
      ],
      [{ id: 'log', date: '2026-12-05', actualMetres: 14_050, elapsedSeconds: 4000 }],
      today,
      'all',
      330,
    );
    expect(samples).toHaveLength(1);
    expect(samples[0]?.splits).toHaveLength(15);
    expect(tile(samples, 'Fastest 10K')?.hint).toBe('5 Dec · within 14.1 km');
  });

  it('breaks a stretch at a lap with no distance', () => {
    const samples = collectRuns(
      [
        run({
          id: 'gap',
          date: '2026-12-06',
          distanceMetres: 11_000,
          durationSeconds: 4000,
          splits: [
            ...Array.from({ length: 6 }, (_, index) => ({ index: index + 1, distanceMetres: 1000, elapsedSeconds: 250 })),
            { index: 7, distanceMetres: 0, elapsedSeconds: 0 },
            ...Array.from({ length: 5 }, (_, index) => ({ index: index + 8, distanceMetres: 1000, elapsedSeconds: 400 })),
          ],
        }),
      ],
      [],
      today,
      'all',
      330,
    );
    expect(tile(samples, 'Fastest 5K')?.value).toBe('4:10/km');
    expect(tile(samples, 'Fastest 10K')?.value).toBe('—');
  });
});
