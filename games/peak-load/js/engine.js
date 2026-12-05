// Peak Load engine: draws the serving floor, reads keyboards, gamepads and touch, and runs the menus.
// The rules live in js/sim.js (window.PL_SIM); content in js/content/*.js.
(function () {
  "use strict";

  const SIM = window.PL_SIM;
  const SHIFTS = window.PL_SHIFTS || [];
  const MANUAL = window.PL_MANUAL || [];
  const PREFIXES = window.PL_PREFIXES || [];
  const BRAND = window.LL_BRAND || { img: () => "" };
  const STORE = "peakload.v1";
  const W = 960;
  const H = 544;
  const STEP = 1 / 60;
  const OPERATOR_COLORS = ["#ffd166", "#c792ff"];

  // ------------------------------------------------------------ saved state
  function fresh() {
    return { version: 1, started: false, shifts: {}, manual: {}, sound: true };
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE) || "null");
      if (s && s.version === 1) return Object.assign(fresh(), s);
    } catch (e) {
      /* Storage is not available. */
    }
    return fresh();
  }
  let saved = load();
  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(saved));
    } catch (e) {
      /* Storage is not available. */
    }
  }

  // ------------------------------------------------------------ DOM
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const bannerEl = document.getElementById("banner");
  const screenEl = document.getElementById("screen");
  const helpEl = document.getElementById("controls-help");
  const touchEl = document.getElementById("touch");

  function esc(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const pct = (x) => `${Math.round(x * 100)}%`;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const starText = (n) => [0, 1, 2].map((i) => `<i class="${i < n ? "on" : ""}">★</i>`).join("");
  const sourceLinks = (sources) => (sources || []).map((s) => `<a class="src" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">📖 ${esc(s.title)} ↗</a>`).join("");

  function fitCanvas() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ------------------------------------------------------------ sound (tiny Web Audio blips)
  const SFX = (function () {
    let ac = null;
    function unlock() {
      if (ac || !saved.sound) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ac = new AC();
      } catch (e) {
        ac = null;
      }
    }
    function tone(freq, dur, type, vol, slide) {
      if (!ac || !saved.sound) return;
      const t = ac.currentTime;
      const o = ac.createOscillator();
      const gn = ac.createGain();
      o.type = type || "square";
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
      gn.gain.setValueAtTime(vol || 0.05, t);
      gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(gn).connect(ac.destination);
      o.start(t);
      o.stop(t + dur);
    }
    const sounds = {
      pick: () => tone(660, 0.06, "square", 0.04),
      drop: () => tone(440, 0.07, "square", 0.04),
      launch: () => tone(220, 0.25, "sawtooth", 0.05, 520),
      done: () => { tone(784, 0.08, "triangle", 0.06); setTimeout(() => tone(1046, 0.1, "triangle", 0.06), 70); },
      timeout: () => tone(180, 0.2, "square", 0.05, 90),
      reject: () => tone(140, 0.15, "square", 0.04),
      shed: () => tone(300, 0.1, "triangle", 0.05, 200),
      oom: () => { tone(110, 0.5, "sawtooth", 0.08, 40); tone(90, 0.6, "square", 0.05, 30); },
      restart: () => tone(330, 0.3, "triangle", 0.06, 880),
      phase: () => tone(523, 0.18, "triangle", 0.05, 784),
      alarm: () => { tone(880, 0.15, "square", 0.05); setTimeout(() => tone(660, 0.15, "square", 0.05), 180); },
    };
    return { unlock, play: (name) => sounds[name] && sounds[name]() };
  })();

  // ------------------------------------------------------------ input
  const KEYS = {
    solo: [{ up: ["KeyW", "ArrowUp"], down: ["KeyS", "ArrowDown"], left: ["KeyA", "ArrowLeft"], right: ["KeyD", "ArrowRight"], grab: ["Space", "KeyE", "KeyJ"], use: ["KeyF", "KeyK", "ShiftLeft"] }],
    coop: [
      { up: ["KeyW"], down: ["KeyS"], left: ["KeyA"], right: ["KeyD"], grab: ["KeyF"], use: ["KeyG"] },
      { up: ["ArrowUp"], down: ["ArrowDown"], left: ["ArrowLeft"], right: ["ArrowRight"], grab: ["Period", "Numpad1", "Enter"], use: ["Slash", "Numpad2", "ShiftRight"] },
    ],
  };
  const held = new Set();
  // Keys pressed since the last read, so a tap shorter than one frame still counts.
  const tapped = new Set();
  const was = [{ grab: false, use: false }, { grab: false, use: false }];
  const touch = { x: 0, y: 0, grab: false, use: false };

  function readControls(players) {
    const maps = players === 1 ? KEYS.solo : KEYS.coop;
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    const out = [];
    for (let i = 0; i < players; i++) {
      const m = maps[i];
      const on = (a) => m[a].some((k) => held.has(k));
      const tap = (a) => m[a].some((k) => tapped.has(k));
      let x = (on("right") ? 1 : 0) - (on("left") ? 1 : 0);
      let y = (on("down") ? 1 : 0) - (on("up") ? 1 : 0);
      let g = on("grab");
      let u = on("use");
      const gTap = tap("grab");
      const uTap = tap("use");
      const pad = pads[i];
      if (pad) {
        const b = (n) => !!(pad.buttons[n] && pad.buttons[n].pressed);
        const ax = pad.axes[0] || 0;
        const ay = pad.axes[1] || 0;
        if (Math.abs(ax) > 0.25) x = ax;
        if (Math.abs(ay) > 0.25) y = ay;
        if (b(14)) x = -1;
        if (b(15)) x = 1;
        if (b(12)) y = -1;
        if (b(13)) y = 1;
        g = g || b(0);
        u = u || b(2) || b(1);
      }
      if (i === 0 && players === 1) {
        if (touch.x || touch.y) {
          x = touch.x;
          y = touch.y;
        }
        g = g || touch.grab;
        u = u || touch.use;
      }
      out.push({ x, y, grab: (g && !was[i].grab) || gTap, use: (u && !was[i].use) || uTap, useHeld: u || uTap });
      was[i].grab = g;
      was[i].use = u;
    }
    tapped.clear();
    return out;
  }

  // ------------------------------------------------------------ game state
  let game = null; // the PL_SIM game
  let mode = "menu"; // menu | countdown | play | paused | done
  let countdown = 0;
  let shiftIndex = 0;
  let players = 1;
  let bannerTimer = 0;
  let shake = 0;
  let clock = 0;

  function startShift(i, n) {
    shiftIndex = i;
    players = n;
    game = SIM.create(SHIFTS[i], { players: n });
    mode = "countdown";
    countdown = 3;
    closeScreen();
    hideBanner();
    saved.started = true;
    save();
    updateHelp();
  }

  // ------------------------------------------------------------ banners
  function showBanner(html, kind, seconds) {
    bannerEl.className = `banner ${kind || ""}`;
    bannerEl.innerHTML = html;
    bannerEl.hidden = false;
    bannerTimer = seconds || 8;
  }
  function hideBanner() {
    bannerEl.hidden = true;
    bannerTimer = 0;
  }

  function handleEvents() {
    const evs = game.events.splice(0);
    evs.forEach((e) => {
      if (e.type === "phase") {
        const ph = game.shift.phases[e.phase];
        SFX.play(ph.incident ? "alarm" : "phase");
        if (ph.manual) saved.manual[ph.manual] = true;
        showBanner(`<b>${ph.incident ? "⚠ " : ""}${esc(ph.title)}</b><span>${esc(ph.tip)}</span>`, ph.incident ? "incident" : "", ph.incident ? 9 : 10);
      } else if (e.type === "oom") {
        SFX.play("oom");
        shake = 0.5;
        saved.manual.memory = true;
        showBanner(`<b>⚠ GPU ${e.gpu + 1}: CUDA out of memory</b><span>The batch needed ${e.mem} GB of KV cache; the GPU has ${SIM.RULES.gpuMemory} GB. The requests went back to the queue as retries and the cache is cold. Stand at the tray and hold <kbd>use</kbd> to restart.</span>`, "incident", 8);
      } else if (e.type === "end") {
        finishShift();
      } else {
        SFX.play(e.type);
      }
    });
  }

  // ------------------------------------------------------------ loop
  let last = 0;
  let acc = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    last = now;
    clock += dt;
    if (game && (mode === "play" || mode === "countdown")) {
      if (mode === "countdown") {
        countdown -= dt;
        readControls(players);
        if (countdown <= 0) mode = "play";
      } else {
        acc += dt;
        while (acc >= STEP && mode === "play") {
          SIM.step(game, STEP, readControls(players));
          handleEvents();
          acc -= STEP;
        }
      }
      if (bannerTimer > 0) {
        bannerTimer -= dt;
        if (bannerTimer <= 0) hideBanner();
      }
      if (shake > 0) shake -= dt;
    } else {
      acc = 0;
    }
    render();
    requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------ drawing helpers
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function glow(color, blur) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
  }
  function noGlow() {
    ctx.shadowBlur = 0;
  }
  function text(str, x, y, color, size, align, weight) {
    ctx.fillStyle = color;
    ctx.font = `${weight || 700} ${size || 12}px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`;
    ctx.textAlign = align || "left";
    ctx.textBaseline = "middle";
    ctx.fillText(str, x, y);
  }

  // A request card: colour stripe and letter for its prefix, a patience ring, wide when long-context.
  function drawRequest(r, x, y, scale, t) {
    const p = SIM.prefixOf(r.prefix);
    const s = scale || 1;
    const w = (r.long ? 78 : 58) * s;
    const h = 34 * s;
    const left = t != null ? Math.max(0, (r.deadline - t) / r.patience) : 1;
    const urgent = left < 0.2;
    const jx = urgent && !reducedMotion() ? Math.sin(clock * 40) * 1.5 : 0;
    ctx.save();
    ctx.translate(x + jx, y);
    rr(-w / 2, -h / 2, w, h, 7 * s);
    ctx.fillStyle = "#151b26";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = urgent ? "#ff6b6b" : p.color;
    ctx.stroke();
    // Long-context cards get a hatched body: lots of tokens.
    if (r.long) {
      ctx.save();
      rr(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4, 6 * s);
      ctx.clip();
      ctx.strokeStyle = p.color + "33";
      ctx.lineWidth = 3 * s;
      for (let i = -w; i < w; i += 8 * s) {
        ctx.beginPath();
        ctx.moveTo(i, h / 2);
        ctx.lineTo(i + h, -h / 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    // Patience ring around the letter.
    const bx = -w / 2 + 15 * s;
    ctx.beginPath();
    ctx.arc(bx, 0, 11 * s, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.fill();
    if (t != null) {
      ctx.beginPath();
      ctx.arc(bx, 0, 13.5 * s, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
      ctx.strokeStyle = left > 0.5 ? "#9dff8a" : left > 0.2 ? "#ffd166" : "#ff6b6b";
      ctx.lineWidth = 2.5 * s;
      ctx.stroke();
    }
    text(p.letter, bx, 1 * s, "#0b0f16", 13 * s, "center", 900);
    text(r.long ? "32k" : "chat", bx + 17 * s, 0, "#e8eef8", 10 * s, "left", 700);
    if (r.retry) text("↻", w / 2 - 8 * s, -h / 2 + 8 * s, "#ffd166", 11 * s, "center", 900);
    ctx.restore();
  }

  function drawFloor() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#0b1018");
    g.addColorStop(1, "#0f1520");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(120,160,220,.06)";
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 52);
      ctx.lineTo(x + 0.5, H);
      ctx.stroke();
    }
    for (let y = 52; y < H; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(W, y + 0.5);
      ctx.stroke();
    }
  }

  function drawIngress(m) {
    const a = m.ingress;
    rr(a.x, a.y, a.w, a.h, 10);
    ctx.fillStyle = "#121a28";
    ctx.fill();
    ctx.strokeStyle = "#2a3a55";
    ctx.lineWidth = 2;
    ctx.stroke();
    // Conveyor rollers.
    ctx.strokeStyle = "rgba(140,170,220,.12)";
    const off = reducedMotion() ? 0 : (clock * 20) % 12;
    for (let y = a.y + 6 + off; y < a.y + a.h - 4; y += 12) {
      ctx.beginPath();
      ctx.moveTo(a.x + 8, y);
      ctx.lineTo(a.x + a.w - 8, y);
      ctx.stroke();
    }
    text("QUEUE", a.x + a.w / 2, a.y - 8, "#7f93b5", 10, "center", 800);
    const full = game && game.queue.every(Boolean);
    if (full) text("FULL · 503s", a.x + a.w / 2, a.y + a.h + 8, "#ff6b6b", 10, "center", 900);
  }

  function drawBin(m) {
    const b = m.bin;
    rr(b.x, b.y, b.w, b.h, 8);
    ctx.fillStyle = "#2a1620";
    ctx.fill();
    ctx.strokeStyle = "#ff6b6b";
    ctx.lineWidth = 2;
    ctx.stroke();
    text("429", b.x + b.w / 2, b.y + 24, "#ff9b9b", 16, "center", 900);
    text("shed", b.x + b.w / 2, b.y + 44, "#c77", 10, "center", 700);
  }

  function drawRack(m) {
    const r = m.rack;
    rr(r.x, r.y, r.w, r.h, 4);
    ctx.fillStyle = "#18202e";
    ctx.fill();
    ctx.strokeStyle = "#2c3a52";
    ctx.stroke();
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = "#0d121b";
      ctx.fillRect(r.x + 5, r.y + 6 + i * 13, r.w - 10, 9);
      const on = Math.sin(clock * 3 + i * 1.7) > 0.2;
      ctx.fillStyle = on ? "#9dff8a" : "#2e4a33";
      ctx.fillRect(r.x + r.w - 12, r.y + 9 + i * 13, 3, 3);
    }
  }

  function drawGpu(gpu, m, focusColors) {
    const { tray, body } = m;
    const R = SIM.RULES;
    // Tray: the next batch being staged.
    rr(tray.x, tray.y, tray.w, tray.h, 8);
    ctx.fillStyle = "#141c2a";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = focusColors.length ? focusColors[0] : "#2a3a55";
    if (focusColors.length) glow(focusColors[0], 12);
    ctx.stroke();
    noGlow();
    m.slots.forEach((s, i) => {
      const r = gpu.tray[i];
      if (r) drawRequest(r, s.x, s.y, 0.95, game.t);
      else {
        rr(s.x - 24, s.y - 14, 48, 28, 6);
        ctx.strokeStyle = "rgba(140,170,220,.15)";
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });
    // Projected KV memory of the staged batch.
    const mem = gpu.tray.reduce((s, r) => s + (r ? SIM.memOf(r) : 0), 0);
    const over = mem > R.gpuMemory;
    const gx = tray.x - 12;
    const gh = tray.h - 20;
    ctx.fillStyle = "#0d121b";
    ctx.fillRect(gx, tray.y + 10, 6, gh);
    ctx.fillStyle = over ? "#ff6b6b" : mem > R.gpuMemory * 0.8 ? "#ffd166" : "#4dd2ff";
    const fh = Math.min(1, mem / R.gpuMemory) * gh;
    ctx.fillRect(gx, tray.y + 10 + gh - fh, 6, fh);
    text("TRAY", tray.x + tray.w / 2, tray.y - 9, "#7f93b5", 10, "center", 800);
    if (mem) text(`${mem}/${R.gpuMemory} GB`, tray.x + tray.w / 2, tray.y + tray.h + 9, over ? "#ff6b6b" : "#9fb3d4", 10, "center", 800);
    if (over && Math.floor(clock * 3) % 2 === 0) text("OOM RISK", tray.x + tray.w / 2, tray.y + tray.h + 22, "#ff6b6b", 10, "center", 900);

    // GPU body.
    const crashed = gpu.state === "crashed";
    const running = gpu.state === "running";
    rr(body.x, body.y, body.w, body.h, 12);
    const bg = ctx.createLinearGradient(body.x, body.y, body.x, body.y + body.h);
    bg.addColorStop(0, crashed ? "#3a1218" : "#1a2536");
    bg.addColorStop(1, crashed ? "#22090d" : "#111926");
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 2;
    const edge = crashed ? (Math.floor(clock * 4) % 2 ? "#ff6b6b" : "#7a2030") : running ? "#4dd2ff" : "#2e4060";
    if (running) glow("#4dd2ff", 14);
    ctx.strokeStyle = edge;
    ctx.stroke();
    noGlow();
    // Cooling fins.
    ctx.fillStyle = "rgba(255,255,255,.04)";
    for (let i = 0; i < 6; i++) ctx.fillRect(body.x + body.w - 46 + i * 7, body.y + 12, 3, 40);
    text(`GPU ${gpu.index + 1}`, body.x + 14, body.y + 18, "#e8eef8", 14, "left", 900);
    const status = crashed ? "CUDA OOM" : running ? (gpu.oom ? "ALLOCATING…" : gpu.elapsed < gpu.prefill ? "PREFILL" : "DECODE") : "IDLE";
    text(status, body.x + 80, body.y + 18, crashed ? "#ff6b6b" : running ? "#4dd2ff" : "#7f93b5", 11, "left", 800);

    // KV cache: the prefixes this GPU remembers.
    text("KV CACHE", body.x + 14, body.y + 46, "#7f93b5", 10, "left", 800);
    for (let i = 0; i < R.cacheSlots; i++) {
      const id = gpu.cache[i];
      const cx = body.x + 92 + i * 36;
      const cy = body.y + 46;
      rr(cx - 14, cy - 12, 28, 24, 6);
      if (id) {
        const p = SIM.prefixOf(id);
        ctx.fillStyle = p.color;
        ctx.fill();
        text(p.letter, cx, cy + 1, "#0b0f16", 13, "center", 900);
      } else {
        ctx.strokeStyle = "rgba(140,170,220,.25)";
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // The running batch and its progress: prefill (orange), then decode (green).
    const by = body.y + 82;
    if (running) {
      gpu.batch.forEach((r, i) => {
        const p = SIM.prefixOf(r.prefix);
        const x = body.x + 22 + i * 44;
        rr(x - 16, by - 11, r.long ? 40 : 32, 22, 5);
        ctx.fillStyle = p.color + (r.hit ? "ff" : "99");
        ctx.fill();
        text(p.letter, x, by, "#0b0f16", 11, "center", 900);
        if (r.hit) text("⚡", x + 12, by - 1, "#0b0f16", 10, "center", 900);
      });
      const px = body.x + 14;
      const pw = body.w - 28;
      const py = by + 26;
      ctx.fillStyle = "#0b1018";
      ctx.fillRect(px, py, pw, 10);
      const preW = (gpu.prefill / gpu.dur) * pw;
      const done = Math.min(1, gpu.elapsed / gpu.dur) * pw;
      ctx.fillStyle = "#ff9f43";
      ctx.fillRect(px, py, Math.min(done, preW), 10);
      if (done > preW) {
        ctx.fillStyle = "#9dff8a";
        ctx.fillRect(px + preW, py, done - preW, 10);
      }
      ctx.strokeStyle = "rgba(255,255,255,.2)";
      ctx.beginPath();
      ctx.moveTo(px + preW, py - 2);
      ctx.lineTo(px + preW, py + 12);
      ctx.stroke();
      // KV memory in use.
      const mu = Math.min(1, gpu.mem / R.gpuMemory);
      text(`KV ${gpu.mem}/${R.gpuMemory} GB`, px, py + 26, gpu.oom ? "#ff6b6b" : "#9fb3d4", 10, "left", 800);
      ctx.fillStyle = "#0b1018";
      ctx.fillRect(px + 92, py + 22, pw - 92, 8);
      ctx.fillStyle = gpu.oom ? "#ff6b6b" : "#4dd2ff";
      ctx.fillRect(px + 92, py + 22, (pw - 92) * mu, 8);
      if (gpu.oom) {
        ctx.fillStyle = "#ff6b6b";
        ctx.fillRect(px + 92 + (pw - 92), py + 22, 4, 8);
      }
    } else if (crashed) {
      text("hold USE to restart", body.x + body.w / 2, by + 6, "#ffb3b3", 11, "center", 700);
      const cx = body.x + body.w / 2;
      const cy = by + 44;
      ctx.beginPath();
      ctx.arc(cx, cy, 18, 0, Math.PI * 2);
      ctx.strokeStyle = "#4a1a22";
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * gpu.restart);
      ctx.strokeStyle = "#9dff8a";
      ctx.stroke();
      text("⟲", cx, cy + 1, "#ffb3b3", 16, "center", 900);
    } else {
      text("USE at the tray to launch", body.x + body.w / 2, by + 20, "#5f7393", 11, "center", 700);
    }
  }

  function drawEgress(m) {
    const e = m.egress;
    rr(e.x, e.y, e.w, e.h, 12);
    ctx.fillStyle = "#101826";
    ctx.fill();
    ctx.strokeStyle = "#2a3a55";
    ctx.lineWidth = 2;
    ctx.stroke();
    text("USERS", e.x + e.w / 2, e.y - 8, "#7f93b5", 10, "center", 800);
    // A crowd of little users.
    for (let i = 0; i < 24; i++) {
      const x = e.x + 22 + (i % 4) * 34;
      const y = e.y + 40 + Math.floor(i / 4) * 72;
      ctx.fillStyle = "#24324a";
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
      rr(x - 10, y + 9, 20, 14, 6);
      ctx.fill();
    }
    game.flying.forEach((f) => {
      const k = f.t;
      const x = f.x + (f.tx - f.x) * k;
      const y = f.y + (f.ty - f.y) * k - Math.sin(k * Math.PI) * 30;
      ctx.fillStyle = f.late ? "#ffd166" : f.color;
      glow(ctx.fillStyle, 10);
      for (let j = 0; j < 4; j++) {
        ctx.globalAlpha = 1 - j * 0.22;
        ctx.fillRect(x - j * 10, y - 3, 6, 6);
      }
      ctx.globalAlpha = 1;
      noGlow();
    });
  }

  function drawPlayer(p) {
    const color = OPERATOR_COLORS[p.index];
    const bob = reducedMotion() ? 0 : Math.sin(p.walk) * 1.5;
    ctx.save();
    ctx.translate(p.x, p.y + bob);
    ctx.fillStyle = "rgba(0,0,0,.35)";
    ctx.beginPath();
    ctx.ellipse(0, 14 - bob, 14, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fillStyle = "#1d2635";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = color;
    glow(color, 10);
    ctx.stroke();
    noGlow();
    // Visor, facing the walking direction.
    const a = Math.atan2(p.fy, p.fx);
    ctx.rotate(a);
    rr(3, -6, 10, 12, 4);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
    if (game.players.length > 1) text(`P${p.index + 1}`, p.x, p.y + 26, color, 10, "center", 900);
    // The stack of requests being carried.
    p.carry.forEach((r, i) => drawRequest(r, p.x, p.y - 30 - i * 16, 0.62, game.t));
    if (p.sayT > 0) {
      ctx.globalAlpha = Math.min(1, p.sayT * 2);
      ctx.font = "800 11px ui-monospace, Menlo, Consolas, monospace";
      const w = ctx.measureText(p.say).width + 14;
      const y = p.y - 40 - p.carry.length * 16;
      rr(p.x - w / 2, y - 11, w, 20, 8);
      ctx.fillStyle = "rgba(10,14,22,.92)";
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      text(p.say, p.x, y, "#fff", 11, "center", 800);
      ctx.globalAlpha = 1;
    }
  }

  function drawFocus(p) {
    const f = p.focus;
    if (!f) return;
    const color = OPERATOR_COLORS[p.index];
    const m = game.map;
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    glow(color, 12);
    if (f.kind === "queue") {
      const s = m.queueSlots[f.index];
      rr(s.x - 44, s.y - 22, 88, 44, 9);
      ctx.stroke();
    } else if (f.kind === "bin") {
      rr(m.bin.x - 4, m.bin.y - 4, m.bin.w + 8, m.bin.h + 8, 10);
      ctx.stroke();
    }
    noGlow();
  }

  function drawHud() {
    const s = game.stats;
    const shift = game.shift;
    ctx.fillStyle = "rgba(8,11,17,.92)";
    ctx.fillRect(0, 0, W, 46);
    ctx.fillStyle = "#1f2b40";
    ctx.fillRect(0, 46, W, 2);
    const ph = shift.phases[Math.max(0, game.phase)];
    text(shift.name.toUpperCase(), 16, 16, "#ffd166", 12, "left", 900);
    text(ph.title, 16, 33, ph.incident ? "#ff6b6b" : "#9fb3d4", 12, "left", 700);
    const tl = Math.max(0, shift.duration - game.t);
    text(fmtTime(tl), W / 2, 23, tl < 15 ? "#ff6b6b" : "#e8eef8", 24, "center", 900);
    // Goodput: requests answered within their deadline, out of all that arrived.
    const gp = s.arrived ? s.onTime / s.arrived : 1;
    const bx = 610;
    const bw = 170;
    text("SLO", bx - 34, 23, "#7f93b5", 11, "left", 800);
    ctx.fillStyle = "#151d2b";
    ctx.fillRect(bx, 15, bw, 16);
    ctx.fillStyle = gp >= shift.stars[2] ? "#9dff8a" : gp >= shift.stars[0] ? "#ffd166" : "#ff6b6b";
    ctx.fillRect(bx, 15, bw * gp, 16);
    shift.stars.forEach((x, i) => {
      ctx.fillStyle = "#0b0f16";
      ctx.fillRect(bx + bw * x - 1, 13, 2, 20);
      text("★", bx + bw * x, 8, gp >= x ? "#ffd166" : "#3a4a66", 9, "center", 900);
    });
    text(pct(gp), bx + bw + 8, 23, "#e8eef8", 12, "left", 900);
    text(`${s.score}`, W - 16, 17, "#e8eef8", 16, "right", 900);
    text(`${s.onTime} on time · ${s.timeout} lost`, W - 16, 35, "#7f93b5", 10, "right", 700);
  }

  function render() {
    ctx.save();
    if (shake > 0 && !reducedMotion()) ctx.translate((Math.random() - 0.5) * 8 * shake, (Math.random() - 0.5) * 8 * shake);
    if (!game) {
      drawAttract();
      ctx.restore();
      return;
    }
    const m = game.map;
    drawFloor();
    drawIngress(m);
    game.queue.forEach((r, i) => r && drawRequest(r, m.queueSlots[i].x, m.queueSlots[i].y, 1, game.t));
    drawBin(m);
    drawRack(m);
    game.gpus.forEach((gpu, i) => {
      const focusColors = game.players.filter((p) => p.focus && p.focus.kind === "gpu" && p.focus.index === i).map((p) => OPERATOR_COLORS[p.index]);
      drawGpu(gpu, m.gpus[i], focusColors);
    });
    drawEgress(m);
    game.players.forEach(drawFocus);
    game.players.slice().sort((a, b) => a.y - b.y).forEach(drawPlayer);
    game.effects.forEach((e) => {
      ctx.globalAlpha = Math.max(0, 1 - e.t / 1.2);
      text(e.text, e.x, e.y - e.t * 30, e.color, 14, "center", 900);
    });
    ctx.globalAlpha = 1;
    drawHud();
    if (mode === "countdown") {
      ctx.fillStyle = "rgba(5,8,12,.45)";
      ctx.fillRect(0, 48, W, H - 48);
      text(countdown > 0.4 ? String(Math.ceil(countdown)) : "GO", W / 2, H / 2, "#ffd166", 72, "center", 900);
    }
    ctx.restore();
  }

  // Background for the menus: a quiet, animated serving floor.
  function drawAttract() {
    drawFloor();
    for (let i = 0; i < 14; i++) {
      const k = (clock * 0.12 + i / 14) % 1;
      const p = PREFIXES[i % PREFIXES.length];
      const y = 80 + ((i * 97) % 420);
      ctx.globalAlpha = 0.35;
      drawRequest({ prefix: p.id, long: i % 4 === 0, deadline: 1, patience: 1 }, -60 + k * (W + 120), y, 0.9);
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ screens
  let screenKeys = null;
  function showScreen(html, kind, onKey) {
    screenEl.className = `screen open ${kind || ""}`;
    screenEl.innerHTML = html;
    screenKeys = onKey || null;
    const first = screenEl.querySelector("[autofocus], .btn.primary, .btn");
    if (first) first.focus();
  }
  function closeScreen() {
    screenEl.className = "screen";
    screenEl.innerHTML = "";
    screenKeys = null;
  }
  function bind(handlers) {
    screenEl.querySelectorAll("[data-go]").forEach((el) => {
      el.onclick = () => {
        SFX.unlock();
        const fn = handlers[el.dataset.go];
        if (fn) fn(el);
      };
    });
  }

  function renderTitle() {
    game = null;
    mode = "menu";
    hideBanner();
    updateHelp();
    const shift = SHIFTS[0];
    const best = saved.shifts[shift.id];
    showScreen(`
      <div class="title">
        <a class="back" href="../../index.html">← All games</a>
        <p class="kicker">A co-op game about serving LLMs</p>
        <h1 class="logo" aria-label="Peak Load"><span>PEAK</span><span>LOAD</span></h1>
        <p class="pitch">Requests flood in. Two GPUs, one queue, and you. Batch them, keep each prompt's KV cache warm, don't blow the GPU memory, and shed what you can't serve before the users give up.</p>
        <div class="menu">
          <button class="btn primary" data-go="solo">▶ Play · 1 operator</button>
          <button class="btn" data-go="coop">👥 Co-op · 2 operators</button>
          <button class="btn" data-go="manual">📖 Field manual <small>${Object.keys(saved.manual).length}/${MANUAL.length}</small></button>
          <button class="btn" data-go="how">? How to play</button>
        </div>
        <p class="meta">${best ? `${esc(shift.name)}: best ${starText(best.stars)} · ${pct(best.goodput)} SLO · ${best.score} points` : "Shift 1: Launch Day · about 3 minutes"}</p>
        <div class="toggles"><button class="chip" data-go="sound">${saved.sound ? "🔊 Sound on" : "🔇 Sound off"}</button></div>
        <p class="fine">${BRAND.img ? BRAND.img("wikimedia", "fine-logo", "") : ""} Part of the learning games. Original game; no data leaves your browser.</p>
      </div>`, "title-screen");
    bind({
      solo: () => renderBriefing(0, 1),
      coop: () => renderBriefing(0, 2),
      manual: () => renderManual(),
      how: () => renderHow(),
      sound: () => {
        saved.sound = !saved.sound;
        save();
        renderTitle();
      },
    });
  }

  function controlsHtml(n) {
    if (n === 1) {
      return `<ul class="keys">
        <li><b>Move</b> <kbd>WASD</kbd> or <kbd>arrows</kbd></li>
        <li><b>Grab / drop</b> <kbd>Space</kbd> <kbd>E</kbd> <kbd>J</kbd></li>
        <li><b>Use</b> (launch, restart) <kbd>F</kbd> <kbd>K</kbd> <kbd>Shift</kbd></li>
        <li><b>Gamepad</b> stick, <kbd>A</kbd> grab, <kbd>X</kbd> use · <b>Pause</b> <kbd>Esc</kbd></li></ul>`;
    }
    return `<div class="two"><ul class="keys p1"><li class="who">Operator 1</li><li><b>Move</b> <kbd>WASD</kbd></li><li><b>Grab / drop</b> <kbd>F</kbd></li><li><b>Use</b> <kbd>G</kbd></li></ul>
      <ul class="keys p2"><li class="who">Operator 2</li><li><b>Move</b> <kbd>arrows</kbd></li><li><b>Grab / drop</b> <kbd>.</kbd> or <kbd>Enter</kbd></li><li><b>Use</b> <kbd>/</kbd> or <kbd>Shift</kbd></li></ul></div>
      <p class="small">Gamepads work too: stick, <kbd>A</kbd> grab, <kbd>X</kbd> use. Pause with <kbd>Esc</kbd>. Talk to each other!</p>`;
  }

  function rulesHtml() {
    return `<ol class="rules">
      <li><b>Batch.</b> Carry requests (up to 3) from the queue to a GPU tray, then <em>use</em> the tray to launch. Decode time barely changes with batch size, so full batches serve more users.</li>
      <li><b>Keep caches warm.</b> Each colour is a system prompt. A GPU remembers its last 2 prefixes; a matching request (⚡) skips most of its prefill.</li>
      <li><b>Mind the memory.</b> A chat needs 2 GB of KV cache, a 32k contract 5 GB. A GPU has 10 GB. Over that, it crashes and must be restarted.</li>
      <li><b>Shed.</b> Every request has a patience ring. A request in the 429 bin costs 2 points; a timeout costs 10.</li>
    </ol>`;
  }

  function renderBriefing(i, n) {
    const shift = SHIFTS[i];
    showScreen(`
      <div class="panel briefing">
        <p class="kicker">Shift ${i + 1}${n === 2 ? " · co-op" : ""}</p>
        <h2>${esc(shift.name)}</h2>
        <p class="lede">${esc(shift.intro)}</p>
        ${rulesHtml()}
        ${controlsHtml(n)}
        <p class="small">Goal: answer requests inside their deadline. Stars at ${shift.stars.map(pct).join(", ")} of all requests.</p>
        <div class="menu row"><button class="btn ghost" data-go="back">← Back</button><button class="btn primary" data-go="start" autofocus>Start shift ▶</button></div>
      </div>`, "", (e) => {
      if (e.code === "Enter" || e.code === "Space") startShift(i, n);
    });
    bind({ back: renderTitle, start: () => startShift(i, n) });
  }

  function renderHow() {
    showScreen(`
      <div class="panel">
        <h2>How to play</h2>
        <p class="lede">You run the inference floor on launch day. Requests arrive in the queue on the left. Answers stream to the users on the right.</p>
        ${rulesHtml()}
        <h3>One operator</h3>${controlsHtml(1)}
        <h3>Two operators</h3>${controlsHtml(2)}
        <div class="menu row"><button class="btn primary" data-go="back">← Back</button></div>
      </div>`);
    bind({ back: renderTitle });
  }

  function renderManual(openId) {
    const entry = MANUAL.find((m) => m.id === openId);
    if (entry) {
      saved.manual[entry.id] = true;
      save();
      showScreen(`
        <div class="panel manual">
          <p class="kicker">Field manual</p>
          <h2><span class="glyph">${esc(entry.glyph)}</span> ${esc(entry.title)}</h2>
          <p class="lede">${esc(entry.summary)}</p>
          ${entry.body.map((p) => `<p>${esc(p)}</p>`).join("")}
          <p class="sources">${sourceLinks(entry.sources)}</p>
          <div class="menu row"><button class="btn primary" data-go="back">← Manual</button></div>
        </div>`);
      bind({ back: () => renderManual() });
      return;
    }
    showScreen(`
      <div class="panel manual">
        <h2>Field manual</h2>
        <p class="lede">What you practise on the floor, and why it works on real inference servers.</p>
        <ul class="entries">${MANUAL.map((m) => `<li><button class="entry" data-go="open" data-id="${esc(m.id)}"><span class="glyph">${esc(m.glyph)}</span><span><b>${esc(m.title)}</b><small>${esc(m.summary)}</small></span>${saved.manual[m.id] ? "" : '<em class="new">new</em>'}</button></li>`).join("")}</ul>
        <div class="menu row"><button class="btn primary" data-go="back">← Title</button></div>
      </div>`);
    bind({ back: renderTitle, open: (el) => renderManual(el.dataset.id) });
  }

  function pause() {
    if (mode !== "play" && mode !== "countdown") return;
    mode = "paused";
    showScreen(`
      <div class="panel small-panel">
        <h2>Paused</h2>
        <div class="menu"><button class="btn primary" data-go="resume">▶ Resume</button><button class="btn" data-go="restart">↺ Restart shift</button><button class="btn" data-go="manual">📖 Field manual</button><button class="btn ghost" data-go="quit">Quit to title</button></div>
      </div>`, "", (e) => {
      if (e.code === "Escape" || e.code === "KeyP") resume();
    });
    bind({ resume, restart: () => startShift(shiftIndex, players), quit: renderTitle, manual: () => pausedManual() });
  }
  function pausedManual() {
    showScreen(`
      <div class="panel manual">
        <h2>Field manual</h2>
        ${MANUAL.map((m) => `<details><summary><span class="glyph">${esc(m.glyph)}</span> <b>${esc(m.title)}</b></summary>${m.body.map((p) => `<p>${esc(p)}</p>`).join("")}</details>`).join("")}
        <div class="menu row"><button class="btn primary" data-go="back">← Back</button></div>
      </div>`);
    bind({ back: () => { mode = "play"; pause(); } });
  }
  function resume() {
    if (mode !== "paused") return;
    closeScreen();
    mode = "play";
  }

  // ------------------------------------------------------------ debrief
  // Two or three lessons from what happened, most useful first.
  function insights(r) {
    const out = [];
    if (r.avgBatch < 2.2) out.push({ manual: "batching", bad: true, text: `Your batches averaged ${r.avgBatch.toFixed(1)} requests. A batch of 4 takes about 3.6 s to decode, a batch of 1 about 3.2 s: filling the tray nearly quadruples what each GPU serves.` });
    else out.push({ manual: "batching", bad: false, text: `Batches averaged ${r.avgBatch.toFixed(1)} requests. Because decoding is bound by memory bandwidth, a fuller batch costs little extra time.` });
    if (r.hitRate < 0.55) out.push({ manual: "prefix-cache", bad: true, text: `Only ${pct(r.hitRate)} of requests hit the prefix cache. Give each colour a home GPU; mixing four prefixes on both GPUs keeps evicting them.` });
    else out.push({ manual: "prefix-cache", bad: false, text: `${pct(r.hitRate)} of requests hit the prefix cache and skipped most of their prefill. That is cache-aware routing.` });
    if (r.oom) out.push({ manual: "memory", bad: true, text: `${r.oom} GPU${r.oom > 1 ? "s" : ""} ran out of KV memory. Each crash lost the batch's work, cost a restart and emptied the cache. Two contracts (10 GB) fit; a contract plus three chats (11 GB) does not.` });
    else if (r.longServed) out.push({ manual: "memory", bad: false, text: `No out-of-memory crashes, with ${plural(r.longServed, "long-context request")} served. You sized batches by memory, not by count.` });
    if (r.timeout + r.rejected > r.shed * 2 && r.timeout + r.rejected >= 6) out.push({ manual: "shedding", bad: true, text: `${plural(r.timeout, "request")} timed out and ${r.rejected} ${r.rejected === 1 ? "was" : "were"} turned away by a full queue, but you shed ${r.shed}. During the spike, a fast 429 on requests that cannot make it keeps the queue moving.` });
    else if (r.shed) out.push({ manual: "shedding", bad: false, text: `You shed ${plural(r.shed, "request")} on purpose, which kept the queue short for the rest.` });
    out.sort((a, b) => b.bad - a.bad);
    return out.slice(0, 3);
  }

  function finishShift() {
    mode = "done";
    hideBanner();
    const shift = game.shift;
    const r = SIM.results(game);
    const prev = saved.shifts[shift.id];
    const better = !prev || r.goodput > prev.goodput || (r.goodput === prev.goodput && r.score > prev.score);
    saved.shifts[shift.id] = {
      stars: Math.max(r.stars, prev ? prev.stars : 0),
      goodput: better ? r.goodput : prev.goodput,
      score: Math.max(r.score, prev ? prev.score : -Infinity),
      plays: ((prev && prev.plays) || 0) + 1,
      review: prev ? prev.review || 0 : 0,
    };
    save();
    const tips = insights(r);
    const verdict = r.stars === 3 ? "Flawless launch." : r.stars === 2 ? "Solid shift." : r.stars === 1 ? "You kept it up. Mostly." : "The pager is going off.";
    setTimeout(() => {
      showScreen(`
        <div class="panel debrief">
          <p class="kicker">Shift report · ${esc(shift.name)}</p>
          <h2>${verdict} <span class="stars">${starText(r.stars)}</span></h2>
          <div class="kpis">
            <div><b>${pct(r.goodput)}</b><span>SLO met (${r.onTime}/${r.arrived})</span></div>
            <div><b>${r.score}</b><span>points</span></div>
            <div><b>${r.avgBatch.toFixed(1)}</b><span>avg batch</span></div>
            <div><b>${pct(r.hitRate)}</b><span>cache hits</span></div>
            <div><b>${pct(r.utilization)}</b><span>GPU busy</span></div>
            <div><b>${r.p95.toFixed(0)} s</b><span>p95 latency</span></div>
          </div>
          <p class="small">${r.late} late · ${r.timeout} timed out · ${r.rejected} rejected (queue full) · ${r.shed} shed · ${r.oom} OOM · ${r.unfinished} unfinished</p>
          <ul class="insights">${tips.map((t) => `<li class="${t.bad ? "bad" : "good"}"><span>${t.bad ? "▲" : "✓"}</span><p>${esc(t.text)} <button class="link" data-go="manual" data-id="${t.manual}">Read more</button></p></li>`).join("")}</ul>
          <div class="menu row"><button class="btn primary" data-go="review">Review · ${shift.review.length} questions</button><button class="btn" data-go="again">↺ Play again</button><button class="btn ghost" data-go="title">Title</button></div>
        </div>`);
      bind({
        review: () => renderReview(0, 0),
        again: () => startShift(shiftIndex, players),
        title: renderTitle,
        manual: (el) => renderManualFromDebrief(el.dataset.id, r, tips),
      });
    }, 900);
  }

  function renderManualFromDebrief(id) {
    renderManual(id);
    // The manual's back button returns to the title; after a shift, offer the review instead.
    const back = screenEl.querySelector('[data-go="back"]');
    if (back) {
      back.textContent = "Review questions ▶";
      back.onclick = () => renderReview(0, 0);
    }
  }

  function renderReview(i, correct) {
    const shift = SHIFTS[shiftIndex];
    const qs = shift.review;
    if (i >= qs.length) {
      const rec = saved.shifts[shift.id];
      if (rec) {
        rec.review = Math.max(rec.review || 0, correct);
        save();
      }
      showScreen(`
        <div class="panel small-panel">
          <h2>Review: ${correct}/${qs.length}</h2>
          <p class="lede">${correct === qs.length ? "You know why the floor works, not just how." : "The field manual explains each one."}</p>
          <div class="menu"><button class="btn primary" data-go="again">↺ Play the shift again</button><button class="btn" data-go="manual">📖 Field manual</button><button class="btn ghost" data-go="title">Title</button></div>
        </div>`);
      bind({ again: () => startShift(shiftIndex, players), manual: () => renderManual(), title: renderTitle });
      return;
    }
    const q = qs[i];
    // Shuffle the options for display; remember where the answer went.
    const order = q.options.map((_, k) => k).sort(() => Math.random() - 0.5);
    showScreen(`
      <div class="panel review">
        <p class="kicker">Review · ${i + 1}/${qs.length}</p>
        <h2>${esc(q.q)}</h2>
        <div class="options">${order.map((k, n) => `<button class="opt" data-go="pick" data-k="${k}"><kbd>${n + 1}</kbd> ${esc(q.options[k])}</button>`).join("")}</div>
        <div class="explain" hidden></div>
      </div>`, "", (e) => {
      const n = Number(e.key) - 1;
      const btn = screenEl.querySelectorAll(".opt")[n];
      if (btn && !btn.disabled) btn.click();
    });
    bind({
      pick: (el) => {
        const ok = Number(el.dataset.k) === q.answer;
        screenEl.querySelectorAll(".opt").forEach((b) => {
          b.disabled = true;
          if (Number(b.dataset.k) === q.answer) b.classList.add("right");
        });
        if (!ok) el.classList.add("wrong");
        const ex = screenEl.querySelector(".explain");
        ex.hidden = false;
        ex.innerHTML = `<p><b>${ok ? "Correct." : "Not quite."}</b> ${esc(q.explain)}</p><button class="btn primary" data-go="next">${i + 1 < qs.length ? "Next ▶" : "Finish"}</button>`;
        screenKeys = (e) => {
          if (e.code === "Enter" || e.code === "Space") renderReview(i + 1, correct + (ok ? 1 : 0));
        };
        bind({ next: () => renderReview(i + 1, correct + (ok ? 1 : 0)) });
        ex.querySelector(".btn").focus();
      },
    });
  }

  // ------------------------------------------------------------ help line and touch controls
  function updateHelp() {
    if (!helpEl) return;
    if (mode === "menu" || !game) helpEl.innerHTML = "Keyboard, gamepad or touch. One or two operators on one screen.";
    else if (players === 1) helpEl.innerHTML = "<b>Move</b> WASD/arrows · <b>Grab/drop</b> Space/E/J · <b>Use</b> F/K/Shift · <b>Pause</b> Esc";
    else helpEl.innerHTML = "<b>Operator 1</b> WASD · F grab · G use &nbsp;|&nbsp; <b>Operator 2</b> arrows · . or Enter grab · / or Shift use · <b>Pause</b> Esc";
    if (touchEl) touchEl.hidden = !(isTouch() && game && players === 1);
  }
  function isTouch() {
    return !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  }
  function setupTouch() {
    if (!touchEl) return;
    const stick = touchEl.querySelector(".stick");
    const knob = touchEl.querySelector(".knob");
    if (!stick || !knob) return;
    let id = null;
    let cx = 0;
    let cy = 0;
    const move = (e) => {
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const d = Math.hypot(dx, dy);
      const max = 40;
      const k = d > max ? max / d : 1;
      touch.x = Math.abs(dx) > 6 ? (dx * k) / max : 0;
      touch.y = Math.abs(dy) > 6 ? (dy * k) / max : 0;
      knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    };
    stick.addEventListener("pointerdown", (e) => {
      id = e.pointerId;
      const r = stick.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
      stick.setPointerCapture(id);
      move(e);
    });
    stick.addEventListener("pointermove", (e) => e.pointerId === id && move(e));
    const stop = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      touch.x = 0;
      touch.y = 0;
      knob.style.transform = "";
    };
    stick.addEventListener("pointerup", stop);
    stick.addEventListener("pointercancel", stop);
    touchEl.querySelectorAll("[data-touch]").forEach((b) => {
      const k = b.dataset.touch;
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        SFX.unlock();
        touch[k] = true;
      });
      ["pointerup", "pointercancel", "pointerleave"].forEach((t) => b.addEventListener(t, () => (touch[k] = false)));
    });
    const pauseBtn = touchEl.querySelector(".pause");
    if (pauseBtn) pauseBtn.addEventListener("click", pause);
  }

  // ------------------------------------------------------------ keyboard
  const GAME_KEYS = new Set(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Slash", "Period", "Enter"]);
  document.addEventListener("keydown", (e) => {
    const tag = e.target && e.target.tagName;
    if (mode === "play" || mode === "countdown") {
      if (e.code === "Escape" || e.code === "KeyP") {
        pause();
        e.preventDefault();
        return;
      }
      held.add(e.code);
      if (!e.repeat) tapped.add(e.code);
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      SFX.unlock();
      return;
    }
    if (screenKeys && tag !== "INPUT") {
      if (e.code === "Escape" && mode === "paused") return resume();
      const focusOnButton = tag === "BUTTON" || tag === "A";
      if (focusOnButton && (e.code === "Enter" || e.code === "Space")) return;
      screenKeys(e);
    }
  });
  document.addEventListener("keyup", (e) => held.delete(e.code));
  window.addEventListener("blur", () => {
    held.clear();
    if (mode === "play") pause();
  });

  // ------------------------------------------------------------ boot
  function boot() {
    if (!SIM || !SHIFTS.length) {
      screenEl.className = "screen open";
      screenEl.innerHTML = '<p class="fatal">The game files did not load. Reload the page.</p>';
      return;
    }
    fitCanvas();
    setupTouch();
    renderTitle();
    requestAnimationFrame(frame);
    // index.html?debug exposes the running game, for screenshots and manual testing.
    if (/[?&]debug\b/.test((window.location && window.location.search) || "")) window.PL_DEBUG = { start: startShift, game: () => game, pause, finish: () => game && (game.t = game.shift.duration - 0.01) };
  }
  boot();
})();
