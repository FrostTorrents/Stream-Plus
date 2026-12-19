// Stream Plus — on-screen HUD: sleep-timer pill, skip toasts, dim layer.
// Lives in a closed shadow root so Plex styles can't leak in (and ours can't leak out).
// Follows the fullscreen element so it stays visible in fullscreen playback.

(function (g) {
  "use strict";
  if (g.SPHud) return;

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: Inter, "Segoe UI", system-ui, -apple-system, sans-serif; }
    .layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483646; }
    .pill {
      position: fixed; pointer-events: auto; display: flex; align-items: center; gap: 10px;
      padding: 7px 8px 7px 12px; border-radius: 999px; color: #f4f4f8;
      background: rgba(16, 16, 24, .72); backdrop-filter: blur(14px) saturate(1.4);
      border: 1px solid rgba(255,255,255,.12); box-shadow: 0 10px 30px rgba(0,0,0,.45);
      font-size: 13px; cursor: grab; user-select: none; transition: opacity .25s, transform .25s;
      touch-action: none;
    }
    .pill.dragging { cursor: grabbing; transition: none; }
    .pill.hidden { opacity: 0; transform: scale(.94); pointer-events: none; }
    .pill.idle:not(:hover) { opacity: .45; }
    .ring { width: 22px; height: 22px; flex: none; }
    .ring circle { fill: none; stroke-width: 3; }
    .ring .track { stroke: rgba(255,255,255,.15); }
    .ring .bar { stroke: #a48bff; stroke-linecap: round; transform: rotate(-90deg); transform-origin: 50% 50%; transition: stroke-dashoffset .9s linear; }
    .time { font-variant-numeric: tabular-nums; font-weight: 650; letter-spacing: .01em; min-width: 44px; }
    .sub { font-size: 11px; opacity: .65; white-space: nowrap; }
    .btns { display: flex; gap: 4px; max-width: 0; overflow: hidden; transition: max-width .25s; }
    .pill:hover .btns, .pill:focus-within .btns { max-width: 200px; }
    button {
      all: unset; cursor: pointer; padding: 4px 9px; border-radius: 999px; font-size: 12px; font-weight: 600;
      background: rgba(255,255,255,.1); color: #fff; white-space: nowrap;
    }
    button:hover { background: rgba(255,255,255,.2); }
    button:focus-visible { outline: 2px solid #a48bff; outline-offset: 1px; }
    button.x { background: rgba(255,90,110,.22); }
    .toasts { position: fixed; right: 24px; bottom: 110px; display: flex; flex-direction: column; gap: 8px; align-items: flex-end; }
    .toast {
      pointer-events: auto; display: flex; align-items: center; gap: 10px; padding: 9px 14px; border-radius: 12px;
      background: rgba(16,16,24,.82); backdrop-filter: blur(12px); color: #f4f4f8; font-size: 13px;
      border: 1px solid rgba(255,255,255,.1); box-shadow: 0 8px 24px rgba(0,0,0,.4);
      animation: in .25s ease-out; transition: opacity .3s, transform .3s;
    }
    .toast.out { opacity: 0; transform: translateY(6px); }
    .toast .dot { width: 8px; height: 8px; border-radius: 50%; background: #a48bff; box-shadow: 0 0 10px #a48bff; }
    @keyframes in { from { opacity: 0; transform: translateY(8px); } }
    .dim {
      position: fixed; inset: 0; background: #000; opacity: 0; transition: opacity 4s ease; pointer-events: none;
      display: grid; place-items: center; color: rgba(255,255,255,.55); font-size: 15px;
    }
    .dim.on { opacity: .92; pointer-events: auto; cursor: pointer; }
    @media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
  `;

  let host, root, pill, toasts, dim, timeEl, subEl, bar, onAction = () => {}, posPct = null, onMoved = () => {};
  const CIRC = 2 * Math.PI * 9;

  function mount() {
    if (host) return;
    host = document.createElement("div");
    host.id = "stream-plus-hud";
    root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>${CSS}</style>
      <div class="layer">
        <div class="dim" part="dim"><span>Sleep timer ended — click to dismiss</span></div>
        <div class="toasts"></div>
        <div class="pill hidden" tabindex="-1">
          <svg class="ring" viewBox="0 0 22 22"><circle class="track" cx="11" cy="11" r="9"/><circle class="bar" cx="11" cy="11" r="9" stroke-dasharray="${CIRC}" stroke-dashoffset="0"/></svg>
          <div><div class="time">--:--</div><div class="sub">Sleep timer</div></div>
          <div class="btns">
            <button data-a="add5" title="Add 5 minutes">+5</button>
            <button data-a="add15" title="Add 15 minutes">+15</button>
            <button data-a="pause" title="Pause or resume the timer">⏸</button>
            <button data-a="cancel" class="x" title="Cancel the timer">✕</button>
          </div>
        </div>
      </div>`;
    pill = root.querySelector(".pill");
    toasts = root.querySelector(".toasts");
    dim = root.querySelector(".dim");
    timeEl = root.querySelector(".time");
    subEl = root.querySelector(".sub");
    bar = root.querySelector(".bar");

    root.querySelectorAll("button").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); onAction(b.dataset.a); }));
    dim.addEventListener("click", () => setDim(false));
    makeDraggable();
    attach();
    document.addEventListener("fullscreenchange", attach);
    addEventListener("resize", place);
  }

  function attach() {
    const parent = document.fullscreenElement || document.documentElement;
    if (host.parentNode !== parent) parent.appendChild(host);
  }

  function place() {
    if (!pill) return;
    const r = pill.getBoundingClientRect();
    const w = r.width || 200, h = r.height || 40;
    let x, y;
    if (posPct) { x = posPct.x * innerWidth; y = posPct.y * innerHeight; }
    else { x = innerWidth - w - 24; y = 24; }
    x = Math.max(8, Math.min(innerWidth - w - 8, x));
    y = Math.max(8, Math.min(innerHeight - h - 8, y));
    pill.style.left = x + "px";
    pill.style.top = y + "px";
  }

  function makeDraggable() {
    let sx, sy, ox, oy, moved = false;
    pill.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      pill.setPointerCapture(e.pointerId);
      const r = pill.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top; moved = false;
      pill.classList.add("dragging");
    });
    pill.addEventListener("pointermove", (e) => {
      if (!pill.classList.contains("dragging")) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      posPct = { x: (ox + dx) / innerWidth, y: (oy + dy) / innerHeight };
      place();
    });
    const end = () => {
      if (!pill.classList.contains("dragging")) return;
      pill.classList.remove("dragging");
      if (moved && posPct) onMoved(posPct);
    };
    pill.addEventListener("pointerup", end);
    pill.addEventListener("pointercancel", end);
  }

  function render(t) {
    // t: null to hide, or { remainingSec, totalSec, paused, label, episodes }
    mount();
    attach();
    if (!t) { pill.classList.add("hidden"); return; }
    pill.classList.remove("hidden");
    pill.classList.toggle("idle", !!t.idle);
    timeEl.textContent = t.text;
    subEl.textContent = t.label;
    const frac = t.totalSec > 0 ? Math.max(0, Math.min(1, t.remainingSec / t.totalSec)) : 1;
    bar.setAttribute("stroke-dashoffset", String(CIRC * (1 - frac)));
    root.querySelector('[data-a="pause"]').textContent = t.paused ? "▶" : "⏸";
    root.querySelector('[data-a="pause"]').style.display = t.canPause ? "" : "none";
    root.querySelectorAll('[data-a^="add"]').forEach((b) => (b.style.display = t.canAdd ? "" : "none"));
    place();
  }

  function toast(text, ms = 2600) {
    mount();
    attach();
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = `<span class="dot"></span><span></span>`;
    el.lastChild.textContent = text;
    toasts.appendChild(el);
    while (toasts.children.length > 3) toasts.firstChild.remove();
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 350); }, ms);
  }

  function setDim(on) {
    mount();
    attach();
    dim.classList.toggle("on", !!on);
  }

  g.SPHud = {
    render, toast, setDim,
    setHandlers(action, moved) { onAction = action; onMoved = moved; },
    setPosition(p) { posPct = p && Number.isFinite(p.x) ? p : null; place(); }
  };
})(globalThis);
