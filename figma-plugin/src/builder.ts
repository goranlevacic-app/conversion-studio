// Builds a Conversion Studio export as editable Figma layers: variables (Light/Dark),
// text styles, reusable components, desktop + mobile paywall, every checkout step, the
// confirmation screen, a clickable prototype flow, and decisions as Dev Mode annotations.
import type { FigmaExport, FigmaPalette } from '../../src/paywall/figmaExport';

type Fonts = { regular: FontName; medium: FontName; semibold: FontName; bold: FontName; family: string; fallback: boolean };
export interface BuildResult { pageId: string; frames: { id: string; name: string }[]; components: number; variables: number; annotations: number; links: number; fontFallback: boolean; family: string }

const hex = (h: string): RGB => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255 });

async function loadFonts(family: string): Promise<Fonts> {
  const all = await figma.listAvailableFontsAsync();
  const styles = all.filter((f) => f.fontName.family === family).map((f) => f.fontName.style);
  const pick = (wanted: string[], fb: string) => wanted.find((w) => styles.includes(w)) ?? fb;
  const useFam = styles.length ? family : 'Inter';
  const st = useFam === family ? styles : ['Regular', 'Medium', 'Semi Bold', 'Bold'];
  const f: Fonts = {
    family: useFam, fallback: useFam !== family,
    regular: { family: useFam, style: pick(['Regular', 'Book', 'Normal'], st[0]) },
    medium: { family: useFam, style: pick(['Medium', 'Regular'], st[0]) },
    semibold: { family: useFam, style: pick(['Semi Bold', 'SemiBold', 'Semibold', 'Bold', 'Medium'], st[0]) },
    bold: { family: useFam, style: pick(['Bold', 'Semi Bold', 'SemiBold', 'Medium'], st[0]) },
  };
  await Promise.all([f.regular, f.medium, f.semibold, f.bold].map((x) => figma.loadFontAsync(x)));
  return f;
}

