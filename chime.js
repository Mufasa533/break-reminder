// Мягкий сигнал из нескольких нот, синтезируется на лету (без звуковых файлов).
// kind: "due" — пора отдыхать (три ноты вверх), "done" — отдых окончен (четыре ноты вверх).
function playChime(kind) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  const notes = kind === "done" ? [1046.5, 1318.5, 1568.0, 2093.0] : [784.0, 987.8, 1174.7];
  const gap = 0.14;
  const dur = 0.9;
  const start = ctx.currentTime + 0.05;

  notes.forEach((freq, i) => {
    const t = start + i * gap;
    // основная нота и два тихих обертона дают «стеклянный» тембр
    for (const [mult, vol] of [[1, 0.22], [2, 0.055], [3, 0.018]]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq * mult;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(vol, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
  });

  const total = Math.round((notes.length * gap + dur) * 1000);
  const ready = ctx.state === "suspended" ? ctx.resume().catch(() => {}) : Promise.resolve();
  return ready.then(() => {
    setTimeout(() => ctx.close().catch(() => {}), total + 300);
    return { state: ctx.state, duration: total };
  });
}
