// Conversion Studio Reader. Acts only on requests from the Conversion Studio app (via bridge.js).
//  - read:    open a page in a small window, run the reader (collector.js), return the facts.
//  - capture: render a page at real device sizes with the DevTools protocol (the one Puppeteer and
//             Playwright use): device metrics, mobile user agent and touch, a fresh load per device,
//             lazy content scrolled in, a full-page screenshot and the reader's measurements per device.
//             Or capture a tab the user already has open (after logging in or triggering a paywall).
//  - tabs:    list open tabs for that choice.
//  - analytics-*: keeps a PostHog personal API key in the extension (the app never reads it back) and
//             runs read-only queries against that PostHog project for the app.
const APP = /^https:\/\/goranlevacic-app\.github\.io\/conversion-studio\/|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//;
const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
};
const MAX_H = 6000; // CSS px captured per device; longer pages are cut and marked
// Registered before any page script runs: Core Web Vitals-style lab metrics from the browser's own observers.
const PERF_SCRIPT = `(()=>{if(window.__csPerf)return;const P=window.__csPerf={lcp:0,lcpEl:null,cls:0,shifts:[],long:0,longCount:0};
try{new PerformanceObserver(l=>{for(const e of l.getEntries()){P.lcp=e.renderTime||e.loadTime||e.startTime;try{const r=e.element&&e.element.getBoundingClientRect();if(r)P.lcpEl={x:Math.round(r.left+scrollX),y:Math.round(r.top+scrollY),w:Math.round(r.width),h:Math.round(r.height),tag:e.element.tagName}}catch(_){}}}).observe({type:'largest-contentful-paint',buffered:true})}catch(e){}
try{new PerformanceObserver(l=>{for(const e of l.getEntries()){if(e.hadRecentInput)continue;P.cls+=e.value;if(P.shifts.length<8)P.shifts.push({v:+e.value.toFixed(4),t:Math.round(e.startTime),rects:(e.sources||[]).slice(0,3).map(s=>{const r=s.currentRect;return{x:Math.round(r.x+scrollX),y:Math.round(r.y+scrollY),w:Math.round(r.width),h:Math.round(r.height)}})})}}).observe({type:'layout-shift',buffered:true})}catch(e){}
try{new PerformanceObserver(l=>{for(const e of l.getEntries()){P.longCount++;P.long+=Math.max(0,e.duration-50)}}).observe({type:'longtask',buffered:true})}catch(e){}})()`;
const READ_PERF = `(()=>{const P=window.__csPerf||{};const n=performance.getEntriesByType('navigation')[0]||{};const fcp=(performance.getEntriesByName('first-contentful-paint')[0]||{}).startTime||0;const res=performance.getEntriesByType('resource');
return JSON.stringify({lcp:Math.round(P.lcp||0),lcpEl:P.lcpEl||null,cls:+(P.cls||0).toFixed(4),shifts:P.shifts||[],tbt:Math.round(P.long||0),longTasks:P.longCount||0,fcp:Math.round(fcp),ttfb:Math.round(n.responseStart||0),dcl:Math.round(n.domContentLoadedEventEnd||0),load:Math.round(n.loadEventEnd||0),requests:res.length+1,bytes:res.reduce((a,r)=>a+(r.transferSize||0),n.transferSize||0),images:res.filter(r=>r.initiatorType==='img').length,observed:!!window.__csPerf})})()`;
// Keyboard pass: one Tab press at a time, recording where focus goes and whether it can be seen.
const FOCUS_INFO = `(()=>{const el=document.activeElement;if(!el||el===document.body||el===document.documentElement)return JSON.stringify({body:true});
const props=['outlineStyle','outlineWidth','outlineColor','boxShadow','backgroundColor','borderTopColor','color','textDecorationLine'];
const st=getComputedStyle(el);const on=props.map(p=>st[p]).join('|');el.blur();const off=props.map(p=>getComputedStyle(el)[p]).join('|');el.focus({preventScroll:true});
const r=el.getBoundingClientRect();const name=(el.getAttribute('aria-label')||el.innerText||el.value||el.getAttribute('title')||el.getAttribute('placeholder')||el.getAttribute('alt')||'').replace(/\\s+/g,' ').trim().slice(0,60);
return JSON.stringify({tag:el.tagName.toLowerCase(),name,box:{x:Math.round(r.left+scrollX),y:Math.round(r.top+scrollY),w:Math.round(r.width),h:Math.round(r.height)},visible:on!==off,size:r.width>0&&r.height>0,tabindex:+(el.getAttribute('tabindex')||0)})})()`;
const COUNT_FOCUSABLE = `(()=>{const els=[...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary,[tabindex]')].filter(e=>e.getAttribute('tabindex')!=='-1'&&!e.disabled&&e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden');return JSON.stringify({focusable:els.length,positive:els.filter(e=>+e.getAttribute('tabindex')>0).length})})()`;
async function keyboardPass(c) {
  const ev = async (expression) => JSON.parse((await c.send('Runtime.evaluate', { expression, returnByValue: true })).result.value);
  await c.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await c.send('Runtime.evaluate', { expression: 'window.scrollTo(0,0);document.activeElement&&document.activeElement.blur&&document.activeElement.blur()' });
  const steps = []; let cycled = false, trapped = false;
  for (let i = 0; i < 60; i++) {
    for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
    await wait(40);
    const f = await ev(FOCUS_INFO);
    if (f.body) { if (steps.length) { cycled = true; break; } continue; }
    const prev = steps[steps.length - 1];
    if (prev && prev.box.x === f.box.x && prev.box.y === f.box.y && prev.name === f.name && prev.tag === f.tag) { trapped = steps.length > 2 && steps.slice(-3).every((x) => x.name === f.name); if (trapped) break; }
    if (steps.length && steps[0].box.x === f.box.x && steps[0].box.y === f.box.y && steps[0].name === f.name) { cycled = true; break; }
    steps.push(f);
  }
  const counts = await ev(COUNT_FOCUSABLE);
  await c.send('Runtime.evaluate', { expression: 'window.scrollTo(0,0)' }).catch(() => {});
  return { steps, cycled, trapped, ...counts, limit: 60 };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ read (v1)
const loaded = (tabId, timeoutMs) => new Promise((resolve) => {
  let done = false;
  const finish = (ok) => { if (done) return; done = true; chrome.tabs.onUpdated.removeListener(on); clearTimeout(t); resolve(ok); };
  const on = (id, info) => { if (id === tabId && info.status === 'complete') finish(true); };
  const t = setTimeout(() => finish(false), timeoutMs);
  chrome.tabs.onUpdated.addListener(on);
  chrome.tabs.get(tabId).then((tab) => { if (tab.status === 'complete' && tab.url && tab.url !== 'about:blank') finish(true); }).catch(() => finish(false));
});
const checkUrl = (url) => { let u; try { u = new URL(url); } catch { return null; } return /^https?:$/.test(u.protocol) ? u : null; };
// Chrome's "Cannot access…" covers three different causes; each gets the words that let the user act on it.
const SITE_ACCESS = 'Chrome isn’t letting the Reader extension read this site. Open chrome://extensions, choose Details under Conversion Studio Reader, and set Site access to “On all sites”. Then try again.';
const readable = (e) => {
  const m = String((e && e.message) || e || '');
  if (/chrome-error:\/\//i.test(m)) return 'The page didn’t load: Chrome showed its own error page (the site may be down, blocked on this network, or refusing the connection).';
  if (/must request permission|Cannot access contents of the page|ExtensionsSettings policy/i.test(m)) return /policy/i.test(m) ? 'Your organisation’s Chrome policy blocks extensions on this site.' : SITE_ACCESS;
  if (/Cannot access a chrome|chrome:\/\/|webstore|extensions gallery|chrome-extension:\/\//i.test(m)) return 'This page can’t be read by extensions (browser pages and the Chrome Web Store are protected).';
  if (/Cannot access contents of url "(about:blank|data:)/i.test(m)) return 'The page went blank while it was being read (it may have reloaded or redirected). Try again.';
  return m.slice(0, 200);
};
/** Whether Chrome lets the extension read this address (Site access can be limited to “On click” or some sites). */
const canRead = (url) => chrome.permissions.contains({ origins: [new URL(url).origin + '/*'] }).catch(() => true);

const timed = (p, ms, what) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error(`The page stopped responding (${what}).`)), ms))]);
async function collect(tabId) {
  await timed(chrome.scripting.executeScript({ target: { tabId }, files: ['collector.js'] }), 30000, 'reading the page');
  const [res] = await timed(chrome.scripting.executeScript({ target: { tabId }, func: () => window.__csCollect() }), 30000, 'reading the page');
  return res && res.result;
}

