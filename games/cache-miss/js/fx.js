// Cache Miss: sounds and small effects. Sounds are synthesized with Web Audio (no files).
// Everything fails silently without a DOM or audio, and respects prefers-reduced-motion.
(function () {
  "use strict";

  const SOUND_KEY = "cachemiss.sound";
  const hasDom = typeof document !== "undefined" && typeof document.createElement === "function";
  let muted = false;
  try {
    muted = localStorage.getItem(SOUND_KEY) === "off";
  } catch (e) {
    /* Storage is not available. Sound stays on. */
  }
  let audio = null;
  let master = null;

  function reducedMotion() {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function context() {
    if (muted || !hasDom) return null;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    if (!audio) {
      try {
        audio = new AudioContext();
        master = audio.createGain();
        master.gain.value = 0.15;
        master.connect(audio.destination);
      } catch (e) {
        audio = null;
        return null;
      }
    }
    if (audio.state === "suspended" && typeof audio.resume === "function") audio.resume();
    return audio;
  }

  function tone(ac, frequency, start, length, options) {
    const settings = Object.assign({ type: "sine", volume: 1, slideTo: null }, options || {});
    const oscillator = ac.createOscillator();
    const gain = ac.createGain();
    const t0 = ac.currentTime + start;
    oscillator.type = settings.type;
    oscillator.frequency.setValueAtTime(frequency, t0);
    if (settings.slideTo) oscillator.frequency.exponentialRampToValueAtTime(settings.slideTo, t0 + length);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(settings.volume, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start(t0);
    oscillator.stop(t0 + length + 0.02);
  }

  // A short burst of filtered noise, for the split-flap clack and the train.
  function noise(ac, start, length, frequency, volume) {
    const buffer = ac.createBuffer(1, Math.max(1, Math.floor(ac.sampleRate * length)), ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const source = ac.createBufferSource();
    const filter = ac.createBiquadFilter();
    const gain = ac.createGain();
    source.buffer = buffer;
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    gain.gain.value = volume;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(ac.currentTime + start);
  }

  const SOUNDS = {
    // The two-tone station chime before an announcement.
    chime: (ac) => {
      tone(ac, 659.25, 0, 0.5, { type: "sine", volume: 0.8 });
      tone(ac, 523.25, 0.32, 0.7, { type: "sine", volume: 0.8 });
    },
    flap: (ac) => {
      for (let i = 0; i < 6; i++) noise(ac, i * 0.035, 0.02, 2400, 0.5);
    },
    depart: (ac) => {
      noise(ac, 0, 0.9, 500, 0.6);
      tone(ac, 220, 0, 0.8, { type: "triangle", volume: 0.25, slideTo: 330 });
    },
    correct: (ac) => {
      tone(ac, 880, 0, 0.12, { type: "square", volume: 0.25 });
      tone(ac, 1320, 0.1, 0.25, { type: "triangle", volume: 0.6 });
    },
    partial: (ac) => {
      tone(ac, 660, 0, 0.14, { type: "triangle", volume: 0.6 });
      tone(ac, 700, 0.12, 0.2, { type: "triangle", volume: 0.5 });
    },
    wrong: (ac) => {
      tone(ac, 196, 0, 0.18, { type: "square", volume: 0.3 });
      tone(ac, 185, 0.2, 0.3, { type: "square", volume: 0.3 });
    },
    rack: (ac) => {
      noise(ac, 0, 0.08, 300, 1);
      tone(ac, 110, 0, 0.15, { type: "sine", volume: 0.8 });
      tone(ac, 1760, 0.18, 0.08, { type: "sine", volume: 0.3 });
      tone(ac, 1760, 0.3, 0.08, { type: "sine", volume: 0.3 });
    },
    alarm: (ac) => {
      for (let i = 0; i < 4; i++) tone(ac, i % 2 ? 740 : 988, i * 0.18, 0.16, { type: "sawtooth", volume: 0.18 });
    },
    fanfare: (ac) => {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(ac, f, i * 0.09, 0.4, { type: "triangle", volume: 0.7 }));
    },
    tick: (ac) => tone(ac, 2000, 0, 0.015, { type: "square", volume: 0.08 }),
    key: (ac) => noise(ac, 0, 0.015, 3000, 0.25),
  };

  function play(name) {
    const ac = context();
    if (!ac || !SOUNDS[name]) return;
    try {
      SOUNDS[name](ac);
    } catch (e) {
      /* Sound is optional. */
    }
  }

  function setMuted(value) {
    muted = !!value;
    try {
      localStorage.setItem(SOUND_KEY, muted ? "off" : "on");
    } catch (e) {
      /* Storage is not available. */
    }
    if (!muted) play("chime");
  }

  window.CM_FX = { play, setMuted, isMuted: () => muted, reducedMotion };
})();