export async function buildFromExport(d: FigmaExport): Promise<BuildResult> {
  if (!d || d.format !== 'conversion-studio/figma') throw new Error('This file is not a Conversion Studio Figma export.');
  const fonts = await loadFonts(d.font);
  const page = figma.createPage();
  page.name = `Conversion Studio · ${d.name}`;
  await figma.setCurrentPageAsync(page);

  // ---------------------------------------------------------------- variables
  const col = figma.variables.createVariableCollection(`Conversion Studio · ${d.name}`);
  col.renameMode(col.modes[0].modeId, 'Light');
  const light = col.modes[0].modeId;
  const dark = col.addMode('Dark');
  const V: Record<string, Variable> = {};
  const colorKeys: [keyof FigmaPalette, string, VariableScope[]][] = [
    ['background', 'color/background', ['FRAME_FILL', 'SHAPE_FILL']], ['surface', 'color/surface', ['FRAME_FILL', 'SHAPE_FILL']],
    ['text', 'color/text', ['TEXT_FILL', 'SHAPE_FILL', 'STROKE_COLOR']], ['muted', 'color/muted', ['TEXT_FILL', 'SHAPE_FILL', 'STROKE_COLOR']],
    ['border', 'color/border', ['STROKE_COLOR', 'SHAPE_FILL']], ['accent', 'color/accent', ['FRAME_FILL', 'SHAPE_FILL', 'STROKE_COLOR', 'TEXT_FILL']],
    ['onAccent', 'color/on-accent', ['TEXT_FILL', 'SHAPE_FILL']], ['accentSoft', 'color/accent-soft', ['FRAME_FILL', 'SHAPE_FILL']],
  ];
  for (const [k, name, scopes] of colorKeys) {
    const v = figma.variables.createVariable(name, col, 'COLOR');
    v.setValueForMode(light, hex(d.palette.light[k])); v.setValueForMode(dark, hex(d.palette.dark[k])); v.scopes = scopes; V[name] = v;
  }
  for (const [name, val, scopes] of [['radius/card', d.radius.card, ['CORNER_RADIUS']], ['radius/button', d.radius.button, ['CORNER_RADIUS']], ['radius/field', d.radius.field, ['CORNER_RADIUS']], ['space/card-padding', d.space.card, ['GAP']], ['space/gap', d.space.gap, ['GAP']], ['size/button-height', d.buttonHeight, ['WIDTH_HEIGHT']]] as [string, number, VariableScope[]][]) {
    const v = figma.variables.createVariable(name, col, 'FLOAT'); v.setValueForMode(light, val); v.setValueForMode(dark, val); v.scopes = scopes; V[name] = v;
  }
  const paint = (n: string): SolidPaint => figma.variables.setBoundVariableForPaint({ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }, 'color', V[n]);
  const radius = (node: FrameNode | ComponentNode, n: string) => (['topLeftRadius', 'topRightRadius', 'bottomLeftRadius', 'bottomRightRadius'] as const).forEach((k) => node.setBoundVariable(k, V[n]));

  // ---------------------------------------------------------------- text styles
  const TS: Record<string, TextStyle> = {};
  const prefix = `CS/${d.name}`;
  for (const [name, size, font, lh, ls] of [['Headline', d.headlineSize, fonts.bold, 115, -1.8], ['Price', 34, fonts.bold, 110, -1.5], ['Title', 18, fonts.bold, 130, 0], ['Body', 15, fonts.regular, 150, 0], ['Small', 13, fonts.regular, 145, 0], ['Label', 13, fonts.semibold, 140, 0], ['Button', 16, fonts.semibold, 120, 0], ['Eyebrow', 13, fonts.semibold, 130, 8]] as [string, number, FontName, number, number][]) {
    const t = figma.createTextStyle(); t.name = `${prefix}/${name}`; t.fontName = font; t.fontSize = size;
    t.lineHeight = { unit: 'PERCENT', value: lh }; t.letterSpacing = { unit: 'PERCENT', value: ls }; TS[name] = t;
  }
  const text = (chars: string, style: string, color: string, extra: Partial<TextNode> = {}) => {
    const t = figma.createText(); t.textStyleId = TS[style].id; t.characters = chars || ' '; t.fills = [paint(color)]; Object.assign(t, extra); return t;
  };
  const al = (dir: 'HORIZONTAL' | 'VERTICAL', name: string, gap = 0) => { const f = figma.createFrame(); f.name = name; f.layoutMode = dir; f.itemSpacing = gap; f.primaryAxisSizingMode = 'AUTO'; f.counterAxisSizingMode = 'AUTO'; f.fills = []; f.clipsContent = false; return f; };
  const fillW = (n: SceneNode) => { if ('layoutSizingHorizontal' in n) n.layoutSizingHorizontal = 'FILL'; };
  const wrapText = (t: TextNode) => { t.layoutSizingHorizontal = 'FILL'; t.textAutoResize = 'HEIGHT'; };

  // ---------------------------------------------------------------- components
  const section = figma.createSection(); section.name = 'Components';
  const comps: SceneNode[] = [];
  const keyOf = (owner: ComponentNode | ComponentSetNode, name: string) => Object.keys(owner.componentPropertyDefinitions).find((k) => k.split('#')[0] === name)!;

  const check = figma.createComponent(); check.name = 'Icon/Check'; check.resize(16, 16); check.fills = [];
  const svg = figma.createNodeFromSvg('<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M5 12l5 5L20 7" stroke="#000000" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  for (const v of svg.findAll((n) => n.type === 'VECTOR') as VectorNode[]) v.strokes = [paint('color/accent')];
  check.appendChild(svg); svg.x = 0; svg.y = 0; comps.push(check);

  const mkButton = (primary: boolean) => {
    const b = figma.createComponent(); b.name = `Style=${primary ? 'Primary' : 'Secondary'}`;
    b.layoutMode = 'HORIZONTAL'; b.primaryAxisAlignItems = 'CENTER'; b.counterAxisAlignItems = 'CENTER'; b.paddingLeft = b.paddingRight = 20;
    b.resize(240, d.buttonHeight); b.primaryAxisSizingMode = 'FIXED'; b.counterAxisSizingMode = 'FIXED'; b.setBoundVariable('height', V['size/button-height']); radius(b, 'radius/button');
    if (primary) b.fills = [paint('color/accent')]; else { b.fills = []; b.strokes = [paint('color/text')]; b.strokeWeight = 1.5; }
    const l = text('Continue', 'Button', primary ? 'color/on-accent' : 'color/text'); l.name = 'Label'; b.appendChild(l);
    l.componentPropertyReferences = { characters: b.addComponentProperty('Label', 'TEXT', 'Continue') };
    return b;
  };
  const bp = mkButton(true), bs = mkButton(false); section.appendChild(bp); section.appendChild(bs);
  const button = figma.combineAsVariants([bp, bs], section); button.name = 'Button';
  button.layoutMode = 'HORIZONTAL'; button.itemSpacing = 16; button.paddingLeft = button.paddingRight = button.paddingTop = button.paddingBottom = 16; button.primaryAxisSizingMode = 'AUTO'; button.counterAxisSizingMode = 'AUTO';
  button.description = 'Primary action. Height bound to size/button-height (≥44px). Primary = filled accent; Secondary = outlined.';
  comps.push(button);
  const btnPrimary = button.children.find((c) => c.name === 'Style=Primary') as ComponentNode;
  const btnSecondary = button.children.find((c) => c.name === 'Style=Secondary') as ComponentNode;
  const btnKey = keyOf(button, 'Label');

  const feat = figma.createComponent(); feat.name = 'Feature row'; feat.layoutMode = 'HORIZONTAL'; feat.itemSpacing = 8; feat.counterAxisAlignItems = 'CENTER'; feat.primaryAxisSizingMode = 'AUTO'; feat.counterAxisSizingMode = 'AUTO'; feat.fills = [];
  feat.appendChild(check.createInstance());
  const ft = text('Feature', 'Small', 'color/text', { fontSize: 14 }); ft.name = 'Text'; feat.appendChild(ft);
  ft.componentPropertyReferences = { characters: feat.addComponentProperty('Text', 'TEXT', 'Feature') };
  feat.description = 'One included feature or benefit.'; comps.push(feat);
  const featKey = keyOf(feat, 'Text');

  const badge = figma.createComponent(); badge.name = 'Badge'; badge.layoutMode = 'HORIZONTAL'; badge.paddingLeft = badge.paddingRight = 10; badge.paddingTop = badge.paddingBottom = 3; badge.primaryAxisSizingMode = 'AUTO'; badge.counterAxisSizingMode = 'AUTO'; badge.cornerRadius = 999; badge.fills = [paint('color/accent')];
  const bt = text('Most popular', 'Label', 'color/on-accent', { fontSize: 12, fontName: fonts.bold }); badge.appendChild(bt);
  bt.componentPropertyReferences = { characters: badge.addComponentProperty('Text', 'TEXT', 'Most popular') };
  badge.description = 'Recommendation label. One plan only.'; comps.push(badge);
  const badgeKey = keyOf(badge, 'Text');

  const trust = figma.createComponent(); trust.name = 'Trust item'; trust.layoutMode = 'HORIZONTAL'; trust.itemSpacing = 6; trust.counterAxisAlignItems = 'CENTER'; trust.primaryAxisSizingMode = 'AUTO'; trust.counterAxisSizingMode = 'AUTO'; trust.fills = [];
  const lock = figma.createNodeFromSvg('<svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" stroke="#000000" stroke-width="2" stroke-linejoin="round"/></svg>');
  lock.name = 'Icon'; for (const v of lock.findAll((n) => n.type === 'VECTOR') as VectorNode[]) v.strokes = [paint('color/muted')];
  trust.appendChild(lock);
  const tt = text('Secure payment', 'Small', 'color/muted'); trust.appendChild(tt);
  tt.componentPropertyReferences = { characters: trust.addComponentProperty('Text', 'TEXT', 'Secure payment') };
  trust.description = 'Reassurance signal. 2–4 per screen.'; comps.push(trust);
  const trustKey = keyOf(trust, 'Text');

  const field = figma.createComponent(); field.name = 'Input field'; field.layoutMode = 'VERTICAL'; field.itemSpacing = 6; field.resize(320, 80); field.primaryAxisSizingMode = 'AUTO'; field.counterAxisSizingMode = 'FIXED'; field.fills = [];
  const fl = text('Email', 'Label', 'color/text'); field.appendChild(fl);
  fl.componentPropertyReferences = { characters: field.addComponentProperty('Label', 'TEXT', 'Email') };
  const box = al('HORIZONTAL', 'Box'); box.paddingLeft = box.paddingRight = 12; box.counterAxisAlignItems = 'CENTER'; field.appendChild(box);
  box.layoutSizingHorizontal = 'FILL'; box.resize(box.width, 44); box.layoutSizingVertical = 'FIXED'; box.fills = [paint('color/surface')]; box.strokes = [paint('color/border')]; box.strokeWeight = 1.5; radius(box, 'radius/field');
  const fv = text('name@example.com', 'Body', 'color/muted', { fontSize: 16 }); box.appendChild(fv);
  fv.componentPropertyReferences = { characters: field.addComponentProperty('Value', 'TEXT', 'name@example.com') };
  field.description = 'Text input with a visible label. 44px tall; 16px text avoids zoom on iOS.'; comps.push(field);
  const fieldK = { label: keyOf(field, 'Label'), value: keyOf(field, 'Value') };

  const pm = figma.createComponent(); pm.name = 'Payment method'; pm.layoutMode = 'HORIZONTAL'; pm.primaryAxisAlignItems = 'CENTER'; pm.counterAxisAlignItems = 'CENTER'; pm.resize(160, 48); pm.primaryAxisSizingMode = 'FIXED'; pm.counterAxisSizingMode = 'FIXED';
  radius(pm, 'radius/field'); pm.fills = [paint('color/surface')]; pm.strokes = [paint('color/border')]; pm.strokeWeight = 1.5;
  const pml = text('Card', 'Label', 'color/text', { fontSize: 15 }); pm.appendChild(pml);
  pml.componentPropertyReferences = { characters: pm.addComponentProperty('Label', 'TEXT', 'Card') };
  pm.description = 'Payment method option (radio). Wallets first on mobile.'; comps.push(pm);
  const pmKey = keyOf(pm, 'Label');

  const mkCard = (rec: boolean) => {
    const c = figma.createComponent(); c.name = `Recommended=${rec ? 'Yes' : 'No'}`;
    c.layoutMode = 'VERTICAL'; c.itemSpacing = 4; c.resize(300, 420); c.primaryAxisSizingMode = 'AUTO'; c.counterAxisSizingMode = 'FIXED'; c.clipsContent = false;
    (['paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom'] as const).forEach((k) => c.setBoundVariable(k, V['space/card-padding']));
    radius(c, 'radius/card'); c.fills = [paint('color/surface')]; c.strokes = [paint(rec ? 'color/accent' : 'color/border')]; c.strokeWeight = rec ? 2 : 1;
    const name = text('Plan', 'Title', 'color/text'); name.name = 'Name';
    const tag = text('Who it’s for', 'Small', 'color/muted', { fontSize: 14 }); tag.name = 'Tagline';
    const gap = figma.createFrame(); gap.name = 'Gap'; gap.fills = []; gap.resize(10, 8);
    const row = al('HORIZONTAL', 'Price row', 6); row.counterAxisAlignItems = 'BASELINE';
    const price = text('€12', 'Price', 'color/text'); price.name = 'Price';
    const per = text('/month', 'Small', 'color/muted', { fontSize: 14 }); per.name = 'Per';
    row.appendChild(price); row.appendChild(per);
    const note = text('Billed yearly', 'Small', 'color/muted'); note.name = 'Note';
    const trial = text('14-day free trial', 'Label', 'color/text'); trial.name = 'Trial';
    const list = al('VERTICAL', 'Features', 8); list.paddingTop = 10;
    for (let i = 0; i < 8; i++) { const f = feat.createInstance(); list.appendChild(f); f.visible = i < 4; }
    const spacer = figma.createFrame(); spacer.name = 'Spacer'; spacer.fills = []; spacer.resize(10, 12);
    const cta = (rec ? btnPrimary : btnSecondary).createInstance(); cta.name = 'CTA';
    for (const n of [name, tag, gap, row, note, trial, list, spacer, cta]) c.appendChild(n);
    spacer.layoutSizingHorizontal = 'FILL'; spacer.layoutGrow = 1; cta.layoutSizingHorizontal = 'FILL'; list.layoutSizingHorizontal = 'FILL';
    [name, tag, note, trial].forEach(wrapText);
    const b = badge.createInstance(); b.name = 'Badge'; c.appendChild(b); b.layoutPositioning = 'ABSOLUTE'; b.x = d.space.card; b.y = -11;
    for (const [k, node, def] of [['Name', name, 'Plan'], ['Tagline', tag, 'Who it’s for'], ['Price', price, '€12'], ['Per', per, '/month'], ['Note', note, 'Billed yearly'], ['Trial', trial, '14-day free trial']] as [string, TextNode, string][]) node.componentPropertyReferences = { characters: c.addComponentProperty(k, 'TEXT', def) };
    trial.componentPropertyReferences = { ...trial.componentPropertyReferences, visible: c.addComponentProperty('Show trial', 'BOOLEAN', true) };
    note.componentPropertyReferences = { ...note.componentPropertyReferences, visible: c.addComponentProperty('Show note', 'BOOLEAN', true) };
    tag.componentPropertyReferences = { ...tag.componentPropertyReferences, visible: c.addComponentProperty('Show tagline', 'BOOLEAN', true) };
    b.componentPropertyReferences = { visible: c.addComponentProperty('Show badge', 'BOOLEAN', rec) };
    return c;
  };
  const cn = mkCard(false), cy = mkCard(true); section.appendChild(cn); section.appendChild(cy);
  const card = figma.combineAsVariants([cn, cy], section); card.name = 'Plan card';
  card.layoutMode = 'HORIZONTAL'; card.itemSpacing = 24; card.paddingLeft = card.paddingRight = 24; card.paddingTop = 32; card.paddingBottom = 24; card.primaryAxisSizingMode = 'AUTO'; card.counterAxisSizingMode = 'AUTO'; card.counterAxisAlignItems = 'MIN'; card.clipsContent = false;
  card.description = 'Pricing plan. Recommended=Yes: badge, accent border, primary button. One recommended plan per screen.';
  comps.push(card);
  const CK = (n: string) => keyOf(card, n);

  // lay out components in the section
  let cx = 40, cyy = 40, rowH = 0;
  for (const n of comps) { if (n.parent !== section) section.appendChild(n); if (cx + n.width > 1500) { cx = 40; cyy += rowH + 40; rowH = 0; } n.x = cx; n.y = cyy; cx += n.width + 40; rowH = Math.max(rowH, n.height); }
  section.resizeWithoutConstraints(1560, cyy + rowH + 60);

  // ---------------------------------------------------------------- helpers for screens
  const planInstance = (pl: FigmaExport['plans'][number]) => {
    const v = (pl.recommended ? card.children.find((x) => x.name === 'Recommended=Yes') : card.children.find((x) => x.name === 'Recommended=No')) as ComponentNode;
    const i = v.createInstance(); i.name = `Plan · ${pl.name}`;
    i.setProperties({ [CK('Name')]: pl.name, [CK('Tagline')]: pl.tagline || ' ', [CK('Price')]: pl.price, [CK('Per')]: pl.per || ' ', [CK('Note')]: pl.note || ' ', [CK('Trial')]: pl.trial || ' ', [CK('Show note')]: !!pl.note, [CK('Show trial')]: !!pl.trial, [CK('Show tagline')]: !!pl.tagline, [CK('Show badge')]: pl.recommended && !!pl.badge });
    const b = i.findOne((n) => n.type === 'INSTANCE' && n.name === 'Badge') as InstanceNode | null;
    if (b && pl.badge) b.setProperties({ [badgeKey]: pl.badge });
    const list = i.findOne((n) => n.type === 'FRAME' && n.name === 'Features') as FrameNode | null;
    (list?.children.filter((n) => n.type === 'INSTANCE') as InstanceNode[] ?? []).forEach((r, k) => { if (k < pl.features.length) { r.visible = true; r.setProperties({ [featKey]: pl.features[k] }); } else r.visible = false; });
    const cta = i.findOne((n) => n.type === 'INSTANCE' && n.name === 'CTA') as InstanceNode | null;
    cta?.setProperties({ [btnKey]: pl.cta });
    return { inst: i, cta };
  };
  const header = (w: number, mobile: boolean) => {
    const h = al('VERTICAL', 'Header', 8); h.counterAxisAlignItems = 'CENTER';
    if (d.copy.eyebrow) h.appendChild(text(d.copy.eyebrow.toUpperCase(), 'Eyebrow', 'color/accent'));
    const t = text(d.copy.headline, 'Headline', 'color/text', { textAlignHorizontal: 'CENTER', ...(mobile ? { fontSize: Math.min(d.headlineSize, 28) } : {}) }); h.appendChild(t);
    if (mobile) { t.resize(w, 40); t.textAutoResize = 'HEIGHT'; }
    if (d.copy.subheadline) { const s = text(d.copy.subheadline, 'Body', 'color/muted', { textAlignHorizontal: 'CENTER', fontSize: 16 }); h.appendChild(s); s.resize(Math.min(w, 620), 24); s.textAutoResize = 'HEIGHT'; }
    if (d.copy.valueProps.length) { const vp = al('VERTICAL', 'Value props', 10); vp.paddingTop = 14; h.appendChild(vp); d.copy.valueProps.forEach((x) => { const f = feat.createInstance(); f.setProperties({ [featKey]: x }); vp.appendChild(f); }); }
    return h;
  };
  const toggle = () => {
    const tg = al('HORIZONTAL', 'Billing toggle'); tg.paddingLeft = tg.paddingRight = tg.paddingTop = tg.paddingBottom = 4; tg.cornerRadius = 999; tg.fills = [paint('color/surface')]; tg.strokes = [paint('color/border')]; tg.strokeWeight = 1;
    for (const [l, on] of [[d.toggle.monthly, d.toggle.active === 'monthly'], [d.toggle.annual, d.toggle.active === 'annual']] as [string, boolean][]) {
      const s = al('HORIZONTAL', on ? `${l} (selected)` : l); s.paddingLeft = s.paddingRight = 16; s.counterAxisAlignItems = 'CENTER'; s.resize(10, 40); s.counterAxisSizingMode = 'FIXED'; s.primaryAxisSizingMode = 'AUTO'; s.cornerRadius = 999; s.fills = on ? [paint('color/accent')] : [];
      s.appendChild(text(l, 'Label', on ? 'color/on-accent' : 'color/text', { fontSize: 14 })); tg.appendChild(s);
    }
    return tg;
  };
  const trustRow = () => { const r = al('HORIZONTAL', 'Trust', 18); r.primaryAxisAlignItems = 'CENTER'; r.layoutWrap = 'WRAP'; r.counterAxisSpacing = 8; d.trust.items.forEach((x) => { const i = trust.createInstance(); i.setProperties({ [trustKey]: x }); r.appendChild(i); }); return r; };
  const small = (s: string, w: number) => { const t = text(s, 'Small', 'color/muted', { textAlignHorizontal: 'CENTER', fontSize: 12.5 }); t.resize(w, 18); t.textAutoResize = 'HEIGHT'; return t; };
  const screen = (name: string, w: number, mobile: boolean) => {
    const f = al('VERTICAL', name); f.resize(w, mobile ? 844 : 100); f.primaryAxisSizingMode = 'AUTO'; f.counterAxisSizingMode = 'FIXED'; f.counterAxisAlignItems = mobile ? 'MIN' : 'CENTER';
    if (mobile) { f.minHeight = 844; f.paddingLeft = f.paddingRight = 20; f.paddingTop = 48; f.paddingBottom = 40; f.cornerRadius = 32; } else { f.paddingTop = 72; f.paddingBottom = 80; }
    f.fills = [paint('color/background')]; f.clipsContent = true; f.setExplicitVariableModeForCollection(col, d.theme === 'dark' ? dark : light);
    return f;
  };
  const space = (parent: FrameNode, h: number) => { const s = figma.createFrame(); s.name = 'Space'; s.fills = []; s.resize(10, h); parent.appendChild(s); };

  const frames: FrameNode[] = [];
  let x = section.x + section.width + 160;
  const place = (f: FrameNode, gap = 120) => { f.x = x; f.y = 0; x += f.width + gap; frames.push(f); };
  const ctaLinks: InstanceNode[] = [];
  const annotate: Record<string, SceneNode> = {};

  // ---------------------------------------------------------------- desktop paywall
  const D = screen('Desktop · Paywall', 1440, false);
  const content = al('VERTICAL', 'Content'); content.counterAxisAlignItems = 'CENTER'; D.appendChild(content); content.resize(1040, 10); content.counterAxisSizingMode = 'FIXED'; content.primaryAxisSizingMode = 'AUTO';
  const dh = header(1040, false); content.appendChild(dh); annotate.Copy = dh;
  if (d.toggle.show) { space(content, 28); const tg = toggle(); content.appendChild(tg); annotate.Pricing = tg; }
  space(content, 32);
  const plans = al('HORIZONTAL', 'Plans', 16); content.appendChild(plans); plans.layoutSizingHorizontal = 'FILL'; annotate.Plans = plans; annotate.Pricing = annotate.Pricing ?? plans;
  const cards = d.plans.map((pl) => { const r = planInstance(pl); plans.appendChild(r.inst); r.inst.layoutSizingHorizontal = 'FILL'; if (r.cta && pl.paid) ctaLinks.push(r.cta); if (pl.recommended && r.cta) annotate.CTA = r.cta; return r.inst; });
  const maxH = Math.max(...cards.map((c) => c.height)); plans.counterAxisSizingMode = 'FIXED'; plans.resize(plans.width, maxH); cards.forEach((c) => (c.layoutSizingVertical = 'FILL'));
  if (d.trust.renewal) { space(content, 18); content.appendChild(small(d.trust.renewal, 560)); }
  if (d.copy.declineLabel) { space(content, 6); content.appendChild(text(d.copy.declineLabel, 'Body', 'color/muted', { textDecoration: 'UNDERLINE' })); }
  if (d.table.enabled) {
    space(content, 28);
    const table = al('VERTICAL', 'Comparison table'); content.appendChild(table); fillW(table); table.fills = [paint('color/surface')]; table.strokes = [paint('color/border')]; table.strokeWeight = 1; radius(table, 'radius/card'); table.clipsContent = true;
    const colW = Math.floor((1040 - 400) / Math.max(1, d.table.columns.length));
    for (const r of [{ label: 'Feature', cells: d.table.columns, head: true }, ...d.table.rows.map((x) => ({ ...x, head: false }))]) {
      const row = al('HORIZONTAL', r.head ? 'Header row' : `Row · ${r.label}`); row.counterAxisAlignItems = 'CENTER'; table.appendChild(row); fillW(row);
      if (!r.head) { row.strokes = [paint('color/border')]; row.strokeTopWeight = 1; row.strokeBottomWeight = 0; row.strokeLeftWeight = 0; row.strokeRightWeight = 0; }
      [r.label, ...r.cells].forEach((cell, ci) => {
        const c = al('HORIZONTAL', 'Cell'); c.counterAxisAlignItems = 'CENTER'; c.primaryAxisAlignItems = ci ? 'CENTER' : 'MIN'; c.paddingLeft = ci ? 8 : 22; c.paddingRight = 8; c.resize(ci ? colW : 400, 42); c.primaryAxisSizingMode = 'FIXED'; c.counterAxisSizingMode = 'FIXED';
        if (!r.head && cell === 'yes') c.appendChild(check.createInstance());
        else c.appendChild(text(!r.head && cell === 'no' ? '—' : cell, r.head || !ci ? 'Label' : 'Small', !r.head && cell === 'no' ? 'color/muted' : 'color/text', { fontSize: 14 }));
        row.appendChild(c);
      });
    }
  }
  if (d.trust.items.length) { space(content, 24); const tr = trustRow(); content.appendChild(tr); annotate.Trust = tr; }
  if (d.trust.socialProof) { space(content, 12); content.appendChild(text(d.trust.socialProof, 'Label', 'color/text')); }
  place(D);

  // ---------------------------------------------------------------- mobile paywall
  const M = screen('Mobile · Paywall', 390, true);
  const mh = header(350, true); M.appendChild(mh); fillW(mh);
  if (d.toggle.show) { space(M, 20); const tg = toggle(); M.appendChild(tg); fillW(tg); tg.children.forEach((s) => { if (s.type === 'FRAME') { s.layoutGrow = 1; s.primaryAxisAlignItems = 'CENTER'; } }); }
  space(M, 18);
  const mplans = al('VERTICAL', 'Plans', 22); M.appendChild(mplans); fillW(mplans); mplans.paddingTop = 12;
  d.plans.forEach((pl) => { const r = planInstance(pl); mplans.appendChild(r.inst); r.inst.layoutSizingHorizontal = 'FILL'; if (r.cta && pl.paid) ctaLinks.push(r.cta); });
  if (d.trust.renewal) { space(M, 14); const t = small(d.trust.renewal, 350); M.appendChild(t); }
  if (d.trust.items.length) { space(M, 16); const tr = trustRow(); M.appendChild(tr); fillW(tr); }
  place(M, 80);

  // ---------------------------------------------------------------- checkout + success (mobile)
  const stepFrames: FrameNode[] = [];
  const backs: TextNode[] = [];
  const nexts: InstanceNode[] = [];
  d.checkout.steps.forEach((st, i) => {
    const S = screen(`Mobile · Checkout ${i + 1}/${d.checkout.steps.length} · ${st.label}`, 390, true);
    const back = text('← Back', 'Body', 'color/muted'); back.name = 'Back'; S.appendChild(back); backs.push(back);
    if (d.checkout.progress && d.checkout.steps.length > 1) {
      space(S, 10); const prog = al('HORIZONTAL', 'Progress', 6); S.appendChild(prog); fillW(prog);
      d.checkout.steps.forEach((_, k) => { const b = figma.createFrame(); b.name = `Step ${k + 1}`; b.resize(10, 4); b.cornerRadius = 4; b.fills = [paint(k <= i ? 'color/accent' : 'color/border')]; prog.appendChild(b); b.layoutGrow = 1; });
    }
    space(S, 16);
    if (d.checkout.summary.length) {
      const sum = al('HORIZONTAL', 'Order summary (collapsed)'); S.appendChild(sum); fillW(sum); sum.primaryAxisAlignItems = 'SPACE_BETWEEN'; sum.counterAxisAlignItems = 'CENTER'; sum.paddingLeft = sum.paddingRight = 16; sum.paddingTop = sum.paddingBottom = 14; radius(sum, 'radius/card'); sum.fills = [paint('color/surface')]; sum.strokes = [paint('color/border')]; sum.strokeWeight = 1;
      sum.appendChild(text(`Order summary · ${d.checkout.summary[0].label}`, 'Label', 'color/text', { fontSize: 14 })); sum.appendChild(text(`${d.checkout.total} ${d.checkout.totalLabel.toLowerCase()} ▾`, 'Label', 'color/text', { fontSize: 14 }));
      space(S, 16);
    }
    const body = al('VERTICAL', st.label, 12); S.appendChild(body); fillW(body); (['paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom'] as const).forEach((k) => body.setBoundVariable(k, V['space/card-padding'])); radius(body, 'radius/card'); body.fills = [paint('color/surface')]; body.strokes = [paint('color/border')]; body.strokeWeight = 1;
    body.appendChild(text(`Step ${i + 1} of ${d.checkout.steps.length}: ${st.label}`, 'Title', 'color/text', { fontSize: 20 }));
    if (st.kind === 'payment') {
      const grid = al('HORIZONTAL', 'Payment methods', 8); grid.layoutWrap = 'WRAP'; grid.counterAxisSpacing = 8; body.appendChild(grid); fillW(grid);
      d.checkout.payments.forEach((m, k) => { const p = pm.createInstance(); p.setProperties({ [pmKey]: m }); grid.appendChild(p); p.resize(145, 48); if (k === d.checkout.payments.indexOf('Card') || (k === 0 && !d.checkout.payments.includes('Card'))) { p.strokes = [paint('color/accent')]; p.strokeWeight = 2; p.name = `Payment method · ${m} (selected)`; } });
    }
    if (st.kind === 'review' && d.checkout.summary.length) {
      const list = al('VERTICAL', 'Summary', 6); body.appendChild(list); fillW(list);
      for (const l of [...d.checkout.summary, { label: d.checkout.totalLabel, value: d.checkout.total }]) { const r = al('HORIZONTAL', l.label); r.primaryAxisAlignItems = 'SPACE_BETWEEN'; list.appendChild(r); fillW(r); r.appendChild(text(l.label, 'Body', 'color/text')); r.appendChild(text(l.value, 'Label', 'color/text', { fontSize: 15 })); }
      if (d.trust.renewal) { const t = text(d.trust.renewal, 'Small', 'color/muted', { fontSize: 12 }); body.appendChild(t); wrapText(t); }
    }
    st.fields.forEach((fd) => { const f = field.createInstance(); body.appendChild(f); f.layoutSizingHorizontal = 'FILL'; f.setProperties({ [fieldK.label]: fd.label, [fieldK.value]: fd.value }); });
    const go = btnPrimary.createInstance(); body.appendChild(go); go.layoutSizingHorizontal = 'FILL'; go.setProperties({ [btnKey]: st.cta }); go.name = 'Continue'; nexts.push(go);
    if (st.kind === 'payment') { const enc = trust.createInstance(); enc.setProperties({ [trustKey]: 'Payments are encrypted' }); body.appendChild(enc); }
    place(S, 80); stepFrames.push(S);
    if (i === 0) annotate.Checkout = S;
  });
  const Z = screen('Mobile · Confirmation', 390, true); Z.primaryAxisAlignItems = 'CENTER'; Z.counterAxisAlignItems = 'CENTER';
  const tick = figma.createFrame(); tick.name = 'Success icon'; tick.resize(56, 56); tick.cornerRadius = 28; tick.fills = [paint('color/accent-soft')]; tick.layoutMode = 'HORIZONTAL'; tick.primaryAxisAlignItems = 'CENTER'; tick.counterAxisAlignItems = 'CENTER'; tick.appendChild(check.createInstance()); Z.appendChild(tick);
  space(Z, 12); Z.appendChild(text(d.success.title, 'Headline', 'color/text', { fontSize: 24, textAlignHorizontal: 'CENTER' }));
  space(Z, 8); const zb = text(d.success.body, 'Body', 'color/muted', { textAlignHorizontal: 'CENTER' }); Z.appendChild(zb); zb.resize(320, 24); zb.textAutoResize = 'HEIGHT';
  space(Z, 16); const again = btnSecondary.createInstance(); again.setProperties({ [btnKey]: 'Back to plans' }); Z.appendChild(again);
  place(Z, 80);

  // ---------------------------------------------------------------- prototype links
  let links = 0;
  const go = async (node: SceneNode & ReactionMixin, dest: FrameNode) => { await node.setReactionsAsync([{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: dest.id, navigation: 'NAVIGATE', transition: { type: 'SMART_ANIMATE', easing: { type: 'EASE_OUT' }, duration: 0.25 }, resetScrollPosition: true }] }]); links++; };
  const first = stepFrames[0] ?? Z;
  for (const c of ctaLinks) await go(c, first);
  for (let i = 0; i < nexts.length; i++) await go(nexts[i], stepFrames[i + 1] ?? Z);
  for (let i = 0; i < backs.length; i++) await go(backs[i], i === 0 ? M : stepFrames[i - 1]);
  await go(again, M);
  page.flowStartingPoints = [{ nodeId: M.id, name: 'Mobile checkout flow' }, { nodeId: D.id, name: 'Desktop paywall' }];

  // ---------------------------------------------------------------- annotations (Dev Mode)
  let annotations = 0;
  const md = (x: FigmaExport['decisions'][number]) => {
    const src = x.sources.slice(0, 2).map((s) => `[${s.title.replace(/[[\]]/g, '')}](${s.url})`).join(' · ');
    return `**${x.ethics ? '⚠ ' : x.polarity === 'negative' ? '▲ ' : '✓ '}${x.title}**\n${x.why}\n\n*${x.polarity === 'negative' ? 'Improve' : 'Keep'}:* ${x.improvement}\n*Trade-off:* ${x.tradeoffs}\n_${x.evidence} · ${x.confidence} confidence_${src ? `\n${src}` : ''}`;
  };
  const byNode = new Map<SceneNode, string[]>();
  for (const dcs of d.decisions) {
    const target = annotate[dcs.area] ?? (dcs.area === 'Style' || dcs.area === 'Audience' ? D : D);
    const arr = byNode.get(target) ?? []; if (arr.length < 6) arr.push(md(dcs)); byNode.set(target, arr);
  }
  const summary = `**Conversion Studio score: ${d.score.overall}/100 (${d.score.band})**\n${d.score.dims.map((x) => `${x.label}: ${x.score}`).join(' · ')}\n_Design-quality estimate from published research and standards, not a measured conversion rate._`;
  byNode.set(D, [summary, ...(byNode.get(D) ?? [])].slice(0, 7));
  for (const [node, notes] of byNode) {
    if (!('annotations' in node)) continue;
    try { (node as SceneNode & AnnotationsMixin).annotations = notes.map((labelMarkdown) => ({ labelMarkdown })); annotations += notes.length; } catch { /* annotations unavailable on this node type */ }
  }

  figma.viewport.scrollAndZoomIntoView([D, M]);
  return { pageId: page.id, frames: frames.map((f) => ({ id: f.id, name: f.name })), components: comps.length, variables: Object.keys(V).length, annotations, links, fontFallback: fonts.fallback, family: fonts.family };
}
