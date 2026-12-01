import { describe, expect, it } from 'vitest';
import { fitCrc, sessionToFitFile, sessionToFitSteps } from './fitWorkout';
import { createInitialData } from './initial';
import type { PlannedSession } from './types';

describe('FIT workout fallback', () => {
  it('writes a CRC-valid workout file with metric pace in millimetres per second', () => {
    const data = createInitialData();
    const session = data.sessions.find((item) => item.id === '2026-12-07-wed') as PlannedSession;
    const steps = sessionToFitSteps(session);
    const workIndex = steps.findIndex((step) => step.durationValue === 1500 * 100);
    expect(steps.find((step) => step.durationType === 6)).toMatchObject({
      durationValue: workIndex,
      targetValue: 3,
    });
    const work = steps.find((step) => step.durationValue === 1500 * 100);
    expect(work?.speedLow).toBe(Math.round((1000 / 270) * 1000));
    expect(work?.speedHigh).toBe(Math.round((1000 / 260) * 1000));
    expect(work?.speedLow).toBeLessThan(work?.speedHigh ?? 0);

    const file = sessionToFitFile(session);
    expect(file[0]).toBe(14);
    expect(new TextDecoder().decode(file.slice(8, 12))).toBe('.FIT');
    expect(fitCrc(file, 0, 12)).toBe(file[12]! | (file[13]! << 8));
    expect(fitCrc(file, 0, file.length - 2)).toBe(file[file.length - 2]! | (file[file.length - 1]! << 8));
    expect(new TextDecoder().decode(file)).toContain('2026-12-09');
  });
});