async function read(url, device) {
  const u = checkUrl(url); if (!u) return { error: 'Only http(s) pages can be read.' };
  const size = device === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 900 };
  const win = await chrome.windows.create({ url: u.href, type: 'popup', focused: false, width: size.width + 16, height: size.height + 88 });
  const tabId = win.tabs[0].id;
  try {
    const ok = await loaded(tabId, 30000);
    await wait(ok ? 1500 : 0);
    const facts = await collect(tabId);
    return facts ? { facts, partial: !ok } : { error: 'The page opened but couldn’t be read.' };
  } catch (e) { return { error: `The page couldn’t be read: ${readable(e)}` }; }
  finally { chrome.windows.remove(win.id).catch(() => {}); }
}

// ------------------------------------------------------------------ capture (v2)
// Why Chrome stopped the capture, in words the user can act on.
const detachText = (reason) => reason === 'canceled_by_user'
  ? 'Capture stopped because the “Conversion Studio Reader started debugging this browser” bar was cancelled. Leave that bar alone; it closes by itself when the capture ends.'
  : reason === 'target_closed'
    ? 'Capture stopped because the capture window was closed, or the page replaced or crashed its own tab.'
    : `Capture stopped because Chrome disconnected it (${reason}).`;
const CRASH_TEXT = 'The page crashed while it was being captured (heavy pages can run out of memory at large sizes).';
function cdp(tabId) {
  const target = { tabId };
  const waiters = [];
  const onEvent = (src, method, params) => { if (src.tabId !== tabId) return; for (const w of [...waiters]) if (w.method === method) { waiters.splice(waiters.indexOf(w), 1); w.resolve(params); } };
  let detached = false, crashed = false;
  // Commands in flight are failed at once when the page crashes or Chrome disconnects (a crashed page
  // never answers), and none waits longer than a minute.
  const inflight = new Set();
  const failAll = (err) => { for (const r of [...inflight]) r(err); inflight.clear(); for (const w of waiters.splice(0)) w.reject(err); };
  const onEvent2 = (src, method) => { if (src.tabId === tabId && method === 'Inspector.targetCrashed') { crashed = true; failAll(new Error(CRASH_TEXT)); } };
  const onDetach = (src, reason) => { if (src.tabId === tabId) { detached = reason || 'unknown'; failAll(new Error(detachText(detached))); } };
  return {
    get detached() { return detached; },
    get crashed() { return crashed; },
    async attach() { await chrome.debugger.attach(target, '1.3'); chrome.debugger.onEvent.addListener(onEvent); chrome.debugger.onEvent.addListener(onEvent2); chrome.debugger.onDetach.addListener(onDetach); },
    send: (method, params = {}, ms = 60000) => {
      if (detached) return Promise.reject(new Error(detachText(detached)));
      if (crashed) return Promise.reject(new Error(CRASH_TEXT));
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => { inflight.delete(reject); reject(new Error(`The page stopped responding (${method} took over ${Math.round(ms / 1000)} s).`)); }, ms);
        inflight.add(reject);
        chrome.debugger.sendCommand(target, method, params).then((v) => { clearTimeout(t); inflight.delete(reject); resolve(v); }, (e) => { clearTimeout(t); inflight.delete(reject); reject(detached ? new Error(detachText(detached)) : crashed ? new Error(CRASH_TEXT) : e); });
      });
    },
    once: (method, ms) => new Promise((resolve, reject) => { const w = { method, resolve, reject }; waiters.push(w); setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); resolve(null); } }, ms); }),
    async detach() { chrome.debugger.onEvent.removeListener(onEvent); chrome.debugger.onEvent.removeListener(onEvent2); chrome.debugger.onDetach.removeListener(onDetach); if (!detached) await chrome.debugger.detach(target).catch(() => {}); },
  };
}

