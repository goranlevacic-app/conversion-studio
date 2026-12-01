// Analyze a live design: page reader, Figma reader, transport, inference, measured checks, UI flow.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import App from '../src/App';
import { collectFromHtml, collectPage, bookmarkletSource } from '../src/live/collect';
import { encodeFacts, decodeFacts, sanitizeFacts, readFactsFromHash, type PageFacts } from '../src/live/facts';
import { parseFigmaUrl, figmaToFacts, readFigmaFrame } from '../src/live/figma';
import { inferAnswers, liveChecks, textContrast, analyzeFacts, enrichFromFacts } from '../src/live/analyze';
import { answersToPaywall } from '../src/paywall/audit';
import { evaluatePaywall } from '../src/paywall/scoring';

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

const PRICING = `<!doctype html><html lang="en"><head><title>Acme Pricing | Acme</title><script>window.evil = 1</script></head><body>
<h1>Simple pricing for growing teams</h1>
<p>✓ Unlimited projects</p><p>✓ Cancel anytime</p>
<div class="cards">
  <div class="card"><h3>Starter</h3><p>For individuals</p><div class="price">Free</div><ul><li>3 projects</li><li>Basic reports</li></ul><a class="btn" href="#">Start for free</a></div>
  <div class="card"><span>Most popular</span><h3>Team</h3><p>For growing teams</p><div class="price">€12</div><p>per user / month, billed annually</p><ul><li>Unlimited projects</li><li>Integrations</li><li>Priority support</li></ul><button>Start 14-day free trial</button></div>
  <div class="card"><h3>Business</h3><p>For large orgs</p><div class="price">€29</div><p>per user / month</p><ul><li>SSO</li><li>Audit log</li></ul><button>Contact sales</button></div>
</div>
<p>Save 20% with yearly billing. Your plan renews automatically until you cancel.</p>
<p>30-day money-back guarantee · Trusted by 12,000 teams</p>
<blockquote>“Acme cut our planning time in half and the team actually enjoys using it.”</blockquote><p>— Maria Lopez, Head of Ops at Brightly</p>
<form><label for="e">Email</label><input id="e" type="email" required><label for="c">Company size</label><input id="c" type="text">
<label><input type="checkbox" checked> Add priority onboarding (+€49)</label><label><input type="checkbox"> I agree to the terms</label>
<p>Pay with Apple Pay, PayPal or credit card</p></form>
<p>Offer ends in 00:14:59 — hurry!</p><a href="#">No thanks, I don't want to save money</a>
<div hidden><p>Hidden text should not be read</p></div>
</body></html>`;

