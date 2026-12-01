import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import App from '../src/App';
import { decodeFigmaClipboard, isFigmaClipboard, readFigmeta } from '../src/live/kiwi';
import { sceneToScreens } from '../src/live/figmaScene';
import { buildFlow, analyzeFlow, guessRole } from '../src/live/flow';
import { parseFigmaUrl, linksOf, readFigmaScreens } from '../src/live/figma';
import { Scene, fixture, solid, g } from './helpers/figmaClip';
globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;

describe('reading real Figma clipboards', () => {
  it('decodes real pastes: schema, scene, file key', () => {
    const html = fixture('frame-with-r-g-b-rect');
    expect(isFigmaClipboard(html)).toBe(true);
    const { meta, nodes } = decodeFigmaClipboard(html);
    expect(meta.fileKey).toMatch(/^[A-Za-z0-9]{10,}$/);
    expect(nodes.some((n) => n.type === 'FRAME')).toBe(true);
    expect(nodes.filter((n) => n.type === 'ROUNDED_RECTANGLE').length).toBe(3);
  });
  it('resolves an instance from the component copy Figma includes, with its overrides', () => {
    const { meta, nodes } = decodeFigmaClipboard(fixture('component-component-instance-blue-with-overrides'));
    const scr = sceneToScreens(nodes, meta);
    const inst = scr.screens[0].root.type === 'INSTANCE' ? scr.screens[0].root : scr.screens[0].root.children!.find((c) => c.type === 'INSTANCE')!;
    expect(inst.componentId).toBeTruthy();
    expect(scr.components![inst.componentId!].name).toBe('blue');
  });
  it('variants know their component set', () => {
    const { meta, nodes } = decodeFigmaClipboard(fixture('component-component-set-component-instance-red-with-overrides'));
    const scr = sceneToScreens(nodes, meta);
    const c = Object.values(scr.components!).find((x) => x.componentSetId);
    expect(c && scr.componentSets![c.componentSetId!].name).toBeTruthy();
  });
  it('reads selected node ids from current clipboards, and refuses non-Figma pastes', () => {
    const meta = btoa(JSON.stringify({ fileKey: 'AbCdEfGhIjKlMnOp', pasteID: 1, dataType: 'scene', selectedNodeData: '40:45|4|0,12:7|1|0,bad' }));
    expect(readFigmeta(`<span data-metadata="<!--(figmeta)${meta}(/figmeta)-->"></span>`)).toEqual({ fileKey: 'AbCdEfGhIjKlMnOp', nodeIds: ['40:45', '12:7'], dataType: 'scene' });
    expect(isFigmaClipboard('<p>hello</p>')).toBe(false);
    expect(() => decodeFigmaClipboard(`<span data-metadata="<!--(figmeta)${meta}(/figmeta)-->"></span>`)).toThrow(/Ctrl\/Cmd\+C/);
    expect(() => decodeFigmaClipboard('<!--(figma)AAAA(/figma)-->')).toThrow();
  });
});