// Optimised preview: fixes applied to the live page before it is measured again. The app sends patch
// ids only; the code is fixed here. Each fix changes styles in the page (never sends anything).
const PATCH_FN = String.raw`(ids, mobile) => {
  const on = new Set(ids), done = {};
  const note = (k) => { done[k] = (done[k] || 0) + 1; };
  const css = [];
  const rgb = (s) => { const m = /rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/.exec(s || ''); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const st = getComputedStyle(e); if (st.backgroundImage && st.backgroundImage !== 'none') return null; const c = rgb(st.backgroundColor); if (c && c[3] > 0.9) return c; } return [255, 255, 255, 1]; };
  const texty = [...document.querySelectorAll('body *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && e.getClientRects().length);
  if (on.has('contrast')) for (const e of texty.slice(0, 3000)) {
    const st = getComputedStyle(e), fg = rgb(st.color), bg = bgOf(e); if (!fg || !bg) continue;
    const size = parseFloat(st.fontSize), need = size >= 24 || (size >= 18.66 && +st.fontWeight >= 700) ? 3 : 4.5;
    if (ratio(fg, bg) >= need) continue;
    const t = lum(bg) > 0.18 ? [0, 0, 0] : [255, 255, 255];
    for (let k = 0.05; k <= 1.001; k += 0.05) { const c = fg.map((v, i) => i < 3 ? Math.round(v + (t[i] - v) * k) : 1); if (ratio(c, bg) >= need + 0.05) { e.style.setProperty('color', 'rgb(' + c.slice(0, 3).join(',') + ')', 'important'); note('contrast'); break; } }
  }
  if (on.has('text')) for (const e of [...texty, ...document.querySelectorAll('input,select,textarea')].slice(0, 3000)) {
    const st = getComputedStyle(e), size = parseFloat(st.fontSize), field = /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName);
    const min = field && mobile ? 16 : mobile && /^(P|LI|TD|DD|LABEL|BLOCKQUOTE)$/.test(e.tagName) ? 16 : 12;
    if (size < min) { e.style.setProperty('font-size', min + 'px', 'important'); note('text'); }
  }
  if (on.has('measure')) { css.push('p,li,dd,blockquote{max-width:70ch}'); note('measure'); }
  if (on.has('focus')) { css.push(':focus-visible{outline:3px solid #4f46e5 !important;outline-offset:2px !important}'); note('focus'); }
  if (on.has('targets') && mobile) for (const e of document.querySelectorAll('a[href],button,[role=button],input[type=checkbox],input[type=radio],select,summary')) {
    const r = e.getBoundingClientRect(); if (!r.width || r.height >= 44) continue;
    const p = e.parentElement; if (e.tagName === 'A' && p && /^(P|LI|SPAN|TD)$/.test(p.tagName) && p.textContent.trim().length > e.textContent.trim().length + 20) continue; // links inside sentences
    e.style.setProperty('min-height', '44px', 'important'); if (getComputedStyle(e).display === 'inline') e.style.setProperty('display', 'inline-flex', 'important'); e.style.setProperty('align-items', 'center', 'important'); note('targets');
  }
  if (on.has('prechecked')) for (const e of document.querySelectorAll('input[type=checkbox]:checked')) { const l = (e.labels && e.labels[0] ? e.labels[0].textContent : e.closest('label')?.textContent || '') || ''; if (/insur|warrant|protect|donat|add[- ]?on|extra|premium|priority|gift wrap|newsletter|offers|partners/i.test(l) && !/remember|terms|agree/i.test(l)) { e.checked = false; note('prechecked'); } }
  if (on.has('overlay')) for (const e of document.querySelectorAll('body *')) { const st = getComputedStyle(e); if (st.position !== 'fixed' && st.position !== 'sticky') continue; const r = e.getBoundingClientRect(); if (r.width * r.height < innerWidth * innerHeight * 0.12 || r.top < 2 && r.height < 120) continue; if (/cookie|consent|newsletter|subscribe|offer|discount|sign up for|download (our|the) app/i.test(e.textContent || '')) { e.style.setProperty('display', 'none', 'important'); note('overlay'); } }
  if (on.has('lang') && !document.documentElement.lang) { document.documentElement.lang = 'en'; note('lang'); }
  if (css.length) { const s = document.createElement('style'); s.textContent = css.join("\n"); document.head.appendChild(s); }
  return JSON.stringify(done);
}`;


// A frozen copy of the page for the design canvas: the rendered DOM with scripts removed, every
// address made absolute, styles kept (inline sheets as their live rules), and each element stamped
// with data-cs-id. map[n] is a CSS selector for element n on the live page, so canvas edits can be
// applied to the real page for a re-capture.
const SNAPSHOT_FN = String.raw`(() => {
  const MAX = 6000000, doc = document, base = location.href;
  const abs = (u) => { try { return u ? new URL(u, base).href : u; } catch { return u; } };
  const absSet = (v) => v ? v.split(',').map((p) => { const t = p.trim().split(/\s+/); t[0] = abs(t[0]); return t.join(' '); }).join(', ') : v;
  const absCss = (t) => t.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => /^(data:|#)/.test(u) ? m : 'url("' + abs(u) + '")');
  const esc = (v) => (window.CSS && CSS.escape) ? CSS.escape(v) : v.replace(/[^\w-]/g, '\\$&');
  const selOf = (el) => {
    if (el === doc.documentElement) return 'html';
    if (el.id && doc.querySelectorAll('#' + esc(el.id)).length === 1) return '#' + esc(el.id);
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && e !== doc.documentElement; e = e.parentElement) {
      if (e.id && doc.querySelectorAll('#' + esc(e.id)).length === 1) { parts.unshift('#' + esc(e.id)); return parts.join(' > '); }
      let i = 1; for (let s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === e.tagName) i++;
      parts.unshift(e.tagName.toLowerCase() + ':nth-of-type(' + i + ')');
    }
    return 'html > ' + parts.join(' > ');
  };
  // Live rules of inline style sheets (CSS-in-JS inserts rules without text) and adopted sheets.
  const sheetText = (sh) => { try { return Array.from(sh.cssRules).map((r) => r.cssText).join('\n'); } catch { return null; } };
  const live = new Map();
  for (const sh of Array.from(doc.styleSheets)) if (sh.ownerNode && sh.ownerNode.tagName === 'STYLE') { const t = sheetText(sh); if (t != null) live.set(sh.ownerNode, t); }
  const adopted = (doc.adoptedStyleSheets || []).map(sheetText).filter(Boolean).join('\n');
  const map = [];
  const all = doc.body ? [doc.documentElement, ...doc.documentElement.querySelectorAll('*')] : [];
  all.forEach((el, i) => { el.setAttribute('data-cs-id', String(i)); map[i] = selOf(el); });
  const clone = doc.documentElement.cloneNode(true);
  all.forEach((el) => el.removeAttribute('data-cs-id'));
  const cAll = [clone, ...clone.querySelectorAll('*')];
  const origById = new Map(all.map((el, i) => [String(i), el]));
  for (const el of cAll) {
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'NOSCRIPT' || (tag === 'LINK' && /preload|modulepreload|prefetch/i.test(el.getAttribute('rel') || ''))) { el.remove(); continue; }
    for (const a of Array.from(el.attributes)) if (/^on/i.test(a.name) || (/^(href|src|action|formaction)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
    for (const a of ['src', 'href', 'poster', 'action']) if (el.hasAttribute(a) && tag !== 'A') el.setAttribute(a, abs(el.getAttribute(a)));
    if (tag === 'A' && el.hasAttribute('href')) el.setAttribute('href', abs(el.getAttribute('href')));
    if (el.hasAttribute('srcset')) el.setAttribute('srcset', absSet(el.getAttribute('srcset')));
    if (el.hasAttribute('style')) el.setAttribute('style', absCss(el.getAttribute('style')));
    const orig = origById.get(el.getAttribute('data-cs-id'));
    if (tag === 'STYLE' && orig && live.has(orig)) el.textContent = absCss(live.get(orig));
    if ((tag === 'INPUT' || tag === 'TEXTAREA') && orig) { if (orig.type === 'checkbox' || orig.type === 'radio') { if (orig.checked) el.setAttribute('checked', ''); else el.removeAttribute('checked'); } else if (tag === 'INPUT') el.setAttribute('value', orig.value); else el.textContent = orig.value; }
    if (tag === 'IMG' && orig && orig.currentSrc && !el.getAttribute('src')) el.setAttribute('src', orig.currentSrc);
    if (tag === 'IMG') el.removeAttribute('loading');
    if (tag === 'CANVAS' && orig) { try { const img = doc.createElement('img'); img.src = orig.toDataURL(); img.setAttribute('style', el.getAttribute('style') || ''); img.width = orig.width; img.height = orig.height; img.setAttribute('data-cs-id', el.getAttribute('data-cs-id')); el.replaceWith(img); } catch {} }
    if (tag === 'IFRAME' && orig) { const r = orig.getBoundingClientRect(); const ph = doc.createElement('div'); ph.setAttribute('data-cs-id', el.getAttribute('data-cs-id')); ph.setAttribute('data-cs-frame', ''); ph.setAttribute('style', 'display:block;width:' + Math.round(r.width) + 'px;height:' + Math.round(r.height) + 'px;background:repeating-linear-gradient(45deg,#e5e7eb 0 8px,#f3f4f6 8px 16px);'); el.replaceWith(ph); }
  }
  const head = clone.querySelector('head') || clone.insertBefore(doc.createElement('head'), clone.firstChild);
  for (const b of Array.from(head.querySelectorAll('base'))) b.remove();
  const b = doc.createElement('base'); b.setAttribute('href', base); head.insertBefore(b, head.firstChild);
  if (adopted) { const st = doc.createElement('style'); st.setAttribute('data-cs-adopted', ''); st.textContent = absCss(adopted); head.appendChild(st); }
  const html = '<!doctype html>\n' + clone.outerHTML;
  return JSON.stringify(html.length > MAX ? { error: 'The page is too large to keep an editable copy (' + Math.round(html.length / 1e6) + ' MB).', count: map.length } : { html, map, count: map.length });
})()`;

