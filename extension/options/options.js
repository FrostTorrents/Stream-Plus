// Stream Plus — settings page.
"use strict";

const $ = (id) => document.getElementById(id);
let rules = {};

function flashSaved() {
  const el = $("saved");
  el.textContent = "Saved";
  el.classList.add("show");
  clearTimeout(flashSaved.t);
  flashSaved.t = setTimeout(() => el.classList.remove("show"), 1200);
}

function fillSettings(s) {
  for (const el of document.querySelectorAll("[data-k]")) {
    const v = s[el.dataset.k];
    if (el.type === "checkbox") el.checked = !!v;
    else el.value = String(v);
  }
}

async function renderStats() {
  const s = await SP.getStats();
  $("sIntro").textContent = s.intro;
  $("sCredits").textContent = s.credits;
  $("sNext").textContent = s.next;
  $("sSaved").textContent = SP.fmtHuman(s.savedSec);
  $("statsCard").title = `Since ${new Date(s.since).toLocaleDateString()}`;
}

function ruleSelect(key, kind, val) {
  const sel = document.createElement("select");
  sel.setAttribute("aria-label", `${kind} for ${rules[key]?.title || key}`);
  for (const [v, t] of [["", "Auto"], ["on", "On"], ["off", "Off"]]) sel.add(new Option(t, v));
  sel.value = typeof val === "boolean" ? (val ? "on" : "off") : "";
  sel.addEventListener("change", async () => {
    await SP.setRule(key, rules[key]?.title, { [kind]: sel.value === "" ? null : sel.value === "on" });
    flashSaved();
  });
  return sel;
}

function renderRules() {
  const box = $("rules");
  const q = $("ruleFilter").value.trim().toLowerCase();
  const entries = Object.entries(rules)
    .filter(([k, r]) => !q || k.includes(q) || (r.title || "").toLowerCase().includes(q))
    .sort((a, b) => (a[1].title || a[0]).localeCompare(b[1].title || b[0]));
  box.replaceChildren();
  if (!entries.length) {
    const e = document.createElement("div");
    e.className = "empty";
    e.textContent = Object.keys(rules).length ? "No shows match." : "No show rules yet.";
    box.append(e);
    return;
  }
  const head = document.createElement("div");
  head.className = "rrow rhead";
  head.innerHTML = "<span>Show</span><span>Intro</span><span>Credits</span><span>Next</span><span></span>";
  box.append(head);
  for (const [key, r] of entries) {
    const row = document.createElement("div");
    row.className = "rrow";
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = r.title || key;
    name.title = r.title || key;
    const del = document.createElement("button");
    del.className = "del";
    del.textContent = "×";
    del.title = "Remove rule";
    del.setAttribute("aria-label", `Remove rule for ${r.title || key}`);
    del.addEventListener("click", async () => { await SP.deleteRule(key); flashSaved(); });
    row.append(name, ruleSelect(key, "intro", r.intro), ruleSelect(key, "credits", r.credits), ruleSelect(key, "next", r.next), del);
    box.append(row);
  }
}

async function renderServers() {
  const box = $("servers");
  const r = await chrome.runtime.sendMessage({ type: "customOrigins" }).catch(() => null);
  const origins = r?.origins || [];
  box.replaceChildren();
  if (!origins.length) {
    const e = document.createElement("div");
    e.className = "empty";
    e.textContent = "No self-hosted servers added.";
    box.append(e);
    return;
  }
  for (const o of origins) {
    const row = document.createElement("div");
    row.className = "srow";
    const name = document.createElement("span");
    name.textContent = o.replace(/\/\*$/, "");
    const rm = document.createElement("button");
    rm.className = "btn danger";
    rm.textContent = "Remove";
    rm.addEventListener("click", async () => {
      await chrome.permissions.remove({ origins: [o] });
      setTimeout(renderServers, 200);
    });
    row.append(name, rm);
    box.append(row);
  }
}

function wire() {
  for (const el of document.querySelectorAll("[data-k]")) {
    el.addEventListener("change", async () => {
      let v = el.type === "checkbox" ? el.checked : el.value;
      if ("num" in el.dataset) v = Number(v);
      await SP.setSettings({ [el.dataset.k]: v });
      flashSaved();
    });
  }
  $("ruleFilter").addEventListener("input", renderRules);
  $("resetStats").addEventListener("click", async () => { if (confirm("Reset skip statistics?")) await SP.resetStats(); });

  $("export").addEventListener("click", async () => {
    const data = { app: "stream-plus", version: 6, settings: await SP.getSettings(), rules: await SP.getRules() };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = `stream-plus-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  $("import").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data?.app !== "stream-plus") throw new Error("Not a Stream Plus backup");
      const clean = {};
      for (const k of Object.keys(SP.DEFAULTS)) if (k in (data.settings || {})) clean[k] = data.settings[k];
      await SP.setSettings(clean);
      if (data.rules && typeof data.rules === "object") await chrome.storage.local.set({ rules: data.rules });
      flashSaved();
    } catch (err) {
      alert("Import failed: " + err.message);
    }
  });

  $("reset").addEventListener("click", async () => {
    if (!confirm("Reset all settings to defaults? Show rules and stats are kept.")) return;
    await chrome.storage.sync.set({ settings: { ...SP.DEFAULTS } });
    flashSaved();
  });

  SP.onChange((what, val) => {
    if (what === "settings") fillSettings(val);
    if (what === "rules") { rules = val; renderRules(); }
    if (what === "stats") renderStats();
  });
  chrome.permissions.onAdded.addListener(() => setTimeout(renderServers, 200));
  chrome.permissions.onRemoved.addListener(() => setTimeout(renderServers, 200));
}

(async function init() {
  $("version").textContent = "v" + chrome.runtime.getManifest().version;
  fillSettings(await SP.getSettings());
  rules = await SP.getRules();
  renderRules();
  renderStats();
  renderServers();
  wire();
})();
