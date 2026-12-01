// Talks to the Conversion Studio Reader extension (extension/). The extension's bridge marks the
// page with data-cs-reader="<version>" and relays requests: it opens the page in a small window of
// the user's own browser, runs the reader (collector.js) and returns the facts. Nothing leaves the browser.
import { sanitizeFacts, type PageFacts } from './facts';

export type ReaderDevice = 'desktop' | 'phone';
export const extensionVersion = (): string | null => (typeof document === 'undefined' ? null : document.documentElement.getAttribute('data-cs-reader'));
export const EXTENSION_ZIP = 'conversion-studio-reader.zip';

export function normaliseUrl(raw: string): string {
  const t = raw.trim();
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); } catch { throw new Error('Enter the page address, for example https://example.com/pricing'); }
  if (!/^https?:$/.test(u.protocol) || !(u.hostname.includes('.') || u.hostname === 'localhost')) throw new Error('Enter a web address (https://…).');
  return u.toString();
}

let seq = 0;
export function readWithExtension(raw: string, device: ReaderDevice = 'desktop', timeoutMs = 60000): Promise<PageFacts> {
  const url = normaliseUrl(raw);
  if (!extensionVersion()) return Promise.reject(new Error('The Conversion Studio Reader extension isn’t installed in this browser.'));
  const id = `r${Date.now()}-${++seq}`;
  return new Promise((resolve, reject) => {
    const done = (fn: () => void) => { window.removeEventListener('message', on); clearTimeout(t); fn(); };
    const on = (e: MessageEvent) => {
      const m = e.data;
      if (e.source !== window || !m || m.type !== 'cs-reader-response' || m.id !== id) return;
      if (m.error) done(() => reject(new Error(String(m.error).slice(0, 240))));
      else done(() => { try { const f = sanitizeFacts(m.facts); if (f.texts.length < 5) throw new Error('The page opened but showed almost no text: it may need a login, a cookie choice or a human check. Open it, get past that, then use the bookmark.'); resolve(f); } catch (err) { reject(err); } });
    };
    const t = setTimeout(() => done(() => reject(new Error('The page took too long to load. Try again, or use the bookmark on the page.'))), timeoutMs);
    window.addEventListener('message', on);
    window.postMessage({ type: 'cs-reader-request', id, url, device }, location.origin);
  });
}
