import { describe, expect, it } from 'vitest';
import { toEngineInput } from './adapt';
import { createInitialData } from './initial';
import { assessReadiness } from './readiness';

describe('readiness', () => {
  it('stays qualitative and lists missing evidence', () => {
    const data = createInitialData();
    const readiness = assessReadiness(toEngineInput(data, '2026-12-01'));
    expect(readiness.status).toBe('held');
    expect(readiness.headline.length).toBeGreaterThan(0);
    expect(JSON.stringify(readiness)).not.toMatch(/\d+(\.\d+)?\s*%/);
    expect(readiness).not.toHaveProperty('score');
    expect(readiness).not.toHaveProperty('probability');
    expect(readiness.missing.some((item) => /guidance/i.test(item))).toBe(true);
    expect(readiness.missing.some((item) => /long run/i.test(item))).toBe(true);
  });
});
