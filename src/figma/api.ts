// Figma's REST API, used only with a personal access token the user enters (kept in this browser).
// A paste carries layers but not image bytes, and no rendering by Figma; with a token and the file key
// from the clipboard, image fills are fetched by hash and Figma renders the pasted frame for comparison.
const KEY = 'conversion-studio/figma-token/v1';
const API = 'https://api.figma.com/v1';

export const figmaToken = () => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };
export function setFigmaToken(t: string) { try { if (t.trim()) localStorage.setItem(KEY, t.trim()); else localStorage.removeItem(KEY); } catch { /* storage off */ } }

async function get<T>(path: string, token: string): Promise<T> {
  const r = await fetch(`${API}${path}`, { headers: { 'X-Figma-Token': token } });
  if (r.status === 403) throw new Error('Figma refused the token (403): check it, and that it can read this file.');
  if (r.status === 404) throw new Error('Figma couldn’t find the file (404): the token’s account may not have access to it.');
  if (r.status === 429) throw new Error('Figma’s rate limit was reached (429): try again in a minute.');
  if (!r.ok) throw new Error(`Figma answered ${r.status}.`);
  return r.json() as Promise<T>;
}

/** URLs of every image fill in the file, by image hash. */
export async function imageFillUrls(fileKey: string, token: string): Promise<Record<string, string>> {
  const j = await get<{ meta?: { images?: Record<string, string> } }>(`/files/${encodeURIComponent(fileKey)}/images`, token);
  return j.meta?.images ?? {};
}
/** Figma's own PNG rendering of nodes (scale 1), by node id. */
export async function renderNodes(fileKey: string, ids: string[], token: string): Promise<Record<string, string | null>> {
  const j = await get<{ images?: Record<string, string | null>; err?: string | null }>(`/images/${encodeURIComponent(fileKey)}?ids=${encodeURIComponent(ids.join(','))}&format=png&scale=1`, token);
  if (j.err) throw new Error(`Figma couldn’t render the frame: ${j.err}`);
  return j.images ?? {};
}
/** Reads an image into a data URL; null where the host doesn't allow it to be read from a page. */
export async function asDataUrl(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { mode: 'cors' }); if (!r.ok) return null;
    const b = await r.blob(); if (!/^image\/(png|jpeg|gif|webp)$/.test(b.type)) return null;
    return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = () => res(null); fr.readAsDataURL(b); });
  } catch { return null; }
}
