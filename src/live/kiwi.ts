// Reads what Figma puts on the clipboard when you copy layers (Ctrl/Cmd+C).
// Figma writes HTML with two markers: <!--(figmeta)BASE64-JSON(/figmeta)--> (file key, and in current
// versions the selected node ids) and <!--(figma)BASE64(/figma)--> holding a "fig-kiwi" archive:
// 8-byte prelude + uint32 version, then length-prefixed chunks: [schema (raw deflate), scene (raw
// deflate or zstd)]. The schema travels with the data, so the scene is decoded by interpreting that
// schema (Evan Wallace's Kiwi format) without generating code: no eval, works under strict CSPs.
// The format is Figma's internal one and can change; every failure ends in a plain-language error.
import { ByteBuffer, decodeBinarySchema } from 'kiwi-schema';
import { inflateSync } from 'fflate';
import { decompress as zstd } from 'fzstd';

export interface FigmaClipMeta { fileKey: string | null; nodeIds: string[]; dataType?: string }
type Field = { name: string; type: string | null; isArray: boolean; value: number };
type Def = { name: string; kind: 'ENUM' | 'STRUCT' | 'MESSAGE'; fields: Field[] };

const b64 = (s: string) => { const bin = atob(s.replace(/\s+/g, '')); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };
const MARKS = { meta: /\(figmeta\)([A-Za-z0-9+/=\s]*?)\(\/figmeta\)/, data: /\(figma\)([A-Za-z0-9+/=\s]*?)\(\/figma\)/ };

export const isFigmaClipboard = (html: string) => MARKS.data.test(html) || MARKS.meta.test(html);

export function readFigmeta(html: string): FigmaClipMeta {
  const m = MARKS.meta.exec(html);
  if (!m) return { fileKey: null, nodeIds: [] };
  try {
    const j = JSON.parse(new TextDecoder().decode(b64(m[1])));
    const ids = typeof j.selectedNodeData === 'string' ? j.selectedNodeData.split(',').map((e: string) => e.split('|', 1)[0].trim()).filter((id: string) => /^\d+:\d+$/.test(id)) : [];
    return { fileKey: typeof j.fileKey === 'string' && /^[A-Za-z0-9]{10,}$/.test(j.fileKey) ? j.fileKey : null, nodeIds: ids.slice(0, 100), dataType: typeof j.dataType === 'string' ? j.dataType : undefined };
  } catch { return { fileKey: null, nodeIds: [] }; }
}

function chunks(buf: Uint8Array): Uint8Array[] {
  const prelude = String.fromCharCode(...buf.subarray(0, 8));
  if (!/^fig-(kiwi|jam\.|deck)$/.test(prelude)) throw new Error('This doesn’t look like Figma clipboard data.');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out: Uint8Array[] = []; let o = 12;
  while (o + 4 <= buf.length) { const n = dv.getUint32(o, true); o += 4; if (o + n > buf.length) break; out.push(buf.subarray(o, o + n)); o += n; }
  return out;
}
const unpack = (c: Uint8Array) => (c[0] === 0x28 && c[1] === 0xb5 && c[2] === 0x2f && c[3] === 0xfd ? zstd(c) : inflateSync(c));