describe('reading pasted HTML (no layout)', () => {
  const f = collectFromHtml(PRICING, 'https://acme.test/pricing');
  it('reads texts, cards, form fields and pre-ticked boxes, never hidden text or scripts', () => {
    expect(f.source).toEqual({ kind: 'html', url: 'https://acme.test/pricing', title: 'Acme Pricing | Acme' });
    expect(f.viewport).toBeNull();
    expect(f.texts.some((t) => /Hidden text/.test(t.t))).toBe(false);
    expect(f.texts.some((t) => /window\.evil/.test(t.t))).toBe(false);
    expect(f.cards.map((c) => [c.name, c.price])).toEqual([['Starter', 0], ['Team', 12], ['Business', 29]]);
    expect(f.cards[1].highlighted).toBe(true);
    expect(f.cards[1].cta).toBe('Start 14-day free trial');
    expect(f.inputs.map((i) => [i.label, i.required])).toEqual([['Email', true], ['Company size', false]]);
    expect(f.checkboxes).toEqual([{ label: 'Add priority onboarding (+€49)', checked: true }, { label: 'I agree to the terms', checked: false }]);
  });
  it('infers audit answers with evidence', () => {
    const { answers: a, evidence } = inferAnswers(f);
    expect(a.name).toBe('Acme Pricing');
    expect(a.headline).toBe('Simple pricing for growing teams');
    expect(a.plans).toBe('Starter: Free, Team: 12, Business: 29');
    expect(a.currency).toBe('€');
    expect(a.market).toBe('eu');
    expect(a.recommended).toBe(1);
    expect(a.ctaLabel).toBe('Start 14-day free trial');
    expect(a.trialDays).toBe(14);
    expect(a.billing).toBe('both');
    expect(a.savingsShown).toBe(true);
    expect(a.renewalTermsVisible).toBe(true);
    expect(a.guaranteeDays).toBe(30);
    expect(a.cancelAnytimeClaim).toBe(true);
    expect(a.socialProof).toBe('verified');
    expect(a.testimonials).toBe('real');
    expect(a.decline).toBe('guilt');
    expect(a.discount).toBe('countdown-no-deadline');
    expect(a.preselectedAddOn).toBe(true);
    expect(a.payments.sort()).toEqual(['apple-pay', 'card', 'paypal']);
    expect(a.extraFields).toBe(1);
    expect(evidence.find((e) => e.field === 'cancelFlow')!.status).toBe('not-found');
    expect(evidence.find((e) => e.field === 'trialDays')!.note).toMatch(/14-day free trial/);
  });
  it('the rebuilt design keeps the real feature lines and button labels', () => {
    const p = enrichFromFacts(answersToPaywall(inferAnswers(f).answers), f);
    const team = p.plans.find((x) => x.name === 'Team')!;
    expect(team.features).toEqual(['Unlimited projects', 'Integrations', 'Priority support']);
    expect(team.tagline).toBe('For growing teams');
    expect(p.plans.find((x) => x.name === 'Business')!.ctaLabel).toBe('Contact sales');
  });
  it('the rebuilt design is scored, and the deceptive patterns show up as ethics issues', () => {
    const e = evaluatePaywall(answersToPaywall(inferAnswers(f).answers));
    expect(e.ethics.length).toBeGreaterThanOrEqual(3); // fake countdown, guilt decline, pre-ticked add-on
    expect(e.overall).toBeLessThanOrEqual(59);
  });
  it('says what can’t be measured without layout, and flags pre-ticked boxes', () => {
    const ids = liveChecks(f).map((c) => c.id);
    expect(ids).toContain('no-layout');
    expect(ids).toContain('prechecked');
    expect(ids).not.toContain('contrast');
  });
});

describe('measured checks with layout', () => {
  const base: PageFacts = { v: 1, source: { kind: 'web', title: 'x' }, capturedAt: '', viewport: { w: 390, h: 844 }, texts: [], buttons: [], inputs: [], checkboxes: [], cards: [], tables: 0, images: 0, iframes: 1 };
  it('measures real contrast, small print and tap targets', () => {
    expect(textContrast('rgb(119, 119, 119)', 'rgb(255, 255, 255)')!).toBeCloseTo(4.48, 1);
    expect(textContrast('rgba(0, 0, 0, 0.4)', 'rgb(255, 255, 255)')!).toBeLessThan(4.5);
    const f: PageFacts = { ...base, tickingTimer: true,
      texts: [
        { t: 'Renews at €119/year until cancelled', size: 10, color: 'rgb(150, 150, 150)', bg: 'rgb(255, 255, 255)' },
        { t: 'Choose your plan', size: 28, weight: 700, color: 'rgb(20, 20, 20)', bg: 'rgb(255, 255, 255)' },
        ...Array.from({ length: 20 }, (_, i) => ({ t: `Feature ${i}`, size: 14, color: 'rgb(30,30,30)', bg: 'rgb(255,255,255)' })),
      ],
      buttons: [{ label: 'Continue', w: 300, h: 48 }, { label: '×', w: 20, h: 20 }] };
    const c = Object.fromEntries(liveChecks(f).map((x) => [x.id, x]));
    expect(c.contrast.tone).toBe('bad');
    expect(c.contrast.examples![0]).toMatch(/Renews/);
    expect(c.fineprint.tone).toBe('bad');
    expect(c.targets.title).toMatch(/1 button smaller than 44×44px/);
    expect(c.timer.tone).toBe('warn');
    expect(c.iframes).toBeTruthy();
  });
});

