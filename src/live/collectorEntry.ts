// Standalone page reader, published as /collector.js. A page-rendering service (Microlink) loads the
// page in its own browser, injects this file and calls window.__csCollect(), so the analysis has the
// same measurements (colours, sizes, layout, ticking timers) as the bookmarklet, without a bookmark.
import { collectPage } from './collect';

const TIMER = /\b\d{1,2}:\d{2}(:\d{2})?\b/;
const timers = (f: ReturnType<typeof collectPage>) => f.texts.filter((t) => TIMER.test(t.t)).map((t) => t.t).join('|');

(window as unknown as { __csCollect: () => Promise<unknown> }).__csCollect = async () => {
  const f = collectPage(document, window, location.href);
  const a = timers(f);
  await new Promise((r) => setTimeout(r, 1200));
  f.tickingTimer = !!a && a !== timers(collectPage(document, window, location.href));
  return f;
};
