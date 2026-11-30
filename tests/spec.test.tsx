import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, within, act } from '@testing-library/react';
import { newPaywall } from '../src/paywall/templates';
import { nextArm, readStudy, checkHypothesis, studyFunnel, whereStopped, topPaths, studyReport, sessionsCSV, studyArms, tapTargets, type Study, type StudySession } from '../src/paywall/testing';
import { personaFit, newPersona, generateCopy, evaluateCopy, unitEconomics, pricingStrategy, upsellIdeas, analyseFunnel, benchmarkRow, benchmarkGaps, emptyStrategy, personaToSegment, type Objection } from '../src/paywall/strategy';
import { StrategyView } from '../src/components/paywall/StrategyView';
import { TestLab } from '../src/components/paywall/TestLab';
import type { Paywall } from '../src/paywall/types';

afterEach(() => cleanup());

let n = 0;
const sess = (arm: string, outcome: StudySession['outcome'], events: string[] = [], ms = 10000, ease = 5): StudySession => ({
  id: `s${n++}`, arm, designId: arm, designName: arm, startedAt: 0, durationMs: ms, outcome, plan: outcome === 'completed' ? 'Team' : undefined,
  errors: events.filter((e) => e.startsWith('error:')).length, steps: events.filter((e) => e.startsWith('step:')).length,
  events: events.map((e, i) => ({ t: i * 100, e })), ease, confidence: 5, device: 'desktop',
  taps: events.length ? [{ x: 100, y: 200, stage: 'paywall', step: 0, target: 'Get Team', t: 50 }] : [],
});
const study = (sessions: StudySession[], extra: Partial<Study> = {}): Study => ({ id: 's', name: 'Study', aId: 'A', bId: 'B', task: 't', createdAt: 0, sessions, ...extra });

