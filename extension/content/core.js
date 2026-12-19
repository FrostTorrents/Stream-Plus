// Stream Plus — Plex page helpers (DOM detection only, no side effects).

(function (g) {
  "use strict";
  if (g.SPC) return;

  // Labels Plex uses for its marker buttons. Matching is on the whole (short) label so
  // the ±10s transport buttons, menus and settings never match.
  const PATTERNS = {
    intro: /^(skip\s+(the\s+)?(intro|recap|opening|summary|previously)|intro\s+überspringen|passer\s+l['’]intro|saltar\s+intro(ducción)?|salta\s+intro|pular\s+abertura|intro\s+overslaan)$/i,
    credits: /^(skip\s+(the\s+)?(credits|end\s+credits|outro|ending)|abspann\s+überspringen|passer\s+le\s+générique|saltar\s+créditos|salta\s+titoli(\s+di\s+coda)?|pular\s+créditos|aftiteling\s+overslaan)$/i,
    next: /^(play\s+next(\s+episode)?|next\s+episode|watch\s+next|nächste\s+folge|épisode\s+suivant|siguiente\s+episodio|próximo\s+episódio)$/i,
    stillWatchingPrompt: /(are\s+you\s+still\s+watching|still\s+there\?|schaust\s+du\s+noch|êtes-vous\s+toujours|sigues\s+viendo)/i,
    stillWatchingButton: /^(continue(\s+watching)?|yes|i['’]?m\s+still\s+watching|still\s+watching|keep\s+watching|resume|weiter(schauen)?|continuer|continuar|sí|ja|oui)$/i
  };

  const CLICKABLE = 'button, [role="button"], a[href][class*="Button"]';
  const EXCLUDE = '[role="menu"], [role="menuitem"], [role="listbox"], [class*="ContextMenu"], [class*="Dropdown"], [class*="Settings"]';

  function labelOf(el) {
    const aria = el.getAttribute("aria-label") || "";
    const text = el.textContent || "";
    const label = (text.trim().length ? text : aria).replace(/\s+/g, " ").trim();
    return label.length > 48 ? "" : label;
  }

  function isVisible(el) {
    if (!el?.isConnected || el.disabled || el.getAttribute("aria-disabled") === "true" || el.getAttribute("aria-hidden") === "true") return false;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== "hidden" && cs.display !== "none" && Number(cs.opacity) > 0.05;
  }

  function findButton(kind) {
    const rx = PATTERNS[kind];
    for (const el of document.querySelectorAll(CLICKABLE)) {
      if (el.closest(EXCLUDE) || el.closest("#stream-plus-hud")) continue;
      const label = labelOf(el);
      if (label && rx.test(label) && isVisible(el)) return el;
    }
    return null;
  }

  function findStillWatchingButton() {
    const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"], [class*="Modal"], [class*="Dialog"]');
    for (const d of dialogs) {
      if (!PATTERNS.stillWatchingPrompt.test((d.textContent || "").slice(0, 600))) continue;
      for (const el of d.querySelectorAll(CLICKABLE)) {
        if (PATTERNS.stillWatchingButton.test(labelOf(el)) && isVisible(el)) return el;
      }
    }
    return null;
  }

  function click(el) {
    try {
      const opts = { bubbles: true, cancelable: true, composed: true, view: window, buttons: 1 };
      el.dispatchEvent(new PointerEvent("pointerdown", opts));
      el.dispatchEvent(new MouseEvent("mousedown", opts));
      el.dispatchEvent(new PointerEvent("pointerup", { ...opts, buttons: 0 }));
      el.dispatchEvent(new MouseEvent("mouseup", { ...opts, buttons: 0 }));
      el.click();
      return true;
    } catch {
      return false;
    }
  }

  // The playing <video>: prefer the largest one that has media loaded.
  function getVideo() {
    let best = null, bestArea = 0;
    for (const v of document.querySelectorAll("video")) {
      if (!(v.currentSrc || v.src || v.srcObject)) continue;
      const r = v.getBoundingClientRect();
      const a = r.width * r.height;
      if (a >= bestArea) { best = v; bestArea = a; }
    }
    return best;
  }

  function textOf(sel) {
    const el = document.querySelector(sel);
    return el ? (el.textContent || "").replace(/\s+/g, " ").trim() : "";
  }

  // What is playing. Series title for rules; `id` changes when the episode/movie changes.
  function nowPlaying() {
    const video = getVideo();
    if (!video) return null;

    const titleCandidates = [
      textOf('[data-testid="metadataTitleLink"]'),
      textOf('[class*="PlayerControlsMetadata"] a'),
      textOf('[class*="MetadataPosterTitle"]'),
      SP.canonicalTitle(document.title)
    ];
    let title = titleCandidates.find((t) => t && !/^plex$/i.test(t)) || "";
    title = SP.canonicalTitle(title);

    const subtitle = textOf('[data-testid="metadataSubtitle"]') ||
      textOf('[class*="PlayerControlsMetadata"] span') ||
      navigator.mediaSession?.metadata?.title || "";

    const id = [title, subtitle, document.title].join("|");
    return { title: title || "Unknown", key: SP.seriesKey(title) || "", subtitle, id, video };
  }

  g.SPC = Object.freeze({ PATTERNS, findButton, findStillWatchingButton, click, getVideo, nowPlaying, isVisible });
})(globalThis);
