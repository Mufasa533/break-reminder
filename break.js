const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);
const CIRC = 2 * Math.PI * 54;

let state = { phase: "idle" };
let shownTip = -1;
let shownPhase = "";
let langDirty = false;

$("ver").textContent = "v" + chrome.runtime.getManifest().version;
$("arc").style.strokeDasharray = String(CIRC);

function render() {
  const views = { due: "viewDue", rest: "viewRest", restDone: "viewDone" };
  for (const [phase, id] of Object.entries(views)) $(id).hidden = state.phase !== phase;

  if (state.phase === "due") {
    $("dueText").textContent = tr("due.text", { work: humanMs(state.workMs), rest: humanMs(state.restMs) });
    document.title = tr("title.due");
  } else if (state.phase === "rest") {
    document.title = tr("title.rest");
    if (state.tipIdx !== shownTip || shownPhase !== "rest" || langDirty) {
      shownTip = state.tipIdx;
      langDirty = false;
      const tip = $("tip");
      tip.innerHTML = "";
      const label = document.createElement("small");
      label.textContent = tr("rest.tipLabel");
      const list = TIPS[langNow()] || TIPS.ru;
      tip.append(label, document.createTextNode(list[state.tipIdx] || list[0]));
      tip.style.animation = "none";
      void tip.offsetWidth; // перезапуск анимации появления
      tip.style.animation = "";
    }
    tick();
  } else if (state.phase === "restDone") {
    document.title = tr("title.done");
  } else if (state.phase === "idle" || state.phase === "work") {
    // цикл пошёл дальше: окно закрывает фоновая часть, это запасной вариант
    chrome.windows.getCurrent().then((w) => chrome.windows.remove(w.id)).catch(() => {});
  }
  shownPhase = state.phase;
}

function tick() {
  if (state.phase !== "rest") return;
  const left = Math.max(0, state.endsAt - Date.now());
  $("restTime").textContent = fmtClock(left);
  const done = state.restMs ? 1 - left / state.restMs : 1;
  $("arc").style.strokeDashoffset = String(CIRC * Math.min(1, Math.max(0, done)));
}

$("startRest").addEventListener("click", () => send({ type: "start-rest" }));
$("later").addEventListener("click", () => send({ type: "snooze" }));
$("interrupt").addEventListener("click", () => send({ type: "interrupt" }));
$("anotherTip").addEventListener("click", () => send({ type: "new-tip" }));
$("resume").addEventListener("click", () => send({ type: "resume-work" }));

chrome.storage.local.get(["state", "lang"], (s) => {
  state = s.state || { phase: "idle" };
  setLang(s.lang);
  applyI18n(document);
  render();
  send({ type: "check" });
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.lang) {
    setLang(changes.lang.newValue);
    applyI18n(document);
    langDirty = true;
  }
  if (changes.state) {
    state = changes.state.newValue || { phase: "idle" };
  }
  if (changes.lang || changes.state) render();
});

// Запасной путь для звука, если скрытая страница недоступна.
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "chime-fallback") playChime(msg.kind);
});

setInterval(tick, 250);