describe('multivariate studies, hypotheses and journeys', () => {
  it('balances assignment across 3 versions', () => {
    const s = study([sess('A', 'completed'), sess('B', 'completed')], { designIds: ['A', 'B', 'C'] });
    expect(studyArms(s)).toEqual(['A', 'B', 'C']);
    expect(nextArm(s)).toBe('C');
  });
  it('compares each version with A, corrected for multiple comparisons', () => {
    const done = ['select:Team', 'cta:Team', 'step:account', 'step:payment', 'complete:Team'];
    const s = study([...Array(8)].flatMap(() => [sess('A', 'completed', done), sess('B', 'gave-up', ['select:Team', 'cta:Team', 'error:payment']), sess('C', 'completed', done)]), { designIds: ['A', 'B', 'C'] });
    const v = readStudy(s);
    expect(v.lines.join(' ')).toMatch(/B vs A: Completion differs/);
    expect(v.lines.join(' ')).toMatch(/corrected for comparing several versions/);
    expect(v.lines.join(' ')).toMatch(/C vs A: No clear difference in completion/);
  });
  it('checks a pre-registered hypothesis', () => {
    const base = [...Array(6)].flatMap(() => [sess('A', 'gave-up'), sess('B', 'completed')]);
    expect(checkHypothesis(study(base, { hypothesis: { change: 'x', arm: 'B', metric: 'completion', direction: 'higher', reason: '' } }))!.status).toBe('supported');
    expect(checkHypothesis(study(base, { hypothesis: { change: 'x', arm: 'B', metric: 'completion', direction: 'lower', reason: '' } }))!.status).toBe('contradicted');
    expect(checkHypothesis(study(base.slice(0, 4), { hypothesis: { change: 'x', arm: 'B', metric: 'completion', direction: 'higher', reason: '' } }))!.status).toBe('not-enough');
  });
  it('builds funnels, stop points, paths, taps and a report from recorded events', () => {
    const s = study([
      sess('A', 'completed', ['select:Team', 'cta:Team', 'step:account', 'step:payment', 'complete:Team']),
      sess('A', 'gave-up', ['select:Team', 'select:Team', 'cta:Team', 'error:payment']),
      sess('A', 'declined', ['decline']),
      sess('A', 'gave-up', []),
    ], { hypothesis: { change: 'show per-month price', arm: 'B', metric: 'ease', direction: 'higher', reason: 'less sticker shock' } });
    expect(studyFunnel(s, 'A').map((r) => r.n)).toEqual([4, 2, 1, 1, 1]);
    const w = whereStopped(s, 'A').map((r) => r.label);
    expect(w).toEqual(expect.arrayContaining(['After an error at Payment', 'Dismissed the paywall', 'On the paywall, without choosing']));
    expect(topPaths(s, 'A').some((p) => p.path.startsWith('Picked Team ×2 → Pressed Team → Error at Payment → Stopped'))).toBe(true);
    expect(tapTargets(s, 'A', 'paywall')[0]).toEqual({ target: 'Get Team', n: 3 });
    const md = studyReport(s, (id) => `Design ${id}`);
    expect(md).toMatch(/## Hypothesis/);
    expect(md).toMatch(/## Where people dropped off/);
    expect(md).toMatch(/## Recommendations/);
    expect(sessionsCSV(s).split('\n')[0]).toMatch(/taps,path$/);
  });
});

describe('strategy: audience, copy, economics, funnel, upsell, benchmark', () => {
  const p = newPaywall('saas-3tier');
  it('checks a design against a persona’s objections without demographics', () => {
    const x = { ...newPersona('p1'), name: 'Freelancer', objections: ['commitment', 'trust', 'privacy'] as Objection[], device: 'mobile' as const };
    const fit = personaFit({ ...p, trust: { ...p.trust, badges: [], testimonials: [], socialProof: { ...p.trust.socialProof, enabled: false } }, checkout: { ...p.checkout, payments: ['card'] } }, x);
    const t = fit.map((f) => f.text).join(' ');
    expect(t).toMatch(/Commitment: add a “cancel anytime” note/);
    expect(t).toMatch(/no verified testimonials/);
    expect(t).toMatch(/no Apple Pay \/ Google Pay/);
    const seg = personaToSegment(x, 'sg');
    expect(Object.keys(seg).sort()).toEqual(['channel', 'device', 'id', 'intent', 'name', 'overrides', 'visitor']);
  });
  it('generates copy only from what was typed, and never invents proof', () => {
    const v = { customer: 'freelance designers', problem: 'chasing late payments', outcome: 'get paid on time', proof: '', differentiator: '' };
    const o = generateCopy(v, p);
    expect(o.map((x) => x.text)).toEqual(expect.arrayContaining(['Get paid on time', 'Get paid on time, without chasing late payments', 'Stop chasing late payments']));
    expect(o.some((x) => /proof/i.test(x.angle))).toBe(false);
    expect(generateCopy({ ...v, proof: '4,000 studios use it' }, p).some((x) => x.text.startsWith('4,000 studios use it'))).toBe(true);
  });
  it('flags vague, pressure and weak button copy', () => {
    expect(evaluateCopy('Hurry! Revolutionary seamless solution for everyone today', 'headline').notes.filter((x) => !x.ok).length).toBeGreaterThanOrEqual(3);
    expect(evaluateCopy('Submit', 'cta').score).toBeLessThan(60);
    expect(evaluateCopy('Start free trial', 'cta').score).toBe(100);
  });
  it('computes LTV, LTV:CAC and payback', () => {
    const u = unitEconomics(p, { arpu: 20, margin: 80, churnMonthly: 5, churnAnnual: 0, annualShare: 0, cac: 100 })!;
    expect(u.ltv).toBeCloseTo(320);
    expect(u.ratio).toBeCloseTo(3.2);
    expect(Math.ceil(u.payback)).toBe(7);
  });
  it('cites trial-length benchmarks with scope', () => {
    const q: Paywall = { ...p, plans: p.plans.map((x) => (x.highlight ? { ...x, trialDays: 3 } : x)) };
    const i = pricingStrategy(q).find((x) => /trial/.test(x.text))!;
    expect(i.basis).toBe('benchmark');
    expect(i.sources).toContain('rc-trial-length');
  });
  it('writes upgrade messages from the comparison table', () => {
    const { upgrades } = upsellIdeas(p);
    expect(upgrades.length).toBeGreaterThan(0);
    expect(upgrades[0].message).toMatch(/^Everything in .+, plus /);
  });
  it('finds the biggest funnel leak and links related decisions', () => {
    const r = analyseFunnel(p, [{ id: '1', label: 'Saw the paywall', count: 1000 }, { id: '2', label: 'Pressed a plan’s button', count: 300 }, { id: '3', label: 'Reached payment', count: 250 }, { id: '4', label: 'Paid', count: 50 }]);
    expect(r.worst!.label).toBe('Paid');
    expect(r.overall).toBeCloseTo(0.05);
  });
  it('benchmarks against another design', () => {
    const worse: Paywall = { ...p, id: 'c', name: 'Competitor', trust: { ...p.trust, badges: [], guaranteeDays: 0, showRenewalTerms: false } };
    const rows = [benchmarkRow(worse), benchmarkRow(p)];
    expect(rows[0].renewal).toBe('Not shown');
    expect(benchmarkGaps(rows).some((x) => /Trust/.test(x.text))).toBe(true);
  });
  it('Strategy workspace: add a persona and apply a copy option', () => {
    let cur: Paywall = { ...p, strategy: emptyStrategy() };
    const ui = () => <StrategyView items={[cur]} active={cur} updateById={(_, fn) => { cur = fn(cur); rerender(ui()); }} flash={() => {}} />;
    const { rerender } = render(ui());
    fireEvent.click(screen.getByRole('button', { name: /Add persona/ }));
    expect(cur.strategy!.personas.length).toBe(1);
    fireEvent.click(screen.getByRole('tab', { name: 'Value & copy' }));
    fireEvent.change(screen.getByLabelText('Outcome they get'), { target: { value: 'get paid on time' } });
    const opt = screen.getByText('Get paid on time').closest('li')!;
    fireEvent.click(within(opt).getByRole('button', { name: 'Use' }));
    expect(cur.copy.headline).toBe('Get paid on time');
  });
});

describe('Test workspace UI', () => {
  it('creates a 3-version study with a hypothesis and records taps', async () => {
    localStorage.clear();
    const a = newPaywall('saas-3tier'); const b = { ...newPaywall('saas-3tier'), id: 'b2', name: 'Two' }; const c = { ...newPaywall('saas-3tier'), id: 'c3', name: 'Three' };
    render(<TestLab items={[a, b, c]} active={a} updateById={() => {}} flash={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Add version/ }));
    expect(screen.getByText(/Multivariate study/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('If we…'), { target: { value: 'show the per-month price' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create study' }));
    expect(screen.getByText(/A: .* · B: Two · C: Three/)).toBeTruthy();
    expect(screen.getByText(/If we show the per-month price \(version B\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Run a session/ }));
    fireEvent.click(screen.getByRole('button', { name: 'I agree, continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    const proto = screen.getByTestId('paywall-preview');
    const btn = within(proto).getByRole('button', { name: 'Start for free' });
    fireEvent.pointerDown(btn, { clientX: 10, clientY: 10 });
    fireEvent.click(btn);
    await act(async () => { await new Promise((r) => setTimeout(r, 1000)); });
    fireEvent.click(within(screen.getByRole('group', { name: /how easy or difficult/ })).getByRole('radio', { name: '6' }));
    fireEvent.click(within(screen.getByRole('group', { name: /How confident/ })).getByRole('radio', { name: '7' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to results' }));
    const saved = JSON.parse(localStorage.getItem('conversion-studio/studies/v1')!);
    expect(saved[0].designIds).toHaveLength(3);
    expect(saved[0].sessions[0].taps[0]).toMatchObject({ stage: 'paywall', target: 'Start for free' });
    fireEvent.click(screen.getByRole('tab', { name: 'Journeys & drop-off' }));
    expect(screen.getAllByText('Saw the paywall').length).toBe(3);
    fireEvent.click(screen.getByRole('tab', { name: 'Click & tap map' }));
    expect(screen.getByRole('img', { name: /Click map/ })).toBeTruthy();
  });
});
