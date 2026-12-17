const DEFAULTS = {
  power: true, workMin: 60, restMin: 10, workPreset: "60", restPreset: "10", autostart: true, theme: "dark", lang: "ru",
};
const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);

let cfg = { ...DEFAULTS };
let state = { phase: "idle" };

$("ver").textContent = "v" + chrome.runtime.getManifest().version;

/* ---------- Настройки времени ---------- */

function showChips(box, preset) {
  for (const b of box.querySelectorAll("button")) b.classList.toggle("on", b.dataset.v === preset);
}

function renderSettings() {
  showChips($("workChips"), cfg.workPreset);
  showChips($("restChips"), cfg.restPreset);
  $("workCustom").hidden = cfg.workPreset !== "custom";
  $("restCustom").hidden = cfg.restPreset !== "custom";
  if (document.activeElement !== $("workInput")) $("workInput").value = cfg.workMin;
  if (document.activeElement !== $("restInput")) $("restInput").value = cfg.restMin;
  $("autostart").checked = cfg.autostart;
  $("power").checked = cfg.power;
  $("lang").value = cfg.lang || "ru";
  $("powerText").textContent = cfg.power ? tr("powerOn") : tr("powerOff");
  document.body.classList.toggle("off", !cfg.power);
  for (const b of $("themeSeg").querySelectorAll("button")) b.classList.toggle("on", b.dataset.t === cfg.theme);
  const running = state.phase !== "idle";
  $("settings").classList.toggle("locked", running);
  $("lockHint").hidden = !running;
}

function bindChips(boxId, inputId, minKey, presetKey, max) {
  const box = $(boxId);
  const input = $(inputId);
  for (const b of box.querySelectorAll("button")) {
    b.addEventListener("click", () => {
      if (b.dataset.v === "custom") {
        chrome.storage.local.set({ [presetKey]: "custom" });
        setTimeout(() => input.focus(), 30);
      } else {
        chrome.storage.local.set({ [presetKey]: b.dataset.v, [minKey]: Number(b.dataset.v) });
      }
    });
  }
  input.addEventListener("input", () => {
    const n = Math.round(Number(input.value));
    const ok = input.value !== "" && n >= 1 && n <= max;
    input.classList.toggle("bad", !ok);
    if (ok) chrome.storage.local.set({ [minKey]: n, [presetKey]: "custom" });
  });
}

bindChips("workChips", "workInput", "workMin", "workPreset", 600);
bindChips("restChips", "restInput", "restMin", "restPreset", 120);

$("autostart").addEventListener("change", (e) => chrome.storage.local.set({ autostart: e.target.checked }));
$("power").addEventListener("change", (e) => send({ type: "power", on: e.target.checked }));
$("lang").addEventListener("change", (e) => chrome.storage.local.set({ lang: e.target.value }));
for (const b of $("themeSeg").querySelectorAll("button")) {
  b.addEventListener("click", () => chrome.storage.local.set({ theme: b.dataset.t }));
}

/* ---------- Состояние таймера ---------- */

function renderStatus() {
  const now = Date.now();
  const label = $("statusLabel");
  const time = $("statusTime");
  const bar = $("bar");
  const main = $("main");
  const left = state.endsAt ? Math.max(0, state.endsAt - now) : 0;
  const total = state.phaseMs || (state.phase === "rest" ? state.restMs : state.workMs);
  const pct = total ? Math.min(100, Math.max(0, ((total - left) / total) * 100)) + "%" : "0%";
  time.classList.remove("small");
  main.classList.remove("ghost");
  main.classList.add("primary");

  switch (state.phase) {
    case "work":
      label.textContent = tr(state.snoozed ? "status.snoozed" : "status.work");
      time.textContent = fmtClock(left);
      bar.style.width = pct;
      main.textContent = tr("btn.stop");
      main.classList.replace("primary", "ghost");
      break;
    case "due":
      label.textContent = tr("status.due");
      time.textContent = tr("status.dueTime");
      time.classList.add("small");
      bar.style.width = "100%";
      main.textContent = tr("btn.openWindow");
      break;
    case "rest":
      label.textContent = tr("status.rest");
      time.textContent = fmtClock(left);
      bar.style.width = pct;
      main.textContent = tr("btn.interrupt");
      main.classList.replace("primary", "ghost");
      break;
    case "restDone":
      label.textContent = tr("status.restDone");
      time.textContent = tr("status.backToWork");
      time.classList.add("small");
      bar.style.width = "100%";
      main.textContent = tr("btn.resume");
      break;
    default:
      label.textContent = tr("status.idle");
      time.textContent = humanMin(cfg.workMin) + " / " + humanMin(cfg.restMin);
      time.classList.add("small");
      bar.style.width = "0%";
      main.textContent = tr("btn.startWork");
  }
}

$("main").addEventListener("click", () => {
  switch (state.phase) {
    case "work": return send({ type: "stop" });
    case "due": return send({ type: "open-window" });
    case "rest": return send({ type: "interrupt" });
    case "restDone": return send({ type: "resume-work" });
    default: return send({ type: "start" });
  }
});

function renderAll() {
  renderSettings();
  renderStatus();
}

chrome.storage.local.get([...Object.keys(DEFAULTS), "state"], (s) => {
  cfg = { ...DEFAULTS, ...s };
  state = s.state || { phase: "idle" };
  setLang(cfg.lang);
  applyI18n(document);
  renderAll();
  send({ type: "check" });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.lang) setLang(changes.lang.newValue);
  if (changes.lang) applyI18n(document);
  for (const [key, change] of Object.entries(changes)) {
    if (key === "state") state = change.newValue || { phase: "idle" };
    else if (key in DEFAULTS) cfg[key] = change.newValue ?? DEFAULTS[key];
  }
  renderAll();
});

setInterval(renderStatus, 500);