// Canvas edits applied to the live page before a re-capture: styles per selector, text, hiding.
const EDIT_FN = String.raw`(edits) => {
  const out = { applied: 0, missing: 0 };
  const css = [];
  for (const e of edits) {
    let el = null; try { el = document.querySelector(e.sel); } catch {}
    if (!el) { out.missing++; continue; }
    el.setAttribute('data-cs-edit', String(out.applied));
    const decl = Object.entries(e.styles || {}).map(([k, v]) => k + ':' + v + ' !important').join(';');
    if (decl) css.push('[data-cs-edit="' + out.applied + '"]{' + decl + '}');
    if (typeof e.text === 'string' && el.children.length === 0) el.textContent = e.text;
    if (e.hide) css.push('[data-cs-edit="' + out.applied + '"]{display:none !important}');
    if (e.duplicate) { const c = el.cloneNode(true); c.removeAttribute('id'); el.after(c); }
    out.applied++;
  }
  const st = document.createElement('style'); st.setAttribute('data-cs-edits', ''); st.textContent = css.join('\n'); document.head.appendChild(st);
  return JSON.stringify(out);
}`;


// Cookie banners. A fresh browser (always the case for hosted capture) sees the consent banner, which
// would cover the page in every screenshot. Chooses "reject" / "necessary only" when such a button is
// found, never "accept", and reports what it did; a banner with no reject button is left in place.
const CONSENT_LIB = `
const COOKIE=/cookie|consent|privacy|gdpr|datenschutz|tracking|rgpd|privacidad|cookies/i;
const REJECT=/^\\s*(reject|decline|deny|refuse|disagree|ablehnen|alle ablehnen|nur notwendige|refuser|tout refuser|continuer sans accepter|rifiuta|rechazar|weigeren|odbij|odrzuć|avvisa|afvis)( all| alle| tout| todo| tutti| optional| non-essential| additional)?( cookies)?\\s*$|^\\s*(use |accept |allow )?(only |strictly )?(necessary|essential|required)( cookies)?( only)?\\s*$|^\\s*continue without (accepting|agreeing)\\s*$/i;
const KNOWN=[['OneTrust','#onetrust-reject-all-handler'],['Cookiebot','#CybotCookiebotDialogBodyButtonDecline'],['Didomi','#didomi-notice-disagree-button'],['TrustArc','#truste-consent-required'],['CookieYes','.cky-btn-reject'],['Complianz','.cmplz-deny'],['Cookie Consent','.cc-deny'],['Usercentrics','[data-testid="uc-deny-all-button"]'],['Amazon','#sp-cc-rejectall-link'],['Osano','.osano-cm-denyAll'],['Termly','[data-tid="banner-decline"]'],['Iubenda','.iubenda-cs-reject-btn']];
const roots=[document];for(const e of document.querySelectorAll('*'))if(e.shadowRoot)roots.push(e.shadowRoot);
const vis=(e)=>{const r=e.getBoundingClientRect();const st=getComputedStyle(e);return r.width>2&&r.height>2&&st.visibility!=='hidden'&&st.display!=='none'&&+st.opacity>0.05};
const banner=()=>{for(const root of roots)for(const e of root.querySelectorAll('div,section,aside,dialog,form,[role=dialog],[role=alertdialog],[role=region]')){const st=getComputedStyle(e);if(st.position!=='fixed'&&st.position!=='sticky'&&e.tagName!=='DIALOG')continue;if(!vis(e))continue;const t=(e.innerText||'').slice(0,4000);if(COOKIE.test(t)&&t.length>40)return e}return null};
const name=(e)=>(e.innerText||e.value||e.getAttribute('aria-label')||'').trim().replace(/\\s+/g,' ').slice(0,60);
let hit=null;
for(const [cmp,sel] of KNOWN){for(const root of roots){const e=root.querySelector(sel);if(e&&vis(e)){hit={e,cmp};break}}if(hit)break}
if(!hit){for(const root of roots){for(const e of root.querySelectorAll('button,a,[role=button],input[type=button],input[type=submit]')){if(!vis(e)||!REJECT.test(name(e)))continue;let p=e,ok=false;for(let i=0;i<10&&p;i++){p=p.parentElement||(p.getRootNode()&&p.getRootNode().host);if(p&&COOKIE.test((p.innerText||'').slice(0,3000))){ok=true;break}}if(ok){hit={e,cmp:null};break}}if(hit)break}}`;
// Clicks after returning, so a banner that reloads the page can't swallow the answer.
const CONSENT_FN = `(()=>{${CONSENT_LIB}
const before=banner();
if(!hit)return JSON.stringify(before?{action:'left',cmp:null,label:null}:null);
const label=name(hit.e);setTimeout(()=>hit.e.click(),0);
return JSON.stringify({action:'pending',cmp:hit.cmp,label});
})()`;
const CONSENT_LEFT = `(()=>{${CONSENT_LIB}
return JSON.stringify(!!banner())})()`;

