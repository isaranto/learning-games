// Token Rush sound: short Web Audio effects and a small chiptune loop per stage.
// Nothing is loaded from files. All calls are safe when Web Audio is missing.
(function () {
  "use strict";

  const KEY = "tokenrush.sound";
  let settings = { sound: true, music: true };
  try {
    settings = Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || "{}"));
  } catch (e) {
    /* Storage is not available. */
  }
  let ctx = null;
  let master = null;
  let musicGain = null;
  let musicTimer = null;
  let musicStep = 0;
  let musicKey = 0;

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch (e) {
      /* Storage is not available. */
    }
  }

  function audio() {
    if (ctx) return ctx;
    const AC = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.35;
      master.connect(ctx.destination);
      musicGain = ctx.createGain();
      musicGain.gain.value = 0.18;
      musicGain.connect(master);
    } catch (e) {
      ctx = null;
    }
    return ctx;
  }

  // One note: oscillator type, start and end frequency, length, volume.
  function tone(type, f0, f1, length, volume, delay, target) {
    const a = audio();
    if (!a) return;
    const t = a.currentTime + (delay || 0);
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + length);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain);
    gain.connect(target || master);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }

  function noise(length, volume, delay) {
    const a = audio();
    if (!a) return;
    const t = a.currentTime + (delay || 0);
    const buffer = a.createBuffer(1, Math.max(1, Math.floor(a.sampleRate * length)), a.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = a.createBufferSource();
    const gain = a.createGain();
    src.buffer = buffer;
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(master);
    src.start(t);
  }

  const EFFECTS = {
    shoot: (pitch) => tone("square", 880 * (pitch || 1), 440 * (pitch || 1), 0.07, 0.12),
    deflect: () => { tone("triangle", 300, 240, 0.08, 0.2); tone("triangle", 200, 160, 0.08, 0.15, 0.05); },
    hit: () => { noise(0.12, 0.3); tone("square", 220, 80, 0.15, 0.18); },
    jump: () => tone("square", 300, 620, 0.12, 0.1),
    token: () => { tone("square", 1320, 1320, 0.05, 0.1); tone("square", 1760, 1760, 0.08, 0.1, 0.05); },
    hurt: () => { tone("sawtooth", 200, 70, 0.25, 0.22); noise(0.15, 0.2); },
    die: () => { [440, 330, 247, 165].forEach((f, i) => tone("square", f, f * 0.9, 0.16, 0.18, i * 0.13)); },
    open: () => { tone("sine", 660, 990, 0.12, 0.15); tone("sine", 990, 1320, 0.12, 0.12, 0.08); },
    correct: () => { [523, 659, 784, 1047].forEach((f, i) => tone("square", f, f, 0.1, 0.13, i * 0.07)); },
    wrong: () => { tone("square", 196, 185, 0.18, 0.15); tone("square", 165, 150, 0.25, 0.15, 0.16); },
    roar: () => { tone("sawtooth", 90, 45, 0.8, 0.3); noise(0.6, 0.25); },
    phase: () => { noise(0.4, 0.35); [330, 262, 196].forEach((f, i) => tone("square", f, f, 0.12, 0.2, i * 0.09)); },
    checkpoint: () => { [392, 523, 659].forEach((f, i) => tone("triangle", f, f, 0.12, 0.18, i * 0.08)); },
    clear: () => { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone("square", f, f, 0.14, 0.14, i * 0.11)); },
    switch: () => tone("triangle", 520, 780, 0.06, 0.12),
  };

  function play(name, arg) {
    if (!settings.sound || !EFFECTS[name]) return;
    const a = audio();
    if (!a) return;
    if (a.state === "suspended" && a.resume) a.resume();
    EFFECTS[name](arg);
  }

  // Music: a bass line and an arpeggio over four chords, transposed per stage.
  const CHORDS = [[0, 3, 7], [-4, 0, 3], [-2, 2, 5], [-5, -1, 2]];
  const BASE = 110;
  const freq = (semitones) => BASE * Math.pow(2, semitones / 12);

  function musicTick() {
    const a = audio();
    if (!a || !settings.music || !settings.sound) return;
    const bar = Math.floor(musicStep / 8) % CHORDS.length;
    const chord = CHORDS[bar];
    const step = musicStep % 8;
    if (step % 2 === 0) tone("triangle", freq(musicKey + chord[0] - 12), null, 0.22, 0.5, 0, musicGain);
    const note = chord[[0, 1, 2, 1, 0, 2, 1, 2][step]] + 12;
    tone("square", freq(musicKey + note), null, 0.1, 0.18, 0, musicGain);
    if (step === 0 || step === 4) noise(0.03, 0.05);
    musicStep++;
  }

  function startMusic(key) {
    stopMusic();
    musicKey = key || 0;
    musicStep = 0;
    if (typeof setInterval !== "function") return;
    musicTimer = setInterval(musicTick, 150);
  }

  function stopMusic() {
    if (musicTimer) clearInterval(musicTimer);
    musicTimer = null;
  }

  window.TR_AUDIO = {
    play,
    startMusic,
    stopMusic,
    get sound() { return settings.sound; },
    get music() { return settings.music; },
    setSound(on) { settings.sound = !!on; save(); },
    setMusic(on) { settings.music = !!on; save(); },
    unlock() { const a = audio(); if (a && a.state === "suspended" && a.resume) a.resume(); },
  };
})();
