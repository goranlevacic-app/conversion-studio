// Conversion Studio Reader. Acts only on requests from the Conversion Studio app (via bridge.js).
//  - read:    open a page in a small window, run the reader (collector.js), return the facts.
//  - capture: render a page at real device sizes with the DevTools protocol (the one Puppeteer and
//             Playwright use): device metrics, mobile user agent and touch, a fresh load per device,
//             lazy content scrolled in, a full-page screenshot and the reader's measurements per device.
//             Or capture a tab the user already has open (after logging in or triggering a paywall).
//  - tabs:    list open tabs for that choice.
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
const readable = (e) => /Cannot access|chrome:\/\/|webstore|extensions gallery/i.test(String(e && e.message)) ? 'This page can’t be read by extensions (browser pages and the Chrome Web Store are protected).' : String(e && e.message || e).slice(0, 200);

async function collect(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['collector.js'] });
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: () => window.__csCollect() });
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
function cdp(tabId) {
  const target = { tabId };
  const waiters = [];
  const onEvent = (src, method, params) => { if (src.tabId !== tabId) return; for (const w of [...waiters]) if (w.method === method) { waiters.splice(waiters.indexOf(w), 1); w.resolve(params); } };
  let detached = false;
  const onDetach = (src, reason) => { if (src.tabId === tabId) { detached = reason || true; for (const w of waiters.splice(0)) w.reject(new Error('Capture was interrupted (the debugger was detached). Keep the capture window open until it finishes.')); } };
  return {
    async attach() { await chrome.debugger.attach(target, '1.3'); chrome.debugger.onEvent.addListener(onEvent); chrome.debugger.onDetach.addListener(onDetach); },
    send: (method, params = {}) => { if (detached) return Promise.reject(new Error('Capture was interrupted.')); return chrome.debugger.sendCommand(target, method, params); },
    once: (method, ms) => new Promise((resolve, reject) => { const w = { method, resolve, reject }; waiters.push(w); setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); resolve(null); } }, ms); }),
    async detach() { chrome.debugger.onEvent.removeListener(onEvent); chrome.debugger.onDetach.removeListener(onDetach); if (!detached) await chrome.debugger.detach(target).catch(() => {}); },
  };
}

async function captureOne(c, tabId, d, url, origUA) {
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
  // Scroll through the page so lazy-loaded images and sections appear, then back to the top.
  await c.send('Runtime.evaluate', { awaitPromise: true, expression: `(async()=>{const s=(ms)=>new Promise(r=>setTimeout(r,ms));const se=document.scrollingElement||document.documentElement;let y=0;const max=Math.min(se.scrollHeight,${MAX_H});while(y<max){window.scrollTo(0,y);await s(110);y+=Math.max(300,innerHeight*0.8)}window.scrollTo(0,0);await s(700);return true})()` }).catch(() => {});
  const facts = await collect(tabId);
  const m = await c.send('Page.getLayoutMetrics');
  const cs = m.cssContentSize || m.contentSize;
  const pageW = Math.ceil(cs.width), pageH = Math.ceil(cs.height);
  const clipW = Math.min(Math.max(d.width, pageW), d.width * 2); // overflowing pages: show the overflow
  const clipH = Math.min(Math.max(pageH, d.height), MAX_H);
  const shot = await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 72, captureBeyondViewport: true, clip: { x: 0, y: 0, width: clipW, height: clipH, scale: 1 } });
  let keyboard = null;
  if (d.keyboard) { try { keyboard = await keyboardPass(c); } catch (e) { keyboard = { error: readable(e) }; } }
  return { device: d.id, width: d.width, height: d.height, dsf: d.dsf || 1, mobile, image: `data:image/jpeg;base64,${shot.data}`, imageW: clipW, imageH: clipH, page: { w: pageW, h: pageH }, truncated: pageH > clipH, loaded: loadedOk, facts, perf: url ? perf : null, keyboard };
}

async function capture(msg, reply) {
  const devices = (Array.isArray(msg.devices) ? msg.devices : []).slice(0, 12).map((d) => ({ id: String(d.id || 'custom').slice(0, 20), width: Math.max(240, Math.min(2560, Math.round(+d.width || 0))), height: Math.max(320, Math.min(2000, Math.round(+d.height || 0))), dsf: Math.max(1, Math.min(2, +d.dsf || 1)), mobile: !!d.mobile, keyboard: false }));
  if (msg.keyboard !== false) { const widest = devices.reduce((a, b) => (b.width > a.width ? b : a)); widest.keyboard = true; }
  if (!devices.length) return { error: 'No device sizes requested.' };
  const progress = (text) => msg.appTab != null && chrome.tabs.sendMessage(msg.appTab, { type: 'progress', id: msg.id, text }).catch(() => {});
  let win = null, tabId, url = null;
  if (msg.tabId != null) {
    tabId = Number(msg.tabId);
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || !checkUrl(tab.url || '')) return { error: 'That tab is closed or can’t be captured.' };
  } else {
    const u = checkUrl(msg.url); if (!u) return { error: 'Only http(s) pages can be captured.' };
    url = u.href;
    win = await chrome.windows.create({ url: 'about:blank', type: 'normal', focused: false, width: 520, height: 640 });
    tabId = win.tabs[0].id;
  }
  const c = cdp(tabId);
  const shots = [];
  try {
    await c.attach();
    await c.send('Page.enable');
    const origUA = (await c.send('Runtime.evaluate', { expression: 'navigator.userAgent', returnByValue: true })).result.value;
    for (let i = 0; i < devices.length; i++) {
      const d = devices[i];
      progress(`Capturing ${d.id} (${d.width}×${d.height}), ${i + 1} of ${devices.length}…`);
      try { const sh = await captureOne(c, tabId, d, url, origUA); if (sh.perf) sh.perf.cold = i === 0; shots.push(sh); }
      catch (e) { shots.push({ device: d.id, width: d.width, height: d.height, error: readable(e) }); }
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
    : msg.type === 'record-stop' ? () => recordStatus(msg, true) : null;
  if (!run) return false;
  run().then(reply, (e) => reply({ error: readable(e) }));
  return true;
});