/** A 4-screen subscription prototype, as Figma would put it on the clipboard. */
function subscriptionFlow({ closeButton = false, fee = true, link = true } = {}) {
  const s = new Scene();
  // Components on Figma's internal canvas: a button with a text property, and a checkbox component set.
  const btn = s.node(s.internal, 'SYMBOL', 'Button', 0, 0, 342, 52, { fillPaints: solid(0.36, 0.2, 0.9) });
  const defText = g(900);
  s.text(btn, 'Button', 16, 14, 300, 24, 17, 'Semi Bold', solid(1, 1, 1), { componentPropRefs: [{ defID: defText, componentPropNodeField: 'TEXT_DATA' }] });
  const set = s.frame(s.internal, 'Checkbox', 0, 100, 400, 100);
  const checked = s.node(set, 'SYMBOL', 'State=Checked', 0, 0, 300, 24);
  s.text(checked, 'Label', 32, 0, 260, 24);
  const button = (parent: ReturnType<Scene['frame']>, label: string, y: number) => s.node(parent, 'INSTANCE', 'Button', 24, y, 342, 52, { symbolData: { symbolID: btn.guid, symbolOverrides: [] }, componentPropAssignments: [{ defID: defText, value: { textValue: { characters: label } } }] });

  const pay = s.frame(s.page, 'Paywall', 0, 0, 390, 844, { prototypeStartingPoint: { name: 'Subscribe', description: '', position: '!' } });
  s.text(pay, 'Unlock everything', 24, 80, 342, 40, 32, 'Bold');
  const m = s.frame(pay, 'Plan card Monthly', 24, 180, 342, 160);
  s.text(m, 'Monthly', 16, 16, 200, 24, 18, 'Semi Bold'); s.text(m, '€9.99/mo', 16, 48, 200, 32, 24, 'Bold'); s.text(m, 'Cancel anytime', 16, 90, 200, 20, 13);
  const y = s.frame(pay, 'Plan card Yearly', 24, 360, 342, 160, { strokePaints: solid(0.36, 0.2, 0.9), strokeWeight: 2 });
  s.text(y, 'Yearly', 16, 16, 200, 24, 18, 'Semi Bold'); s.text(y, '€59.99/yr', 16, 48, 200, 32, 24, 'Bold'); s.text(y, 'Most popular', 200, 16, 120, 20, 12);
  s.text(pay, 'Renews automatically. Cancel anytime in settings.', 24, 700, 342, 16, 10, 'Regular', solid(0.6, 0.6, 0.6));
  const start = button(pay, 'Start free trial', 760);
  const close = closeButton ? s.node(pay, 'FRAME', 'Close button', 340, 40, 32, 32) : null;
  if (close) s.text(close, '×', 8, 4, 16, 24, 20);

  const co = s.frame(s.page, 'Checkout', 450, 0, 390, 844);
  s.text(co, 'Your details', 24, 80, 342, 32, 24, 'Bold');
  const email = s.frame(co, 'Input / Email', 24, 140, 342, 48); s.text(email, 'Email', 12, 14, 300, 20);
  const pw = s.frame(co, 'Input / Password', 24, 200, 342, 48); s.text(pw, 'Create a password', 12, 14, 300, 20);
  const cb = s.node(co, 'INSTANCE', 'Checkbox', 24, 270, 300, 24, { symbolData: { symbolID: checked.guid, symbolOverrides: [] } });
  void cb;
  if (fee) s.text(co, 'Service fee €2.50', 24, 320, 342, 20);
  const cont = button(co, 'Continue', 760);

  const pm = s.frame(s.page, 'Payment', 900, 0, 390, 844);
  s.text(pm, 'Payment', 24, 80, 342, 32, 24, 'Bold');
  const card = s.frame(pm, 'Input / Card number', 24, 140, 342, 48); s.text(card, 'Card number', 12, 14, 300, 20);
  s.text(pm, fee ? 'Total €12.49' : 'Total €9.99', 24, 220, 342, 24, 18, 'Semi Bold');
  const payBtn = button(pm, fee ? 'Pay €12.49' : 'Pay €9.99', 760);

  const done = s.frame(s.page, 'Done', 1350, 0, 390, 844);
  s.text(done, 'Thank you! You’re all set.', 24, 300, 342, 40, 28, 'Bold');

  if (link) { Object.assign(start, s.link(co)); Object.assign(cont, s.link(pm)); Object.assign(payBtn, s.link(done)); if (close) Object.assign(close, s.link(pay, 'CLOSE')); }
  return s;
}