describe('lessons from real pages (linear.app)', () => {
  const base: PageFacts = { v: 1, source: { kind: 'web', title: 'x' }, capturedAt: '', viewport: { w: 1280, h: 900 }, texts: [], buttons: [], inputs: [], checkboxes: [], cards: [], tables: 0, images: 0, iframes: 0 };
  it('ignores impossible contrast (text over gradients or pseudo-element backgrounds) and lists each text once', () => {
    const f: PageFacts = { ...base, texts: [
      { t: 'Get started', size: 14, color: 'rgb(8, 9, 10)', bg: 'rgb(10, 11, 12)' }, { t: 'Get started', size: 14, color: 'rgb(8, 9, 10)', bg: 'rgb(10, 11, 12)' },
      { t: 'Muted note', size: 14, color: 'rgb(160, 160, 160)', bg: 'rgb(255, 255, 255)' }, { t: 'Muted note', size: 14, color: 'rgb(160, 160, 160)', bg: 'rgb(255, 255, 255)' },
    ] };
    const c = liveChecks(f).find((x) => x.id === 'contrast')!;
    expect(c.title).toMatch(/^1 text below/);
    expect(c.examples).toEqual(['“Muted note” 2.61:1']);
  });
  it('the reader skips backgrounds it can’t see, and unlabelled hidden checkboxes', () => {
    const doc = new DOMParser().parseFromString('<body><label><input type="checkbox" checked hidden></label><label><input type="checkbox" checked> Newsletter</label></body>', 'text/html');
    expect(collectPage(doc, null, '').checkboxes).toEqual([{ label: 'Newsletter', checked: true }]);
  });
  it('“2 teams” isn’t a usage claim; “trusted by 10,000 teams” is', () => {
    const t = (x: string): PageFacts => ({ ...base, texts: [{ t: x }] });
    expect(inferAnswers(t('Up to 2 teams')).answers.socialProof).toBe('none');
    expect(inferAnswers(t('Trusted by 10,000 teams')).answers.socialProof).toBe('verified');
    expect(inferAnswers(t('Join 25k developers')).answers.socialProof).toBe('verified');
  });
  it('lists the main button once', () => {
    const f = collectFromHtml(PRICING);
    expect(inferAnswers(f).evidence.filter((e) => e.field === 'ctaLabel')).toHaveLength(1);
  });
});

describe('lessons from real pages (notion.com)', () => {
  it('plan names drop footnote marks, and each plan is read once when prices repeat', () => {
    const html = `<main>${['Free*|€0', 'Plus†|€9.50', 'Business|€19.50'].map((x) => {
      const [n, pr] = x.split('|');
      return `<article><h3>${n}</h3><p>For teams</p><span>${pr}</span><ul><li>One</li><li>Two</li></ul><a class="btn">Get started</a></article>`;
    }).join('')}</main>`;
    const f = collectFromHtml(html);
    expect(f.cards.map((c) => [c.name, c.price])).toEqual([['Free', 0], ['Plus', 9.5], ['Business', 19.5]]);
  });
});

describe('yearly prices', () => {
  it('a price shown per year counts per month; “billed yearly” next to a monthly price doesn’t', () => {
    const card = (name: string, price: number, texts: string[]) => ({ name, price, currency: '$', texts: [name, ...texts], highlighted: false, cta: '' });
    const base = collectFromHtml('<p>x</p>');
    expect(inferAnswers({ ...base, cards: [card('Basic', 10, ['$10', '/month', 'Billed $120 yearly']), card('Pro', 96, ['$96/yr'])] }).answers.plans).toBe('Basic: 10, Pro: 8');
  });
});

describe('transport and validation', () => {
  it('round-trips through #analyze= and rejects anything else', async () => {
    const f = collectFromHtml(PRICING, 'https://acme.test/pricing');
    const enc = await encodeFacts(f);
    expect(readFactsFromHash(`#analyze=${enc}`)).toBe(enc);
    const back = await decodeFacts(enc);
    expect(back.cards.length).toBe(3);
    expect(() => sanitizeFacts({ v: 2 })).toThrow();
    expect(() => sanitizeFacts({ v: 1, source: { kind: 'evil' } })).toThrow();
    const s = sanitizeFacts({ v: 1, source: { kind: 'web', url: 'javascript:alert(1)', title: 'x' }, texts: [{ t: 'a', color: 'url(x)' }] });
    expect(s.source.url).toBeUndefined();
    expect(s.texts[0].color).toBeUndefined();
  });
  it('the collector is self-contained, so the bookmarklet can carry it', () => {
    const fresh = new Function(`return (${collectPage.toString()})`)() as typeof collectPage;
    const doc = new DOMParser().parseFromString(PRICING, 'text/html');
    expect(fresh(doc, null, '').cards.length).toBe(3);
    expect(() => new Function(bookmarkletSource('https://example.test/app/'))).not.toThrow();
  });
});

