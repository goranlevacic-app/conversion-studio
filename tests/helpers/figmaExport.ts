// Builds a "Send to audit" export in exactly the shape the plugin produced from a real Figma file
// (checked on 2026-12-01 by running figma-plugin/src/send.ts in Figma on this same design):
// a pricing page at 390 and 1440 wide, three plan cards, two Button component instances and one
// hand-drawn button, low-contrast fine print, an email field, and a prototype link Pro → Checkout.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const rgb = (h: string) => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255, a: 1 });
const solid = (h: string) => [{ type: 'SOLID', visible: true, opacity: 1, color: rgb(h) }];
const C = { horizontal: 'MIN', vertical: 'MIN' };
let id = 100;
const nid = () => `1:${id++}`;
type N = Record<string, unknown>;
const box = (x: number, y: number, width: number, height: number) => ({ absoluteBoundingBox: { x, y, width, height } });
const text = (s: string, x: number, y: number, w: number, h: number, size: number, weight: number, color = '#111827'): N => ({ id: nid(), name: s, type: 'TEXT', visible: true, ...box(x, y, w, h), fills: solid(color), strokes: [], constraints: C, characters: s, style: { fontSize: size, fontWeight: weight, fontFamily: 'Inter', textAlignHorizontal: 'LEFT' } });
const auto = (mode: string, gap: number, pad: number[], sizing = ['AUTO', 'FIXED']) => ({ mode, gap, padding: pad, primary: 'MIN', counter: 'MIN', wrap: false, sizing });
const instance = (label: string, x: number, y: number, w: number, link?: string): N => ({ id: nid(), name: 'Button', type: 'INSTANCE', visible: true, ...box(x, y, w, 47), fills: solid('#4f46e5'), strokes: [], cornerRadius: 8, constraints: C, layout: { ...auto('HORIZONTAL', 0, [14, 20, 14, 20], ['AUTO', 'AUTO']), primary: 'CENTER', counter: 'CENTER' }, componentId: '1:2', component: { name: 'Button', props: {} }, ...(link ? { interactions: [{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: link, navigation: 'NAVIGATE' }] }] } : {}), children: [text(label, x + 20, y + 14, w - 40, 19, 16, 600, '#ffffff')] });
const handButton = (x: number, y: number): N => ({ id: nid(), name: 'Button', type: 'FRAME', visible: true, ...box(x, y, 136, 44), fills: solid('#4f46e5'), strokes: [], cornerRadius: 6, constraints: C, layout: auto('HORIZONTAL', 0, [13, 18, 13, 18], ['AUTO', 'AUTO']), children: [text('Contact sales', x + 18, y + 13, 100, 18, 15, 600, '#ffffff')] });

function card(plan: string, price: string, x: number, y: number, w: number, hi: boolean, link?: string): N {
  const kids: N[] = []; let cy = y + 25;
  if (hi) { kids.push(text('Most popular', x + 26, cy + 1, 84, 16, 13, 600, '#4f46e5')); cy += 28; }
  kids.push(text(plan, x + 25, cy, 53, 24, 20, 600)); cy += 36;
  kids.push(text(price, x + 25, cy, 110, 39, 32, 700)); cy += 51;
  for (const f of ['✓ Unlimited invoices', '✓ 3 users', '✓ Email support']) { kids.push(text(f, x + 25, cy, 140, 18, 15, 400, '#374151')); cy += 30; }
  kids.push(plan === 'Team' ? handButton(x + 25, cy) : instance(`Choose ${plan}`, x + 25, cy, 140, link));
  return { id: nid(), name: `Plan card ${plan}`, type: 'FRAME', visible: true, ...box(x, y, w, cy + 72 - y), fills: solid(hi ? '#eef2ff' : '#f9fafb'), strokes: solid(hi ? '#4f46e5' : '#e5e7eb'), strokeWeight: hi ? 2 : 1, cornerRadius: 12, constraints: C, layout: auto('VERTICAL', 12, [24, 24, 24, 24]), children: kids };
}

