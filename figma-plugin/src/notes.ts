// Audit results back from Conversion Studio: notes on each original frame (Dev Mode annotations) and an
// optimised duplicate next to it with the computed fixes applied (contrast, text size, tap targets,
// spacing). The original frame is never changed apart from its notes.
type C = { r: number; g: number; b: number };
type Fix = { nodeId: string; op: 'textColor'; value: C } | { nodeId: string; op: 'fontSize'; value: number } | { nodeId: string; op: 'minHeight'; value: number } | { nodeId: string; op: 'spacing'; value: { gap?: number; padding?: [number, number, number, number] } };
export interface NotesPayload { kind: string; frames: { frameId: string; name: string; notes: string[]; fixes: (Fix & { why?: string })[] }[] }

/** Pairs every layer of the original with its copy (clone keeps structure and order). */
function pair(a: SceneNode, b: SceneNode, map: Map<string, SceneNode>) {
  map.set(a.id, b);
  if ('children' in a && 'children' in b) a.children.forEach((c, i) => { const d = b.children[i]; if (d) pair(c, d, map); });
}

export async function applyNotes(p: NotesPayload) {
  if (!p || p.kind !== 'conversion-studio/figma-notes' || !Array.isArray(p.frames)) throw new Error('This isn’t an audit file from Conversion Studio (Export to Figma).');
  const out = { frames: 0, notes: 0, applied: 0, skipped: 0, missing: [] as string[], created: [] as string[] };
  for (const f of p.frames) {
    const node = await figma.getNodeByIdAsync(f.frameId);
    if (!node || !('clone' in node) || node.type === 'PAGE') { out.missing.push(f.name); continue; }
    const frame = node as FrameNode;
    out.frames++;
    if ('annotations' in frame) {
      frame.annotations = [...frame.annotations.filter((x) => !(x.labelMarkdown ?? x.label ?? '').includes('Conversion Studio audit') && !/^\*\*\d+\. /.test(x.labelMarkdown ?? '')), ...f.notes.slice(0, 20).map((labelMarkdown) => ({ labelMarkdown }))];
      out.notes += f.notes.length;
    }
    if (!f.fixes.length) continue;
    const copy = frame.clone();
    copy.name = `${frame.name} — optimised (Conversion Studio)`;
    copy.x = frame.x + frame.width + 120; copy.y = frame.y;
    if ('annotations' in copy) copy.annotations = [{ labelMarkdown: `**Optimised by Conversion Studio**\n${f.fixes.length} fix${f.fixes.length === 1 ? '' : 'es'}: ${[...new Set(f.fixes.map((x) => x.why ?? x.op))].slice(0, 6).join('; ')}` }];
    out.created.push(copy.id);
    const map = new Map<string, SceneNode>(); pair(frame, copy, map);
    for (const fx of f.fixes) {
      const n = map.get(fx.nodeId);
      if (!n) { out.skipped++; continue; }
      try {
        if (fx.op === 'textColor' && n.type === 'TEXT') { n.fills = [{ type: 'SOLID', color: fx.value }]; }
        else if (fx.op === 'fontSize' && n.type === 'TEXT') { if (n.fontName !== figma.mixed) await figma.loadFontAsync(n.fontName); else { for (const s of n.getStyledTextSegments(['fontName'])) await figma.loadFontAsync(s.fontName); } n.fontSize = fx.value; }
        else if (fx.op === 'minHeight' && 'resize' in n) { if ('layoutMode' in n && n.layoutMode !== 'NONE') n.minHeight = fx.value; else n.resize(n.width, Math.max(n.height, fx.value)); }
        else if (fx.op === 'spacing' && 'layoutMode' in n && n.layoutMode !== 'NONE') { if (fx.value.gap !== undefined) n.itemSpacing = fx.value.gap; if (fx.value.padding) [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft] = fx.value.padding; }
        else { out.skipped++; continue; }
        out.applied++;
      } catch { out.skipped++; }
    }
  }
  return out;
}
