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
/** Sends a request through the extension's bridge and waits for its answer (progress messages along the way). */
export function ask<T>(type: 'cs-reader-request' | 'cs-reader-capture' | 'cs-reader-tabs' | 'cs-reader-live' | 'cs-reader-record' | 'cs-reader-record-status' | 'cs-reader-record-stop' | 'cs-reader-analytics-set' | 'cs-reader-analytics-status' | 'cs-reader-analytics-clear' | 'cs-reader-analytics-query', payload: Record<string, unknown>, timeoutMs: number, onProgress?: (text: string) => void): Promise<T> {
  if (!extensionVersion()) return Promise.reject(new Error('The Conversion Studio Reader extension isn’t installed in this browser.'));
  const id = `r${Date.now()}-${++seq}`;
  return new Promise((resolve, reject) => {
    const done = (fn: () => void) => { window.removeEventListener('message', on); clearTimeout(t); fn(); };
    const on = (e: MessageEvent) => {
      const m = e.data;
      if (e.source !== window || !m || m.id !== id) return;
      if (m.type === 'cs-reader-progress') { onProgress?.(String(m.text)); return; }
      if (m.type !== 'cs-reader-response') return;
      if (m.error && !m.shots?.length) done(() => reject(new Error(String(m.error).slice(0, 240))));
      else done(() => resolve(m as T));
    };
    const t = setTimeout(() => done(() => reject(new Error('The page took too long. Try again, or capture fewer sizes.'))), timeoutMs);
    window.addEventListener('message', on);
    window.postMessage({ type, id, ...payload }, location.origin);
  });
}

export async function readWithExtension(raw: string, device: ReaderDevice = 'desktop', timeoutMs = 60000): Promise<PageFacts> {
  const url = normaliseUrl(raw);
  const m = await ask<{ facts: unknown }>('cs-reader-request', { url, device }, timeoutMs);
  const f = sanitizeFacts(m.facts);
  if (f.texts.length < 5) throw new Error('The page opened but showed almost no text: it may need a login, a cookie choice or a human check. Open it, get past that, then capture it from the open tab.');
  return f;
}

/** Major version of the installed extension (captures need 2+). */
export const extensionMajor = () => Number((extensionVersion() ?? '0').split('.')[0]) || 0;

/** Installed extension is at least this version (e.g. atLeast(2, 4)). */
export const extensionAtLeast = (major: number, minor: number) => { const [a, b] = (extensionVersion() ?? '0.0').split('.').map(Number); return a > major || (a === major && (b || 0) >= minor); };