/** Interprets a Kiwi message with a runtime schema. Skips the few huge fields we never use. */
function decoder(defs: Def[]) {
  const byName = new Map(defs.map((d) => [d.name, d]));
  const enums = new Map(defs.filter((d) => d.kind === 'ENUM').map((d) => [d.name, new Map(d.fields.map((f) => [f.value, f.name]))]));
  const fieldsById = new Map(defs.filter((d) => d.kind === 'MESSAGE').map((d) => [d.name, new Map(d.fields.map((f) => [f.value, f]))]));
  const one = (bb: ByteBuffer, type: string): unknown => {
    switch (type) {
      case 'bool': return !!bb.readByte();
      case 'byte': return bb.readByte();
      case 'int': return bb.readVarInt();
      case 'uint': return bb.readVarUint();
      case 'float': return bb.readVarFloat();
      case 'string': return bb.readString();
      case 'int64': return Number(bb.readVarInt64());
      case 'uint64': return Number(bb.readVarUint64());
    }
    const d = byName.get(type);
    if (!d) throw new Error(`Unknown type ${type}`);
    if (d.kind === 'ENUM') return enums.get(type)!.get(bb.readVarUint());
    return d.kind === 'STRUCT' ? struct(bb, d) : message(bb, d);
  };
  const value = (bb: ByteBuffer, f: Field): unknown => {
    if (!f.isArray) return one(bb, f.type!);
    if (f.type === 'byte') return bb.readByteArray();
    const n = bb.readVarUint(); const arr = new Array(n);
    for (let i = 0; i < n; i++) arr[i] = one(bb, f.type!);
    return arr;
  };
  const struct = (bb: ByteBuffer, d: Def) => { const r: Record<string, unknown> = {}; for (const f of d.fields) r[f.name] = value(bb, f); return r; };
  const message = (bb: ByteBuffer, d: Def) => {
    const r: Record<string, unknown> = {}; const fields = fieldsById.get(d.name)!;
    for (;;) {
      const id = bb.readVarUint(); if (id === 0) return r;
      const f = fields.get(id); if (!f) throw new Error(`Unknown field ${id} in ${d.name}`);
      r[f.name] = value(bb, f);
    }
  };
  return (bytes: Uint8Array, root = 'Message') => one(new ByteBuffer(bytes), root) as Record<string, unknown>;
}

export interface KiwiGUID { sessionID: number; localID: number }
/** A decoded Figma scene node. Only the fields we read are typed; everything else is ignored. */
export interface KNode {
  guid?: KiwiGUID; parentIndex?: { guid: KiwiGUID; position: string }; type?: string; name?: string; visible?: boolean; opacity?: number;
  size?: { x: number; y: number }; transform?: { m00: number; m01: number; m02: number; m10: number; m11: number; m12: number };
  fillPaints?: { type?: string; color?: { r: number; g: number; b: number; a: number }; opacity?: number; visible?: boolean }[];
  strokePaints?: { type?: string; visible?: boolean }[]; strokeWeight?: number;
  textData?: { characters?: string }; fontSize?: number; fontName?: { family?: string; style?: string };
  symbolData?: { symbolID?: KiwiGUID; symbolOverrides?: (KNode & { guidPath?: { guids?: KiwiGUID[] } })[] };
  derivedSymbolData?: (KNode & { guidPath?: { guids?: KiwiGUID[] } })[];
  overrideKey?: KiwiGUID; internalOnly?: boolean;
  componentPropRefs?: { defID?: KiwiGUID; componentPropNodeField?: string; isDeleted?: boolean }[];
  componentPropAssignments?: { defID?: KiwiGUID; value?: { boolValue?: boolean; textValue?: { characters?: string } } }[];
  prototypeInteractions?: { event?: { interactionType?: string }; actions?: { transitionNodeID?: KiwiGUID; connectionType?: string; navigationType?: string; connectionURL?: string }[]; isDeleted?: boolean }[];
  transitionNodeID?: KiwiGUID; prototypeStartingPoint?: { name?: string; position?: string };
}

/** Decodes Figma clipboard HTML into its flat list of nodes. */
export function decodeFigmaClipboard(html: string): { meta: FigmaClipMeta; nodes: KNode[] } {
  const meta = readFigmeta(html);
  const m = MARKS.data.exec(html);
  if (!m) throw new Error(meta.fileKey ? 'This paste only has a link to the Figma file, not the layers. Copy the frames again with Ctrl/Cmd+C in Figma (not “Copy link”).' : 'No Figma layers found in what you pasted. In Figma, select frames or a section and press Ctrl/Cmd+C.');
  let parts: Uint8Array[];
  try { parts = chunks(b64(m[1])); } catch (e) { throw new Error((e as Error).message || 'The Figma data is damaged. Copy it again.'); }
  if (parts.length < 2) throw new Error('The Figma data is incomplete. Copy it again.');
  try {
    const schema = decodeBinarySchema(unpack(parts[0])) as unknown as { definitions: Def[] };
    const msg = decoder(schema.definitions)(unpack(parts[1]));
    const nodes = (msg.nodeChanges as KNode[] | undefined) ?? [];
    if (!meta.fileKey && typeof msg.pasteFileKey === 'string') meta.fileKey = msg.pasteFileKey;
    return { meta, nodes };
  } catch {
    throw new Error('Figma’s clipboard format couldn’t be read (Figma may have changed it). Use a Figma link with a token instead.');
  }
}
