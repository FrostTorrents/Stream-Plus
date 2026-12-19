// Stream Plus — popup.
"use strict";

const $ = (id) => document.getElementById(id);
let settings = { ...SP.DEFAULTS };
let tab = null;
let state = null;      // last reply from the content script
let timerMode = "time";

const PLEX_HOST = /(^|\.)plex\.tv$|\.plex\.direct$/i;

async function send(msg) {
  if (!tab?.id) return null;
  try { return await chrome.tabs.sendMessage(tab.id, msg, { frameId: 0 }); } catch { return null; }
}

function renderMaster() {
  $("master").checked = settings.enabled;
  $("master").closest(".master").classList.toggle("off", !settings.enabled);
  $("masterText").textContent = settings.enabled ? "Auto-skip" : "Paused";
}

async function renderStats() {
  const s = await SP.getStats();
  const total = s.intro + s.credits + s.next;
  $("stats").textContent = total ? `${total} skip${total === 1 ? "" : "s"} · ${SP.fmtHuman(s.savedSec)} saved` : "";
}

function showIdle(text, { enable = false, open = false, reload = false } = {}) {
  $("idle").hidden = false;
  $("idleText").textContent = text;
  $("enableHere").hidden = !enable && !reload;
  $("enableHere").textContent = reload ? "Reload tab" : "Enable on this server";
  $("enableHere").dataset.reload = reload ? "1" : "";
  $("openPlex").hidden = !open;
}

async function refresh() {
  state = await send({ type: "state" });
  $("idle").hidden = true;

  if (!state?.ok) {
    $("show").hidden = $("timer").hidden = true;
    let url = null;
    try { url = new URL(tab?.url || ""); } catch {}
    if (url && PLEX_HOST.test(url.hostname)) {
      showIdle("Stream Plus isn't running in this tab yet. Reload it to start.", { reload: true });
    } else if (url && /^https?:$/.test(url.protocol)) {
      showIdle(`Watching on a self-hosted Plex server? Allow Stream Plus on ${url.host}.`, { enable: true });
    } else {
      showIdle("Open Plex and start something — the controls will show up here.", { open: true });
    }
    return;
  }

  $("timer").hidden = false;
  renderTimer(state.timer);

  if (!state.media) {
    $("show").hidden = true;
    showIdle("Nothing playing. Start an episode to set per-show rules — the sleep timer will wait for playback.");
    return;
  }
  $("show").hidden = false;
  renderShow();
}

function renderShow() {
  const { media, rule, available } = state;
  $("showTitle").textContent = media.title;
  $("showTitle").title = media.title;
  $("showSub").textContent = media.subtitle || "";
  const DEFAULT_KEY = { intro: "skipIntro", credits: "skipCredits", next: "autoNext" };
  for (const row of document.querySelectorAll(".rule")) {
    const kind = row.dataset.kind;
    const v = typeof rule?.[kind] === "boolean" ? (rule[kind] ? "on" : "off") : "default";
    for (const b of row.querySelectorAll("button")) {
      b.setAttribute("aria-pressed", String(b.dataset.v === v));
      if (b.dataset.v === "default") b.textContent = `Auto · ${settings[DEFAULT_KEY[kind]] ? "on" : "off"}`;
    }
  }
  $("ruleHint").textContent = settings.enabled
    ? "“Auto” follows your defaults in Settings. Rules are saved per show."
    : "Auto-skip is paused everywhere. Rules still save.";

  const acts = $("nowActions");
  const NAMES = { intro: "Skip intro", credits: "Skip credits", next: "Play next" };
  const want = Object.keys(NAMES).filter((k) => available?.[k]);
  const sig = want.join(",");
  if (acts.dataset.sig !== sig) {
    acts.dataset.sig = sig;
    acts.replaceChildren(...want.map((k) => {
      const b = document.createElement("button");
      b.className = "btn primary";
      b.textContent = NAMES[k] + " now";
      b.addEventListener("click", async () => { await send({ type: "skip", kind: k }); setTimeout(refresh, 400); });
      return b;
    }));
  }
  acts.hidden = !want.length;
}

