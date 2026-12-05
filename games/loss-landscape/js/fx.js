// Loss Landscape: visual and sound effects.
// - an ambient background: a slow knowledge graph of nodes and links on a canvas
// - particle bursts on correct answers
// - short synthesized sounds (Web Audio, no files), with a mute switch
// Every effect respects prefers-reduced-motion and fails silently without a DOM.
(function () {
  "use strict";

  const SOUND_KEY = "losslandscape.sound";
  const hasDom = typeof document !== "undefined" && typeof document.createElement === "function";

  function reducedMotion() {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  // ------------------------------------------------------------ ambient graph

  const ambient = { canvas: null, ctx: null, nodes: [], tint: [51, 102, 204], target: [51, 102, 204], running: false, pointer: { x: -1e4, y: -1e4 } };

  function parseColor(value) {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(value).trim());
    if (hex) {
      let h = hex[1];
      if (h.length === 3) h = h.replace(/./g, "$&$&");
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    const rgb = /rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(String(value));
    return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
  }

  // Accept "var(--theory)" or a color, and resolve it on the root element.
  function resolveColor(value) {
    if (!hasDom || typeof getComputedStyle !== "function") return null;
    const variable = /var\((--[\w-]+)\)/.exec(String(value));
    const raw = variable ? getComputedStyle(document.documentElement).getPropertyValue(variable[1]) : value;
    return parseColor(raw);
  }

  function setTint(value) {
    const color = resolveColor(value);
    if (color) ambient.target = color;
    if (hasDom && document.body && document.body.style && typeof document.body.style.setProperty === "function") {
      document.body.style.setProperty("--scene-tint", value);
    }
  }

  function resize() {
    const { canvas } = ambient;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    ambient.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = Math.round(Math.min(70, (window.innerWidth * window.innerHeight) / 22000));
    while (ambient.nodes.length < count) {
      ambient.nodes.push({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        vx: (Math.random() - 0.5) * 0.18,
        vy: (Math.random() - 0.5) * 0.18,
        r: 1 + Math.random() * 2.2,
        phase: Math.random() * Math.PI * 2,
      });
    }
    ambient.nodes.length = count;
  }

  function frame(time) {
    if (!ambient.running) return;
    const { ctx, nodes, tint, target, pointer } = ambient;
    const width = window.innerWidth;
    const height = window.innerHeight;
    for (let i = 0; i < 3; i++) tint[i] += (target[i] - tint[i]) * 0.03;
    const color = `${Math.round(tint[0])},${Math.round(tint[1])},${Math.round(tint[2])}`;
    const dark = document.documentElement.getAttribute("data-theme") === "dark" ||
      (document.documentElement.getAttribute("data-theme") !== "light" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const alpha = dark ? 0.55 : 0.32;
    ctx.clearRect(0, 0, width, height);
    for (const node of nodes) {
      node.x += node.vx;
      node.y += node.vy;
      // Nodes drift away from the pointer a little, so the graph feels alive.
      const dx = node.x - pointer.x;
      const dy = node.y - pointer.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 140 && distance > 0) {
        node.x += (dx / distance) * 0.6;
        node.y += (dy / distance) * 0.6;
      }
      if (node.x < -20) node.x = width + 20;
      if (node.x > width + 20) node.x = -20;
      if (node.y < -20) node.y = height + 20;
      if (node.y > height + 20) node.y = -20;
    }
    ctx.lineWidth = 1;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 150) {
          ctx.strokeStyle = `rgba(${color},${((1 - d / 150) * alpha * 0.5).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
    for (const node of nodes) {
      const pulse = 0.65 + 0.35 * Math.sin(time / 1300 + node.phase);
      ctx.fillStyle = `rgba(${color},${(alpha * pulse).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(node.x, node.y, node.r, 0, Math.PI * 2);
      ctx.fill();
    }
    window.requestAnimationFrame(frame);
  }

  function startAmbient(canvas) {
    if (!hasDom || !canvas || typeof canvas.getContext !== "function" || typeof window.requestAnimationFrame !== "function") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ambient.canvas = canvas;
    ambient.ctx = ctx;
    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", (event) => {
      ambient.pointer.x = event.clientX;
      ambient.pointer.y = event.clientY;
    });
    if (reducedMotion()) {
      // Draw one still frame.
      ambient.running = true;
      frame(0);
      ambient.running = false;
      return;
    }
    ambient.running = true;
    document.addEventListener("visibilitychange", () => {
      const visible = document.visibilityState !== "hidden";
      if (visible && !ambient.running) {
        ambient.running = true;
        window.requestAnimationFrame(frame);
      } else if (!visible) ambient.running = false;
    });
    window.requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------ bursts

  const BURST_COLORS = ["#990000", "#339966", "#006699", "var(--color-gold)", "var(--node-color, #36c)"];

  // Throw small particles out of an element (or a point), for a correct answer.
  function burst(target, options) {
    if (!hasDom || reducedMotion() || !document.body || typeof document.body.appendChild !== "function") return;
    const settings = Object.assign({ count: 18, spread: 90, colors: BURST_COLORS }, options || {});
    let x = settings.x;
    let y = settings.y;
    if (target && typeof target.getBoundingClientRect === "function") {
      const box = target.getBoundingClientRect();
      x = box.left + box.width / 2;
      y = box.top + box.height / 2;
    }
    if (typeof x !== "number" || typeof y !== "number") return;
    const layer = document.createElement("div");
    layer.className = "burst";
    layer.setAttribute("aria-hidden", "true");
    layer.style.left = `${x}px`;
    layer.style.top = `${y}px`;
    let html = "";
    for (let i = 0; i < settings.count; i++) {
      const angle = (Math.PI * 2 * i) / settings.count + Math.random() * 0.4;
      const distance = settings.spread * (0.55 + Math.random() * 0.6);
      const color = settings.colors[i % settings.colors.length];
      const size = 4 + Math.random() * 6;
      html += `<i style="--dx:${(Math.cos(angle) * distance).toFixed(1)}px;--dy:${(Math.sin(angle) * distance).toFixed(1)}px;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;background:${color};animation-delay:${(Math.random() * 0.06).toFixed(2)}s"></i>`;
    }
    layer.innerHTML = html;
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 1100);
  }

  // ------------------------------------------------------------ sound

  let muted = false;
  try {
    muted = localStorage.getItem(SOUND_KEY) === "off";
  } catch (e) {
    /* Storage is not available. Sound stays on. */
  }
  let audio = null;
  let master = null;

  function context() {
    if (muted || !hasDom) return null;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    if (!audio) {
      try {
        audio = new AudioContext();
        master = audio.createGain();
        master.gain.value = 0.16;
        master.connect(audio.destination);
      } catch (e) {
        audio = null;
        return null;
      }
    }
    if (audio.state === "suspended" && typeof audio.resume === "function") audio.resume();
    return audio;
  }

  // One note: frequency in Hz, start offset and length in seconds.
  function tone(ac, frequency, start, length, options) {
    const settings = Object.assign({ type: "sine", volume: 1, slideTo: null }, options || {});
    const oscillator = ac.createOscillator();
    const gain = ac.createGain();
    const t0 = ac.currentTime + start;
    oscillator.type = settings.type;
    oscillator.frequency.setValueAtTime(frequency, t0);
    if (settings.slideTo) oscillator.frequency.exponentialRampToValueAtTime(settings.slideTo, t0 + length);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(settings.volume, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
    oscillator.connect(gain);
    gain.connect(master);
    oscillator.start(t0);
    oscillator.stop(t0 + length + 0.02);
  }

  const SOUNDS = {
    click: (ac) => tone(ac, 660, 0, 0.05, { type: "triangle", volume: 0.35 }),
    select: (ac) => tone(ac, 880, 0, 0.06, { type: "triangle", volume: 0.3 }),
    correct: (ac) => {
      tone(ac, 659.25, 0, 0.16, { type: "triangle" });
      tone(ac, 987.77, 0.08, 0.28, { type: "triangle" });
      tone(ac, 1318.5, 0.16, 0.34, { type: "sine", volume: 0.5 });
    },
    partial: (ac) => {
      tone(ac, 587.33, 0, 0.16, { type: "triangle" });
      tone(ac, 659.25, 0.1, 0.24, { type: "triangle", volume: 0.7 });
    },
    wrong: (ac) => {
      tone(ac, 220, 0, 0.26, { type: "sawtooth", volume: 0.35, slideTo: 140 });
      tone(ac, 110, 0, 0.3, { type: "sine", volume: 0.6 });
    },
    page: (ac) => {
      for (let i = 0; i < 3; i++) {
        tone(ac, 1046.5, i * 0.22, 0.1, { type: "square", volume: 0.22 });
        tone(ac, 783.99, i * 0.22 + 0.1, 0.1, { type: "square", volume: 0.22 });
      }
    },
    star: (ac) => tone(ac, 1567.98, 0, 0.3, { type: "sine", volume: 0.6 }),
    level: (ac) => {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(ac, f, i * 0.1, 0.35, { type: "triangle", volume: 0.8 }));
      tone(ac, 1318.5, 0.42, 0.6, { type: "sine", volume: 0.5 });
    },
    fail: (ac) => {
      [392, 349.23, 293.66].forEach((f, i) => tone(ac, f, i * 0.16, 0.3, { type: "triangle", volume: 0.6 }));
    },
    unlock: (ac) => {
      tone(ac, 783.99, 0, 0.12, { type: "triangle" });
      tone(ac, 1174.66, 0.1, 0.4, { type: "sine", volume: 0.7 });
    },
    open: (ac) => tone(ac, 392, 0, 0.22, { type: "sine", volume: 0.5, slideTo: 784 }),
    key: (ac) => tone(ac, 1200 + Math.random() * 300, 0, 0.02, { type: "square", volume: 0.06 }),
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
      /* Storage is not available. The setting lasts for this page only. */
    }
    if (!muted) play("select");
  }

  window.LL_FX = { startAmbient, setTint, burst, play, setMuted, isMuted: () => muted, reducedMotion };
})();
