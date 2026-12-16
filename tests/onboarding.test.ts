import { describe, it, expect, beforeEach } from 'vitest';
import { progress, nextStep, countOwn, readFacts, markFindingRead, markSeen, seen, readOnboarding, writeOnboarding, type Facts } from '../src/onboarding/checklist';
import { addDecision, addExperiment, updateDecision } from '../src/decisions/store';
import { createProject, setActiveProject } from '../src/project/store';
import { writeIndex } from '../src/audit/pages';

const empty = (): Facts => ({ pages: [], decisions: [], experiments: [], datasets: [], read: [], sample: new Set(['s1']) });

describe('onboarding checklist', () => {
  beforeEach(() => localStorage.clear());

  it('starts with nothing done', () => {
    const p = progress(empty());
    expect(p).toEqual({ open: null, finding: null, decision: null, test: null });
    expect(nextStep(p)).toBe('open');
    expect(countOwn(p)).toBe(0);
  });

  it('counts work in the sample as practice, not as your own', () => {
    const p = progress({ ...empty(), pages: [{ projectId: 's1' }], read: ['s1'] });
    expect(p.open).toBe('sample');
    expect(p.finding).toBe('sample');
    expect(nextStep(p)).toBe('open');
    expect(countOwn(p)).toBe(0);
  });

  it('own work wins over sample work', () => {
    const p = progress({ ...empty(), pages: [{ projectId: 's1' }, { projectId: 'mine' }] });
    expect(p.open).toBe('own');
    expect(nextStep(p)).toBe('finding');
  });

  it('never counts what the sample created by itself', () => {
    const p = progress({ ...empty(), decisions: [{ projectId: 's1', seed: true }], experiments: [{ projectId: 's1', seed: true }] });
    expect(p.decision).toBeNull();
    expect(p.test).toBeNull();
  });

  it('a decision you make in the sample counts as practice', () => {
    expect(progress({ ...empty(), decisions: [{ projectId: 's1' }] }).decision).toBe('sample');
  });

  it('a planned test or imported analytics both tick the last step', () => {
    expect(progress({ ...empty(), experiments: [{ projectId: 'mine' }] }).test).toBe('own');
    expect(progress({ ...empty(), datasets: [{}] }).test).toBe('own'); // no project id: the default project
  });

  it('all four done on your own work', () => {
    const p = progress({ ...empty(), pages: [{}], read: ['default'], decisions: [{}], experiments: [{}] });
    expect(countOwn(p)).toBe(4);
    expect(nextStep(p)).toBeNull();
  });

  it('reads progress from the real stores', () => {
    const s = createProject('Sample', undefined, { sample: true });
    const d = addDecision({ title: 'Seeded', findings: [] });
    updateDecision(d.id, (r) => ({ ...r, seed: true }));
    addExperiment({ name: 'Seeded test', hypothesis: { change: '', audience: '', metric: '', expected: '' }, design: 'ab', plan: { baseline: 0.03, mde: 0.1, daily: 1000 } as never, arms: [] });
    writeIndex([{ captureId: 'c1', url: 'https://x.example', title: 'X', capturedAt: '', pageType: 'Home', overall: 80, devices: 1, projectId: s.id }]);
    let p = progress(readFacts());
    expect(p.open).toBe('sample');
    expect(p.decision).toBeNull();
    expect(p.test).toBe('sample'); // an experiment made in the sample project by a person
    const mine = createProject('Mine');
    setActiveProject(mine.id);
    addDecision({ title: 'Mine', findings: [] });
    markFindingRead(mine.id);
    p = progress(readFacts());
    expect(p.decision).toBe('own');
    expect(p.finding).toBe('own');
  });

  it('one-time explanations are shown once', () => {
    expect(seen('label:measured')).toBe(false);
    markSeen('label:measured');
    markSeen('label:measured');
    expect(seen('label:measured')).toBe(true);
    expect(readOnboarding().seen).toEqual(['label:measured']);
  });

  it('keeps the path and the dismissed flag', () => {
    writeOnboarding({ path: 'figma' });
    writeOnboarding({ dismissed: true });
    expect(readOnboarding()).toMatchObject({ path: 'figma', dismissed: true });
  });
});
