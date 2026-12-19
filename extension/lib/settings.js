// Stream Plus — shared settings, per-show rules and stats.
// Loaded by the service worker (importScripts), the popup, the options page and the content scripts.
// Everything lives in one place so every part of the extension agrees on key names and defaults.

(function (g) {
  "use strict";
  if (g.SP) return;

  const DEFAULTS = Object.freeze({
    enabled: true,          // master switch for all automation
    skipIntro: true,        // default for shows without their own rule
    skipCredits: true,
    autoNext: true,
    stillWatching: true,    // answer "Are you still watching?"
    skipDelayMs: 600,       // wait this long after a skip button appears
    showToasts: true,

    hudMode: "timer",       // "timer" = show the on-screen pill while a sleep timer runs, "never"
    hudPos: null,           // { x, y } as viewport fractions

    timerCountWhilePlaying: true, // timer only counts down while video plays
    timerEndAction: "pause",      // "pause" | "mute"
    timerFadeSec: 45,             // volume fade before the end (0 = off)
    timerDim: true,               // dim the screen when the timer ends
    timerChime: false,
    lastTimerMin: 30,

    wakeLock: false,        // keep the screen awake while playing
    rememberSpeed: false    // re-apply the last playback speed
  });

  const RULE_KINDS = ["intro", "credits", "next"];
  const RULE_DEFAULT_KEY = { intro: "skipIntro", credits: "skipCredits", next: "autoNext" };

  const area = (name) => chrome.storage[name];

  async function getSettings() {
    const { settings } = await area("sync").get("settings");
    return { ...DEFAULTS, ...(settings || {}) };
  }

  async function setSettings(patch) {
    const cur = await getSettings();
    const next = { ...cur, ...patch };
    await area("sync").set({ settings: next });
    return next;
  }

  // rules: { [seriesKey]: { title, intro, credits, next, updated } }, each kind true | false | undefined (= use default)
  async function getRules() {
    const { rules } = await area("local").get("rules");
    return rules || {};
  }

  async function setRule(key, title, patch) {
    if (!key) return null;
    const rules = await getRules();
    const r = { ...(rules[key] || {}), ...patch, title: title || rules[key]?.title || key, updated: Date.now() };
    for (const k of RULE_KINDS) if (r[k] === null || r[k] === undefined) delete r[k];
    if (!RULE_KINDS.some((k) => k in r)) delete rules[key];
    else rules[key] = r;
    await area("local").set({ rules });
    return rules[key] || null;
  }

  async function deleteRule(key) {
    const rules = await getRules();
    delete rules[key];
    await area("local").set({ rules });
  }

  function effective(settings, rule, kind) {
    if (!settings.enabled) return false;
    if (rule && typeof rule[kind] === "boolean") return rule[kind];
    return !!settings[RULE_DEFAULT_KEY[kind]];
  }

  const EMPTY_STATS = { intro: 0, credits: 0, next: 0, stillWatching: 0, savedSec: 0, since: 0 };

  async function getStats() {
    const { stats } = await area("local").get("stats");
    return { ...EMPTY_STATS, since: Date.now(), ...(stats || {}) };
  }

  async function bumpStats(kind, savedSec) {
    const s = await getStats();
    if (kind in s) s[kind] += 1;
    if (savedSec > 0 && savedSec < 60 * 30) s.savedSec += savedSec;
    await area("local").set({ stats: s });
  }

  async function resetStats() {
    await area("local").set({ stats: { ...EMPTY_STATS, since: Date.now() } });
  }

  // ---- series identity ----
  function canonicalTitle(s) {
    let t = String(s || "").replace(/^[\s▶►⏸❚|]+/, "").trim();
    t = t.replace(/\s*[-–—|·]\s*Plex\s*$/i, "");
    t = t.replace(/\s*[-–—]\s*S\d+\s*[·x×.]?\s*E\d+.*$/i, "");
    t = t.replace(/\s*\(\s*S\d+\s*[·x×.]?\s*E\d+\s*\)\s*$/i, "");
    t = t.replace(/\s*\bS(?:eason)?\s*\d+\s*[·x×.]?\s*E(?:pisode)?\s*\d+\b.*$/i, "");
    t = t.replace(/\s*[-–—]?\s*\bSeason\s*\d+\s*Episode\s*\d+\b.*$/i, "");
    return t.trim();
  }

  function seriesKey(title) {
    return canonicalTitle(title)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  // ---- migration from v5 (flat sync keys) ----
  async function migrateLegacy() {
    const sync = area("sync");
    const old = await sync.get(null);
    if (old.settings && old.migratedV6) return false;
    const s = { ...DEFAULTS, ...(old.settings || {}) };
    const pick = (k, fn) => { if (old[k] !== undefined) fn(old[k]); };
    pick("globalEnabled", (v) => (s.enabled = v !== false));
    pick("defaultSkipIntro", (v) => (s.skipIntro = !!v));
    pick("defaultSkipCredits", (v) => (s.skipCredits = !!v));
    pick("defaultNextEpisode", (v) => (s.autoNext = !!v));
    pick("defaultPlayNext", (v) => (s.autoNext = !!v));
    pick("skipDelayMs", (v) => Number.isFinite(v) && (s.skipDelayMs = Math.max(0, Math.min(5000, v))));
    pick("timerEndChime", (v) => (s.timerChime = !!v));
    pick("timerEndMode", (v) => (s.timerEndAction = v === "mute" ? "mute" : "pause"));

    const rules = await getRules();
    const legacyRules = old.perShowRulesByKey || {};
    for (const [key, r] of Object.entries(legacyRules)) {
      if (!key || rules[key]) continue;
      const nr = { title: key, updated: Date.now() };
      if (typeof r.skipIntro === "boolean") nr.intro = r.skipIntro;
      if (typeof r.skipCredits === "boolean") nr.credits = r.skipCredits;
      if (typeof r.playNext === "boolean") nr.next = r.playNext;
      if (RULE_KINDS.some((k) => k in nr)) rules[key] = nr;
    }
    for (const key of old.disabledSeriesKeys || []) {
      if (key) rules[key] = { title: key, intro: false, credits: false, next: false, updated: Date.now() };
    }
    await area("local").set({ rules });

    const legacyKeys = Object.keys(old).filter((k) => k !== "settings");
    if (legacyKeys.length) await sync.remove(legacyKeys);
    await sync.set({ settings: s, migratedV6: true });
    return true;
  }

  function onChange(cb) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === "sync" && changes.settings) cb("settings", { ...DEFAULTS, ...(changes.settings.newValue || {}) });
      if (areaName === "local" && changes.rules) cb("rules", changes.rules.newValue || {});
      if (areaName === "local" && changes.stats) cb("stats", changes.stats.newValue || {});
    });
  }

  function fmtDuration(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    if (h) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function fmtHuman(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    if (h) return `${h}h ${m}m`;
    if (m) return `${m}m`;
    return `${sec}s`;
  }

  g.SP = Object.freeze({
    DEFAULTS, RULE_KINDS, getSettings, setSettings, getRules, setRule, deleteRule, effective,
    getStats, bumpStats, resetStats, canonicalTitle, seriesKey, migrateLegacy, onChange,
    fmtDuration, fmtHuman
  });
})(globalThis);
