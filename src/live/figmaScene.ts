// Turns the flat node list from a Figma clipboard into screens of layers, in the same shape the REST
// API returns, so one analysis reads both. Resolves component instances from the component copies
// Figma includes in the paste (with overrides and text/visibility properties), absolute positions,
// and prototype connections.
import type { KNode, KiwiGUID } from './kiwi';
import type { FNode, FLink, FigmaScreens } from './figma';
import { screensIn } from './figma';

type Override = KNode & { path: string[] };
const key = (g?: KiwiGUID) => (g ? `${g.sessionID}:${g.localID}` : '');
const TYPE: Record<string, string> = { SYMBOL: 'COMPONENT', ROUNDED_RECTANGLE: 'RECTANGLE', REGULAR_POLYGON: 'POLYGON' };
const WEIGHT: [RegExp, number][] = [[/thin|hairline/i, 100], [/extra ?light|ultra ?light/i, 200], [/light/i, 300], [/medium/i, 500], [/semi ?bold|demi ?bold/i, 600], [/extra ?bold|ultra ?bold/i, 800], [/black|heavy/i, 900], [/bold/i, 700]];
const weightOf = (style?: string) => (style ? WEIGHT.find(([re]) => re.test(style))?.[1] ?? 400 : undefined);
const OVERRIDABLE: (keyof KNode)[] = ['textData', 'visible', 'opacity', 'fillPaints', 'strokePaints', 'strokeWeight', 'fontSize', 'fontName', 'prototypeInteractions', 'size', 'transform'];

function linksFrom(n: KNode): FLink[] {
  const out: FLink[] = [];
  for (const it of n.prototypeInteractions ?? []) {
    if (it.isDeleted) continue;
    const trigger = it.event?.interactionType ?? 'ON_CLICK';
    for (const a of it.actions ?? []) {
      const c = a.connectionType ?? 'INTERNAL_NODE';
      if (c === 'INTERNAL_NODE' && a.transitionNodeID && !/SCROLL_TO|SWAP_STATE/.test(a.navigationType ?? '')) out.push({ to: key(a.transitionNodeID), kind: a.navigationType === 'OVERLAY' ? 'overlay' : a.navigationType === 'SWAP' ? 'swap' : 'navigate', trigger });
      else if (c === 'BACK') out.push({ to: null, kind: 'back', trigger });
      else if (c === 'CLOSE') out.push({ to: null, kind: 'close', trigger });
      else if (c === 'URL') out.push({ to: null, kind: 'url', trigger, url: a.connectionURL });
    }
  }
  if (!out.length && n.transitionNodeID) out.push({ to: key(n.transitionNodeID), kind: 'navigate', trigger: 'ON_CLICK' });
  return out;
}

