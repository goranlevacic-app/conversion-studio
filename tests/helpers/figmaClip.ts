// Builds Figma clipboard HTML for tests, encoded with the schema from a real Figma clipboard
// (fixture from gridaco/grida, Apache-2.0), so field names and layout match what Figma writes.
import { decodeBinarySchema, compileSchema } from 'kiwi-schema';
import { inflateSync, deflateSync } from 'fflate';

import frame from '../fixtures/figma/frame-with-r-g-b-rect.clipboard.html?raw';
import instance from '../fixtures/figma/component-component-instance-blue-with-overrides.clipboard.html?raw';
import variant from '../fixtures/figma/component-component-set-component-instance-red-with-overrides.clipboard.html?raw';
const FIXTURES: Record<string, string> = { 'frame-with-r-g-b-rect': frame, 'component-component-instance-blue-with-overrides': instance, 'component-component-set-component-instance-red-with-overrides': variant };
export const fixture = (name: string) => FIXTURES[name];
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function realSchema() {
  const html = fixture('frame-with-r-g-b-rect');
  const buf = unb64(/\(figma\)([^(]*?)\(\/figma\)/.exec(html)![1]);
  const dv = new DataView(buf.buffer); const n = dv.getUint32(12, true);
  return buf.slice(16, 16 + n); // compressed schema chunk, as Figma wrote it
}

export function clipboardHtml(nodeChanges: unknown[], meta: Record<string, unknown> = { fileKey: 'AbCdEfGhIjKlMnOp', pasteID: 1, dataType: 'scene' }) {
  const schemaChunk = realSchema();
  const schema = compileSchema(decodeBinarySchema(inflateSync(schemaChunk))) as unknown as { encodeMessage(m: unknown): Uint8Array };
  const data = deflateSync(schema.encodeMessage({ type: 'NODE_CHANGES', sessionID: 0, ackID: 0, nodeChanges }));
  const out = new Uint8Array(12 + 4 + schemaChunk.length + 4 + data.length);
  out.set(new TextEncoder().encode('fig-kiwi')); const dv = new DataView(out.buffer);
  dv.setUint32(8, 101, true); dv.setUint32(12, schemaChunk.length, true); out.set(schemaChunk, 16);
  dv.setUint32(16 + schemaChunk.length, data.length, true); out.set(data, 20 + schemaChunk.length);
  return `<meta charset="utf-8"><span data-metadata="<!--(figmeta)${b64(new TextEncoder().encode(JSON.stringify(meta)))}(/figmeta)-->"></span><span data-buffer="<!--(figma)${b64(out)}(/figma)-->"></span><span style="white-space:pre-wrap"></span>`;
}

// ---- a small scene builder
let seq = 100;
const g = (localID: number, sessionID = 1) => ({ sessionID, localID });
const at = (x: number, y: number) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const solid = (r: number, gg: number, b: number, a = 1) => [{ type: 'SOLID', color: { r, g: gg, b, a }, opacity: 1, visible: true, blendMode: 'NORMAL' }];
type N = Record<string, unknown> & { guid: { sessionID: number; localID: number } };
export class Scene {
  nodes: N[] = [];
  doc = this.add({ guid: g(0, 0), type: 'DOCUMENT', name: 'Document' });
  page = this.add({ guid: g(1, 0), type: 'CANVAS', name: 'Page 1', parentIndex: { guid: g(0, 0), position: '!' } });
  internal = this.add({ guid: g(2, 20000000), type: 'CANVAS', name: 'Internal Only Canvas', internalOnly: true, parentIndex: { guid: g(0, 0), position: '"' } });
  add(n: Record<string, unknown>) { const node = { visible: true, opacity: 1, ...n } as unknown as N; this.nodes.push(node); return node; }
  private pos = 0;
  node(parent: N, type: string, name: string, x: number, y: number, w: number, h: number, extra: Record<string, unknown> = {}) {
    return this.add({ guid: g(++seq), type, name, size: { x: w, y: h }, transform: at(x, y), parentIndex: { guid: parent.guid, position: String.fromCharCode(33 + (this.pos++ % 90)) }, ...extra });
  }
  frame(parent: N, name: string, x: number, y: number, w: number, h: number, extra: Record<string, unknown> = {}) { return this.node(parent, 'FRAME', name, x, y, w, h, { fillPaints: solid(1, 1, 1), ...extra }); }
  text(parent: N, chars: string, x: number, y: number, w: number, h: number, size = 16, style = 'Regular', color = solid(0.1, 0.1, 0.1), extra: Record<string, unknown> = {}) { return this.node(parent, 'TEXT', chars.slice(0, 20), x, y, w, h, { textData: { characters: chars }, fontSize: size, fontName: { family: 'Inter', style, postscript: '' }, fillPaints: color, ...extra }); }
  link(to: N, kind: 'INTERNAL_NODE' | 'BACK' | 'CLOSE' = 'INTERNAL_NODE', nav = 'NAVIGATE') { return { prototypeInteractions: [{ event: { interactionType: 'ON_CLICK' }, actions: [{ connectionType: kind, ...(kind === 'INTERNAL_NODE' ? { transitionNodeID: to.guid, navigationType: nav } : {}) }] }] }; }
  html(meta?: Record<string, unknown>) { return clipboardHtml(this.nodes, meta); }
}
export { solid, g };
