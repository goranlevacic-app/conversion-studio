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
    const ev = c.once('Page.loadEventFired', 30000);
    const nav = await c.send('Page.navigate', { url });
    if (nav && nav.errorText) throw new Error(`The page didn’t load (${nav.errorText}).`);
    loadedOk = !!(await ev);
    await wait(1500); // late, script-rendered content
  } else {
    await wait(900); // let the open page lay itself out at the new size
  }
  // Scroll through the page so lazy-loaded images and sections appear, then back to the top.
  await c.send('Runtime.evaluate', { awaitPromise: true, expression: `(async()=>{const s=(ms)=>new Promise(r=>setTimeout(r,ms));const se=document.scrollingElement||document.documentElement;let y=0;const max=Math.min(se.scrollHeight,${MAX_H});while(y<max){window.scrollTo(0,y);await s(110);y+=Math.max(300,innerHeight*0.8)}window.scrollTo(0,0);await s(700);return true})()` }).catch(() => {});
  const facts = await collect(tabId);
  const m = await c.send('Page.getLayoutMetrics');
  const cs = m.cssContentSize || m.contentSize;
  const pageW = Math.ceil(cs.width), pageH = Math.ceil(cs.height);
  const clipW = Math.min(Math.max(d.width, pageW), d.width * 2); // overflowing pages: show the overflow
  const clipH = Math.min(Math.max(pageH, d.height), MAX_H);
  const shot = await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 72, captureBeyondViewport: true, clip: { x: 0, y: 0, width: clipW, height: clipH, scale: 1 } });
  return { device: d.id, width: d.width, height: d.height, dsf: d.dsf || 1, mobile, image: `data:image/jpeg;base64,${shot.data}`, imageW: clipW, imageH: clipH, page: { w: pageW, h: pageH }, truncated: pageH > clipH, loaded: loadedOk, facts };
}

async function capture(msg, reply) {
  const devices = (Array.isArray(msg.devices) ? msg.devices : []).slice(0, 4).map((d) => ({ id: String(d.id || 'custom').slice(0, 20), width: Math.max(240, Math.min(2560, Math.round(+d.width || 0))), height: Math.max(320, Math.min(2000, Math.round(+d.height || 0))), dsf: Math.max(1, Math.min(2, +d.dsf || 1)), mobile: !!d.mobile }));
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
      try { shots.push(await captureOne(c, tabId, d, url, origUA)); }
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

async function tabs(sender) {
  const all = await chrome.tabs.query({});
  const own = new URL(sender.url).origin; // hide Conversion Studio's own tabs
  return { tabs: all.filter((t) => t.id !== sender.tab.id && checkUrl(t.url || '') && new URL(t.url).origin !== own).slice(0, 60).map((t) => ({ id: t.id, title: (t.title || '').slice(0, 120), url: t.url })) };
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || !sender.tab || !APP.test(sender.url || '')) return false;
  const run = msg.type === 'read' ? () => read(msg.url, msg.device)
    : msg.type === 'capture' ? () => capture({ ...msg, appTab: sender.tab.id })
    : msg.type === 'tabs' ? () => tabs(sender) : null;
  if (!run) return false;
  run().then(reply, (e) => reply({ error: readable(e) }));
  return true;
});