// Element states, at the widest size: the main buttons, links and fields with :hover, :focus-visible
// and :active forced through DevTools (as the Styles panel does), the style properties that change,
// and a crop of each state. Then closed menus and accordions opened, when that stays on the page.
const STATE_PROPS = ['color', 'background-color', 'background-image', 'border-top-color', 'border-bottom-color', 'border-top-width', 'box-shadow', 'outline-style', 'outline-color', 'outline-width', 'text-decoration-line', 'transform', 'opacity', 'filter'];
const STATE_PICK = `(()=>{
document.querySelectorAll('[data-cs-state]').forEach(e=>e.removeAttribute('data-cs-state'));
const vis=(e)=>{const r=e.getBoundingClientRect();const st=getComputedStyle(e);return r.width>=16&&r.height>=12&&r.bottom>0&&r.top<document.documentElement.scrollHeight&&st.visibility!=='hidden'&&st.display!=='none'&&+st.opacity>0.1};
const name=(e)=>(e.innerText||e.value||e.getAttribute('aria-label')||e.getAttribute('placeholder')||e.getAttribute('title')||'').trim().replace(/\\s+/g,' ').slice(0,60);
const filled=(e)=>{const st=getComputedStyle(e);return st.backgroundColor!=='rgba(0, 0, 0, 0)'&&st.backgroundColor!=='transparent'||parseFloat(st.borderTopWidth)>0&&parseFloat(st.paddingLeft)>=8};
const area=(e)=>{const r=e.getBoundingClientRect();return r.width*r.height};
const pick=[],seen=new Set();const add=(e,kind)=>{if(seen.has(e)||pick.length>=10)return;seen.add(e);pick.push([e,kind])};
const buttons=[...document.querySelectorAll('button,[role=button],input[type=submit],input[type=button],a[href]')].filter(e=>vis(e)&&name(e)&&(e.tagName!=='A'||filled(e))).sort((a,b)=>area(b)-area(a));
buttons.slice(0,5).forEach(e=>add(e,e.tagName==='A'?'link-button':'button'));
const nav=[...document.querySelectorAll('header a[href],nav a[href]')].filter(e=>vis(e)&&name(e)&&!seen.has(e));nav.slice(0,2).forEach(e=>add(e,'nav-link'));
const text=[...document.querySelectorAll('main a[href],article a[href],p a[href]')].filter(e=>vis(e)&&name(e)&&!filled(e));text.slice(0,1).forEach(e=>add(e,'link'));
const field=[...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]),select,textarea')].filter(vis);field.slice(0,2).forEach(e=>add(e,'field'));
return JSON.stringify(pick.map(([e,kind],i)=>{e.setAttribute('data-cs-state',String(i));const r=e.getBoundingClientRect();return{i,kind,tag:e.tagName.toLowerCase(),name:name(e),box:{x:Math.round(r.left+scrollX),y:Math.round(r.top+scrollY),w:Math.round(r.width),h:Math.round(r.height)}}}));
})()`;
const STATE_READ = (i, props) => `(()=>{const e=document.querySelector('[data-cs-state="${i}"]');if(!e)return null;const st=getComputedStyle(e);return JSON.stringify(${JSON.stringify(props)}.map(p=>st.getPropertyValue(p)))})()`;
const OPEN_PICK = `(()=>{
document.querySelectorAll('[data-cs-open]').forEach(e=>e.removeAttribute('data-cs-open'));
const vis=(e)=>{const r=e.getBoundingClientRect();const st=getComputedStyle(e);return r.width>=8&&r.height>=8&&st.visibility!=='hidden'&&st.display!=='none'};
const out=[];
for(const e of document.querySelectorAll('[aria-expanded="false"],details:not([open])>summary')){if(out.length>=4)break;if(!vis(e))continue;if(e.tagName==='A'&&e.getAttribute('href')&&!/^#|^javascript:/i.test(e.getAttribute('href')))continue;const r=e.getBoundingClientRect();e.setAttribute('data-cs-open',String(out.length));out.push({i:out.length,tag:e.tagName.toLowerCase(),kind:e.tagName==='SUMMARY'?'details':(e.closest('nav,header')?'menu':'disclosure'),name:(e.innerText||e.getAttribute('aria-label')||'').trim().replace(/\\s+/g,' ').slice(0,60),box:{x:Math.round(r.left+scrollX),y:Math.round(r.top+scrollY),w:Math.round(r.width),h:Math.round(r.height)}})}
return JSON.stringify(out)})()`;
const OPEN_DO = (i) => `(async()=>{const e=document.querySelector('[data-cs-open="${i}"]');if(!e)return null;const href=location.href;const vis=(x)=>{const r=x.getBoundingClientRect();const st=getComputedStyle(x);return r.width>4&&r.height>4&&st.visibility!=='hidden'&&st.display!=='none'&&+st.opacity>0.05};
const hidden=new Set([...document.querySelectorAll('body *')].filter(x=>!vis(x)));
e.scrollIntoView({block:'center'});e.click();await new Promise(r=>setTimeout(r,600));
if(location.href!==href)return JSON.stringify({navigated:true});
const opened=e.getAttribute('aria-expanded')==='true'||(e.parentElement&&e.parentElement.open===true);
const ctl=e.getAttribute('aria-controls');let tgt=ctl&&document.getElementById(ctl);
let boxes=[e.getBoundingClientRect()];
if(tgt&&vis(tgt))boxes.push(tgt.getBoundingClientRect());else{const now=[...hidden].filter(x=>vis(x)&&(x.innerText||'').trim()).slice(0,400);for(const x of now)boxes.push(x.getBoundingClientRect())}
const L=Math.max(0,Math.min(...boxes.map(b=>b.left))),T=Math.min(...boxes.map(b=>b.top)),R=Math.min(innerWidth,Math.max(...boxes.map(b=>b.right))),B=Math.max(...boxes.map(b=>b.bottom));
return JSON.stringify({opened,box:{x:Math.round(L+scrollX),y:Math.round(T+scrollY),w:Math.round(R-L),h:Math.round(Math.min(B-T,1600))},vy:Math.round(T)})})()`;
const OPEN_UNDO = (i) => `(()=>{const e=document.querySelector('[data-cs-open="${i}"]');if(e&&(e.getAttribute('aria-expanded')==='true'||(e.parentElement&&e.parentElement.open)))e.click();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true})()`;

async function statesPass(c, openStates) {
  const ev = async (expr) => { const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.value ? JSON.parse(r.result.value) : null; };
  const crop = async (b, pad = 8) => { const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad); const w = Math.min(b.w + pad * 2, 900), h = Math.min(b.h + pad * 2, 1600); if (w < 4 || h < 4) return null; const s = await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 70, captureBeyondViewport: true, clip: { x, y, width: w, height: h, scale: 1 } }); return `data:image/jpeg;base64,${s.data}`; };
  await c.send('Runtime.evaluate', { expression: 'window.scrollTo(0,0)' }).catch(() => {});
  const picked = (await ev(STATE_PICK)) || [];
  await c.send('DOM.enable'); await c.send('CSS.enable');
  const { root } = await c.send('DOM.getDocument', { depth: 0 });
  const elements = [];
  for (const p of picked) {
    const { nodeId } = await c.send('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-cs-state="${p.i}"]` }).catch(() => ({ nodeId: 0 }));
    if (!nodeId) continue;
    const base = await ev(STATE_READ(p.i, STATE_PROPS));
    const out = { kind: p.kind, tag: p.tag, name: p.name, box: p.box, image: await crop(p.box).catch(() => null), states: {} };
    for (const [state, forced] of [['hover', ['hover']], ['focus', ['focus', 'focus-visible']], ['active', ['hover', 'active']]]) {
      if (p.kind === 'field' && state === 'active') continue;
      await c.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: forced });
      await wait(260); // let transitions settle
      const now = await ev(STATE_READ(p.i, STATE_PROPS));
      const changed = base && now ? STATE_PROPS.filter((_, k) => base[k] !== now[k]) : [];
      out.states[state] = { changed, image: changed.length ? await crop(p.box).catch(() => null) : null };
      await c.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
    }
    elements.push(out);
  }
  await c.send('Runtime.evaluate', { expression: `document.querySelectorAll('[data-cs-state]').forEach(e=>e.removeAttribute('data-cs-state'))` }).catch(() => {});
  // Open states: menus, accordions and <details>, one at a time; anything that navigates is undone.
  const open = [];
  const startUrl = (await ev('JSON.stringify(location.href)'));
  for (const o of (openStates ? (await ev(OPEN_PICK)) || [] : [])) {
    const r = await ev(OPEN_DO(o.i)).catch(() => null);
    if (!r) continue;
    if (r.navigated) { open.push({ ...o, opened: false, navigated: true }); await c.send('Page.navigate', { url: startUrl }); await c.once('Page.loadEventFired', 20000); await wait(1200); break; }
    await wait(150);
    open.push({ ...o, opened: !!r.opened, box: r.box, image: r.opened || r.box.h > o.box.h + 20 ? await crop(r.box, 4).catch(() => null) : null });
    await ev(OPEN_UNDO(o.i)).catch(() => null); await wait(300);
  }
  await c.send('Runtime.evaluate', { expression: `window.scrollTo(0,0);document.querySelectorAll('[data-cs-open]').forEach(e=>e.removeAttribute('data-cs-open'))` }).catch(() => {});
  await c.send('CSS.disable').catch(() => {});
  return { elements, open };
}

