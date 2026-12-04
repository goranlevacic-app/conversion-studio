// Runs only on the Conversion Studio app. Relays the app's requests (read or capture a page, list open
// tabs) to the extension and sends answers and progress back. Nothing else on the page is read.
(() => {
  const VERSION = chrome.runtime.getManifest().version;
  const mark = () => document.documentElement && document.documentElement.setAttribute('data-cs-reader', VERSION);
  mark(); document.addEventListener('DOMContentLoaded', mark);
  const TYPES = { 'cs-reader-request': 'read', 'cs-reader-capture': 'capture', 'cs-reader-tabs': 'tabs', 'cs-reader-live': 'live', 'cs-reader-record': 'record', 'cs-reader-record-status': 'record-status', 'cs-reader-record-stop': 'record-stop', 'cs-reader-analytics-set': 'analytics-set', 'cs-reader-analytics-status': 'analytics-status', 'cs-reader-analytics-clear': 'analytics-clear', 'cs-reader-analytics-query': 'analytics-query' };
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || !TYPES[m.type] || typeof m.id !== 'string') return;
    chrome.runtime.sendMessage({ ...m, type: TYPES[m.type] }, (res) => {
      const err = chrome.runtime.lastError;
      window.postMessage({ type: 'cs-reader-response', id: m.id, ...(err ? { error: err.message || 'The extension didn’t answer.' } : res) }, location.origin);
    });
  });
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'progress' && typeof msg.id === 'string') window.postMessage({ type: 'cs-reader-progress', id: msg.id, text: String(msg.text || '').slice(0, 200) }, location.origin);
  });
})();
