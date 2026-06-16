// Tab Refresher — service worker.
//
// Timing lives in the content script (persisted to chrome.storage.session so it
// survives a reload). The service worker only:
//   1. toggles auto-refresh on/off when the toolbar button is clicked, and
//   2. re-injects the overlay content script every time the tab finishes loading
//      (the page wipes the content script on each refresh).

const DEFAULT_INTERVAL = 8; // minutes
const FIRST_DELAY_MS = 5000; // first refresh within 5 seconds
const STORAGE_PREFIX = 'tab_';

const keyFor = (tabId) => STORAGE_PREFIX + tabId;

async function getState(tabId) {
  const k = keyFor(tabId);
  const out = await chrome.storage.session.get(k);
  return out[k] || null;
}

async function setState(tabId, state) {
  await chrome.storage.session.set({ [keyFor(tabId)]: state });
}

async function clearState(tabId) {
  await chrome.storage.session.remove(keyFor(tabId));
}

// The overlay content script is an "untrusted" context, so it can only touch
// session storage once we widen the access level.
async function ensureSessionAccess() {
  try {
    await chrome.storage.session.setAccessLevel({
      accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS',
    });
  } catch (e) {
    // Ignore — already set, or not supported.
  }
}

chrome.runtime.onInstalled.addListener(ensureSessionAccess);
chrome.runtime.onStartup.addListener(ensureSessionAccess);
ensureSessionAccess(); // also runs whenever the worker spins up

async function injectOverlay(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
  } catch (e) {
    // activeTab access can be lost (navigated to a different URL, or a
    // restricted page like chrome://). Nothing to do but stop trying.
    console.debug('Tab Refresher: inject failed', e);
  }
}

// Toolbar button toggles auto-refresh for the active tab.
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || tab.id == null) return;
  await ensureSessionAccess();

  const existing = await getState(tab.id);
  if (existing && existing.active) {
    // Turn off.
    await clearState(tab.id);
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'stop' });
    } catch (e) {
      // Content script may not be present; that's fine.
    }
    return;
  }

  // Turn on: first refresh within 5 seconds, then every DEFAULT_INTERVAL minutes.
  await setState(tab.id, {
    active: true,
    intervalMinutes: DEFAULT_INTERVAL,
    nextRefreshAt: Date.now() + FIRST_DELAY_MS,
    pos: null,
  });
  await injectOverlay(tab.id);
});

// Re-inject the overlay after every page load (including the auto-refreshes).
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status !== 'complete') return;
  const state = await getState(tabId);
  if (state && state.active) {
    await injectOverlay(tabId);
  }
});

// Forget tabs that close.
chrome.tabs.onRemoved.addListener((tabId) => {
  clearState(tabId);
});

// The content script asks for its own tab id (and current state) on load.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'init' && sender.tab) {
    getState(sender.tab.id).then((state) => {
      sendResponse({ tabId: sender.tab.id, state });
    });
    return true; // keep the channel open for the async response
  }
});