describe('Figma reader', () => {
  it('parses Figma links', () => {
    expect(parseFigmaUrl('https://www.figma.com/design/AbCdEfGhIjKlMnOp/My-file?node-id=12-34&t=x')).toEqual({ key: 'AbCdEfGhIjKlMnOp', nodeId: '12:34', prototype: false });
    expect(parseFigmaUrl('https://www.figma.com/file/AbCdEfGhIjKlMnOp/x')).toEqual({ key: 'AbCdEfGhIjKlMnOp', nodeId: null, prototype: false });
    expect(parseFigmaUrl('https://example.com/design/AbCdEfGhIjKlMnOp')).toBeNull();
  });
  const fill = (r: number, g: number, b: number) => [{ type: 'SOLID', color: { r, g, b, a: 1 } }];
  const text = (id: string, characters: string, y: number, size = 14, grey = 0.1) => ({ id, name: characters, type: 'TEXT', characters, style: { fontSize: size, fontWeight: 400 }, fills: fill(grey, grey, grey), absoluteBoundingBox: { x: 0, y, width: 200, height: size * 1.4 } });
  const card = (id: string, x: number, name: string, price: string, popular = false) => ({ id, name: 'Card', type: 'FRAME', fills: fill(1, 1, 1), strokes: popular ? [{ type: 'SOLID' }] : [], strokeWeight: popular ? 2 : 1, absoluteBoundingBox: { x, y: 200, width: 300, height: 400 }, children: [
    text(id + 't', name, 220, 18), text(id + 'p', price, 260, 32),
    { id: id + 'b', name: 'Button / Primary', type: 'INSTANCE', fills: fill(0.4, 0.2, 0.9), absoluteBoundingBox: { x, y: 540, width: 260, height: 40 }, children: [{ ...text(id + 'bl', `Choose ${name}`, 550), fills: fill(1, 1, 1) }] },
  ] });
  const frame = { id: '1:1', name: 'Pricing – Desktop', type: 'FRAME', fills: fill(1, 1, 1), absoluteBoundingBox: { x: 0, y: 0, width: 1440, height: 1200 }, children: [
    text('h', 'Pick a plan', 60, 40), text('fine', 'Renews monthly. Cancel anytime.', 150, 10, 0.75),
    card('a', 100, 'Basic', '$9'), card('b', 450, 'Pro', '$19', true),
    { id: 'cb', name: 'Checkbox / checked=true', type: 'INSTANCE', absoluteBoundingBox: { x: 0, y: 700, width: 300, height: 24 }, children: [text('cbl', 'Add extended warranty', 700)] },
  ] };
  it('turns a frame into facts: cards, buttons, checkboxes, colours', () => {
    const f = figmaToFacts(frame as never, { fileName: 'Shop', url: 'https://www.figma.com/design/AbCdEfGhIjKlMnOp/x?node-id=1-1' });
    expect(f.source.kind).toBe('figma');
    expect(f.viewport).toEqual({ w: 1440, h: 1200 });
    expect(f.cards.map((c) => [c.name, c.price, c.highlighted, c.cta])).toEqual([['Basic', 9, false, 'Choose Basic'], ['Pro', 19, true, 'Choose Pro']]);
    expect(f.buttons.map((b) => [b.label, b.h])).toEqual([['Choose Basic', 40], ['Choose Pro', 40]]);
    expect(f.checkboxes).toEqual([{ label: 'Add extended warranty', checked: true }]);
    const { report, answers } = analyzeFacts(f);
    expect(answers.currency).toBe('$');
    expect(answers.recommended).toBe(1);
    expect(report.checks.find((c) => c.id === 'contrast')!.tone).toBe('bad'); // light grey 10px fine print
    expect(report.checks.find((c) => c.id === 'prechecked')).toBeTruthy();
  });
  it('explains a refused token', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"status":403,"err":"Invalid token"}', { status: 403 }));
    await expect(readFigmaFrame('bad', 'AbCdEfGhIjKlMnOp', '1:1', '')).rejects.toThrow(/refused the token/);
  });
});

