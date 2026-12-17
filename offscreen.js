// Скрытая страница, которая только проигрывает сигнал и сообщает, что закончила.
const kind = new URLSearchParams(location.search).get("kind") || "due";

playChime(kind).then((info) => {
  chrome.runtime.sendMessage({ type: "chime-started", kind, state: info.state });
  setTimeout(() => chrome.runtime.sendMessage({ type: "chime-done" }), info.duration + 200);
});