function renderTimer(t) {
  const running = !!t;
  $("timerRunning").hidden = !running;
  $("timerSetup").hidden = running;
  $("timerMode").hidden = running;
  if (running) {
    $("tLeft").textContent = t.text;
    $("tSub").textContent = t.paused ? "paused" : t.mode === "time"
      ? (settings.timerCountWhilePlaying ? "counts while playing" : "left")
      : t.label.toLowerCase();
    $("tPause").textContent = t.paused ? "Resume" : "Pause";
    document.querySelectorAll("[data-add]").forEach((b) => (b.hidden = t.mode !== "time"));
  }
}

function setTimerMode(mode) {
  timerMode = mode;
  for (const b of $("timerMode").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === mode));
  $("timePresets").hidden = mode !== "time";
  $("epPresets").hidden = mode !== "episodes";
}

async function timerOp(msg) {
  const r = await send({ type: "timer", ...msg });
  if (r?.ok) renderTimer(r.timer);
}

function wire() {
  $("master").addEventListener("change", async (e) => {
    settings = await SP.setSettings({ enabled: e.target.checked });
    renderMaster();
    if (state?.media) renderShow();
  });

  for (const row of document.querySelectorAll(".rule")) {
    row.addEventListener("click", async (e) => {
      const b = e.target.closest("button");
      if (!b || !state?.media?.key) return;
      const val = b.dataset.v === "default" ? null : b.dataset.v === "on";
      state.rule = await SP.setRule(state.media.key, state.media.title, { [row.dataset.kind]: val });
      renderShow();
    });
  }

  $("timerMode").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setTimerMode(b.dataset.v); });
  $("timePresets").addEventListener("click", (e) => {
    const b = e.target.closest("[data-min]");
    if (b) timerOp({ op: "start", minutes: Number(b.dataset.min) });
  });
  $("customGo").addEventListener("click", () => {
    const m = Number($("customMin").value);
    if (m > 0) timerOp({ op: "start", minutes: m });
  });
  $("customMin").addEventListener("keydown", (e) => { if (e.key === "Enter") $("customGo").click(); });
  $("epPresets").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ep]");
    if (b) timerOp({ op: "episodes", count: Number(b.dataset.ep) });
  });
  document.querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", () => timerOp({ op: "add", minutes: Number(b.dataset.add) })));
  $("tPause").addEventListener("click", () => timerOp({ op: "pause" }));
  $("tCancel").addEventListener("click", () => timerOp({ op: "cancel" }));

  $("enableHere").addEventListener("click", async () => {
    if ($("enableHere").dataset.reload) { await chrome.tabs.reload(tab.id); window.close(); return; }
    const url = new URL(tab.url);
    const origin = `${url.protocol}//${url.hostname}/*`;
    // Must be called directly from the click (user gesture).
    const granted = await chrome.permissions.request({ origins: [origin] }).catch(() => false);
    if (!granted) return;
    const r = await chrome.runtime.sendMessage({ type: "enableOnTab", tabId: tab.id });
    if (r?.ok) setTimeout(refresh, 300);
    else $("idleText").textContent = "Couldn't start here: " + (r?.error || "unknown error");
  });
  $("openPlex").addEventListener("click", () => chrome.tabs.create({ url: "https://app.plex.tv/desktop" }));
  $("openOptions").addEventListener("click", () => chrome.runtime.openOptionsPage());

  SP.onChange((what, val) => {
    if (what === "settings") { settings = val; renderMaster(); if (state?.media) renderShow(); }
    if (what === "stats") renderStats();
  });
}

(async function init() {
  settings = await SP.getSettings();
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  $("customMin").value = settings.lastTimerMin;
  renderMaster();
  renderStats();
  wire();
  await refresh();
  setInterval(() => { if (state?.ok) refresh(); }, 1000);
})();