describe('pasting a flow from Figma', () => {
  const read = (sc: Scene) => { const { meta, nodes } = decodeFigmaClipboard(sc.html()); return buildFlow(sceneToScreens(nodes, meta)); };

  it('finds the screens, their roles, the prototype route and component texts', () => {
    const flow = read(subscriptionFlow());
    expect(flow.prototype).toBe(true);
    expect(flow.screens.map((s) => [s.name, s.role])).toEqual([['Paywall', 'plans'], ['Checkout', 'details'], ['Payment', 'payment'], ['Done', 'confirmation']]);
    const p = flow.screens[0].facts;
    expect(p.cards.map((c) => [c.name, c.price])).toEqual([['Monthly', 9.99], ['Yearly', 59.99]]);
    expect(p.cards[1].highlighted).toBe(true);
    expect(p.buttons.map((b) => b.label)).toContain('Start free trial'); // text from a component property
    expect(p.texts.find((t) => t.t === 'Unlock everything')).toMatchObject({ size: 32, weight: 700 });
    expect(flow.screens[0].links).toEqual([expect.objectContaining({ to: flow.screens[1].id, kind: 'navigate', label: 'Start free trial' })]);
    expect(flow.screens[1].facts.inputs.map((i) => i.type)).toEqual(['email', 'password']);
    expect(flow.screens[1].facts.checkboxes).toEqual([expect.objectContaining({ label: 'Label', checked: true })]); // variant “State=Checked” of set “Checkbox”
  });

  it('checks the flow: route, no way out, a fee that appears later, account before paying', () => {
    const { report, answers } = analyzeFlow(read(subscriptionFlow()));
    const ids = report.checks.map((c) => c.id);
    expect(report.checks.find((c) => c.id === 'flow-route')).toMatchObject({ tone: 'good', title: '2 steps from the plans to payment' });
    expect(ids.some((i) => i.startsWith('flow-exit-'))).toBe(true);
    expect(report.checks.find((c) => c.id.startsWith('flow-exit-'))!.tone).toBe('bad'); // phone-sized paywall
    expect(report.checks.find((c) => c.id.startsWith('flow-drip-'))!.examples!.join(' ')).toMatch(/service fee/);
    const drips = report.checks.filter((c) => c.id.startsWith('flow-drip-'));
    expect(drips.map((c) => c.title)).toEqual(['“Checkout”: a fee appears that the plans didn’t show', '“Payment”: the total isn’t a price shown on the plans']);
    expect(drips[1].examples![0]).toMatch(/^Total 12.49; plans show 9.99, 59.99/);
    expect(ids).toContain('flow-account');
    expect(ids).toContain('fineprint'); // the 10px renewal line on the paywall
    expect(report.checks.find((c) => c.id === 'prechecked')!.title).toMatch(/Checkout/);
    expect(answers).toMatchObject({ checkoutSteps: 2, fees: 'late', accountRequired: true, decline: 'none', trialDays: 0 });
    expect(answers.plans).toBe('Monthly: 9.99, Yearly: 5');
    expect(answers.name).toBe('Paywall');
    expect(report.flow).toMatchObject({ prototype: true, route: ['Paywall', 'Checkout', 'Payment', 'Done'] });
  });

  it('a close button, no fee: those checks pass', () => {
    const { report, answers } = analyzeFlow(read(subscriptionFlow({ closeButton: true, fee: false })));
    expect(report.checks.some((c) => c.id.startsWith('flow-exit-') || c.id.startsWith('flow-drip-'))).toBe(false);
    expect(answers.fees).toBe('none');
  });

  it('without prototype connections, screens are ordered by position and the prototype checks are skipped', () => {
    const flow = read(subscriptionFlow({ link: false }));
    expect(flow.prototype).toBe(false);
    expect(flow.screens.map((s) => s.name)).toEqual(['Paywall', 'Checkout', 'Payment', 'Done']);
    const { report } = analyzeFlow(flow);
    expect(report.checks.find((c) => c.id === 'flow-route')!.title).toMatch(/2 checkout screens after the plans \(by position\)/);
    expect(report.checks.some((c) => c.id === 'flow-dead' || c.id === 'flow-unlinked')).toBe(false);
  });

  it('dead ends and unconnected main buttons in a prototype', () => {
    const sc = subscriptionFlow();
    const cont = sc.nodes.find((n) => n.type === 'INSTANCE' && JSON.stringify(n.componentPropAssignments ?? '').includes('Continue'))!;
    delete cont.prototypeInteractions;
    const { report } = analyzeFlow(read(sc));
    expect(report.checks.find((c) => c.id === 'flow-route')!.tone).toBe('bad');
    expect(report.checks.find((c) => c.id === 'flow-unlinked')!.examples).toEqual(['Checkout: “Continue”']);
    expect(report.checks.find((c) => c.id === 'flow-dead')!.examples).toEqual(['Checkout']);
  });

  it('guesses roles from content', () => {
    const base = { v: 1 as const, source: { kind: 'figma' as const, title: 'x' }, capturedAt: '', viewport: null, buttons: [], inputs: [], checkboxes: [], cards: [], tables: 0, images: 0, iframes: 0 };
    expect(guessRole({ ...base, texts: [{ t: 'Payment successful' }] })).toBe('confirmation');
    expect(guessRole({ ...base, texts: [{ t: 'Card number' }] })).toBe('payment');
    expect(guessRole({ ...base, texts: [{ t: 'Go premium' }, { t: '€4.99 per month' }] })).toBe('plans');
    expect(guessRole({ ...base, texts: [{ t: 'Shipping address' }] })).toBe('details');
  });
});

