import { describe, it, expect } from 'vitest';
import { afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, within, act } from '@testing-library/react';
import App from '../src/App';
import { PaywallPreview } from '../src/components/paywall/PaywallPreview';
import { PAYWALL_TEMPLATES, newPaywall } from '../src/paywall/templates';
import { evaluatePaywall, fixAll, ethicsChecklist, DIMS } from '../src/paywall/scoring';
import { priceFor, totals, resolve } from '../src/paywall/model';
import { explore, inputsFrom } from '../src/paywall/explorer';
import { htmlPrototype, paywallTokens, paywallSpec, paywallReport } from '../src/paywall/export';
import { PRINCIPLES } from '../src/paywall/principles';

afterEach(() => cleanup());
globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as any;
window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as any;

describe('paywall model', () => {
  it('computes annual savings and per-month equivalents from real prices', () => {
    const p = newPaywall('saas-3tier');
    const team = p.plans.find((x) => x.name === 'Team')!;
    const pv = priceFor(p, team, 'annual');
    expect(pv.amount).toBe(144);
    expect(pv.perMonth).toBe(12);
    expect(pv.savingsPct).toBe(Math.round((1 - 144 / (14 * 12)) * 100));
  });
  it('trial plans are due 0 today; fees are included in totals; tax is never invented', () => {
    const p = newPaywall('saas-3tier');
    p.pricing.fees = 5;
    const team = p.plans.find((x) => x.name === 'Team')!;
    const t = totals(p, team, 'monthly', []);
    expect(t.dueToday).toBe(0);
    expect(t.total).toBe(19);
    expect(t.tax).toBe(0);
  });
  it('applies segment overrides (behaviour/channel) without changing prices', () => {
    const p = newPaywall('saas-3tier');
    p.segments = [{ id: 's1', name: 'Returning', channel: 'email', visitor: 'returning', intent: 'high', device: 'any', overrides: { headline: 'Welcome back' } }];
    const r = resolve(p, 's1');
    expect(r.copy.headline).toBe('Welcome back');
    expect(r.plans.map((x) => x.monthly)).toEqual(p.plans.map((x) => x.monthly));
  });
});

describe('paywall scoring', () => {
  it('scores every template on all 14 dimensions within 0–100', () => {
    for (const t of PAYWALL_TEMPLATES) {
      const e = evaluatePaywall(newPaywall(t.id));
      for (const d of DIMS) { expect(e.scores[d.id]).toBeGreaterThanOrEqual(0); expect(e.scores[d.id]).toBeLessThanOrEqual(100); }
      for (const d of e.decisions) { expect(d.why.length).toBeGreaterThan(10); expect(d.improvement.length).toBeGreaterThan(3); expect(d.tradeoffs.length).toBeGreaterThan(3); expect(d.sources.length).toBeGreaterThan(0); }
    }
  });
  it('flags deceptive patterns, caps the score, and safe fixes remove them', () => {
    const p = newPaywall('saas-3tier');
    p.pricing.discount = { ...p.pricing.discount, enabled: true, countdown: true, deadlineIsReal: false };
    p.trust.showRenewalTerms = false;
    p.copy.declineLabel = 'No thanks, I prefer to pay more';
    p.checkout.addOns = [{ id: 'a', label: 'Insurance', price: 3, preselected: true }];
    p.trust.badges.push('cancel-anytime'); p.checkout.cancelFlow = 'contact-support';
    p.plans[1].compareAt = 30; p.plans[1].priorLowest30d = 14;
    // Edited but unverified proof is deceptive (untouched template placeholders are only "to fill in").
    p.trust.testimonials[0] = { ...p.trust.testimonials[0], quote: 'Doubled our sales in a week.', author: 'Ana K.' };
    p.trust.socialProof = { ...p.trust.socialProof, text: 'Used by 50,000 teams' };
    const e = evaluatePaywall(p);
    const failed = ethicsChecklist(e).filter((c) => !c.pass).map((c) => c.id);
    expect(failed).toEqual(expect.arrayContaining(['urgency', 'renewal', 'sneak', 'cancel', 'reference', 'reviews', 'proof']));
    expect(e.overall).toBeLessThanOrEqual(59);
    const fixed = evaluatePaywall(fixAll(p).paywall);
    expect(fixed.ethics.length).toBe(0);
    expect(fixed.overall).toBeGreaterThan(e.overall);
  });
  it('flags late fees and forced accounts as abandonment risks', () => {
    const p = newPaywall('ecom-checkout');
    p.pricing.fees = 6; p.pricing.feesShownUpfront = false; p.checkout.accountRequired = true; p.checkout.guestCheckout = false;
    const e = evaluatePaywall(p);
    expect(e.decisions.some((d) => /fees appear late/.test(d.title))).toBe(true);
    expect(e.decisions.some((d) => /Account creation required/.test(d.title))).toBe(true);
    expect(e.scores.abandonment).toBeLessThan(evaluatePaywall(newPaywall('ecom-checkout')).scores.abandonment);
  });
  it('psychology explorer: more plans raise decision effort; a guarantee raises confidence', () => {
    const base = inputsFrom(newPaywall('saas-3tier'), 0);
    expect(explore({ ...base, plans: 7 }).decisionEffort).toBeGreaterThan(explore(base).decisionEffort);
    expect(explore({ ...base, guarantee: true }).confidence).toBeGreaterThanOrEqual(explore({ ...base, guarantee: false }).confidence);
    expect(explore({ ...base, deceptive: 3 }).confidence).toBeLessThan(explore(base).confidence);
  });
  it('every principle has ethics, misuse, limits and sources', () => {
    expect(PRINCIPLES.length).toBeGreaterThanOrEqual(12);
    for (const pr of PRINCIPLES) { expect(pr.ethical && pr.misuse && pr.limits).toBeTruthy(); expect(pr.sources.length).toBeGreaterThan(0); expect(pr.assess(newPaywall('saas-3tier')).text).toBeTruthy(); }
  });
});

