// Общие мелочи для окон расширения.
function fmtClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function humanMin(min) {
  const minUnit = typeof tr === "function" ? tr("unit.min") : "мин";
  const hourUnit = typeof tr === "function" ? tr("unit.hour") : "ч";
  if (min < 60) return `${min} ${minUnit}`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} ${hourUnit} ${m} ${minUnit}` : `${h} ${hourUnit}`;
}

function humanMs(ms) {
  return humanMin(Math.max(1, Math.round(ms / 60000)));
}
