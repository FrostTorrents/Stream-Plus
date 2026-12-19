// Stream Plus — service worker.
// • migrates v5 settings once
// • registers the content scripts on self-hosted Plex servers the user enabled
// • keyboard shortcuts and the toolbar badge

importScripts("lib/settings.js");

const CONTENT_FILES = ["lib/settings.js", "content/core.js", "content/hud.js", "content/main.js"];
const BUILT_IN = ["https://app.plex.tv/*", "https://*.plex.direct/*"];
const CUSTOM_ID = "sp-custom-servers";

async function customOrigins() {
  const { origins = [] } = await chrome.permissions.getAll();
  return origins.filter((o) => !BUILT_IN.includes(o));
}

async function syncCustomScripts() {
  const origins = await customOrigins();
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [CUSTOM_ID] }).catch(() => []);
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [CUSTOM_ID] });
  if (!origins.length) return;
  await chrome.scripting.registerContentScripts([{
    id: CUSTOM_ID,
    matches: origins,
    js: CONTENT_FILES,
    runAt: "document_idle",
    persistAcrossSessions: true
  }]);
}

async function refreshBadgeEnabled() {
  const s = await SP.getSettings();
  await chrome.action.setBadgeBackgroundColor({ color: s.enabled ? "#7c5cff" : "#5b5f6b" });
  if (!s.enabled) await chrome.action.setBadgeText({ text: "off" });
  else await chrome.action.setBadgeText({ text: "" });
}

chrome.runtime.onInstalled.addListener(async () => {
  try { await SP.migrateLegacy(); } catch (e) { console.warn("Stream Plus: migration failed", e); }
  await syncCustomScripts().catch((e) => console.warn("Stream Plus: script registration failed", e));
  await refreshBadgeEnabled();
});

chrome.runtime.onStartup.addListener(() => { refreshBadgeEnabled(); syncCustomScripts().catch(() => {}); });
chrome.permissions.onAdded.addListener(() => syncCustomScripts().catch(() => {}));
chrome.permissions.onRemoved.addListener(() => syncCustomScripts().catch(() => {}));
SP.onChange((what) => { if (what === "settings") refreshBadgeEnabled(); });

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command === "toggle-autoskip") {
    const s = await SP.getSettings();
    await SP.setSettings({ enabled: !s.enabled });
    return;
  }
  const tab = await activeTab();
  if (!tab?.id) return;
  const msg = command === "timer-add-15" ? { type: "timer", op: "add", minutes: 15 }
    : command === "timer-cancel" ? { type: "timer", op: "cancel" } : null;
  if (msg) chrome.tabs.sendMessage(tab.id, msg, { frameId: 0 }).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "badge" && sender.tab?.id) {
    (async () => {
      const s = await SP.getSettings();
      if (!s.enabled) return;
      await chrome.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: "#7c5cff" });
      await chrome.action.setBadgeText({ tabId: sender.tab.id, text: msg.text || "" });
    })().catch(() => {});
    return;
  }
  if (msg?.type === "enableOnTab") {
    // Popup asks us to inject into a self-hosted server tab right after permission was granted.
    (async () => {
      await syncCustomScripts();
      await chrome.scripting.executeScript({ target: { tabId: msg.tabId }, files: CONTENT_FILES });
      sendResponse({ ok: true });
    })().catch((e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  }
  if (msg?.type === "customOrigins") {
    customOrigins().then((origins) => sendResponse({ origins }));
    return true;
  }
});