describe('paywall exports', () => {
  it('produces a self-contained prototype, DTCG tokens, spec and report', () => {
    const p = newPaywall('saas-3tier');
    const html = htmlPrototype(p);
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain('role="radiogroup"');
    expect(html).not.toMatch(/<script src=/);
    const tok = JSON.parse(paywallTokens(p));
    expect(tok.color.accent.$type).toBe('color');
    expect(paywallSpec(p)).toContain('## Accessibility requirements');
    const rep = paywallReport(p);
    expect(rep).toContain('not** measured');
    expect(rep).toContain('## Sources');
  });
  it('prototype script is valid JavaScript', () => {
    for (const t of PAYWALL_TEMPLATES) {
      const html = htmlPrototype(newPaywall(t.id));
      const js = html.split('<script>')[1].split('</script>')[0];
      expect(() => new Function(js)).not.toThrow();
    }
  });
});

describe('paywall preview', () => {
  it('runs plan choice → checkout with inline validation → success', () => {
    const p = newPaywall('saas-3tier');
    render(<PaywallPreview paywall={p} device="desktop" />);
    const prev = screen.getByTestId('paywall-preview');
    fireEvent.click(within(prev).getByRole('radio', { name: /Monthly/ }));
    expect(within(prev).getAllByText('€14').length).toBeGreaterThan(0);
    fireEvent.click(within(prev).getByRole('button', { name: 'Start 14-day free trial' }));
    expect(within(prev).getByRole('heading', { name: 'Contact' })).toBeTruthy();
    fireEvent.click(within(prev).getByRole('button', { name: 'Continue' }));
    expect(within(prev).getAllByRole('alert').length).toBeGreaterThan(0);
    fireEvent.change(within(prev).getByLabelText('Email'), { target: { value: 'a@b.co' } });
    fireEvent.change(within(prev).getByLabelText('Full name'), { target: { value: 'Ada' } });
    fireEvent.click(within(prev).getByRole('button', { name: 'Continue' }));
    fireEvent.click(within(prev).getByRole('radio', { name: 'PayPal' }));
    fireEvent.click(within(prev).getByRole('button', { name: 'Continue' }));
    fireEvent.click(within(prev).getByRole('button', { name: /Start 14-day free trial/ }));
    expect(within(prev).getByText('Your trial has started')).toBeTruthy();
  });
  it('marks template placeholders as "to fill in" and edited, unverified claims as "not verified"', () => {
    const p = newPaywall('saas-3tier');
    const { unmount } = render(<PaywallPreview paywall={p} device="mobile" />);
    expect(screen.getAllByText('To fill in')).toHaveLength(2);
    expect(screen.queryByText('Not verified')).toBeNull();
    unmount();
    render(<PaywallPreview paywall={{ ...p, trust: { ...p.trust, socialProof: { ...p.trust.socialProof, text: 'Used by 50,000 teams' } } }} device="mobile" />);
    expect(screen.getByText('Not verified')).toBeTruthy();
  });
  it('the starter template is not penalised for placeholders, but lists them to fill in', () => {
    const e = evaluatePaywall(newPaywall('saas-3tier'));
    expect(e.ethics).toHaveLength(0);
    expect(e.overall).toBeGreaterThan(59);
    expect(e.decisions.filter((d) => d.title.startsWith('To fill in'))).toHaveLength(2);
    const reviews = ethicsChecklist(e).find((c) => c.id === 'reviews')!;
    expect(reviews.pass && reviews.pending).toBe(true);
  });
});

describe('paywall studio', () => {
  it('edits copy, shows fixes, applies them and undoes', async () => {
    localStorage.clear();
    render(<App />);
    expect(screen.getByRole('navigation', { name: 'Sections' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Copy/ }));
    fireEvent.change(screen.getByLabelText('Headline'), { target: { value: 'Pick a plan' } });
    expect(screen.getByTestId('paywall-preview').textContent).toContain('Pick a plan');
    expect(screen.getByRole('tab', { name: /^Ethics$/ })).toBeTruthy();
    expect(screen.getAllByText('To fill in').length).toBe(2);
    const fix = screen.getByRole('button', { name: /Apply \d+ safe fix/ });
    fireEvent.click(fix);
    expect(screen.queryAllByText('To fill in').length).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getAllByText('To fill in').length).toBe(2);
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(JSON.parse(localStorage.getItem('conversion-studio/paywalls/v1')!).items.length).toBe(1);
  });
});
