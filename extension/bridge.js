// Runs only on the Conversion Studio app. Passes "read this page" requests from the app to the
// extension and the results back. Nothing else on the page is read.
(() => {
  const VERSION = chrome.runtime.getManifest().version;
  const mark = () => document.documentElement && document.documentElement.setAttribute('data-cs-reader', VERSION);
  mark(); document.addEventListener('DOMContentLoaded', mark);
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || m.type !== 'cs-reader-request' || typeof m.id !== 'string' || typeof m.url !== 'string') return;
    chrome.runtime.sendMessage({ type: 'read', url: m.url, device: m.device === 'phone' ? 'phone' : 'desktop' }, (res) => {
      const err = chrome.runtime.lastError;
      window.postMessage({ type: 'cs-reader-response', id: m.id, ...(err ? { error: err.message || 'The extension didn’t answer.' } : res) }, location.origin);
    });
  });
})();
