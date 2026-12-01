// Getting flows from live sites: crawl from a start page, or record a journey the user clicks through.
// Both use the Reader extension in the user's own browser; every page is captured fresh.
import { capturePage, type Capture, type DeviceSize } from '../live/capture';
import { ask, normaliseUrl } from '../live/extension';
import { normUrl, GOAL_WORDS } from './model';

const SKIP = /\.(pdf|zip|jpe?g|png|gif|svg|webp|mp4|mp3|docx?|xlsx?|pptx?)(\?|$)|^(mailto|tel|javascript):|log ?out|sign ?out|unsubscribe/i;

/** Follows links within the start page's site (same host), goal-like links first, up to `max` pages. */
export async function crawlSite(start: string, size: DeviceSize, opts: { max: number; depth: number; scope?: string }, onProgress: (t: string) => void, stop: () => boolean): Promise<{ caps: Capture[]; failed: string[] }> {
  const first = new URL(normaliseUrl(start));
  const scope = opts.scope?.trim() || '';
  const caps: Capture[] = [], failed: string[] = [];
  const seen = new Set<string>([normUrl(first.href)]);
  const queue: { url: string; depth: number; score: number }[] = [{ url: first.href, depth: 0, score: 0 }];
  while (queue.length && caps.length < opts.max && !stop()) {
    queue.sort((a, b) => a.depth - b.depth || b.score - a.score);
    const next = queue.shift()!;
    onProgress(`Page ${caps.length + 1} of up to ${opts.max}: ${next.url.replace(/^https?:\/\//, '')}`);
    try {
      const c = await capturePage({ url: next.url }, [size], (t) => onProgress(`Page ${caps.length + 1}: ${t}`));
      caps.push(c);
      if (next.depth >= opts.depth) continue;
      for (const l of c.shots[0].facts.structure?.links ?? []) {
        let u: URL; try { u = new URL(l.href, next.url); } catch { continue; }
        const k = normUrl(u.href);
        if (u.host !== first.host || seen.has(k) || SKIP.test(u.href) || SKIP.test(l.text) || (scope && !u.pathname.startsWith(scope))) continue;
        seen.add(k);
        queue.push({ url: u.href, depth: next.depth + 1, score: (GOAL_WORDS.test(`${l.text} ${u.pathname}`) ? 2 : 0) + (l.text ? 0.5 : 0) });
      }
    } catch (e) { failed.push(`${next.url}: ${(e as Error).message}`); }
  }
  return { caps, failed };
}

export interface RecordedStep { url: string; title: string; via: { text: string; href: string; form: boolean } | null; t: number }
/** Opens the start page in a window; the user clicks through; resolves with the pages they reached when the window is closed or `finish()` is called. */
export function recordJourney(start: string, onSteps: (s: RecordedStep[]) => void): { done: Promise<RecordedStep[]>; finish: () => void } {
  const recId = `rec-${Date.now().toString(36)}`;
  let finishing = false;
  const done = (async () => {
    const r = await ask<{ ok?: boolean; error?: string }>('cs-reader-record', { url: normaliseUrl(start), recId }, 20000);
    if (r.error) throw new Error(r.error);
    for (;;) {
      await new Promise((res) => setTimeout(res, 1200));
      const s = await ask<{ steps?: RecordedStep[]; done?: boolean; error?: string }>(finishing ? 'cs-reader-record-stop' : 'cs-reader-record-status', { recId }, 15000);
      if (s.error && !s.steps) throw new Error(s.error);
      onSteps(s.steps ?? []);
      if (s.done) return s.steps ?? [];
    }
  })();
  return { done, finish: () => { finishing = true; } };
}

/** Captures each page of a recorded journey (fresh load, in the user's browser). */
export async function captureSteps(steps: RecordedStep[], size: DeviceSize, onProgress: (t: string) => void): Promise<{ caps: Capture[]; failed: string[] }> {
  const urls = [...new Map(steps.map((s) => [normUrl(s.url), s.url])).values()].slice(0, 20);
  const caps: Capture[] = [], failed: string[] = [];
  for (let i = 0; i < urls.length; i++) {
    onProgress(`Capturing page ${i + 1} of ${urls.length}…`);
    try { caps.push(await capturePage({ url: urls[i] }, [size])); } catch (e) { failed.push(`${urls[i]}: ${(e as Error).message}`); }
  }
  return { caps, failed };
}
