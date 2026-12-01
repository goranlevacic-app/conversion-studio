// Reads a live page from its address: Microlink (microlink.io) opens it in a real browser, injects our
// reader (collector.js, published with the app) and returns the page facts. The page address is sent to
// Microlink; nothing else is. Free use is limited per network per day; an API key lifts that.
import { sanitizeFacts, type PageFacts } from './facts';
import { PUBLIC_URL } from '../lib/share';

const KEY = 'cs-microlink/key/v1'; // outside backups and sync, like the Figma token
export const readReaderKey = () => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };
export const rememberReaderKey = (k: string | null) => { try { if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY); } catch { /* ignore */ } };

export const DEVICES = { desktop: { width: 1280, height: 900, isMobile: false }, phone: { width: 390, height: 844, isMobile: true } } as const;
export type ReaderDevice = keyof typeof DEVICES;

export class ReaderError extends Error { constructor(msg: string, public code = '') { super(msg); } }

export function normaliseUrl(raw: string): string {
  const t = raw.trim();
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); } catch { throw new ReaderError('Enter the page address, for example https://example.com/pricing'); }
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(u.hostname)) throw new ReaderError('Local and private addresses can’t be read from outside your network. Use the bookmark on that page instead.');
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw new ReaderError('Enter a public web address (https://…).');
  return u.toString();
}

/** Builds the request; exported for tests. */
export function readerRequest(url: string, device: ReaderDevice, key: string, base = PUBLIC_URL) {
  const v = DEVICES[device];
  const q = new URLSearchParams({
    url, meta: 'false', scripts: `${base}collector.js`,
    function: '({ page }) => page.evaluate(() => window.__csCollect())',
    'viewport.width': String(v.width), 'viewport.height': String(v.height), 'viewport.isMobile': String(v.isMobile), 'viewport.hasTouch': String(v.isMobile),
    waitForTimeout: '1500', // let late, script-rendered prices appear
  });
  return { href: `https://${key ? 'pro' : 'api'}.microlink.io/?${q}`, headers: key ? { 'x-api-key': key } : undefined };
}

export async function readLivePage(raw: string, device: ReaderDevice = 'desktop', key = readReaderKey()): Promise<PageFacts> {
  const url = normaliseUrl(raw);
  const req = readerRequest(url, device, key.trim());
  let res: Response;
  try { res = await fetch(req.href, { headers: req.headers }); }
  catch { throw new ReaderError('Couldn’t reach the page reader. Check your connection, or use the bookmark on the page instead.'); }
  let j: { status?: string; code?: string; message?: string; data?: { function?: { isFulfilled?: boolean; value?: unknown; error?: { message?: string } } } } = {};
  try { j = await res.json(); } catch { /* handled below */ }
  if (res.status === 429 || j.code === 'ERATE' || j.code === 'EFREEPLAN') throw new ReaderError('Today’s free page reads from your network are used up. Try again tomorrow, add a Microlink API key below, or use the bookmark on the page.', 'rate');
  if (res.status === 401 || res.status === 403 || j.code === 'EAUTH' || j.code === 'EINVALIDAPIKEY') throw new ReaderError('The Microlink API key was refused. Check it, or remove it to use the free reads.', 'auth');
  const fn = j.data?.function;
  if (j.status !== 'success' || !fn) throw new ReaderError(`The page couldn’t be opened${j.message ? `: ${j.message.slice(0, 160)}` : ''}. The site may block automated browsers; use the bookmark on the page instead.`, j.code ?? '');
  if (!fn.isFulfilled || !fn.value) throw new ReaderError(`The page opened but couldn’t be read${fn.error?.message ? ` (${fn.error.message.slice(0, 120)})` : ''}. Try again, or use the bookmark on the page.`);
  const facts = sanitizeFacts(fn.value);
  if (facts.texts.length < 5) throw new ReaderError('The page opened but showed almost no text: it may need a login, a cookie choice or a human check. Use the bookmark on the page instead.');
  return facts;
}
