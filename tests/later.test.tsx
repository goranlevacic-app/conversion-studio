import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import { newPaywall } from '../src/paywall/templates';
import { evaluatePaywall } from '../src/paywall/scoring';
import { roundPrice, convertPrices, applyRegion, newRegion, REGION_PRESETS, endingOf } from '../src/paywall/regions';
import { parsePlans, answersToPaywall, DEFAULT_ANSWERS } from '../src/paywall/audit';
import { flattenTokens, matchTokens, applyTokens } from '../src/paywall/tokensImport';
import { figmaExport } from '../src/paywall/figmaExport';
import { stagesFor } from '../src/components/paywall/A11yAudit';
import { PaywallPreview } from '../src/components/paywall/PaywallPreview';

afterEach(() => cleanup());

describe('pricing per country', () => {
  it('rounds converted prices by style and currency precision', () => {
    expect(roundPrice(12.96, 'charm', 2)).toBe(12.99);
    expect(roundPrice(12.96, 'round', 2)).toBe(13);
    expect(roundPrice(12.96, 'exact', 2)).toBe(12.96);
    expect(roundPrice(1934, 'charm', 0)).toBe(1880);
    expect(roundPrice(1990, 'charm', 0)).toBe(1980);
    expect(roundPrice(0, 'charm', 2)).toBe(0);
  });
  it('converts, previews and checks a regional price book', () => {
    const p = newPaywall('saas-3tier');
    const us = { ...newRegion(p, REGION_PRESETS[0]), rate: 1.08 };
    us.prices = convertPrices(p, us);
    const team = p.plans.find((x) => x.name === 'Team')!;
    expect(us.prices[team.id].monthly).toBe(14.99);
    const view = applyRegion({ ...p, regions: [us] }, us.id);
    expect(view.pricing.currency).toBe('$');
    expect(view.market).toBe('us');
    expect(view.plans.find((x) => x.name === 'Team')!.monthly).toBe(14.99);
  });
  it('flags EU prices without VAT and missing regional prices', () => {
    const p = newPaywall('saas-3tier');
    const eu = { ...newRegion(p, REGION_PRESETS.find((x) => x.code === 'EUR')!), taxIncluded: false };
    const e = evaluatePaywall({ ...p, regions: [eu] });
    const vat = e.decisions.find((d) => /prices shown without VAT/.test(d.title))!;
    expect(vat.sources).toContain('eu-pid-98');
    expect(e.decisions.some((d) => /no price for/.test(d.title))).toBe(true);
    const fixed = vat.fix!({ ...p, regions: [eu] });
    expect(fixed.regions![0].taxIncluded).toBe(true);
  });
  it('detects price endings', () => {
    expect(endingOf(9.99)).toBe('nine');
    expect(endingOf(29)).toBe('nine');
    expect(endingOf(30)).toBe('zero');
    expect(endingOf(12.5)).toBe('other');
    const p = newPaywall('saas-3tier');
    p.plans[1].monthly = 9.99; p.plans[2].monthly = 30;
    expect(evaluatePaywall(p).decisions.some((d) => d.title === 'Mixed price endings')).toBe(true);
  });
});

describe('audit an existing paywall', () => {
  it('parses plan lists, including decimal commas', () => {
    expect(parsePlans('Starter: Free, Team: 12, Business: 27').map((x) => x.price)).toEqual([0, 12, 27]);
    expect(parsePlans('Basic - 9,99; Pro - 19,99').map((x) => x.price)).toEqual([9.99, 19.99]);
    expect(parsePlans('0, 12, 27').length).toBe(3);
  });
  it('turns answers into a design and flags what was described', () => {
    const p = answersToPaywall({ ...DEFAULT_ANSWERS, discount: 'countdown-no-deadline', fees: 'late', decline: 'guilt', accountRequired: true, trialDays: 7, renewalTermsVisible: false });
    const titles = evaluatePaywall(p).decisions.map((d) => d.title).join(' | ');
    expect(titles).toMatch(/Countdown without a real deadline/);
    expect(titles).toMatch(/fees appear late/);
    expect(titles).toMatch(/confirmshaming/);
    expect(titles).toMatch(/Account creation required/);
    expect(titles).toMatch(/trial without renewal terms/);
    expect(p.plans.map((x) => x.name)).toEqual(['Starter', 'Pro', 'Business']);
  });
});

