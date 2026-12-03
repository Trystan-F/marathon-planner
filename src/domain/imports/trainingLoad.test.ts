import { describe, expect, it } from 'vitest';
import type { StoredActivity } from './activity';
import { formatLoad, LOAD_LIGHT_BELOW, LOAD_STEADY_MAX, SEVEN_DAY_LOAD_SCALE, sevenDayTrainingLoad } from './trainingLoad';

function row(partial: Pick<StoredActivity, 'id' | 'date' | 'source'> & Partial<StoredActivity>): StoredActivity {
  return {
    dedupeKey: partial.id,
    kind: 'run',
    name: partial.name ?? partial.id,
    sport: 'Running',
    ...partial,
  };
}

describe('seven-day Garmin training load', () => {
  const today = '2026-12-03';

  it('sums Garmin Training Load across the seven days ending today', () => {
    const load = sevenDayTrainingLoad(
      [
        row({ id: 'old', date: '2026-11-26', source: 'garmin', trainingLoad: 200 }),
        row({ id: 'edge', date: '2026-11-27', source: 'garmin', trainingLoad: 40 }),
        row({ id: 'easy', date: '2026-12-01', source: 'garmin', trainingLoad: 52, strain: 8.1 }),
        row({ id: 'steady', date: '2026-12-03', source: 'garmin', trainingLoad: 111 }),
        row({ id: 'future', date: '2026-12-04', source: 'garmin', trainingLoad: 90 }),
      ],
      today,
    );
    expect(load.total).toBe(203);
    expect(load.from).toBe('2026-11-27');
    expect(load.to).toBe(today);
    expect(load.activities.map((item) => item.id)).toEqual(['edge', 'easy', 'steady']);
    expect(load.percent).toBe(Math.round((203 / SEVEN_DAY_LOAD_SCALE) * 100));
    expect(load.band).toBe('steady');
  });

  it('ignores WHOOP strain and Garmin rows without a positive Training Load', () => {
    const load = sevenDayTrainingLoad(
      [
        row({ id: 'whoop-run', date: '2026-12-02', source: 'whoop', kind: 'workout', trainingLoad: 80, strain: 14 }),
        row({ id: 'cycle', date: '2026-12-03', source: 'whoop', kind: 'cycle', strain: 12.4 }),
        row({ id: 'empty', date: '2026-12-03', source: 'garmin', trainingLoad: 0 }),
        row({ id: 'bad', date: '2026-12-03', source: 'garmin', trainingLoad: Number.NaN }),
      ],
      today,
    );
    expect(load.total).toBeNull();
    expect(load.percent).toBeNull();
    expect(load.band).toBe('none');
    expect(load.activities).toEqual([]);
  });

  it('marks light and heavy weeks against the reading guide', () => {
    const light = sevenDayTrainingLoad([row({ id: 'a', date: today, source: 'garmin', trainingLoad: LOAD_LIGHT_BELOW - 1 })], today);
    const steady = sevenDayTrainingLoad([row({ id: 'b', date: today, source: 'garmin', trainingLoad: LOAD_STEADY_MAX })], today);
    const heavy = sevenDayTrainingLoad([row({ id: 'c', date: today, source: 'garmin', trainingLoad: SEVEN_DAY_LOAD_SCALE + 80 })], today);
    expect(light.band).toBe('light');
    expect(steady.band).toBe('steady');
    expect(heavy.band).toBe('heavy');
    expect(heavy.percent).toBe(100);
    expect(heavy.total).toBe(SEVEN_DAY_LOAD_SCALE + 80);
  });

  it('formats a whole number without a trailing decimal', () => {
    expect(formatLoad(163)).toBe('163');
    expect(formatLoad(40.24)).toBe('40.2');
    expect(formatLoad(Number.POSITIVE_INFINITY)).toBe('—');
  });
});
