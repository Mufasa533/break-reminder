// Фоновая часть расширения. Работает только по событиям (будильники, сообщения),
// на веб-страницы ничего не подключает, поэтому сайтам не мешает.
importScripts("tips.js");

const DEFAULTS = {
  power: true, // расширение включено целиком
  workMin: 60, // время работы, минут
  restMin: 10, // время отдыха, минут
  workPreset: "60", // 30 / 60 / 90 / custom
  restPreset: "10", // 5 / 10 / 15 / custom
  autostart: true, // запускать при старте браузера
  theme: "dark",
  lang: "ru", // язык интерфейса: ru / en / fr / de
};

const IDLE = { phase: "idle" };
const SNOOZE_MS = 5 * 60 * 1000;
const WIN_W = 420;
const WIN_H = 600;
const WIN_KEY = "breakWin";

// Фазы: idle (не запущено) -> work (работа) -> due (пора отдыхать, ждём кнопку)
//       -> rest (отдых) -> restDone (отдых окончен, ждём возврата к работе) -> work ...

const getCfg = async () => ({ ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) });
const getState = async () => (await chrome.storage.local.get("state")).state || IDLE;

async function setState(state) {
  await chrome.storage.local.set({ state });
  updateBadge(state);
}

function randomTip(exclude) {
  let i;
  do {
    i = Math.floor(Math.random() * TIP_COUNT);
  } while (TIP_COUNT > 1 && i === exclude);
  return i;
}

/* ---------- Значок на панели: сколько минут осталось ---------- */

function updateBadge(state) {
  let text = "";
  if (state.phase === "work" || state.phase === "rest") {
    const mins = Math.max(1, Math.ceil((state.endsAt - Date.now()) / 60000));
    if (state.phase === "rest") text = "отд";
    else text = mins > 99 ? Math.ceil(mins / 60) + "ч" : String(mins);
  } else if (state.phase === "due" || state.phase === "restDone") {
    text = "!";
  }
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color: "#19d3c5" });
  if (chrome.action.setBadgeTextColor) chrome.action.setBadgeTextColor({ color: "#04100f" });
}

/* ---------- Будильники ---------- */

function schedule(endsAt) {
  chrome.alarms.create("phase", { when: endsAt });
  chrome.alarms.create("watch", { periodInMinutes: 1 }); // страховка и обновление значка
}

function unschedule() {
  chrome.alarms.clear("phase");
  chrome.alarms.clear("watch");
}

/* ---------- Окно с напоминанием ---------- */

async function openBreakWindow() {
  const stored = await chrome.storage.session.get(WIN_KEY);
  if (stored[WIN_KEY]) {
    try {
      await chrome.windows.update(stored[WIN_KEY], { focused: true, drawAttention: true });
      return;
    } catch (err) {
      /* окна уже нет, создадим новое */
    }
  }
  const options = { url: "break.html", type: "popup", width: WIN_W, height: WIN_H, focused: true };
  try {
    const w = await chrome.windows.getLastFocused();
    if (w && w.width && w.left != null) {
      options.left = Math.max(0, Math.round(w.left + (w.width - WIN_W) / 2));
      options.top = Math.max(0, Math.round(w.top + (w.height - WIN_H) / 3));
    }
  } catch (err) {
    /* позиция по умолчанию */
  }
  const win = await chrome.windows.create(options);
  await chrome.storage.session.set({ [WIN_KEY]: win.id });
}

async function closeBreakWindow() {
  const stored = await chrome.storage.session.get(WIN_KEY);
  await chrome.storage.session.remove(WIN_KEY); // сначала убираем запись, чтобы не считать это закрытием пользователем
  if (stored[WIN_KEY]) {
    try {
      await chrome.windows.remove(stored[WIN_KEY]);
    } catch (err) {
      /* уже закрыто */
    }
  }
}

// Пользователь закрыл окно крестиком.
chrome.windows.onRemoved.addListener(async (windowId) => {
  const stored = await chrome.storage.session.get(WIN_KEY);
  if (stored[WIN_KEY] !== windowId) return;
  await chrome.storage.session.remove(WIN_KEY);
  const state = await getState();
  if (state.phase === "due") await snooze(); // не стал отдыхать: напомним чуть позже
  else if (state.phase === "restDone") await startWork(); // отдых окончен: работаем дальше
});

/* ---------- Звук ---------- */

async function chime(kind) {
  try {
    if (!chrome.offscreen) throw new Error("offscreen недоступен");
    if (chrome.runtime.getContexts) {
      const open = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
      if (open.length) await chrome.offscreen.closeDocument();
    }
    await chrome.offscreen.createDocument({
      url: "offscreen.html?kind=" + kind,
      reasons: ["AUDIO_PLAYBACK"],
      justification: "Короткий звуковой сигнал о перерыве",
    });
  } catch (err) {
    // запасной путь: сигнал проиграет страница окна напоминания
    chrome.runtime.sendMessage({ type: "chime-fallback", kind }).catch(() => {});
  }
}