describe('accessibility check stages', () => {
  it('covers the paywall, every checkout step with and without errors, and confirmation', () => {
    const ids = stagesFor(newPaywall('saas-3tier')).map((s) => s.id);
    expect(ids).toEqual(['paywall', 'step-contact', 'step-contact-errors', 'step-payment', 'step-payment-errors', 'step-review', 'success']);
  });
  it('renders a checkout step with linked, announced errors', () => {
    render(<PaywallPreview paywall={newPaywall('saas-3tier')} device="desktop" initial={{ stage: 'checkout', step: 0, showErrors: true }} />);
    const email = screen.getByLabelText('Email');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    const err = document.getElementById(email.getAttribute('aria-describedby')!);
    expect(err?.getAttribute('role')).toBe('alert');
  });
  it('comparison marks have an image role so their labels are announced', () => {
    render(<PaywallPreview paywall={newPaywall('saas-3tier')} device="desktop" />);
    expect(screen.getAllByRole('img', { name: 'Included' }).length).toBeGreaterThan(0);
  });
});

describe('tokens', () => {
  it('maps DTCG tokens from Figma onto the style', () => {
    const json = { color: { brand: { primary: { $type: 'color', $value: '#0A7CFF' } }, background: { $type: 'color', $value: '#ffffff' }, surface: { $type: 'color', $value: '#f4f5f7' }, text: { default: { $type: 'color', $value: '#111827' } } }, radius: { card: { $type: 'dimension', $value: '12px' } }, font: { family: { $type: 'fontFamily', $value: 'Geist' } } };
    const m = matchTokens(flattenTokens(json));
    expect(Object.fromEntries(m.map((x) => [x.field, x.value]))).toEqual({ accent: '#0a7cff', bg: '#ffffff', surface: '#f4f5f7', text: '#111827', radius: '12px', font: 'Geist' });
    const p = applyTokens(newPaywall('saas-3tier'), m);
    expect(p.style.accent).toBe('#0a7cff');
    expect(p.style.radius).toBe(12);
    expect(p.style.font).toMatch(/^Geist/);
  });
});

describe('figma export', () => {
  it('contains everything the plugin builds', () => {
    const d = figmaExport(newPaywall('saas-3tier'));
    expect(d.format).toBe('conversion-studio/figma');
    expect(d.plans.find((x) => x.recommended)?.name).toBe('Team');
    expect(d.checkout.steps.map((s) => s.label)).toEqual(['Contact', 'Payment', 'Review']);
    expect(d.checkout.steps[d.checkout.steps.length - 1].cta).toBe('Start 14-day free trial');
    expect(d.palette.dark.background).toBe('#0d0e12');
    expect(d.decisions.length).toBeGreaterThan(10);
    expect(d.decisions[0].sources[0].url).toMatch(/^https:/);
    expect(d.trust.testimonials).toEqual([]); // placeholders are never exported
  });
});

describe('studio entry points', () => {
  it('audit wizard creates a scored design', async () => {
    const { default: App } = await import('../src/App');
    globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as any;
    localStorage.clear();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /SaaS pricing/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Audit by answering questions/ }));
    const dlg = screen.getByRole('dialog', { name: 'Audit an existing paywall' });
    fireEvent.change(within(dlg).getByLabelText('Name'), { target: { value: 'Competitor X' } });
    fireEvent.click(screen.getByRole('button', { name: 'Score it' }));
    expect(screen.getByRole('button', { name: /Competitor X/ })).toBeTruthy();
  });
});