describe('Figma prototypes over the REST API', () => {
  it('recognises prototype links and their starting point', () => {
    expect(parseFigmaUrl('https://www.figma.com/proto/AbCdEfGhIjKlMnOp/App?node-id=1-2&starting-point-node-id=3%3A4')).toEqual({ key: 'AbCdEfGhIjKlMnOp', nodeId: '3:4', prototype: true });
  });
  it('normalises REST interactions', () => {
    expect(linksOf({ id: '1', name: 'b', type: 'INSTANCE', interactions: [{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: '5:6', navigation: 'NAVIGATE' }, { type: 'BACK' }, { type: 'NODE', destinationId: '7:8', navigation: 'SCROLL_TO' }] }] })).toEqual([{ to: '5:6', kind: 'navigate', trigger: 'ON_CLICK' }, { to: null, kind: 'back', trigger: 'ON_CLICK' }]);
    expect(linksOf({ id: '1', name: 'b', type: 'FRAME', transitionNodeID: '9:9' })).toEqual([{ to: '9:9', kind: 'navigate', trigger: 'ON_CLICK' }]);
  });
  it('follows the connections from the starting point', async () => {
    const frame = (id: string, name: string, x: number, kids: unknown[]) => ({ id, name, type: 'FRAME', absoluteBoundingBox: { x, y: 0, width: 390, height: 844 }, fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }], children: kids });
    const text = (id: string, t: string, x: number, y: number) => ({ id, name: t, type: 'TEXT', characters: t, style: { fontSize: 16 }, absoluteBoundingBox: { x, y, width: 200, height: 20 } });
    const docs: Record<string, unknown> = {
      '1:1': frame('1:1', 'Paywall', 0, [text('1:2', 'Go premium', 0, 50), text('1:3', '€4.99 per month', 0, 100), { id: '1:4', name: 'Button', type: 'FRAME', absoluteBoundingBox: { x: 0, y: 700, width: 300, height: 50 }, interactions: [{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: '2:1', navigation: 'NAVIGATE' }] }], children: [text('1:5', 'Continue', 10, 710)] }]),
      '2:1': frame('2:1', 'Pay', 400, [text('2:2', 'Card number', 400, 100)]),
    };
    const calls: string[] = [];
    const fetchMock = async (u: string) => {
      calls.push(u);
      if (u.includes('?depth=2')) return new Response(JSON.stringify({ name: 'App', document: { children: [{ id: '0:1', name: 'Page', type: 'CANVAS', flowStartingPoints: [{ nodeId: '1:1', name: 'Flow' }], children: [{ id: '1:1', type: 'FRAME' }, { id: '2:1', type: 'FRAME' }] }] } }));
      const ids = decodeURIComponent(/ids=([^&]+)/.exec(u)![1]).split(',');
      return new Response(JSON.stringify({ name: 'App', nodes: Object.fromEntries(ids.map((id) => [id, { document: docs[id], components: {} }])) }));
    };
    const orig = globalThis.fetch; globalThis.fetch = fetchMock as typeof fetch;
    try {
      const scr = await readFigmaScreens('t', 'AbCdEfGhIjKlMnOp', null, 'https://www.figma.com/proto/AbCdEfGhIjKlMnOp/App', { prototype: true });
      expect(scr.screens.map((s) => s.name)).toEqual(['Paywall', 'Pay']);
      const flow = buildFlow(scr);
      expect(flow.screens.map((s) => s.role)).toEqual(['plans', 'payment']);
      expect(analyzeFlow(flow).report.checks.find((c) => c.id === 'flow-route')!.title).toBe('1 step from the plans to payment');
      expect(calls.every((c) => c.startsWith('https://api.figma.com/v1/files/AbCdEfGhIjKlMnOp'))).toBe(true);
    } finally { globalThis.fetch = orig; }
  });
});

