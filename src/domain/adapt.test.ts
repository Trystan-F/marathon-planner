import { describe, expect, it } from 'vitest';
import { applyProposal, evaluate, toEngineInput, undoChange } from './adapt';
import { createInitialData } from './initial';
import { withMovedSession } from './schedule';
import type { AppData, Proposal } from './types';

function assertNoIncrease(proposals: Proposal[]): void {
  for (const item of proposals) {
    for (const change of item.changes) {
      expect(change.after.plannedMetres ?? 0).toBeLessThanOrEqual(change.before.plannedMetres ?? 0);
      expect(change.after.id).toBe(change.before.id);
    }
  }
}

function base(todayGuidance: AppData['profile']['guidance'] = 'cleared', tolerated = 30_000): AppData {
  const data = createInitialData();
  data.profile.guidance = todayGuidance;
  data.profile.recentToleratedLongRunMetres = tolerated;
  return data;
}

describe('adaptation engine', () => {
  it('leaves Wednesday and the long run alone when the optional Tuesday is skipped', () => {
    const data = base();
    const tuesday = data.sessions.find((session) => session.id === '2026-12-07-tue');
    tuesday!.status = 'skipped';
    tuesday!.skipReason = 'user';
    const proposals = evaluate(toEngineInput(data, '2026-12-08'));
    const changed = proposals.flatMap((item) => item.changes.map((change) => change.sessionId));
    expect(changed).not.toContain('2026-12-07-wed');
    expect(changed).not.toContain('2026-12-07-long');
    assertNoIncrease(proposals);
  });

  it('turns a hard padel day into an easier Wednesday and does not create a hard Friday', () => {
    const data = base();
    data.crossTraining.push({
      id: 'padel',
      date: '2026-12-08',
      kind: 'padel',
      durationMinutes: 90,
      intensity: 'hard',
      lowerBody: true,
    });
    const proposals = evaluate(toEngineInput(data, '2026-12-08'));
    const change = proposals.flatMap((item) => item.changes).find((item) => item.sessionId === '2026-12-07-wed');
    expect(change?.after.type).toBe('easy');
    expect(change?.after.date).toBe('2026-12-09');
    expect(change?.after.plannedMetres ?? 0).toBeLessThan(8_000);
    expect(proposals.some((item) => item.changes.some((entry) => entry.after.date === '2026-12-11' && entry.before.date !== '2026-12-11'))).toBe(false);
    expect(proposals.flatMap((item) => item.changes).some((entry) => entry.sessionId === '2026-12-07-long')).toBe(false);
    assertNoIncrease(proposals);
  });

  it('proposes a modest step from the tolerated long run instead of the baseline 18 km', () => {
    const data = base('cleared', 14_000);
    const proposals = evaluate(toEngineInput(data, '2026-12-14'));
    const change = proposals.flatMap((item) => item.changes).find((item) => item.sessionId === '2026-12-14-long');
    expect(change?.before.plannedMetres).toBe(18_000);
    expect(change?.after.plannedMetres).toBe(16_000);
    expect(change?.after.type).toBe('long');
    expect(proposals.find((item) => item.rule === 'long-run')?.reason).toMatch(/14/);
    expect(proposals.find((item) => item.rule === 'long-run')?.reason).toMatch(/18/);
    const applied = applyProposal(data.sessions, proposals.find((item) => item.rule === 'long-run')!, '2026-12-14T09:00:00.000Z');
    expect(applied.sessions.find((session) => session.id === '2026-12-14-long')?.plannedMetres).toBe(16_000);
    const log = [{ id: 'keep', sessionId: 'other', date: '2026-12-01', actualMetres: 5_000, elapsedSeconds: 1_500 }];
    const undone = undoChange(applied.sessions, applied.change, '2026-12-14', log);
    expect(undone.find((session) => session.id === '2026-12-14-long')?.plannedMetres).toBe(18_000);
    expect(log[0]?.actualMetres).toBe(5_000);
    expect(undoChange(applied.sessions, applied.change, '2026-12-20', []).find((session) => session.id === '2026-12-14-long')?.plannedMetres).toBe(16_000);
    assertNoIncrease(proposals);
  });

  it('does not carry a skipped long run forward onto the next one', () => {
    const data = base('cleared', 14_000);
    const skipped = data.sessions.find((session) => session.id === '2026-12-07-long');
    skipped!.status = 'skipped';
    skipped!.skipReason = 'user';
    const proposals = evaluate(toEngineInput(data, '2026-12-14'));
    const change = proposals.flatMap((item) => item.changes).find((item) => item.sessionId === '2026-12-14-long');
    expect(change?.after.plannedMetres).toBe(14_000);
    expect(change?.after.plannedMetres).not.toBe(18_000);
    expect(proposals.find((item) => item.changes.some((entry) => entry.sessionId === '2026-12-14-long'))?.reason).toMatch(/not carried forward|missed/i);
    assertNoIncrease(proposals);
  });

  it('repeats a very hard long run and drops a fast finish', () => {
    const data = base('cleared', 30_000);
    const previous = data.sessions.find((session) => session.id === '2027-01-25-long');
    previous!.status = 'completed';
    data.logs.push({
      id: 'long-hard',
      sessionId: previous!.id,
      date: previous!.date,
      actualMetres: 16_000,
      elapsedSeconds: 5_800,
      rpe: 8,
      feel: 'normal',
      symptoms: [],
    });
    const proposals = evaluate(toEngineInput(data, '2027-02-01'));
    const change = proposals.flatMap((item) => item.changes).find((item) => item.sessionId === '2027-02-01-long');
    expect(change?.after.plannedMetres).toBeLessThanOrEqual(16_000);
    expect(change?.after.steps.some((block) => block.kind === 'work' || (block.kind === 'repeat' && block.steps.some((step) => step.kind === 'work')))).toBe(false);
    expect(proposals.find((item) => item.rule === 'long-run' || item.rule === 'taper')?.reason).toMatch(/RPE 8/);
    assertNoIncrease(proposals);
  });

  it('blocks strenuous progression while guidance is pending and still leaves logs intact', () => {
    const data = base('pending', 14_000);
    data.profile.restrictions = 'Easy running up to 30 minutes only';
    const log = {
      id: 'actual',
      date: '2026-12-07',
      actualMetres: 6_000,
      elapsedSeconds: 2_400,
    };
    data.logs.push(log);
    const proposals = evaluate(toEngineInput(data, '2026-12-07'));
    const guidance = proposals.find((item) => item.rule === 'guidance');
    expect(guidance?.needsMedicalConfirmation).toBe(true);
    expect(guidance?.reason).toContain('Easy running up to 30 minutes only');
    const wednesday = guidance?.changes.find((change) => change.sessionId === '2026-12-07-wed');
    expect(wednesday?.before.type).toBe('threshold');
    expect(wednesday?.after.type).toBe('easy');
    const longRun = guidance?.changes.find((change) => change.sessionId === '2026-12-07-long');
    expect(longRun?.after.plannedMetres).toBeLessThanOrEqual(14_000);
    expect(guidance?.changes.some((change) => change.sessionId === '2027-03-14-race')).toBe(false);
    expect(data.logs[0]).toBe(log);
    assertNoIncrease(proposals);
  });

  it('pauses prescriptions and shows emergency guidance for red-flag symptoms', () => {
    const dizzy = base();
    dizzy.logs.push({
      id: 'dizzy',
      date: '2026-12-08',
      actualMetres: 5_000,
      elapsedSeconds: 1_800,
      symptoms: ['exertional-dizziness'],
    });
    const paused = evaluate(toEngineInput(dizzy, '2026-12-08'));
    expect(paused).toHaveLength(1);
    expect(paused[0]?.rule).toBe('safety');
    expect(paused[0]?.needsMedicalConfirmation).toBe(true);
    expect(paused[0]?.safety?.message).toMatch(/999/);
    expect(paused[0]?.safety?.message).toMatch(/medical/i);
    const ids = paused[0]?.changes.map((change) => change.sessionId) ?? [];
    expect(ids).toContain('2026-12-07-wed');
    expect(ids).toContain('2026-12-07-long');
    expect(ids).not.toContain('2026-12-07-tue');
    expect(paused[0]?.changes.every((change) => change.after.status === 'cancelled')).toBe(true);
    assertNoIncrease(paused);

    const chest = base();
    chest.logs.push({
      id: 'chest',
      date: '2026-12-08',
      actualMetres: 1_000,
      elapsedSeconds: 400,
      symptoms: ['chest-pain'],
    });
    const stopped = evaluate(toEngineInput(chest, '2026-12-08'));
    expect(stopped[0]?.safety?.level).toBe('emergency');
    expect(stopped[0]?.safety?.message).toMatch(/999/);
    expect(stopped[0]?.changes.map((change) => change.sessionId)).toContain('2026-12-07-tue');
    assertNoIncrease(stopped);
  });

  it('stops aggravating sessions when pain is worsening', () => {
    const data = base();
    data.logs.push({
      id: 'pain',
      date: '2026-12-08',
      actualMetres: 5_000,
      elapsedSeconds: 1_800,
      pain: { location: 'shin', notes: 'sore to touch', worsening: true, boneTenderness: true },
    });
    const proposals = evaluate(toEngineInput(data, '2026-12-08'));
    expect(proposals[0]?.rule).toBe('injury');
    expect(proposals[0]?.needsMedicalConfirmation).toBe(true);
    expect(proposals[0]?.reason).toMatch(/assessed|worsening|bone/i);
    expect(proposals[0]?.changes.every((change) => change.after.status === 'cancelled')).toBe(true);
    assertNoIncrease(proposals);
  });

  it('makes a hard Friday easy instead of stacking it before the long run', () => {
    const data = base();
    data.sessions = withMovedSession(data.sessions, '2026-12-07-wed', '2026-12-11');
    const proposals = evaluate(toEngineInput(data, '2026-12-07'));
    const change = proposals.flatMap((item) => item.changes).find((item) => item.sessionId === '2026-12-07-wed');
    expect(change?.after.date).toBe('2026-12-11');
    expect(change?.after.type).toBe('easy');
    expect(change?.before.type).toBe('threshold');
    assertNoIncrease(proposals);
  });

  it('uses a ski block as a cutback and does not schedule catch-up', () => {
    const data = base('cleared', 14_000);
    data.overrides.push({
      id: 'ski',
      start: '2027-01-18',
      end: '2027-01-24',
      kind: 'ski',
      notes: 'Trip',
    });
    const proposals = evaluate(toEngineInput(data, '2027-01-17'));
    const blocked = proposals.find((item) => item.rule === 'availability');
    expect(blocked?.changes.some((change) => change.sessionId === '2027-01-18-long' && change.after.status === 'cancelled')).toBe(true);
    const nextLong = proposals.flatMap((item) => item.changes).find((change) => change.sessionId === '2027-01-25-long');
    expect(nextLong?.after.plannedMetres).toBeLessThanOrEqual(14_000);
    const ids = new Set(data.sessions.map((session) => session.id));
    for (const item of proposals) {
      for (const change of item.changes) expect(ids.has(change.sessionId)).toBe(true);
    }
    assertNoIncrease(proposals);
  });

  it('does not add catch-up workouts in a taper', () => {
    const data = base('cleared', 30_000);
    const wednesday = data.sessions.find((session) => session.id === '2027-02-22-wed');
    wednesday!.status = 'skipped';
    wednesday!.skipReason = 'user';
    const before = data.sessions.find((session) => session.id === '2027-02-22-long')?.plannedMetres;
    const proposals = evaluate(toEngineInput(data, '2027-02-22'));
    const ids = new Set(data.sessions.map((session) => session.id));
    for (const item of proposals) {
      for (const change of item.changes) {
        expect(ids.has(change.sessionId)).toBe(true);
        expect(change.after.plannedMetres ?? 0).toBeLessThanOrEqual(change.before.plannedMetres ?? 0);
      }
    }
    const longChange = proposals.flatMap((item) => item.changes).find((change) => change.sessionId === '2027-02-22-long');
    expect(longChange?.after.plannedMetres ?? before).toBeLessThanOrEqual(before ?? 0);
    assertNoIncrease(proposals);
  });

  it('offers a more conservative goal without a fake probability', () => {
    const data = base('cleared', 30_000);
    for (const id of ['2026-11-30-long', '2026-12-07-long']) {
      const session = data.sessions.find((item) => item.id === id);
      session!.status = 'skipped';
      session!.skipReason = 'user';
    }
    const proposals = evaluate(toEngineInput(data, '2027-01-04'));
    const goal = proposals.find((item) => item.goalReview);
    expect(goal?.goalReview?.status).toBe('uncertain');
    expect(goal?.goalReview?.message).not.toMatch(/\d+(\.\d+)?\s*%/);
    expect(goal?.goalReview).not.toHaveProperty('probability');
    expect(goal?.goalReview?.suggestedGoalSeconds).toBe(3 * 3600 + 35 * 60);
    expect(goal?.changes).toEqual([]);
  });
});