async function captureOne(c, tabId, d, url, origUA, patches, edits, consentMode) {
  const mobile = !!d.mobile;
  await c.send('Emulation.setDeviceMetricsOverride', { width: d.width, height: d.height, deviceScaleFactor: d.dsf || 1, mobile, screenWidth: d.width, screenHeight: d.height });
  await c.send('Emulation.setTouchEmulationEnabled', mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
  let loadedOk = true;
  if (url) {
    await c.send('Emulation.setUserAgentOverride', { userAgent: mobile ? (d.width >= 700 ? UA.ipad : UA.iphone) : origUA });
    if (!c.perfScript) { await c.send('Page.addScriptToEvaluateOnNewDocument', { source: PERF_SCRIPT }); c.perfScript = true; }
    const ev = c.once('Page.loadEventFired', 30000);
    const nav = await c.send('Page.navigate', { url });
    if (nav && nav.errorText) throw new Error(`The page didn’t load (${nav.errorText}).`);
    loadedOk = !!(await ev);
    await wait(1500); // late, script-rendered content
  } else {
    await wait(900); // let the open page lay itself out at the new size
  }
  // Performance as loaded, before our scrolling adds anything.
  let perf = null;
  try { perf = JSON.parse((await c.send('Runtime.evaluate', { expression: READ_PERF, returnByValue: true })).result.value); } catch { perf = null; }
  let consent = null;
  if (url && consentMode !== 'keep') {
    // Some banners reload the page after a choice: wait for that load, then look again.
    const reload = c.once('Page.frameNavigated', 2600);
    try { consent = JSON.parse((await c.send('Runtime.evaluate', { expression: CONSENT_FN, returnByValue: true })).result.value); } catch { consent = null; }
    if (consent && consent.action === 'pending') {
      const nav = await reload;
      if (nav && !(nav.frame && nav.frame.parentId)) { for (let t = 0; t < 30; t++) { const r = await c.send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }).catch(() => null); if (r && r.result && r.result.value === 'complete') break; await wait(500); } }
      await wait(1200);
      let left = false; try { left = JSON.parse((await c.send('Runtime.evaluate', { expression: CONSENT_LEFT, returnByValue: true })).result.value); } catch { left = false; }
      consent.action = left ? 'clicked' : 'rejected';
    }
  }
  // Scroll through the page so lazy-loaded images and sections appear, then back to the top.
  await c.send('Runtime.evaluate', { awaitPromise: true, expression: `(async()=>{const s=(ms)=>new Promise(r=>setTimeout(r,ms));const se=document.scrollingElement||document.documentElement;let y=0;const max=Math.min(se.scrollHeight,${MAX_H});while(y<max){window.scrollTo(0,y);await s(110);y+=Math.max(300,innerHeight*0.8)}window.scrollTo(0,0);await s(700);return true})()` }).catch(() => {});
  let applied = null;
  if (patches && patches.length) { try { applied = JSON.parse((await c.send('Runtime.evaluate', { expression: `(${PATCH_FN})(${JSON.stringify(patches)}, ${mobile})`, returnByValue: true })).result.value); } catch (e) { applied = { error: readable(e) }; } await wait(400); }
  let edited = null;
  if (edits && edits.length) { try { edited = JSON.parse((await c.send('Runtime.evaluate', { expression: `(${EDIT_FN})(${JSON.stringify(edits)})`, returnByValue: true })).result.value); } catch (e) { edited = { error: readable(e) }; } await wait(300); }
  const facts = await collect(tabId);
  const m = await c.send('Page.getLayoutMetrics');
  const cs = m.cssContentSize || m.contentSize;
  const pageW = Math.ceil(cs.width), pageH = Math.ceil(cs.height);
  const clipW = Math.min(Math.max(d.width, pageW), d.width * 2); // overflowing pages: show the overflow
  const clipH = Math.min(Math.max(pageH, d.height), MAX_H);
  const shot = await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 72, captureBeyondViewport: true, clip: { x: 0, y: 0, width: clipW, height: clipH, scale: 1 } });
  let keyboard = null;
  if (d.keyboard) { try { keyboard = await keyboardPass(c); } catch (e) { keyboard = { error: readable(e) }; } }

  // The editable copy at this size, after the scroll pass loaded lazy content.
  let snapshot = null;
  if (d.snapshot) { try { snapshot = JSON.parse((await c.send('Runtime.evaluate', { expression: SNAPSHOT_FN, returnByValue: true })).result.value); } catch (e) { snapshot = { error: readable(e) }; } }
  // Last, because opening menus changes the page: states of the main controls (open states only on pages we loaded ourselves, never in the user's own tab).
  let states = null;
  if (d.states) { try { states = await statesPass(c, !!url); } catch (e) { states = { error: readable(e) }; } }
  return { snapshot, edited, device: d.id, width: d.width, height: d.height, dsf: d.dsf || 1, mobile, image: `data:image/jpeg;base64,${shot.data}`, imageW: clipW, imageH: clipH, page: { w: pageW, h: pageH }, truncated: pageH > clipH, loaded: loadedOk, facts, perf: url ? perf : null, keyboard, applied, consent, states };
}

