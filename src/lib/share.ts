// Share designs by link with no server: the design is compressed into the URL fragment
// (#share=…). Fragments are never sent to the web server, so the design stays between
// the people who have the link.

export const PUBLIC_URL = 'https://goranlevacic-app.github.io/conversion-studio/';
export type ShareKind = 'paywall' | 'cta';
export interface SharePayload { k: ShareKind; v: 1; d: unknown }

const b64url = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = (t: string) => {
  const s = atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};

async function pipe(bytes: Uint8Array, stream: { readable: ReadableStream; writable: WritableStream }) {
  const w = stream.writable.getWriter();
  w.write(bytes).catch(() => {}); w.close().catch(() => {});
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}
const canZip = () => typeof (globalThis as any).CompressionStream === 'function' && typeof Response !== 'undefined';

/** Encode a payload as a URL-safe token: "z…" = deflate-raw, "j…" = plain UTF-8 JSON. */
export async function encodeShare(payload: SharePayload): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(payload));
  if (canZip()) {
    try { return 'z' + b64url(await pipe(json, new (globalThis as any).CompressionStream('deflate-raw'))); } catch { /* fall through */ }
  }
  return 'j' + b64url(json);
}

export async function decodeShare(token: string): Promise<SharePayload | null> {
  try {
    const kind = token[0], body = fromB64url(token.slice(1));
    let bytes = body;
    if (kind === 'z') {
      if (typeof (globalThis as any).DecompressionStream !== 'function') return null;
      bytes = await pipe(body, new (globalThis as any).DecompressionStream('deflate-raw'));
    } else if (kind !== 'j') return null;
    const p = JSON.parse(new TextDecoder().decode(bytes));
    return p && (p.k === 'paywall' || p.k === 'cta') && p.v === 1 && p.d ? (p as SharePayload) : null;
  } catch { return null; }
}

/** The page to link to: this one when it's a normal web address, otherwise the public site. */
export function shareBase(): string {
  try {
    const { protocol, hostname, origin, pathname } = window.location;
    const inFrame = window.self !== window.top;
    if (!inFrame && (protocol === 'https:' || protocol === 'http:') && (/github\.io$/.test(hostname) || hostname === 'localhost' || hostname === '127.0.0.1')) return origin + pathname;
  } catch { /* ignore */ }
  return PUBLIC_URL;
}

export async function makeShareLink(kind: ShareKind, data: unknown): Promise<string> {
  return `${shareBase()}#share=${await encodeShare({ k: kind, v: 1, d: data })}`;
}

export async function readShareFromLocation(): Promise<SharePayload | null> {
  const m = /[#&]share=([A-Za-z0-9_-]+)/.exec(window.location.hash);
  return m ? decodeShare(m[1]) : null;
}

export function clearShareFromLocation() {
  try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* ignore */ }
}
