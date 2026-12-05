// Latent Space: sound and visual effects.
// Sounds are synthesized with Web Audio, so there are no audio files. Everything fails
// silently without a DOM or audio, and motion respects prefers-reduced-motion.
(function () {
  "use strict";

  const SOUND_KEY = "latentspace.sound";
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

  function ctx() {
    if (muted || !hasDom) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audio) {
      try {
        audio = new AC();
        master = audio.createGain();
        master.gain.value = 0.18;
        master.connect(audio.destination);
      } catch (e) {
        audio = null;
        return null;
      }
    }
    if (audio.state === "suspended" && typeof audio.resume === "function") audio.resume();
    return audio;
  }

  function tone(ac, freq, start, length, opts) {
    const o = Object.assign({ type: "sine", gain: 0.5, slide: 0 }, opts);
    const osc = ac.createOscillator();
    const g = ac.createGain();
    const t = ac.currentTime + start;
    osc.type = o.type;
    osc.frequency.setValueAtTime(freq, t);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq + o.slide), t + length);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(g);
    g.connect(master);
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  function noise(ac, start, length, gain, filterFreq) {
    const buffer = ac.createBuffer(1, Math.floor(ac.sampleRate * length), ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = filterFreq || 1200;
    const g = ac.createGain();
    const t = ac.currentTime + start;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t);
  }

  const SOUNDS = {
    click(ac) { tone(ac, 660, 0, 0.06, { type: "triangle", gain: 0.25 }); },
    arm(ac) { tone(ac, 520, 0, 0.08, { type: "triangle", gain: 0.3 }); tone(ac, 780, 0.05, 0.08, { type: "triangle", gain: 0.2 }); },
    clue(ac) { [392, 523, 659].forEach((f, i) => tone(ac, f, i * 0.06, 0.18, { type: "triangle", gain: 0.3 })); },
    own(ac, level) {
      const base = 523 * Math.pow(1.122, Math.min(level || 1, 6) - 1);
      tone(ac, base, 0, 0.16, { type: "triangle", gain: 0.45 });
      tone(ac, base * 1.5, 0.08, 0.24, { type: "sine", gain: 0.35 });
    },
    combo(ac) { [659, 784, 988, 1319].forEach((f, i) => tone(ac, f, i * 0.07, 0.2, { type: "square", gain: 0.12 })); },
    neutral(ac) { noise(ac, 0, 0.25, 0.4, 900); tone(ac, 220, 0, 0.2, { type: "sine", gain: 0.2, slide: -60 }); },
    opponent(ac) { tone(ac, 330, 0, 0.18, { type: "sawtooth", gain: 0.2, slide: -120 }); tone(ac, 247, 0.14, 0.3, { type: "sawtooth", gain: 0.2, slide: -90 }); },
    assassin(ac) {
      noise(ac, 0, 1.2, 0.8, 400);
      tone(ac, 110, 0, 1.4, { type: "sawtooth", gain: 0.4, slide: -70 });
      tone(ac, 116, 0.05, 1.3, { type: "square", gain: 0.2, slide: -80 });
    },
    turn(ac) { tone(ac, 440, 0, 0.12, { type: "sine", gain: 0.3 }); tone(ac, 587, 0.1, 0.18, { type: "sine", gain: 0.3 }); },
    tick(ac) { tone(ac, 1200, 0, 0.04, { type: "square", gain: 0.1 }); },
    timeup(ac) { [880, 660, 440].forEach((f, i) => tone(ac, f, i * 0.12, 0.16, { type: "square", gain: 0.18 })); },
    win(ac) { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(ac, f, i * 0.11, 0.3, { type: "triangle", gain: 0.4 })); },
    right(ac) { tone(ac, 784, 0, 0.12, { type: "triangle", gain: 0.4 }); tone(ac, 1175, 0.09, 0.22, { type: "triangle", gain: 0.35 }); },
    wrong(ac) { tone(ac, 200, 0, 0.3, { type: "sawtooth", gain: 0.25, slide: -60 }); },
    whoosh(ac) { noise(ac, 0, 0.35, 0.25, 2400); },
  };

  function play(name, arg) {
    const ac = ctx();
    if (!ac || !SOUNDS[name]) return;
    try {
      SOUNDS[name](ac, arg);
    } catch (e) {
      /* Ignore audio errors. */
    }
  }

  function setMuted(value) {
    muted = value;
    try {
      localStorage.setItem(SOUND_KEY, value ? "off" : "on");
    } catch (e) {
      /* Storage is not available. */
    }
  }

  // ---------- background: a slowly drifting network of nodes, like points in an embedding space.
  let bg = null;
  function startBackground(canvas) {
    if (!hasDom || !canvas || typeof canvas.getContext !== "function") return;
    const g = canvas.getContext("2d");
    if (!g) return;
    const nodes = [];
    let w = 0;
    let h = 0;
    let tint = "120, 200, 255";
    function resize() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      const target = Math.round(Math.min(90, (w * h) / 16000));
      while (nodes.length < target) nodes.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.25, vy: (Math.random() - 0.5) * 0.25, r: 1 + Math.random() * 1.8 });
      nodes.length = target;
    }
    resize();
    window.addEventListener("resize", resize);
    const still = reducedMotion();
    function frame() {
      g.clearRect(0, 0, w, h);
      for (const n of nodes) {
        if (!still) {
          n.x += n.vx;
          n.y += n.vy;
          if (n.x < 0 || n.x > w) n.vx *= -1;
          if (n.y < 0 || n.y > h) n.vy *= -1;
        }
      }
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[i].x - nodes[j].x;
          const dy = nodes[i].y - nodes[j].y;
          const d2 = dx * dx + dy * dy;
          if (d2 < 140 * 140) {
            g.strokeStyle = `rgba(${tint}, ${0.12 * (1 - Math.sqrt(d2) / 140)})`;
            g.lineWidth = 1;
            g.beginPath();
            g.moveTo(nodes[i].x, nodes[i].y);
            g.lineTo(nodes[j].x, nodes[j].y);
            g.stroke();
          }
        }
      }
      g.fillStyle = `rgba(${tint}, 0.45)`;
      for (const n of nodes) {
        g.beginPath();
        g.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        g.fill();
      }
      if (!still) requestAnimationFrame(frame);
    }
    frame();
    bg = {
      setTint(rgb) {
        tint = rgb;
        if (still) frame();
      },
    };
  }

  function setTint(rgb) {
    if (bg) bg.setTint(rgb);
  }

  // ---------- particles: bursts on cards and confetti on wins.
  let layer = null;
  let parts = [];
  let running = false;
  function ensureLayer() {
    if (!hasDom) return null;
    if (layer) return layer;
    const canvas = document.createElement("canvas");
    if (!canvas || typeof canvas.getContext !== "function") return null;
    canvas.className = "fx-layer";
    document.body.appendChild(canvas);
    const g = canvas.getContext("2d");
    if (!g) return null;
    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    }
    resize();
    window.addEventListener("resize", resize);
    layer = { canvas, g };
    return layer;
  }

  function loop() {
    if (!layer) return;
    const { canvas, g } = layer;
    g.clearRect(0, 0, canvas.width, canvas.height);
    parts = parts.filter((p) => p.life > 0);
    for (const p of parts) {
      p.vy += p.gravity;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.spin;
      p.life -= 1;
      g.globalAlpha = Math.max(0, Math.min(1, p.life / 30));
      g.fillStyle = p.color;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      if (p.shape === "rect") g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      else {
        g.beginPath();
        g.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }
    g.globalAlpha = 1;
    if (parts.length) requestAnimationFrame(loop);
    else running = false;
  }

  function kick() {
    if (!running) {
      running = true;
      requestAnimationFrame(loop);
    }
  }

  function burst(x, y, colors, count) {
    if (reducedMotion() || !ensureLayer()) return;
    for (let i = 0; i < (count || 28); i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 2 + Math.random() * 5;
      parts.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 1.5, gravity: 0.12, size: 3 + Math.random() * 4, color: colors[i % colors.length], life: 40 + Math.random() * 25, rot: 0, spin: 0, shape: "dot" });
    }
    kick();
  }

  function burstAt(element, colors, count) {
    if (!element || typeof element.getBoundingClientRect !== "function") return;
    const r = element.getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, colors, count);
  }

  function confetti(colors) {
    if (reducedMotion() || !ensureLayer()) return;
    const w = window.innerWidth;
    for (let i = 0; i < 180; i++) {
      parts.push({ x: Math.random() * w, y: -20 - Math.random() * 300, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, gravity: 0.05, size: 6 + Math.random() * 6, color: colors[i % colors.length], life: 160 + Math.random() * 80, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 0.3, shape: "rect" });
    }
    kick();
  }

  window.LS_FX = {
    play,
    isMuted: () => muted,
    setMuted,
    startBackground,
    setTint,
    burstAt,
    confetti,
    reducedMotion,
  };
})();