async function closeOffscreen() {
  try {
    await chrome.offscreen.closeDocument();
  } catch (err) {
    /* уже закрыт */
  }
}

/* ---------- Переходы между фазами ---------- */

async function startWork(opts = {}) {
  const cfg = await getCfg();
  if (!cfg.power) return;
  const prev = await getState();
  const workMs = opts.workMs ?? prev.workMs ?? cfg.workMin * 60000;
  const restMs = opts.restMs ?? prev.restMs ?? cfg.restMin * 60000;
  await closeBreakWindow();
  const now = Date.now();
  await setState({ phase: "work", startedAt: now, endsAt: now + workMs, phaseMs: workMs, workMs, restMs });
  schedule(now + workMs);
}

// Запуск «с нуля» по текущим настройкам (кнопка «Начать работу»).
async function startFresh(opts = {}) {
  const cfg = await getCfg();
  await startWork({
    workMs: opts.workMs ?? cfg.workMin * 60000,
    restMs: opts.restMs ?? cfg.restMin * 60000,
  });
}

async function toDue() {
  const state = await getState();
  if (state.phase !== "work") return;
  chrome.alarms.clear("phase");
  await setState({ ...state, phase: "due", dueAt: Date.now() });
  await chime("due");
  await openBreakWindow();
}

async function startRest() {
  const state = await getState();
  if (state.phase !== "due") return;
  const now = Date.now();
  await setState({ ...state, phase: "rest", endsAt: now + state.restMs, phaseMs: state.restMs, tipIdx: randomTip(-1) });
  schedule(now + state.restMs);
}

async function toRestDone() {
  const state = await getState();
  if (state.phase !== "rest") return;
  chrome.alarms.clear("phase");
  await setState({ ...state, phase: "restDone" });
  await chime("done");
  await openBreakWindow();
}

async function snooze(ms = SNOOZE_MS) {
  const state = await getState();
  if (state.phase !== "due") return;
  const now = Date.now();
  await closeBreakWindow();
  await setState({ ...state, phase: "work", snoozed: true, endsAt: now + ms, phaseMs: ms });
  schedule(now + ms);
}

async function stop() {
  unschedule();
  await closeBreakWindow();
  await setState(IDLE);
}

async function setPower(on) {
  await chrome.storage.local.set({ power: on });
  if (!on) {
    await stop();
    await closeOffscreen();
  }
}

// Если время фазы вышло, а будильник почему-то не сработал, догоняем.
async function advanceIfDue() {
  const state = await getState();
  const now = Date.now();
  if (state.phase === "work" && now >= state.endsAt) await toDue();
  else if (state.phase === "rest" && now >= state.endsAt) await toRestDone();
  else updateBadge(state);
}

/* ---------- События ---------- */

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "phase" || alarm.name === "watch") advanceIfDue();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;
  const run = async () => {
    switch (msg.type) {
      case "start": return startFresh(msg);
      case "stop": return stop();
      case "start-rest": return startRest();
      case "interrupt": {
        const st = await getState();
        if (st.phase === "rest") return startWork();
        return undefined;
      }
      case "resume-work": {
        const st = await getState();
        if (st.phase === "restDone") return startWork();
        return undefined;
      }
      case "snooze": return snooze(msg.ms);
      case "new-tip": {
        const st = await getState();
        if (st.phase === "rest") await setState({ ...st, tipIdx: randomTip(st.tipIdx) });
        return undefined;
      }
      case "power": return setPower(!!msg.on);
      case "check": return advanceIfDue();
      case "open-window": {
        const st = await getState();
        if (["due", "rest", "restDone"].includes(st.phase)) await openBreakWindow();
        return undefined;
      }
      case "chime-started":
        return chrome.storage.session.set({ lastChime: { kind: msg.kind, state: msg.state, at: Date.now() } });
      case "chime-done": return closeOffscreen();
      default: return undefined;
    }
  };
  run().then(() => sendResponse({ ok: true })).catch((err) => sendResponse({ ok: false, error: String(err) }));
  return true;
});

// Браузер запустили заново: старый цикл сбрасываем, при включённом автозапуске начинаем новый.
chrome.runtime.onStartup.addListener(async () => {
  const cfg = await getCfg();
  unschedule();
  await setState(IDLE);
  if (cfg.power && cfg.autostart) await startFresh();
});

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === "install") {
    await chrome.storage.local.set(DEFAULTS);
    return;
  }
  // обновление расширения: восстанавливаем будильники
  const state = await getState();
  if ((state.phase === "work" || state.phase === "rest") && state.endsAt) {
    if (state.endsAt > Date.now()) schedule(state.endsAt);
    else await advanceIfDue();
  }
});