function pricing(width: number, checkoutId: string): N {
  const row = width > 600, pad = row ? 120 : 20, inner = width - pad * 2;
  const kids: N[] = [text('Choose your plan', pad, row ? 64 : 32, inner, row ? 58 : 36, row ? 48 : 30, 700), text('Everything you need to send invoices and get paid faster. Cancel anytime from your account settings.', pad, row ? 146 : 92, inner, row ? 22 : 57, row ? 18 : 16, 400, '#4b5563')];
  const top = row ? 192 : 173, cw = row ? 384 : inner;
  const cards = ['Basic', 'Pro', 'Team'].map((p, i) => card(p, p === 'Basic' ? '$9/mo' : p === 'Pro' ? '$19/mo' : '$49/mo', row ? pad + i * (cw + 24) : pad, row ? top : top + i * 300, cw, p === 'Pro', p === 'Pro' ? checkoutId : undefined));
  const ph = row ? 304 : 885;
  kids.push({ id: nid(), name: 'Plans', type: 'FRAME', visible: true, ...box(pad, top, inner, ph), fills: solid('#ffffff'), strokes: [], constraints: C, layout: auto(row ? 'HORIZONTAL' : 'VERTICAL', row ? 24 : 18, [0, 0, 0, 0]), children: cards });
  const fy = top + ph + 24;
  kids.push(text('Prices exclude VAT. Renews automatically until cancelled.', pad, fy, inner, 13, 11, 400, '#c0c4cc'));
  kids.push({ id: nid(), name: 'Email field', type: 'FRAME', visible: true, ...box(pad, fy + 37, row ? 400 : inner, 66), fills: solid('#ffffff'), strokes: [], constraints: C, layout: auto('VERTICAL', 6, [0, 0, 0, 0], ['AUTO', 'AUTO']), children: [text('Work email', pad, fy + 37, 70, 16, 13, 600, '#374151'), { id: nid(), name: 'Input', type: 'FRAME', visible: true, ...box(pad, fy + 59, row ? 400 : inner, 44), fills: solid('#ffffff'), strokes: solid('#d1d5db'), strokeWeight: 1, cornerRadius: 7, constraints: C, children: [text('you@company.com', pad + 12, fy + 71, 139, 18, 15, 400, '#9ca3af')] }] });
  return { id: nid(), name: row ? 'Pricing / Desktop' : 'Pricing / Mobile', type: 'FRAME', visible: true, ...box(0, 0, width, fy + 135), fills: solid('#ffffff'), strokes: [], constraints: C, layout: auto('VERTICAL', 24, [row ? 64 : 32, pad, row ? 64 : 32, pad]), children: kids };
}

export function figmaExport(opts: { missingFonts?: string[] } = {}) {
  id = 100;
  const checkout: N = { id: '1:72', name: 'Checkout / Mobile', type: 'FRAME', visible: true, ...box(0, 0, 390, 600), fills: solid('#ffffff'), strokes: [], constraints: C, layout: auto('VERTICAL', 16, [32, 20, 32, 20], ['FIXED', 'FIXED']), children: [text('Checkout', 20, 32, 350, 34, 28, 700), instance('Pay $19', 20, 82, 101)] };
  const frame = (tree: N, scale: number, startingPoint?: string) => { const b = (tree.absoluteBoundingBox as { width: number; height: number }); return { id: tree.id, name: tree.name, width: b.width, height: b.height, scale, image: PNG, tree, ...(startingPoint ? { startingPoint } : {}) }; };
  return {
    kind: 'conversion-studio/figma-export', v: 1, file: { name: 'Billing app', key: 'ZNRbUD4MsL4svh5rZMDkP7' }, page: 'Page 1', exportedAt: '2026-12-01T08:40:34.218Z',
    frames: [frame(pricing(390, '1:72'), 2, 'Flow 1'), frame(pricing(1440, '1:72'), 1), frame(checkout, 2)],
    missingFonts: opts.missingFonts ?? [], skipped: [], nodeLimitHit: false,
  };
}
