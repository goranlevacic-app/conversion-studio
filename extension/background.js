// Opens the requested page in a small, unfocused window, waits for it to load, runs the Conversion
// Studio reader (collector.js) in the page, sends the measurements back and closes the window.
// Requests are accepted only from the bridge on the Conversion Studio app.
const SIZES = { desktop: { width: 1280, height: 900 }, phone: { width: 390, height: 844 } };
const APP = /^https:\/\/goranlevacic-app\.github\.io\/conversion-studio\/|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//;

const loaded = (tabId, timeoutMs) => new Promise((resolve) => {
  let done = false;
  const finish = (ok) => { if (done) return; done = true; chrome.tabs.onUpdated.removeListener(on); clearTimeout(t); resolve(ok); };
  const on = (id, info) => { if (id === tabId && info.status === 'complete') finish(true); };
  const t = setTimeout(() => finish(false), timeoutMs);
  chrome.tabs.onUpdated.addListener(on);
  chrome.tabs.get(tabId).then((tab) => { if (tab.status === 'complete' && tab.url && tab.url !== 'about:blank') finish(true); }).catch(() => finish(false));
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function read(url, device) {
  let u;
  try { u = new URL(url); } catch { return { error: 'That isn’t a web address.' }; }
  if (!/^https?:$/.test(u.protocol)) return { error: 'Only http(s) pages can be read.' };
  const size = SIZES[device] || SIZES.desktop;
  // The window's outer size includes the browser frame; the page reports its real width.
  const win = await chrome.windows.create({ url: u.href, type: 'popup', focused: false, width: size.width + 16, height: size.height + 88 });
  const tabId = win.tabs[0].id;
  try {
    const ok = await loaded(tabId, 30000);
    await wait(ok ? 1500 : 0); // late, script-rendered content (prices, plans)
    await chrome.scripting.executeScript({ target: { tabId }, files: ['collector.js'] });
    const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: () => window.__csCollect() });
    if (!res || !res.result) return { error: 'The page opened but couldn’t be read.' };
    return { facts: res.result, partial: !ok };
  } catch (e) {
    return { error: /Cannot access|chrome:\/\/|webstore/i.test(String(e && e.message)) ? 'This page can’t be read by extensions (browser pages and the Chrome Web Store are protected).' : `The page couldn’t be read: ${String(e && e.message || e).slice(0, 160)}` };
  } finally {
    chrome.windows.remove(win.id).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'read' || !sender.tab || !APP.test(sender.url || '')) return false;
  read(msg.url, msg.device).then(reply, (e) => reply({ error: String(e && e.message || e) }));
  return true; // answer asynchronously
});