export function sceneToScreens(nodes: KNode[], meta: { fileKey: string | null }): FigmaScreens {
  const byId = new Map<string, KNode>();
  const kids = new Map<string, KNode[]>();
  for (const n of nodes) if (n.guid) byId.set(key(n.guid), n);
  for (const n of nodes) {
    const p = key(n.parentIndex?.guid);
    if (p) { const l = kids.get(p) ?? []; l.push(n); kids.set(p, l); }
  }
  for (const l of kids.values()) l.sort((a, b) => ((a.parentIndex?.position ?? '') < (b.parentIndex?.position ?? '') ? -1 : 1));
  const components: NonNullable<FigmaScreens['components']> = {};
  const componentSets: NonNullable<FigmaScreens['componentSets']> = {};
  for (const n of nodes) if (n.type === 'SYMBOL' && n.guid) {
    const parent = byId.get(key(n.parentIndex?.guid));
    const inSet = parent && parent.type === 'FRAME' && (kids.get(key(parent.guid)) ?? []).every((c) => c.type === 'SYMBOL') && /=/.test(n.name ?? '');
    if (inSet) componentSets[key(parent!.guid)] = { name: parent!.name ?? '' };
    components[key(n.guid)] = { name: n.name ?? '', componentSetId: inSet ? key(parent!.guid) : undefined };
  }

  let budget = 20000; // layers, guards against runaway nesting
  const convert = (src: KNode, id: string, px: number, py: number, overrides: Override[], props: Map<string, { boolValue?: boolean; textValue?: { characters?: string } }>, depth: number): FNode | null => {
    if (--budget < 0 || depth > 40) return null;
    // Overrides for this layer (matched by its override key or id), then component properties.
    const n: KNode = { ...src };
    const k1 = key(src.overrideKey), k2 = key(src.guid);
    for (const o of overrides) if (o.path.length === 1 && (o.path[0] === k1 || o.path[0] === k2)) for (const f of OVERRIDABLE) if (o[f] !== undefined) (n as Record<string, unknown>)[f] = o[f];
    for (const r of src.componentPropRefs ?? []) {
      if (r.isDeleted) continue;
      const v = props.get(key(r.defID)); if (!v) continue;
      if (r.componentPropNodeField === 'TEXT_DATA' && v.textValue?.characters !== undefined) n.textData = { characters: v.textValue.characters };
      if (r.componentPropNodeField === 'VISIBLE' && v.boolValue !== undefined) n.visible = v.boolValue;
    }
    const x = px + (n.transform?.m02 ?? 0), y = py + (n.transform?.m12 ?? 0);
    const fills = (n.fillPaints ?? []).map((p) => ({ type: p.type ?? 'SOLID', visible: p.visible, opacity: p.opacity, color: p.color }));
    const out: FNode = {
      id, name: n.name ?? '', type: TYPE[n.type ?? ''] ?? n.type ?? 'FRAME', visible: n.visible, opacity: n.opacity,
      characters: n.type === 'TEXT' ? n.textData?.characters ?? '' : undefined,
      style: n.type === 'TEXT' ? { fontSize: n.fontSize, fontWeight: weightOf(n.fontName?.style) } : undefined,
      fills, strokes: (n.strokePaints ?? []).map((p) => ({ type: p.type ?? 'SOLID', visible: p.visible })), strokeWeight: n.strokeWeight,
      absoluteBoundingBox: { x, y, width: n.size?.x ?? 0, height: n.size?.y ?? 0 },
      links: linksFrom(n),
    };
    let children: KNode[] = kids.get(k2) ?? [];
    let childOverrides: Override[] = overrides;
    let childProps = props;
    if (src.type === 'INSTANCE') {
      const swap = overrides.find((o) => o.path.length === 1 && (o.path[0] === k1 || o.path[0] === k2) && (o as KNode & { overriddenSymbolID?: KiwiGUID }).overriddenSymbolID) as (KNode & { overriddenSymbolID?: KiwiGUID }) | undefined;
      const masterId = key(swap?.overriddenSymbolID ?? n.symbolData?.symbolID);
      const master = byId.get(masterId);
      if (master) {
        out.componentId = masterId;
        children = kids.get(masterId) ?? [];
        // The instance's own overrides first, then the outer ones aimed through it (outer wins).
        const own: Override[] = (n.symbolData?.symbolOverrides ?? []).map((o) => ({ ...o, path: (o.guidPath?.guids ?? []).map(key) }));
        const derived: Override[] = (n.derivedSymbolData ?? []).map((o) => ({ size: o.size, transform: o.transform, path: (o.guidPath?.guids ?? []).map(key) } as Override));
        const outer = overrides.filter((o) => o.path.length > 1 && (o.path[0] === k1 || o.path[0] === k2)).map((o) => ({ ...o, path: o.path.slice(1) }));
        childOverrides = [...derived, ...own, ...outer];
        childProps = new Map(props);
        for (const a of n.componentPropAssignments ?? []) if (a.value) childProps.set(key(a.defID), a.value);
        if (!out.fills?.length && master.fillPaints) out.fills = master.fillPaints.map((p) => ({ type: p.type ?? 'SOLID', visible: p.visible, opacity: p.opacity, color: p.color }));
      }
    }
    // Override paths go through instances only, so plain frames pass them on unchanged.
    const inside = src.type === 'INSTANCE' || id.startsWith('I');
    out.children = children.map((c) => convert(c, inside ? `${id.startsWith('I') ? id : `I${id}`};${key(c.guid)}` : key(c.guid), x, y, childOverrides, childProps, depth + 1)).filter((c): c is FNode => !!c);
    return out;
  };

  // Screens: the layers on the user's page (not Figma's internal canvas of component copies).
  const pages = nodes.filter((n) => n.type === 'CANVAS' && !n.internalOnly);
  const top = pages.length ? pages.flatMap((p) => kids.get(key(p.guid)) ?? []) : nodes.filter((n) => n.type !== 'DOCUMENT' && n.type !== 'CANVAS' && !byId.has(key(n.parentIndex?.guid)));
  const pageRoot: FNode = { id: 'paste', name: 'Pasted layers', type: 'CANVAS', children: top.map((n) => convert(n, key(n.guid), 0, 0, [], new Map(), 0)).filter((c): c is FNode => !!c) };
  let screens = screensIn(pageRoot);
  if (!screens.length && pageRoot.children!.length) {
    // Loose layers (no frame around them): analyze them together as one screen.
    const xs = pageRoot.children!.map((c) => c.absoluteBoundingBox!);
    const x0 = Math.min(...xs.map((b) => b.x)), y0 = Math.min(...xs.map((b) => b.y));
    screens = [{ ...pageRoot, type: 'FRAME', name: 'Pasted layers', absoluteBoundingBox: { x: x0, y: y0, width: Math.max(...xs.map((b) => b.x + b.width)) - x0, height: Math.max(...xs.map((b) => b.y + b.height)) - y0 } }];
  }
  const startNode = top.find((n) => n.prototypeStartingPoint) ?? null;
  return {
    fileName: '', url: meta.fileKey ? `https://www.figma.com/design/${meta.fileKey}/` : '',
    screens: screens.slice(0, 24).map((n) => ({ id: n.id, name: n.name, root: n })),
    start: startNode ? key(startNode.guid) : null, components, componentSets,
  };
}