describe('in-app flow', () => {
  it('Design menu → Analyze → paste HTML → review → creates a scored design with the measurements', async () => {
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /SaaS pricing/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Analyze a live page or Figma file/ }));
    let d = screen.getByRole('dialog', { name: 'Analyze a live design' });
    fireEvent.click(within(d).getByRole('radio', { name: 'Paste HTML' }));
    fireEvent.change(within(d).getByLabelText(/or paste the HTML/), { target: { value: PRICING } });
    fireEvent.click(within(d).getByRole('button', { name: 'Analyze HTML' }));
    d = screen.getByRole('dialog', { name: /Analysis: Acme Pricing/ });
    expect(within(d).getByText(/3 plan cards/, { exact: false })).toBeTruthy();
    expect(within(d).getByText(/1 box is ticked by default/)).toBeTruthy();
    fireEvent.click(within(d).getByRole('button', { name: 'Create design and score it' }));
    expect(screen.getByRole('button', { name: /Acme Pricing/ })).toBeTruthy();
    expect(screen.getByText(/Measured on the live page/)).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Ethics\s*\d/ })).toBeTruthy();
  });
  it('opens straight into the review when arriving from the bookmarklet', async () => {
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    const enc = await encodeFacts(collectFromHtml(PRICING, 'https://acme.test/pricing'));
    window.history.replaceState(null, '', `/#analyze=${enc}`);
    render(<App />);
    expect(await screen.findByRole('dialog', { name: /Analysis: Acme Pricing/ }, { timeout: 4000 })).toBeTruthy();
    expect(window.location.hash).toBe('');
  });
});

describe('Analyze page button (Reader extension)', () => {
  afterEach(() => { cleanup(); localStorage.clear(); document.documentElement.removeAttribute('data-cs-reader'); });
  /** Stands in for the extension's bridge: answers read requests like the real one. */
  const fakeBridge = (answer: (url: string, device: string) => Record<string, unknown>) => {
    document.documentElement.setAttribute('data-cs-reader', '1.0.0');
    const seen: { url: string; device: string }[] = [];
    const h = (e: MessageEvent) => { const m = e.data; if (m?.type !== 'cs-reader-request') return; seen.push({ url: m.url, device: m.device }); setTimeout(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'cs-reader-response', id: m.id, ...answer(m.url, m.device) }, source: window, origin: location.origin })), 0); };
    window.addEventListener('message', h);
    return { seen, stop: () => window.removeEventListener('message', h) };
  };
  it('without the extension, the button is off and install steps are shown', () => {
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /SaaS pricing/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Analyze a live page or Figma file/ }));
    const d = screen.getByRole('dialog', { name: 'Analyze a live design' });
    fireEvent.change(within(d).getByLabelText('Page address'), { target: { value: 'acme.test/pricing' } });
    expect((within(d).getByRole('button', { name: 'Analyze page' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(d).getByRole('link', { name: 'Download the extension' }).getAttribute('href')).toBe('https://goranlevacic-app.github.io/conversion-studio/conversion-studio-reader.zip');
  });
  it('with the extension: address → Analyze page → review', async () => {
    const facts = { ...collectFromHtml(PRICING, 'https://acme.test/pricing'), viewport: { w: 1280, h: 900 }, source: { kind: 'web', url: 'https://acme.test/pricing', title: 'Acme Pricing' } };
    const br = fakeBridge(() => ({ facts }));
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /SaaS pricing/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Analyze a live page or Figma file/ }));
    const d = screen.getByRole('dialog', { name: 'Analyze a live design' });
    expect(within(d).getByText(/Reader extension 1.0.0 is installed/)).toBeTruthy();
    fireEvent.click(within(d).getByRole('radio', { name: 'Phone' }));
    fireEvent.change(within(d).getByLabelText('Page address'), { target: { value: 'acme.test/pricing' } });
    fireEvent.click(within(d).getByRole('button', { name: 'Analyze page' }));
    expect(await screen.findByRole('dialog', { name: /Analysis: Acme Pricing/ })).toBeTruthy();
    expect(br.seen).toEqual([{ url: 'https://acme.test/pricing', device: 'phone' }]);
    br.stop();
  });
  it('shows the extension’s error', async () => {
    const br = fakeBridge(() => ({ error: 'This page can’t be read by extensions.' }));
    const { readWithExtension } = await import('../src/live/extension');
    await expect(readWithExtension('https://a.co/pricing')).rejects.toThrow(/can’t be read by extensions/);
    br.stop();
  });
});
