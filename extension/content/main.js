// Stream Plus — content runtime: auto-skipper, sleep timer, playback extras, popup bridge.

(function () {
  "use strict";
  if (window.__streamPlusV6) return;
  window.__streamPlusV6 = true;
  if (window.top !== window) return; // Plex's player lives in the top document

  let settings = { ...SP.DEFAULTS };
  let rules = {};
  let media = null;          // last nowPlaying() result
  let lastBoundaryAt = 0;
  let lastVideo = null;
  let lastProgress = 0;      // fraction of the current video watched

  /* ------------------------------------------------------------------ settings */

  Promise.all([SP.getSettings(), SP.getRules()]).then(([s, r]) => {
    settings = s; rules = r;
    SPHud.setPosition(settings.hudPos);
    restoreTimer();
    scan();
  });
  SP.onChange((what, val) => {
    if (what === "settings") {
      const wasEnabled = settings.enabled;
      settings = val;
      SPHud.setPosition(settings.hudPos);
      if (wasEnabled !== settings.enabled && settings.showToasts && SPC.getVideo()) {
        SPHud.toast(settings.enabled ? "Auto-skip on" : "Auto-skip paused");
      }
      renderTimer();
    }
    if (what === "rules") rules = val;
  });

  const ruleFor = (m) => (m?.key ? rules[m.key] : null);

  /* ------------------------------------------------------------------ skipper */

  const LABEL = { intro: "Skipped intro", credits: "Skipped credits", next: "Playing next episode", stillWatching: "Kept playing" };
  const pending = {};              // kind -> { el, since }
  const clicked = new WeakSet();   // never click the same element twice
  const lastClickAt = {};

  function allowed(kind) {
    if (kind === "stillWatching") return settings.enabled && settings.stillWatching;
    // On the last episode of an episode-count timer, don't roll into the next one.
    if ((kind === "next" || kind === "credits") && timer?.mode === "episodes" && timer.episodesLeft <= 1) return false;
    return SP.effective(settings, ruleFor(media), kind);
  }

  function doClick(kind, el, manual) {
    const v = SPC.getVideo();
    const before = v ? v.currentTime : NaN;
    const duration = v ? v.duration : NaN;
    if (!SPC.click(el)) return false;
    clicked.add(el);
    lastClickAt[kind] = Date.now();
    setTimeout(() => {
      let saved = 0;
      const after = SPC.getVideo();
      // Jump distance minus the ~1.8s that would have played anyway.
      if (kind === "intro" && after && Number.isFinite(before)) saved = after.currentTime - before - (after.paused ? 0 : 1.8);
      if (kind === "credits" && Number.isFinite(duration) && Number.isFinite(before)) saved = duration - before;
      SP.bumpStats(kind, saved).catch(() => {});
      if (settings.showToasts) {
        SPHud.toast(saved > 3 ? `${LABEL[kind]} · ${SP.fmtHuman(saved)} saved` : LABEL[kind]);
      }
    }, 1800);
    return true;
  }

  function scan() {
    if (!SPC.getVideo()) return;
    const now = Date.now();
    for (const kind of ["intro", "credits", "next", "stillWatching"]) {
      if (!allowed(kind)) { delete pending[kind]; continue; }
      const el = kind === "stillWatching" ? SPC.findStillWatchingButton() : SPC.findButton(kind);
      if (!el || clicked.has(el)) { delete pending[kind]; continue; }
      if (pending[kind]?.el !== el) { pending[kind] = { el, since: now }; continue; }
      if (now - pending[kind].since < settings.skipDelayMs) continue;
      if (now - (lastClickAt[kind] || 0) < 2500) continue;
      delete pending[kind];
      doClick(kind, el, false);
    }
  }

  let scanQueued = false;
  new MutationObserver(() => {
    if (scanQueued) return;
    scanQueued = true;
    setTimeout(() => { scanQueued = false; scan(); }, 120);
  }).observe(document.documentElement, { childList: true, subtree: true });

  /* ------------------------------------------------------------------ sleep timer */

  // timer: { mode: "time"|"episodes", remainingSec, totalSec, episodesLeft, episodesTotal, paused }
  let timer = null;
  let fadeFrom = null;
  let lastTick = performance.now();
  let lastBadge = null;

  function saveTimer() {
    try {
      if (timer) sessionStorage.setItem("streamPlusTimer", JSON.stringify({ ...timer, savedAt: Date.now() }));
      else sessionStorage.removeItem("streamPlusTimer");
    } catch {}
  }

  function restoreTimer() {
    try {
      const t = JSON.parse(sessionStorage.getItem("streamPlusTimer") || "null");
      if (t && Date.now() - t.savedAt < 6 * 3600e3) { delete t.savedAt; timer = t; renderTimer(); }
    } catch {}
  }

  function startTimer(minutes) {
    const sec = Math.round(Math.max(1, Math.min(720, Number(minutes) || 30)) * 60);
    restoreVolume();
    timer = { mode: "time", remainingSec: sec, totalSec: sec, paused: false };
    SP.setSettings({ lastTimerMin: Math.round(sec / 60) }).catch(() => {});
    SPHud.setDim(false);
    changed();
  }

  function addTime(minutes) {
    if (!timer || timer.mode !== "time") return startTimer(minutes);
    timer.remainingSec = Math.max(1, timer.remainingSec + minutes * 60);
    timer.totalSec = Math.max(timer.totalSec, timer.remainingSec);
    changed();
  }

  function startEpisodes(n) {
    n = Math.max(1, Math.min(20, Math.round(Number(n) || 1)));
    restoreVolume();
    timer = { mode: "episodes", episodesLeft: n, episodesTotal: n, paused: false };
    SPHud.setDim(false);
    changed();
  }

  function cancelTimer() {
    restoreVolume();
    timer = null;
    changed();
  }

  function changed() { saveTimer(); renderTimer(); }

  function secondsToEnd() {
    if (!timer) return Infinity;
    if (timer.mode === "time") return timer.remainingSec;
    if (timer.episodesLeft === 1) {
      const v = SPC.getVideo();
      if (v && Number.isFinite(v.duration) && v.duration > 0) return Math.max(0, v.duration - v.currentTime);
    }
    return Infinity;
  }

  function restoreVolume() {
    const v = SPC.getVideo();
    if (fadeFrom != null && v) v.volume = fadeFrom;
    fadeFrom = null;
  }

  function applyFade() {
    const v = SPC.getVideo();
    const fade = settings.timerFadeSec;
    const left = secondsToEnd();
    if (!v || !timer || timer.paused || !(fade > 0) || left > fade) {
      if (fadeFrom != null) restoreVolume();
      return;
    }
    if (fadeFrom == null) fadeFrom = v.volume;
    v.volume = Math.max(0, Math.min(1, fadeFrom * (left / fade)));
  }

  function fireTimerEnd(reason) {
    const v = SPC.getVideo();
    const vol = fadeFrom;
    fadeFrom = null;
    if (v) {
      if (settings.timerEndAction === "mute") v.muted = true;
      else v.pause();
      // Put the volume back so the next play isn't silent.
      if (vol != null) setTimeout(() => { try { v.volume = vol; } catch {} }, 600);
    }
    timer = null;
    changed();
    if (settings.timerChime) chime();
    if (settings.timerDim) SPHud.setDim(true);
    SPHud.toast(reason || "Sleep timer ended — goodnight", 5000);
    releaseWakeLock();
  }

  function tick() {
    const nowT = performance.now();
    const dt = Math.min(5, (nowT - lastTick) / 1000);
    lastTick = nowT;

    trackMedia();
    if (timer?.mode === "time" && !timer.paused) {
      const v = SPC.getVideo();
      const playing = v && !v.paused && !v.ended;
      if (!settings.timerCountWhilePlaying || playing) {
        timer.remainingSec -= dt;
        if (timer.remainingSec <= 0) return fireTimerEnd();
        if (Math.floor(timer.remainingSec) % 10 === 0) saveTimer();
      }
    }
    applyFade();
    renderTimer();
  }
  setInterval(tick, 1000);
  setInterval(scan, 800);

  // Detect episode changes (for "stop after N episodes"): the video ended, or a new
  // source/element replaced one that was mostly watched (Play Next, Skip Credits, autoplay).
  function trackMedia() {
    media = SPC.nowPlaying();
    const v = media?.video || null;
    if (v && lastVideo && v !== lastVideo && lastProgress > 0.6) episodeBoundary();
    if (v) {
      lastVideo = v;
      if (Number.isFinite(v.duration) && v.duration > 0) lastProgress = v.currentTime / v.duration;
    }
  }

  function episodeBoundary() {
    if (Date.now() - lastBoundaryAt < 20000) return;
    lastBoundaryAt = Date.now();
    if (timer?.mode !== "episodes" || timer.paused) return;
    timer.episodesLeft -= 1;
    if (timer.episodesLeft <= 0) fireTimerEnd("Episode limit reached — goodnight");
    else changed();
  }
  document.addEventListener("ended", (e) => { if (e.target === SPC.getVideo()) episodeBoundary(); }, true);
  document.addEventListener("loadstart", (e) => {
    if (e.target.tagName === "VIDEO" && lastProgress > 0.6) episodeBoundary();
    if (e.target.tagName === "VIDEO") lastProgress = 0;
  }, true);

  function timerView() {
    if (!timer) return null;
    if (timer.mode === "time") {
      return {
        mode: "time", remainingSec: Math.max(0, timer.remainingSec), totalSec: timer.totalSec, paused: timer.paused,
        text: SP.fmtDuration(timer.remainingSec), label: timer.paused ? "Paused" : "Sleep timer",
        canPause: true, canAdd: true
      };
    }
    const n = timer.episodesLeft;
    return {
      mode: "episodes", episodesLeft: n, remainingSec: n, totalSec: timer.episodesTotal, paused: timer.paused,
      text: n === 1 ? "Last ep" : `${n} eps`, label: n === 1 ? "Stops after this one" : "Episodes left",
      canPause: true, canAdd: false
    };
  }

  function renderTimer() {
    const view = timerView();
    const showHud = settings.hudMode !== "never" && view && SPC.getVideo();
    if (showHud) {
      const v = SPC.getVideo();
      SPHud.render({ ...view, idle: v && !v.paused && !view.paused });
    } else {
      SPHud.render(null);
    }
    let badge = "";
    if (view?.mode === "time") badge = `${Math.ceil(view.remainingSec / 60)}m`;
    if (view?.mode === "episodes") badge = `${view.episodesLeft}ep`;
    if (badge !== lastBadge) {
      lastBadge = badge;
      chrome.runtime.sendMessage({ type: "badge", text: badge }).catch(() => {});
    }
  }

  SPHud.setHandlers((action) => {
    if (action === "add5") addTime(5);
    if (action === "add15") addTime(15);
    if (action === "cancel") cancelTimer();
    if (action === "pause" && timer) { timer.paused = !timer.paused; changed(); }
  }, (pos) => SP.setSettings({ hudPos: pos }).catch(() => {}));

  function chime() {
    try {
      const ctx = new AudioContext();
      const t0 = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((f, i) => {
        const o = ctx.createOscillator(), gn = ctx.createGain();
        o.type = "sine"; o.frequency.value = f;
        gn.gain.setValueAtTime(0, t0 + i * 0.18);
        gn.gain.linearRampToValueAtTime(0.12, t0 + i * 0.18 + 0.03);
        gn.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.18 + 1.2);
        o.connect(gn).connect(ctx.destination);
        o.start(t0 + i * 0.18); o.stop(t0 + i * 0.18 + 1.3);
      });
      setTimeout(() => ctx.close(), 2500);
    } catch {}
  }

  /* ------------------------------------------------------------------ playback extras */

  let wakeLock = null;
  async function requestWakeLock() {
    if (!settings.wakeLock || wakeLock || document.hidden) return;
    try { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => (wakeLock = null)); } catch {}
  }
  function releaseWakeLock() { try { wakeLock?.release(); } catch {} wakeLock = null; }

  let ignoreRateUntil = 0;
  document.addEventListener("loadstart", () => (ignoreRateUntil = Date.now() + 4000), true);
  document.addEventListener("ratechange", (e) => {
    if (!settings.rememberSpeed || e.target !== SPC.getVideo() || Date.now() < ignoreRateUntil) return;
    chrome.storage.local.set({ lastRate: e.target.playbackRate }).catch(() => {});
  }, true);
  document.addEventListener("playing", async (e) => {
    if (e.target !== SPC.getVideo()) return;
    SPHud.setDim(false);
    requestWakeLock();
    if (settings.rememberSpeed) {
      const { lastRate } = await chrome.storage.local.get("lastRate");
      if (lastRate && Math.abs(e.target.playbackRate - lastRate) > 0.01) {
        ignoreRateUntil = Date.now() + 500;
        e.target.playbackRate = Math.max(0.25, Math.min(4, lastRate));
      }
    }
  }, true);
  document.addEventListener("pause", (e) => { if (e.target === SPC.getVideo()) releaseWakeLock(); }, true);
  document.addEventListener("visibilitychange", () => { const v = SPC.getVideo(); if (!document.hidden && v && !v.paused) requestWakeLock(); });

  /* ------------------------------------------------------------------ popup / commands bridge */

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (!msg || typeof msg !== "object") return;
    switch (msg.type) {
      case "state": {
        media = SPC.nowPlaying();
        const m = media ? { title: media.title, key: media.key, subtitle: media.subtitle } : null;
        reply({
          ok: true,
          media: m,
          rule: ruleFor(media),
          timer: timerView(),
          available: m ? {
            intro: !!SPC.findButton("intro"), credits: !!SPC.findButton("credits"), next: !!SPC.findButton("next")
          } : null
        });
        return;
      }
      case "timer": {
        if (msg.op === "start") startTimer(msg.minutes);
        else if (msg.op === "add") addTime(Number(msg.minutes) || 15);
        else if (msg.op === "episodes") startEpisodes(msg.count);
        else if (msg.op === "cancel") cancelTimer();
        else if (msg.op === "pause" && timer) { timer.paused = !timer.paused; changed(); }
        if (msg.op !== "cancel" && settings.showToasts) {
          const v = timerView();
          if (v) SPHud.toast(v.mode === "time" ? `Sleep timer: ${SP.fmtHuman(v.remainingSec)}` : `Stopping after ${v.episodesLeft} episode${v.episodesLeft > 1 ? "s" : ""}`);
        }
        reply({ ok: true, timer: timerView() });
        return;
      }
      case "skip": {
        const el = SPC.findButton(msg.kind);
        reply({ ok: !!el && doClick(msg.kind, el, true) });
        return;
      }
    }
  });
})();
