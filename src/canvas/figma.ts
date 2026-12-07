// Canvas edits on a Figma frame, sent back through the plugin. The plugin applies fixes to a duplicate
// of the frame, so the original is never touched. Only changes the plugin can make become fixes (text
// colour, font size, minimum height, auto-layout spacing); every other change becomes a note on the frame.
import { NOTES_KIND, type Fix, type NotesPayload } from '../live/figmaNotes';
import { parseColor } from '../live/analyze';
import { changeList, type Op } from './model';
import type { LayerNode } from '../live/capture';

const find = (n: LayerNode, id: string): LayerNode | null => { if (n.id === id) return n; for (const c of n.children ?? []) { const f = find(c, id); if (f) return f; } return null; };
const px = (v: string) => { const m = /^(-?[\d.]+)px$/.exec(v.trim()); return m ? +m[1] : null; };

export function figmaEdits(ops: Op[], map: string[], root: LayerNode): { fixes: Fix[]; notes: string[] } {
  const fixes: Fix[] = [], notes: string[] = [];
  const spacing = new Map<string, { gap?: number; padding: [number, number, number, number] }>();
  for (const r of changeList(ops, map)) {
    const layer = find(root, r.selector), name = layer?.name ?? r.selector;
    const why = `Design canvas: ${r.prop} ${r.before} → ${r.after}`;
    if (layer && r.prop === 'color' && layer.type === 'TEXT') { const c = parseColor(r.after); if (c) { fixes.push({ nodeId: layer.id, op: 'textColor', value: { r: +(c.r / 255).toFixed(4), g: +(c.g / 255).toFixed(4), b: +(c.b / 255).toFixed(4) }, why }); continue; } }
    if (layer && r.prop === 'font-size' && layer.type === 'TEXT' && px(r.after) !== null) { fixes.push({ nodeId: layer.id, op: 'fontSize', value: px(r.after)!, why }); continue; }
    if (layer && (r.prop === 'min-height' || r.prop === 'height') && px(r.after) !== null && layer.type !== 'TEXT') { fixes.push({ nodeId: layer.id, op: 'minHeight', value: px(r.after)!, why }); continue; }
    if (layer?.layout && layer.layout.mode !== 'NONE' && /^(gap|padding-(top|right|bottom|left))$/.test(r.prop) && px(r.after) !== null) {
      const cur = spacing.get(layer.id) ?? { gap: layer.layout.gap, padding: [...(layer.layout.padding ?? [0, 0, 0, 0])] as [number, number, number, number] };
      if (r.prop === 'gap') cur.gap = px(r.after)!; else cur.padding[['top', 'right', 'bottom', 'left'].indexOf(r.prop.slice(8))] = px(r.after)!;
      spacing.set(layer.id, cur); continue;
    }
    notes.push(`**${name}**: ${r.prop === 'text' ? `text “${r.before}” → “${r.after}”` : `${r.prop} ${r.before} → ${r.after}`}`);
  }
  for (const [nodeId, value] of spacing) fixes.push({ nodeId, op: 'spacing', value, why: 'Design canvas: spacing changed' });
  return { fixes, notes };
}

export function figmaPayload(frame: { id: string; name: string }, fileKey: string | null, edits: { fixes: Fix[]; notes: string[] }): NotesPayload {
  const notes = [`**Conversion Studio design canvas**: ${edits.fixes.length} change(s) applied to this copy${edits.notes.length ? `, ${edits.notes.length} more to make by hand:` : '.'}`, ...edits.notes];
  return { kind: NOTES_KIND, v: 1, fileKey, createdAt: new Date().toISOString(), frames: [{ frameId: frame.id, name: frame.name, notes, fixes: edits.fixes }] };
}