async function capture(msg, reply) {
  const devices = (Array.isArray(msg.devices) ? msg.devices : []).slice(0, 12).map((d) => ({ id: String(d.id || 'custom').slice(0, 20), width: Math.max(240, Math.min(2560, Math.round(+d.width || 0))), height: Math.max(320, Math.min(2000, Math.round(+d.height || 0))), dsf: Math.max(1, Math.min(2, +d.dsf || 1)), mobile: !!d.mobile, keyboard: false, snapshot: false, states: false }));
  if (msg.keyboard !== false) { const widest = devices.reduce((a, b) => (b.width > a.width ? b : a)); widest.keyboard = true; }
  // Element states at the widest size (not on optimised previews or canvas re-captures, which only compare).
  if (msg.states !== false && !(Array.isArray(msg.patches) && msg.patches.length) && !(Array.isArray(msg.edits) && msg.edits.length)) { const widest = devices.reduce((a, b) => (b.width > a.width ? b : a)); widest.states = true; }
  // An editable copy at every size: layouts that JavaScript sets per width can't be rebuilt from the desktop copy.
  if (msg.snapshot) devices.forEach((d) => { d.snapshot = true; });
  if (!devices.length) return { error: 'No device sizes requested.' };
  const progress = (text) => msg.appTab != null && chrome.tabs.sendMessage(msg.appTab, { type: 'progress', id: msg.id, text }).catch(() => {});
  let win = null, tabId, url = null;
  if (msg.tabId != null) {
    tabId = Number(msg.tabId);
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || !checkUrl(tab.url || '')) return { error: 'That tab is closed or can’t be captured.' };
    if (!(await canRead(tab.url))) return { error: SITE_ACCESS };
  } else {
    const u = checkUrl(msg.url); if (!u) return { error: 'Only http(s) pages can be captured.' };
    if (!(await canRead(u.href))) return { error: SITE_ACCESS };
    url = u.href;
    win = await chrome.windows.create({ url: 'about:blank', type: 'normal', focused: false, width: 520, height: 640 });
    tabId = win.tabs[0].id;
  }
  let c = cdp(tabId);
  const shots = [];
  const patches = Array.isArray(msg.patches) ? msg.patches.filter((x) => typeof x === 'string').slice(0, 12) : null;
  const okProp = (k) => /^-?[a-z][a-z-]{0,40}$/.test(k), okVal = (v) => typeof v === 'string' && v.length < 300 && !/[{}<>;]|url\(|expression|@import/i.test(v);
  const edits = Array.isArray(msg.edits) ? msg.edits.slice(0, 500).filter((e) => e && typeof e.sel === 'string' && e.sel.length < 600).map((e) => ({ sel: e.sel, styles: Object.fromEntries(Object.entries(e.styles || {}).filter(([k, v]) => okProp(k) && okVal(v)).slice(0, 40)), text: typeof e.text === 'string' ? e.text.slice(0, 2000) : undefined, hide: !!e.hide, duplicate: !!e.duplicate })) : null;
  // Chrome can drop the connection mid-capture (a heavy page crashing at a large size, a site that
  // swaps its own tab, a closed window). Reconnect and try that size once more, then carry on.
  const reconnect = async () => {
    await c.detach().catch(() => {});
    if (!(await chrome.tabs.get(tabId).catch(() => null))) return false;
    if (c.crashed && url) await chrome.tabs.update(tabId, { url: 'about:blank' }).catch(() => {});
    c = cdp(tabId);
    try { await c.attach(); await c.send('Page.enable'); return true; } catch { return false; }
  };
  try {
    await c.attach();
    await c.send('Page.enable');
    const origUA = (await c.send('Runtime.evaluate', { expression: 'navigator.userAgent', returnByValue: true })).result.value;
    let stopped = null;
    for (let i = 0; i < devices.length; i++) {
      const d = devices[i];
      if (stopped) { shots.push({ device: d.id, width: d.width, height: d.height, error: stopped }); continue; }
      progress(`Capturing ${d.id} (${d.width}×${d.height}), ${i + 1} of ${devices.length}…`);
      for (let attempt = 0; attempt < 2; attempt++) {
        try { const sh = await captureOne(c, tabId, d, url, origUA, patches, edits, msg.consent === 'keep' ? 'keep' : 'reject'); if (sh.perf) sh.perf.cold = i === 0; if (attempt) sh.retried = true; shots.push(sh); break; }
        catch (e) {
          const lost = c.detached || c.crashed;
          const msgText = readable(e);
          if (!lost) { shots.push({ device: d.id, width: d.width, height: d.height, error: msgText }); break; }
          if (c.detached === 'canceled_by_user') { stopped = msgText; shots.push({ device: d.id, width: d.width, height: d.height, error: msgText }); break; }
          if (attempt === 1 || !(await reconnect())) {
            shots.push({ device: d.id, width: d.width, height: d.height, error: msgText });
            if (!(await chrome.tabs.get(tabId).catch(() => null))) stopped = msgText;
            break;
          }
          progress(`Reconnecting and retrying ${d.id}…`);
        }
      }
    }
    if (!url) { await c.send('Emulation.clearDeviceMetricsOverride').catch(() => {}); await c.send('Emulation.setTouchEmulationEnabled', { enabled: false }).catch(() => {}); }
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    return { shots, title: tab ? tab.title : '', url: tab ? tab.url : url, mode: url ? 'url' : 'tab' };
  } catch (e) {
    return { error: /Another debugger/i.test(String(e && e.message)) ? 'DevTools is open on that page. Close DevTools and try again.' : `The page couldn’t be captured: ${readable(e)}`, shots };
  } finally {
    await c.detach();
    if (win) chrome.windows.remove(win.id).catch(() => {});
  }
}

// Interactive testing: the real page in its own window, rendered at an exact viewport (emulated with
// the DevTools protocol, scaled down to fit the screen if needed). Stays emulated until the window closes.
const live = new Map(); // tabId -> cdp session
async function openLive(msg) {
  const u = checkUrl(msg.url); if (!u) return { error: 'Only http(s) pages can be opened.' };
  const d = msg.device || {};
  const width = Math.max(240, Math.min(2560, Math.round(+d.width || 0))), height = Math.max(320, Math.min(2000, Math.round(+d.height || 0)));
  const mobile = !!d.mobile;
  const scr = msg.screen || {}; const sw = Math.max(800, +scr.w || 1440), sh = Math.max(600, +scr.h || 900);
  const scale = Math.min(1, (sw - 60) / width, (sh - 160) / height);
  const win = await chrome.windows.create({ url: 'about:blank', type: 'normal', focused: true, width: Math.max(420, Math.round(width * scale) + 16), height: Math.round(height * scale) + 120 });
  const tabId = win.tabs[0].id;
  const c = cdp(tabId);
  try {
    await c.attach();
    await c.send('Page.enable');
    await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile, scale: +scale.toFixed(3), screenWidth: width, screenHeight: height });
    await c.send('Emulation.setTouchEmulationEnabled', mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    if (mobile) await c.send('Emulation.setUserAgentOverride', { userAgent: width >= 700 ? UA.ipad : UA.iphone });
    await c.send('Page.navigate', { url: u.href });
    live.set(tabId, c);
    return { ok: true, scale: +scale.toFixed(3), width, height };
  } catch (e) {
    await c.detach(); chrome.windows.remove(win.id).catch(() => {});
    return { error: `The live window couldn’t be opened: ${readable(e)}` };
  }
}
chrome.tabs.onRemoved.addListener((tabId) => { const c = live.get(tabId); if (c) { live.delete(tabId); c.detach().catch(() => {}); } });

async function tabs(sender) {
  const all = await chrome.tabs.query({});
  const own = new URL(sender.url).origin; // hide Conversion Studio's own tabs
  return { tabs: all.filter((t) => t.id !== sender.tab.id && checkUrl(t.url || '') && new URL(t.url).origin !== own).slice(0, 60).map((t) => ({ id: t.id, title: (t.title || '').slice(0, 120), url: t.url })) };
}

