// Audit findings back into Figma: numbered notes for each frame (Dev Mode annotations) and a list of
// fixes the plugin applies to a duplicate of the frame, so the original stays untouched and the
// optimised version sits next to it. Fixes are only those that can be computed from the layers:
// text contrast (WCAG 1.4.3), minimum text size, touch target height on phone frames, spacing snapped
// to the 4px scale. Everything else stays a note.
import type { Capture, LayerNode } from './capture';
import type { PageAudit, Issue } from '../audit/engine';

export const NOTES_KIND = 'conversion-studio/figma-notes';
type C = { r: number; g: number; b: number };
export type Fix =
  | { nodeId: string; op: 'textColor'; value: C; why: string }
  | { nodeId: string; op: 'fontSize'; value: number; why: string }
  | { nodeId: string; op: 'minHeight'; value: number; why: string }
  | { nodeId: string; op: 'spacing'; value: { gap?: number; padding?: [number, number, number, number] }; why: string };
export interface FrameNotes { frameId: string; name: string; notes: string[]; fixes: Fix[] }
export interface NotesPayload { kind: typeof NOTES_KIND; v: 1; fileKey: string | null; createdAt: string; frames: FrameNotes[] }

const lum = (c: C) => { const f = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
export const contrast = (a: C, b: C) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const solid = (n: LayerNode) => (n.fills ?? []).find((f) => f.type === 'SOLID' && f.visible !== false && (f.opacity ?? 1) * (f.color?.a ?? 1) > 0.9)?.color;
/** The nearest colour along the line to black (on light backgrounds) or white (on dark) that reaches the ratio. */
export function fixColour(fg: C, bg: C, ratio: number): C {
  const target = lum(bg) > 0.18 ? { r: 0, g: 0, b: 0 } : { r: 1, g: 1, b: 1 };
  for (let t = 0.02; t <= 1.0001; t += 0.02) { const c = { r: fg.r + (target.r - fg.r) * t, g: fg.g + (target.g - fg.g) * t, b: fg.b + (target.b - fg.b) * t }; if (contrast(c, bg) >= ratio + 0.05) return { r: +c.r.toFixed(4), g: +c.g.toFixed(4), b: +c.b.toFixed(4) }; }
  return target;
}
const BUTTON = /\b(button|btn|cta)\b/i;

export function fixesFor(root: LayerNode, phone: boolean): Fix[] {
  const out: Fix[] = [];
  const walk = (n: LayerNode, bg: C) => {
    if (n.visible === false) return;
    const own = n.type !== 'TEXT' ? solid(n) : undefined;
    const here = own ?? bg;
    if (n.type === 'TEXT') {
      const fg = solid(n), size = n.style?.fontSize ?? 16, bold = (n.style?.fontWeight ?? 400) >= 700;
      const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      if (fg && contrast(fg, bg) < need) out.push({ nodeId: n.id, op: 'textColor', value: fixColour(fg, bg, need), why: `Contrast ${contrast(fg, bg).toFixed(2)}:1 → ${need}:1 (WCAG 1.4.3)` });
      if (size < 12) out.push({ nodeId: n.id, op: 'fontSize', value: 12, why: `${size}px text → 12px minimum` });
    }
    if (phone && BUTTON.test(`${n.name} ${n.component?.name ?? ''}`) && n.type !== 'TEXT' && n.absoluteBoundingBox.height < 44 && n.absoluteBoundingBox.height > 10) out.push({ nodeId: n.id, op: 'minHeight', value: 44, why: `Tap target ${Math.round(n.absoluteBoundingBox.height)}px → 44px` });
    if (n.layout && n.layout.mode !== 'NONE') {
      const snap = (v: number) => Math.round(v / 4) * 4;
      const gap = n.layout.gap ?? 0, pad = n.layout.padding ?? [0, 0, 0, 0];
      if (gap % 4 || pad.some((p) => p % 4)) out.push({ nodeId: n.id, op: 'spacing', value: { gap: snap(gap), padding: pad.map(snap) as [number, number, number, number] }, why: 'Spacing snapped to the 4px scale' });
    }
    n.children?.forEach((c) => walk(c, here));
  };
  walk(root, solid(root) ?? { r: 1, g: 1, b: 1 });
  return out;
}

export function notesFor(caps: { cap: Capture; audit: PageAudit }[]): NotesPayload {
  const frames: FrameNotes[] = [];
  let key: string | null = null;
  for (const { cap, audit } of caps) {
    if (cap.mode !== 'figma') continue;
    key ??= cap.figma?.fileKey ?? null;
    for (const s of cap.shots) {
      if (!s.frameId || !s.layers) continue;
      const number = (i: Issue) => audit.issues.indexOf(i) + 1;
      const mine = audit.issues.filter((i) => i.devices.includes(s.device)).slice(0, 12);
      const vp = audit.viewports.find((v) => v.device === s.device);
      const notes = [`**Conversion Studio audit: ${vp?.score ?? audit.overall ?? '–'}/100** at ${s.width}px (heuristic design-quality score, not a conversion prediction)`,
        ...mine.map((i) => `**${number(i)}. ${i.title}** (${i.severity}, ${i.measured ? 'measured' : 'judgement'})\n${i.problem}\n\n*Do:* ${i.recommendation}${i.source ? `\n_${i.source}_` : ''}`)];
      frames.push({ frameId: s.frameId, name: s.frameName ?? cap.title, notes, fixes: fixesFor(s.layers, s.width < 600) });
    }
  }
  return { kind: NOTES_KIND, v: 1, fileKey: key, createdAt: new Date().toISOString(), frames };
}
