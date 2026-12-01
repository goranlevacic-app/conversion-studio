// Toolbar popup: shows whether the reader is ready, opens Conversion Studio, or sends the current tab
// to it for capture. The app asks you to confirm before it captures anything.
const APP = 'https://goranlevacic-app.github.io/conversion-studio/';
const $ = (id) => document.getElementById(id);

async function appTab() {
  const tabs = await chrome.tabs.query({ url: `${APP}*` });
  return tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] || null;
}
async function openApp(hash = '') {
  const t = await appTab();
  if (t) {
    await chrome.tabs.update(t.id, { active: true, ...(hash ? { url: `${APP}${hash}` } : {}) });
    await chrome.windows.update(t.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: `${APP}${hash}` });
  }
  window.close();
}

(async () => {
  $('ver').textContent = chrome.runtime.getManifest().version;
  const perms = await chrome.permissions.contains({ permissions: ['debugger', 'scripting', 'tabs'], origins: ['https://*/*', 'http://*/*'] });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab && tab.url || '';
  const web = /^https?:\/\//.test(url) && !url.startsWith(APP);
  const app = await appTab();
  if (!perms) { $('dot').classList.add('warn'); $('status').textContent = 'Missing permissions. Open chrome://extensions, remove the extension and load it again.'; }
  else $('status').textContent = app ? 'Ready. Conversion Studio is open in a tab.' : 'Ready. Conversion Studio isn’t open yet.';
  $('page').textContent = web ? `This page: ${tab.title || url}` : 'This page can’t be analyzed (browser and extension pages are protected).';
  $('analyze').disabled = !web || !perms;
  $('analyze').addEventListener('click', () => openApp(`#capture-tab=${tab.id}`));
  $('open').addEventListener('click', () => openApp());
})();