describe('in the app', () => {
  afterEach(() => { cleanup(); localStorage.clear(); });
  const paste = (el: Element, html: string, text = '') => fireEvent.paste(el, { clipboardData: { getData: (t: string) => (t === 'text/html' ? html : t === 'text/plain' ? text : ''), items: [] } });
  it('Design menu → Analyze → Figma → paste a prototype → review the flow → a scored design', () => {
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /SaaS pricing/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Analyze a live page or Figma file/ }));
    let d = screen.getByRole('dialog', { name: 'Analyze a live design' });
    fireEvent.click(within(d).getByRole('radio', { name: 'Figma' }));
    paste(within(d).getByLabelText('Paste Figma layers here'), '<p>hello</p>', 'hello');
    expect(within(d).getByRole('alert').textContent).toMatch(/No Figma layers/);
    paste(within(d).getByLabelText('Paste Figma layers here'), subscriptionFlow().html());
    d = screen.getByRole('dialog', { name: 'Prototype analysis: 4 screens' });
    expect(within(d).getByText(/no visible way to close or skip/)).toBeTruthy();
    expect(within(d).getByText(/a fee appears that the plans didn’t show/)).toBeTruthy();
    // Correcting a role updates the checks: with "Checkout" marked as other, it's no longer a checkout step.
    fireEvent.change(within(d).getByLabelText('Role of “Checkout”'), { target: { value: 'other' } });
    expect(within(d).getByText(/1 step from the plans to payment|2 steps from the plans to payment/)).toBeTruthy();
    expect(within(d).queryByText(/“Checkout”: a fee appears/)).toBeNull();
    fireEvent.click(within(d).getByRole('button', { name: 'Create design and score it' }));
    expect(screen.getByText(/Measured on the Figma prototype \(4 screens\)/)).toBeTruthy();
  });
  it('a pasted Figma link goes to the link field', () => {
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /SaaS pricing/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Analyze a live page or Figma file/ }));
    const d = screen.getByRole('dialog', { name: 'Analyze a live design' });
    fireEvent.click(within(d).getByRole('radio', { name: 'Figma' }));
    paste(within(d).getByLabelText('Paste Figma layers here'), '', 'https://www.figma.com/proto/AbCdEfGhIjKlMnOp/App?starting-point-node-id=1%3A2');
    expect((within(d).getByLabelText(/Figma link/) as HTMLInputElement).value).toMatch(/figma.com\/proto/);
    expect(within(d).getByRole('button', { name: 'Read the prototype' })).toBeTruthy();
  });
});
