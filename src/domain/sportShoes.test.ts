import { describe, expect, it } from 'vitest';
import { evaluate, toEngineInput } from './adapt';
import { createInitialData } from './initial';
import type { StoredActivity } from './imports/activity';
import { assignDefaultShoe, shoeMetres, shoeWarning } from './shoes';
import { hardSportOn, sportLoads } from './sportLoad';

function workout(partial: Partial<StoredActivity> & Pick<StoredActivity, 'id' | 'date' | 'sport'>): StoredActivity {
  return { dedupeKey: partial.id, source: 'whoop', kind: 'workout', name: partial.sport, ...partial };
}

describe('other sport load', () => {
  it('treats a hard WHOOP padel workout as a reason to ease the next quality run', () => {
    const data = createInitialData();
    data.profile.guidance = 'cleared';
    data.activities = [workout({ id: 'padel', date: '2026-12-01', sport: 'Padel', strain: 14 })];
    expect(sportLoads(data.activities)[0]?.hard).toBe(true);
    expect(hardSportOn(data.activities, ['2026-12-01'])).toBe(true);
    const proposal = evaluate(toEngineInput(data, '2026-12-01')).find((item) => item.rule === 'intensity');
    expect(proposal?.reason).toMatch(/padel|cross-training|hard/i);
    expect(proposal?.changes[0]?.after.type).toBe('easy');
    expect(data.sessions.find((session) => session.date === '2026-12-02')?.type).not.toBe('easy');
  });
});

describe('shoe mileage', () => {
  it('assigns the default pair to Garmin runs and does not double-count the same day', () => {
    const activities = assignDefaultShoe(
      [{ id: 'g', dedupeKey: 'g', source: 'garmin', kind: 'run', date: '2026-12-01', name: 'Easy', sport: 'Running', distanceMetres: 10_000 }],
      'shoe-1',
    );
    expect(activities[0]?.shoeId).toBe('shoe-1');
    const metres = shoeMetres('shoe-1', activities, [{ id: 'l', date: '2026-12-01', actualMetres: 10_000, elapsedSeconds: 3600, shoeId: 'shoe-1' }]);
    expect(metres).toBe(10_000);
    const warning = shoeWarning([{ shoe: { id: 'shoe-1', name: 'Daily', limitMetres: 600_000, retired: false }, metres: 600_000, level: 'over' }]);
    expect(warning).toMatch(/past its 600 km/);
  });
});