// Journey recording: the user clicks through a site in a window of their own browser; each page they
// reach is noted with the link or button that led there. State lives in session storage so it survives
// the service worker being stopped while the user reads a page; the app polls for it.
const REC_KEY = 'recordings';
const recs = async () => (await chrome.storage.session.get(REC_KEY))[REC_KEY] || {};
const saveRecs = (r) => chrome.storage.session.set({ [REC_KEY]: r });
const CLICK_SPY = () => {
  if (window.__csRec) return; window.__csRec = 1;
  const name = (el) => (el.getAttribute('aria-label') || el.innerText || el.value || el.title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  document.addEventListener('click', (e) => { const el = e.target instanceof Element && e.target.closest('a,button,[role=button],[role=link],input[type=submit],input[type=button],summary'); if (el) chrome.runtime.sendMessage({ type: 'rec-click', text: name(el), href: el.href || '' }); }, true);
  document.addEventListener('submit', (e) => { const b = e.submitter; chrome.runtime.sendMessage({ type: 'rec-click', text: b ? name(b) : 'Form sent', href: '', form: true }); }, true);
};
async function recordStart(msg) {
  const u = checkUrl(msg.url); if (!u) return { error: 'Only http(s) pages can be recorded.' };
  const win = await chrome.windows.create({ url: u.href, type: 'normal', focused: true, width: 1280, height: 900 });
  const tabId = win.tabs[0].id;
  const r = await recs(); r[tabId] = { id: msg.recId, winId: win.id, steps: [], click: null, done: false, started: Date.now() }; await saveRecs(r);
  return { ok: true };
}
async function noteStep(tabId, url, title) {
  const r = await recs(); const rec = r[tabId]; if (!rec || rec.done || !checkUrl(url || '')) return;
  const clean = url.split('#')[0];
  const last = rec.steps[rec.steps.length - 1];
  if (last && last.url === clean) { if (title && !last.title) last.title = title.slice(0, 120); await saveRecs(r); return; }
  if (rec.steps.length >= 30) return;
  rec.steps.push({ url: clean, title: (title || '').slice(0, 120), via: rec.click, t: Date.now() - rec.started });
  rec.click = null; await saveRecs(r);
}
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  const r = await recs(); if (!r[tabId] || r[tabId].done) return;
  if (info.status === 'complete') { await noteStep(tabId, tab.url, tab.title); chrome.scripting.executeScript({ target: { tabId }, func: CLICK_SPY }).catch(() => {}); }
  else if (info.url && tab.status === 'complete') await noteStep(tabId, info.url, tab.title); // single-page apps
  else if (info.title) { const rr = await recs(); const rec = rr[tabId]; const last = rec && rec.steps[rec.steps.length - 1]; if (last && last.url === (tab.url || '').split('#')[0]) { last.title = info.title.slice(0, 120); await saveRecs(rr); } }
});
chrome.tabs.onRemoved.addListener(async (tabId) => { const r = await recs(); if (r[tabId] && !r[tabId].done) { r[tabId].done = true; await saveRecs(r); } });
async function recordStatus(msg, stop) {
  const r = await recs();
  const entry = Object.entries(r).find(([, v]) => v.id === msg.recId);
  if (!entry) return { error: 'That recording isn’t running any more.' };
  const [tabId, rec] = entry;
  if (stop && !rec.done) { rec.done = true; await saveRecs(r); chrome.windows.remove(rec.winId).catch(() => {}); }
  if (rec.done) { delete r[tabId]; await saveRecs(r); }
  return { steps: rec.steps, done: rec.done };
}


// ---------------------------------------------------------------- analytics (PostHog)
// The key is stored here, in extension storage, and is only ever sent to the PostHog host it was saved
// with. The page can ask for queries of two kinds (HogQL and funnels) on that project; it can't pick
// another host, another endpoint or read the key.
const PH_KEY = 'cs-posthog';
const okHost = (h) => { try { const u = new URL(h); return (u.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(u.hostname)) && !u.username && !u.password && u.pathname === '/' && !u.search ? u.origin : null; } catch { return null; } };
async function phGet() { const v = (await chrome.storage.local.get(PH_KEY))[PH_KEY]; return v && v.host && v.key && v.projectId ? v : null; }
async function analyticsSet(msg) {
  const host = okHost(String(msg.host || ''));
  if (!host) throw new Error('The PostHog address must be like https://us.posthog.com');
  const projectId = String(msg.projectId || '').trim();
  if (!/^\d{1,12}$/.test(projectId)) throw new Error('The project ID is the number in your PostHog project settings.');
  const key = String(msg.key || '').trim();
  if (!/^phx_[A-Za-z0-9_-]{10,200}$/.test(key)) throw new Error(/^phc_/.test(key) ? 'That is the project (capture) key. Create a personal API key with query read access.' : 'Paste a PostHog personal API key (it starts with phx_).');
  await chrome.storage.local.set({ [PH_KEY]: { host, projectId, key } });
  return analyticsStatus();
}
async function analyticsStatus() { const v = await phGet(); return v ? { connected: true, host: v.host, projectId: v.projectId, hint: '…' + v.key.slice(-4) } : { connected: false }; }
async function analyticsClear() { await chrome.storage.local.remove(PH_KEY); return { connected: false }; }
async function analyticsQuery(msg) {
  const v = await phGet();
  if (!v) throw new Error('PostHog isn’t connected in the extension.');
  const q = msg.query;
  if (!q || typeof q !== 'object' || !['HogQLQuery', 'FunnelsQuery'].includes(q.kind)) throw new Error('Only HogQL and funnel queries can be run.');
  const body = JSON.stringify({ query: q });
  if (body.length > 20000) throw new Error('The query is too long.');
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 60000);
  try {
    const r = await fetch(`${v.host}/api/projects/${v.projectId}/query/`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${v.key}` }, body, signal: ctl.signal, credentials: 'omit' });
    const text = await r.text();
    if (text.length > 8_000_000) throw new Error('PostHog returned too much data. Shorten the period.');
    let j; try { j = JSON.parse(text); } catch { throw new Error(`PostHog answered ${r.status} without JSON.`); }
    if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'PostHog refused the key. Check it has query read access to this project.' : `PostHog: ${String(j.detail || j.error || r.status).slice(0, 200)}`);
    return { columns: Array.isArray(j.columns) ? j.columns : null, results: Array.isArray(j.results) ? j.results : j.result ?? null };
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'PostHog took longer than a minute.' : e.message); }
  finally { clearTimeout(t); }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg && msg.type === 'rec-click' && sender.tab) {
    recs().then((r) => { const rec = r[sender.tab.id]; if (rec && !rec.done) { rec.click = { text: String(msg.text || '').slice(0, 80), href: String(msg.href || '').slice(0, 300), form: !!msg.form }; return saveRecs(r); } });
    return false;
  }
  if (!msg || !sender.tab || !APP.test(sender.url || '')) return false;
  const run = msg.type === 'read' ? () => read(msg.url, msg.device)
    : msg.type === 'capture' ? () => capture({ ...msg, appTab: sender.tab.id })
    : msg.type === 'tabs' ? () => tabs(sender)
    : msg.type === 'live' ? () => openLive(msg)
    : msg.type === 'record' ? () => recordStart(msg)
    : msg.type === 'record-status' ? () => recordStatus(msg, false)
    : msg.type === 'record-stop' ? () => recordStatus(msg, true)
    : msg.type === 'analytics-set' ? () => analyticsSet(msg)
    : msg.type === 'analytics-status' ? () => analyticsStatus()
    : msg.type === 'analytics-clear' ? () => analyticsClear()
    : msg.type === 'analytics-query' ? () => analyticsQuery(msg) : null;
  if (!run) return false;
  run().then(reply, (e) => reply({ error: readable(e) }));
  return true;
});
