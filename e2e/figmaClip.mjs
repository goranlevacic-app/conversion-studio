// Builds Figma clipboard HTML for a phone screen, encoded with the schema Figma itself put in a real
// clipboard sample (tests/fixtures/figma-clipboard), so the format is Figma's own.
import fs from 'node:fs';
import { decodeBinarySchema, compileSchema, encodeBinarySchema } from 'kiwi-schema';
import { inflateSync, deflateSync } from 'fflate';

export function screenClipboard() {
  const html = fs.readFileSync(new URL('../tests/fixtures/figma-clipboard/frame-with-r-g-b-rect.clipboard.html', import.meta.url), 'utf8');
  const buf = new Uint8Array(Buffer.from(/\(figma\)([A-Za-z0-9+/=]+)\(\/figma\)/.exec(html)[1], 'base64'));
  const dv = new DataView(buf.buffer, buf.byteOffset); let off = 12; const ch = [];
  while (off + 4 <= buf.length) { const n = dv.getUint32(off, true); off += 4; ch.push(buf.slice(off, off + n)); off += n; }
  const schema = decodeBinarySchema(inflateSync(ch[0])); const S = compileSchema(schema);
  const msg = S.decodeMessage(inflateSync(ch[1]));
  const keep = msg.nodeChanges.filter((n) => n.type === 'DOCUMENT' || n.type === 'CANVAS');
  const page = keep.find((n) => n.type === 'CANVAS' && !n.internalOnly).guid;
  let id = 100; const G = () => ({ sessionID: 7, localID: id++ });
  const T = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
  const solid = (r, g, b) => [{ type: 'SOLID', color: { r, g, b, a: 1 }, opacity: 1, visible: true, blendMode: 'NORMAL' }];
  const node = (o) => ({ phase: 'CREATED', visible: true, opacity: 1, strokeWeight: 1, strokeAlign: 'INSIDE', strokeJoin: 'MITER', ...o });
  const frame = G(), btn = G();
  const text = (parent, pos, name, chars, x, y, w, h, size, style, color) => node({ guid: G(), parentIndex: { guid: parent, position: pos }, type: 'TEXT', name, size: { x: w, y: h }, transform: T(x, y), fillPaints: color, fontSize: size, fontName: { family: 'Inter', style, postscript: '' }, lineHeight: { value: 140, units: 'PERCENT' }, textData: { characters: chars } });
  const nodes = [
    ...keep,
    node({ guid: frame, parentIndex: { guid: page, position: '!' }, type: 'FRAME', name: 'Pricing / Mobile', size: { x: 390, y: 844 }, transform: T(500, 200), fillPaints: solid(1, 1, 1) }),
    text(frame, '"', 'Headline', 'Plans for every team', 24, 64, 342, 40, 30, 'Bold', solid(0.07, 0.09, 0.15)),
    text(frame, '#', 'Body', 'Start free and upgrade when your team grows. Cancel any time.', 24, 116, 342, 48, 13, 'Regular', solid(0.62, 0.64, 0.68)),
    node({ guid: G(), parentIndex: { guid: frame, position: '$' }, type: 'ROUNDED_RECTANGLE', name: 'Hero image', size: { x: 342, y: 200 }, transform: T(24, 184), cornerRadius: 12, fillPaints: [{ type: 'IMAGE', opacity: 1, visible: true, blendMode: 'NORMAL' }] }),
    node({ guid: btn, parentIndex: { guid: frame, position: '%' }, type: 'FRAME', name: 'Button / Primary', size: { x: 342, y: 36 }, transform: T(24, 408), cornerRadius: 8, fillPaints: solid(0.31, 0.27, 0.9), stackMode: 'HORIZONTAL', stackSpacing: 8, stackHorizontalPadding: 16, stackVerticalPadding: 8, stackPaddingRight: 16, stackPaddingBottom: 8 }),
    text(btn, '!', 'Label', 'Start free trial', 16, 8, 310, 20, 14, 'Semi Bold', solid(1, 1, 1)),
  ];
  const data = deflateSync(S.encodeMessage({ ...msg, nodeChanges: nodes }));
  const sch = deflateSync(encodeBinarySchema(schema));
  const head = buf.slice(0, 12);
  const out = new Uint8Array(12 + 4 + sch.length + 4 + data.length);
  out.set(head, 0); const v = new DataView(out.buffer);
  v.setUint32(12, sch.length, true); out.set(sch, 16); v.setUint32(16 + sch.length, data.length, true); out.set(data, 20 + sch.length);
  const meta = Buffer.from(JSON.stringify({ fileKey: 'TestFileKey123', pasteID: 1, dataType: 'scene' })).toString('base64');
  return `<meta charset="utf-8"><span data-metadata="<!--(figmeta)${meta}(/figmeta)-->"></span><span data-buffer="<!--(figma)${Buffer.from(out).toString('base64')}(/figma)-->"></span>`;
}
