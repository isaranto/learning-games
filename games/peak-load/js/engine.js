// Peak Load engine: draws the serving floor, reads keyboards, gamepads and touch, runs the menus,
// sound and music. The rules live in js/sim.js (window.PL_SIM); content in js/content/*.js.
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
  const OPS = [
    { color: "#ffd166", dark: "#a8791d", name: "Operator 1" },
    { color: "#c792ff", dark: "#7647b8", name: "Operator 2" },
  ];
  const ENDLESS_UNLOCK = 3; // Overload opens after this shift index is cleared

  // ------------------------------------------------------------ saved state
  function fresh() {
    return { version: 1, started: false, shifts: {}, manual: {}, sound: true, music: true, players: 1 };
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
  const record = (shift) => saved.shifts[shift.id];
  const cleared = (i) => !!(SHIFTS[i] && record(SHIFTS[i]) && record(SHIFTS[i]).stars >= 1);
  const isOpen = (i) => (SHIFTS[i].endless ? cleared(ENDLESS_UNLOCK) : i === 0 || cleared(i - 1));

  // ------------------------------------------------------------ DOM
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const bannerEl = document.getElementById("banner");
  const coachEl = document.getElementById("coach");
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
  let dpr = 1;
  function fitCanvas() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ------------------------------------------------------------ sound and music (Web Audio, no files)
  const AUDIO = (function () {
    let ac = null;
    let master = null;
    let musicGain = null;
    let nextNote = 0;
    let beat = 0;
    let timer = null;
    let intensity = 0; // 0 calm, 1 busy, 2 incident
    function unlock() {
      if (ac) {
        if (ac.state === "suspended") ac.resume();
        return;
      }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ac = new AC();
        master = ac.createGain();
        master.gain.value = 0.9;
        master.connect(ac.destination);
        musicGain = ac.createGain();
        musicGain.gain.value = 0.0;
        musicGain.connect(master);
      } catch (e) {
        ac = null;
      }
    }
    function tone(freq, dur, type, vol, slide, when, dest) {
      if (!ac) return;
      const t = when || ac.currentTime;
      const o = ac.createOscillator();
      const gn = ac.createGain();
      o.type = type || "square";
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
      gn.gain.setValueAtTime(vol || 0.05, t);
      gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(gn).connect(dest || master);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
    function noise(dur, vol, when, dest, hp) {
      if (!ac) return;
      const t = when || ac.currentTime;
      const len = Math.floor(ac.sampleRate * dur);
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource();
      src.buffer = buf;
      const f = ac.createBiquadFilter();
      f.type = "highpass";
      f.frequency.value = hp || 6000;
      const gn = ac.createGain();
      gn.gain.setValueAtTime(vol, t);
      gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f).connect(gn).connect(dest || master);
      src.start(t);
    }
    const sfx = {
      pick: () => tone(700, 0.05, "square", 0.035),
      drop: () => tone(460, 0.07, "triangle", 0.06, 380),
      launch: () => tone(180, 0.3, "sawtooth", 0.05, 600),
      join: () => tone(520, 0.05, "triangle", 0.03),
      ok: () => tone(1046, 0.08, "triangle", 0.035),
      vip: () => [784, 988, 1318].forEach((f, i) => tone(f, 0.12, "triangle", 0.05, null, ac.currentTime + i * 0.06)),
      full: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.1, "square", 0.035, null, ac.currentTime + i * 0.05)),
      mult: () => [659, 880, 1174, 1568].forEach((f, i) => tone(f, 0.09, "square", 0.04, null, ac.currentTime + i * 0.045)),
      wrong: () => tone(200, 0.25, "sawtooth", 0.05, 120),
      timeout: () => tone(220, 0.22, "square", 0.04, 110),
      reject: () => tone(150, 0.15, "square", 0.035),
      shed: () => tone(320, 0.1, "triangle", 0.05, 200),
      oom: () => {
        tone(110, 0.6, "sawtooth", 0.08, 40);
        noise(0.4, 0.12, null, null, 800);
      },
      fault: () => {
        [880, 660, 880, 660].forEach((f, i) => tone(f, 0.12, "square", 0.045, null, ac.currentTime + i * 0.15));
        noise(0.3, 0.1, null, null, 1500);
      },
      restart: () => tone(330, 0.35, "triangle", 0.07, 990),
      phase: () => tone(523, 0.2, "triangle", 0.05, 784),
      alarm: () => [988, 740, 988, 740].forEach((f, i) => tone(f, 0.14, "square", 0.04, null, ac.currentTime + i * 0.17)),
      coach: () => tone(880, 0.1, "sine", 0.05, 1320),
      lose: () => [392, 330, 262].forEach((f, i) => tone(f, 0.2, "triangle", 0.05, null, ac.currentTime + i * 0.12)),
      win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.16, "triangle", 0.05, null, ac.currentTime + i * 0.09)),
    };
    // A small synth loop: bass on every beat, hats in between, an arpeggio when it gets busy.
    const BASS = [55, 55, 65.4, 49];
    const ARP = [220, 261.6, 329.6, 392, 329.6, 261.6];
    function schedule() {
      if (!ac || !musicGain) return;
      const bpm = 112 + intensity * 14;
      const step = 60 / bpm / 2;
      while (nextNote < ac.currentTime + 0.12) {
        const bar = Math.floor(beat / 8) % 4;
        if (beat % 2 === 0) tone(BASS[bar], step * 1.7, "triangle", 0.12, null, nextNote, musicGain);
        else noise(0.03, 0.05, nextNote, musicGain);
        if (beat % 8 === 4) noise(0.12, 0.07, nextNote, musicGain, 1800);
        if (intensity > 0) tone(ARP[beat % ARP.length] * (intensity > 1 ? 2 : 1), step * 0.8, "square", 0.018, null, nextNote, musicGain);
        nextNote += step;
        beat++;
      }
    }
    function music(on) {
      if (!ac) return;
      const t = ac.currentTime;
      musicGain.gain.cancelScheduledValues(t);
      musicGain.gain.setTargetAtTime(on ? 0.5 : 0, t, 0.3);
      if (on && !timer) {
        nextNote = ac.currentTime + 0.05;
        timer = setInterval(schedule, 40);
      } else if (!on && timer) {
        setTimeout(() => {
          if (musicGain.gain.value < 0.01 && timer) {
            clearInterval(timer);
            timer = null;
          }
        }, 1200);
      }
    }
    return {
      unlock,
      play: (name) => ac && saved.sound && sfx[name] && sfx[name](),
      music,
      setIntensity: (n) => (intensity = n),
    };
  })();

  // ------------------------------------------------------------ input: move + one action button
  const KEYS = {
    solo: [{ up: ["KeyW", "ArrowUp"], down: ["KeyS", "ArrowDown"], left: ["KeyA", "ArrowLeft"], right: ["KeyD", "ArrowRight"], act: ["Space", "Enter", "KeyE", "KeyJ", "KeyF", "KeyK"] }],
    coop: [
      { up: ["KeyW"], down: ["KeyS"], left: ["KeyA"], right: ["KeyD"], act: ["Space", "KeyF", "KeyE", "KeyG"] },
      { up: ["ArrowUp"], down: ["ArrowDown"], left: ["ArrowLeft"], right: ["ArrowRight"], act: ["Enter", "ShiftRight", "Slash", "Period", "Numpad0", "KeyL"] },
    ],
  };
  const held = new Set();
  const tapped = new Set(); // pressed since the last read, so a tap shorter than one frame still counts
  const was = [false, false];
  const touch = { x: 0, y: 0, act: false };
  let device = "keys"; // keys | pad | touch: which button name the prompts show

  function readControls(players) {
    const maps = players === 1 ? KEYS.solo : KEYS.coop;
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    const out = [];
    for (let i = 0; i < players; i++) {
      const m = maps[i];
      const on = (a) => m[a].some((k) => held.has(k));
      let x = (on("right") ? 1 : 0) - (on("left") ? 1 : 0);
      let y = (on("down") ? 1 : 0) - (on("up") ? 1 : 0);
      let a = on("act");
      const tap = m.act.some((k) => tapped.has(k));
      const pad = pads[i];
      if (pad) {
        const b = (n) => !!(pad.buttons[n] && pad.buttons[n].pressed);
        const ax = pad.axes[0] || 0;
        const ay = pad.axes[1] || 0;
        if (Math.abs(ax) > 0.25 || Math.abs(ay) > 0.25) {
          x = ax;
          y = ay;
          device = "pad";
        }
        if (b(14)) x = -1;
        if (b(15)) x = 1;
        if (b(12)) y = -1;
        if (b(13)) y = 1;
        if (b(0) || b(1) || b(2) || b(3)) {
          a = true;
          device = "pad";
        }
      }
      if (i === 0 && players === 1) {
        if (touch.x || touch.y) {
          x = touch.x;
          y = touch.y;
        }
        a = a || touch.act;
      }
      out.push({ x, y, act: (a && !was[i]) || tap, actHeld: a || tap });
      was[i] = a;
    }
    tapped.clear();
    return out;
  }
  function buttonName(p) {
    if (device === "touch") return "Tap";
    if (device === "pad") return "A";
    if (!game || game.players.length === 1) return "Space";
    return p.index === 0 ? "Space" : "Enter";
  }

  // ------------------------------------------------------------ game state
  let game = null;
  let mode = "menu"; // menu | countdown | play | paused | done
  let countdown = 0;
  let shiftIndex = 0;
  let players = saved.players || 1;
  let bannerTimer = 0;
  let shake = 0;
  let clock = 0;
  let flash = 0; // red edge flash
  let particles = [];
  let popups = [];
  let users = [];
  let bgCanvas = null;

  function startShift(i, n) {
    shiftIndex = i;
    players = n;
    saved.players = n;
    game = SIM.create(SHIFTS[i], { players: n });
    mode = "countdown";
    countdown = 3;
    particles = [];
    popups = [];
    users = Array.from({ length: 24 }, () => ({ mood: 0, t: 0, hue: Math.floor(Math.random() * 6) }));
    bgCanvas = makeBackground();
    closeScreen();
    hideBanner();
    showCoach(null);
    saved.started = true;
    save();
    updateHelp();
    AUDIO.setIntensity(0);
    AUDIO.music(saved.music);
  }

  // ------------------------------------------------------------ banners, coach, popups, particles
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
  const COACH = [
    "Walk to the <b>queue</b> on the left and press <kbd>ACT</kbd> to grab a request. Hold it to grab several.",
    "Carry it to the <b>GPU tray</b> and press <kbd>ACT</kbd> to drop it.",
    "With empty hands, press <kbd>ACT</kbd> at the tray to <b>launch</b> the batch.",
    "The GPU runs the batch: <b>prefill</b> (orange), then <b>decode</b> (green). Answers fly to the users.",
    "Now fill <b>all 4</b> tray slots before you launch: 4 users served for nearly the price of 1.",
  ];
  function showCoach(step) {
    if (!coachEl) return;
    if (step == null || step < 0 || step >= COACH.length) {
      coachEl.hidden = true;
      return;
    }
    const key = buttonName(game.players[0]);
    coachEl.innerHTML = `<span class="coach-step">${step + 1}/${COACH.length}</span> ${COACH[step].replace(/ACT/g, esc(key))}`;
    coachEl.hidden = false;
  }
  function popup(text, x, y, color, size) {
    popups.push({ text, x, y, color: color || "#fff", size: size || 22, t: 0 });
  }
  function burst(x, y, n, colors, speed, kind) {
    if (reducedMotion()) n = Math.ceil(n / 4);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.3 + Math.random()) * (speed || 160);
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (kind === "confetti" ? 80 : 0), life: 0.6 + Math.random() * 0.6, t: 0, color: colors[i % colors.length], size: kind === "confetti" ? 4 : 2.5, kind: kind || "spark" });
    }
  }
  function smoke(x, y) {
    particles.push({ x: x + (Math.random() - 0.5) * 30, y, vx: (Math.random() - 0.5) * 10, vy: -25 - Math.random() * 20, life: 1.6, t: 0, color: "#444b57", size: 6 + Math.random() * 6, kind: "smoke" });
  }
  function moodRandom(mood) {
    const u = users[Math.floor(Math.random() * users.length)];
    if (u) {
      u.mood = mood;
      u.t = 2.2;
    }
  }
  const gpuCenter = (i) => {
    const b = game.map.gpus[i].body;
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  };

  function handleEvents() {
    const evs = game.events.splice(0);
    evs.forEach((e) => {
      switch (e.type) {
        case "phase": {
          const ph = game.shift.phases[e.phase];
          AUDIO.play(ph.incident ? "alarm" : "phase");
          AUDIO.setIntensity(ph.incident ? 2 : e.phase >= 2 ? 1 : 0);
          if (ph.incident) flash = 1.2;
          if (ph.manual) saved.manual[ph.manual] = true;
          if (!game.shift.coach || game.coach < 0) showBanner(`<b>${ph.incident ? "⚠ " : ""}${esc(ph.title)}</b><span>${esc(ph.tip)}</span>`, ph.incident ? "incident" : "", ph.incident ? 9 : 9);
          break;
        }
        case "level":
          AUDIO.play("phase");
          AUDIO.setIntensity(Math.min(2, Math.floor(e.level / 3)));
          popup(`TRAFFIC +${Math.round(game.shift.ramp.step * e.level * 100 / game.shift.ramp.start)}%`, W / 2 - 120, 90, "#ffd166", 18);
          break;
        case "coach":
          AUDIO.play("coach");
          showCoach(game.coach);
          if (game.coach < 0) {
            popup("You've got it!", 300, 300, "#9dff8a", 26);
            const ph = game.shift.phases[Math.max(0, game.phase)];
            showBanner(`<b>${esc(ph.title)}</b><span>${esc(ph.tip)}</span>`, "", 8);
          }
          break;
        case "pick":
          AUDIO.play("pick");
          break;
        case "drop": {
          AUDIO.play("drop");
          const s = game.map.gpus[e.gpu].tray;
          burst(s.x + s.w / 2, s.y + s.h / 2, 6, ["#9fb3d4"], 80);
          break;
        }
        case "launch": {
          if (e.oom) {
            AUDIO.play("launch");
            break;
          }
          AUDIO.play(e.size === SIM.RULES.batchMax ? "full" : "launch");
          const c = gpuCenter(e.gpu);
          if (e.size === SIM.RULES.batchMax) {
            popup("FULL BATCH!", c.x - 70, c.y - 40, "#9dff8a", 22);
            burst(c.x, c.y - 40, 26, ["#9dff8a", "#4dd2ff", "#ffd166", "#ff7ad9"], 220, "confetti");
          }
          if (e.hits) popup(`⚡ ${e.hits} cache hit${e.hits > 1 ? "s" : ""}`, c.x - 50, c.y + 10, "#ffd166", 14);
          break;
        }
        case "join":
          AUDIO.play("join");
          if (e.hit) {
            const c = gpuCenter(e.gpu);
            popup("⚡", c.x + 60, c.y - 30, "#ffd166", 16);
          }
          break;
        case "served":
          if (e.outcome === "ok") AUDIO.play(e.vip ? "vip" : "ok");
          else if (e.outcome === "wrong") {
            AUDIO.play("wrong");
            const c = gpuCenter(e.gpu);
            popup("WRONG ANSWER ✗", c.x - 80, c.y + 40, "#ff6b6b", 18);
          }
          if (e.vip && e.outcome === "ok") {
            const c = gpuCenter(e.gpu);
            popup("VIP ★", c.x + 40, c.y - 50, "#ffd166", 18);
          }
          break;
        case "mult":
          AUDIO.play("mult");
          popup(`STREAK ×${e.mult}`, W / 2 - 80, 120, "#ffd166", 28);
          burst(W / 2, 120, 30, ["#ffd166", "#fff"], 260, "confetti");
          break;
        case "streakLost":
          popup(`streak of ${e.streak} lost`, W / 2 - 80, 120, "#ff6b6b", 16);
          break;
        case "oom": {
          AUDIO.play("oom");
          shake = 0.6;
          flash = 0.8;
          saved.manual.memory = true;
          const c = gpuCenter(e.gpu);
          burst(c.x, c.y, 40, ["#ff6b6b", "#ffd166", "#fff"], 300);
          showBanner(`<b>⚠ GPU ${e.gpu + 1}: CUDA out of memory</b><span>The batch needed ${e.mem} GB of KV cache; the GPU has ${e.cap} GB. The requests went back to the queue and the cache is cold. Hold <kbd>${esc(buttonName(game.players[0]))}</kbd> at its tray to restart.</span>`, "incident", 8);
          break;
        }
        case "fault": {
          AUDIO.play("fault");
          shake = 0.5;
          flash = 1;
          saved.manual.faults = true;
          const c = gpuCenter(e.gpu);
          burst(c.x, c.y, 30, ["#ff6b6b", "#ffb347", "#fff"], 260);
          if (game.shift.endless) showBanner(`<b>⚠ GPU ${e.gpu + 1}: hardware fault</b><span>${plural(e.lost, "request")} lost in flight. Hold <kbd>${esc(buttonName(game.players[0]))}</kbd> at its tray to restart.</span>`, "incident", 6);
          break;
        }
        case "restart": {
          AUDIO.play("restart");
          const c = gpuCenter(e.gpu);
          popup("BACK ONLINE", c.x - 70, c.y, "#9dff8a", 18);
          burst(c.x, c.y, 20, ["#9dff8a", "#4dd2ff"], 180);
          break;
        }
        case "timeout":
          AUDIO.play("timeout");
          moodRandom(-1);
          break;
        case "reject":
          AUDIO.play("reject");
          moodRandom(-1);
          break;
        case "shed":
          AUDIO.play(e.vip ? "wrong" : "shed");
          if (e.vip) popup("VIP churned!", 150, 440, "#ff6b6b", 16);
          break;
        case "life":
          flash = Math.max(flash, 0.4);
          break;
        case "end":
          finishShift();
          break;
        default:
          break;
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
        if (countdown <= 0) {
          mode = "play";
          if (game.shift.coach) showCoach(game.coach);
        }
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
      // The tip banner sits over the floor; let operators (and their prompts) show through it.
      if (!bannerEl.hidden && bannerEl.classList) bannerEl.classList.toggle("dim", game.players.some((p) => p.x > 130 && p.x < 470 && p.y < 230));
    } else acc = 0;
    if (mode !== "paused") stepFx(dt);
    render();
    requestAnimationFrame(frame);
  }

  function stepFx(dt) {
    if (shake > 0) shake -= dt;
    if (flash > 0) flash -= dt;
    particles = particles.filter((p) => {
      p.t += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === "confetti") p.vy += 300 * dt;
      else if (p.kind === "spark") {
        p.vx *= 0.94;
        p.vy *= 0.94;
      } else if (p.kind === "smoke") p.size += dt * 8;
      return p.t < p.life;
    });
    popups = popups.filter((p) => (p.t += dt) < 1.4);
    users.forEach((u) => {
      if (u.t > 0) {
        u.t -= dt;
        if (u.t <= 0) u.mood = 0;
      }
    });
    if (game) {
      game.gpus.forEach((gpu, i) => {
        if (gpu.state === "crashed" && Math.random() < dt * 12) {
          const b = game.map.gpus[i].body;
          smoke(b.x + b.w - 40, b.y + 10);
        }
      });
      // Answers landing with users.
      game.flying.forEach((f) => {
        if (f.t > 0.95 && !f.landed) {
          f.landed = true;
          const u = users[f.user];
          if (u) {
            u.mood = f.outcome === "ok" ? 1 : f.outcome === "late" ? 2 : -1;
            u.t = 1.8;
          }
        }
      });
    }
  }

  // ------------------------------------------------------------ drawing helpers
  function rr(x, y, w, h, r, c) {
    c = c || ctx;
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function glow(color, blur) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
  }
  function noGlow() {
    ctx.shadowBlur = 0;
  }
  const FONT = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
  function text(str, x, y, color, size, align, weight, c) {
    c = c || ctx;
    c.fillStyle = color;
    c.font = `${weight || 700} ${size || 12}px ${FONT}`;
    c.textAlign = align || "left";
    c.textBaseline = "middle";
    c.fillText(str, x, y);
  }

  // The static floor: tiles, painted lanes, cable trays and labels. Drawn once per shift.
  function makeBackground() {
    if (!document.createElement) return null;
    const c = document.createElement("canvas");
    if (!c || !c.getContext) return null;
    c.width = W * dpr;
    c.height = H * dpr;
    const b = c.getContext("2d");
    if (!b || !b.setTransform) return null;
    b.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawFloor(b);
    return c;
  }
  function drawFloor(b) {
    const g = b.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#0c121b");
    g.addColorStop(1, "#0a0f17");
    b.fillStyle = g;
    b.fillRect(0, 0, W, H);
    // Raised-floor tiles with slight variation.
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let y = 52; y < H; y += 32) {
      for (let x = 0; x < W; x += 32) {
        b.fillStyle = `rgba(120,150,200,${0.025 + rnd() * 0.03})`;
        b.fillRect(x + 1, y + 1, 30, 30);
        if (rnd() < 0.06) {
          // Perforated cooling tile.
          b.fillStyle = "rgba(77,210,255,.05)";
          for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) b.fillRect(x + 5 + i * 6, y + 5 + j * 6, 3, 3);
        }
      }
    }
    // Walkway lines.
    b.strokeStyle = "rgba(255,209,102,.12)";
    b.setLineDash([10, 8]);
    b.lineWidth = 2;
    b.beginPath();
    b.moveTo(140, 62);
    b.lineTo(140, 530);
    b.moveTo(420, 62);
    b.lineTo(420, 530);
    b.stroke();
    b.setLineDash([]);
    // Hazard stripes in front of the 429 bin.
    b.save();
    b.beginPath();
    b.rect(160, 448, 80, 14);
    b.clip();
    b.fillStyle = "rgba(255,107,107,.18)";
    for (let x = 150; x < 250; x += 14) {
      b.beginPath();
      b.moveTo(x, 462);
      b.lineTo(x + 7, 448);
      b.lineTo(x + 14, 448);
      b.lineTo(x + 7, 462);
      b.fill();
    }
    b.restore();
    // Top wall.
    const wall = b.createLinearGradient(0, 46, 0, 62);
    wall.addColorStop(0, "#1a2233");
    wall.addColorStop(1, "rgba(26,34,51,0)");
    b.fillStyle = wall;
    b.fillRect(0, 46, W, 16);
  }

  // Cables from the queue to each tray, and from each GPU to the users, with data pulses when busy.
  function drawCables() {
    const m = game.map;
    game.gpus.forEach((gpu, i) => {
      const t = m.gpus[i];
      const busy = gpu.state === "running";
      const col = gpu.state === "crashed" ? "#ff6b6b" : busy ? "#4dd2ff" : "#2a3a55";
      const paths = [
        [m.ingress.x + m.ingress.w, t.tray.y + t.tray.h / 2, 300, t.tray.y + t.tray.h / 2 - 40, t.tray.x, t.tray.y + t.tray.h / 2],
        [t.body.x + t.body.w, t.body.y + t.body.h / 2, 760, t.body.y + t.body.h / 2, m.egress.x, m.egress.y + m.egress.h / 2],
      ];
      paths.forEach(([x0, y0, cx, cy, x1, y1], k) => {
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cx, cy, x1, y1);
        ctx.strokeStyle = "rgba(20,28,42,.9)";
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.strokeStyle = col;
        ctx.globalAlpha = busy ? 0.5 : 0.25;
        ctx.lineWidth = 2;
        ctx.stroke();
        if (busy && !reducedMotion()) {
          ctx.setLineDash([4, 18]);
          ctx.lineDashOffset = -clock * 90 - k * 7;
          ctx.globalAlpha = 1;
          ctx.strokeStyle = k ? "#9dff8a" : "#4dd2ff";
          glow(ctx.strokeStyle, 8);
          ctx.lineWidth = 3;
          ctx.stroke();
          noGlow();
          ctx.setLineDash([]);
        }
        ctx.globalAlpha = 1;
      });
    });
  }

  function drawLights() {
    const m = game.map;
    game.gpus.forEach((gpu, i) => {
      const b = m.gpus[i].body;
      const col = gpu.state === "crashed" ? (Math.floor(clock * 4) % 2 ? "255,80,80" : "120,20,30") : gpu.state === "running" ? "77,210,255" : "60,90,140";
      const rg = ctx.createRadialGradient(b.x + b.w / 2, b.y + b.h / 2, 20, b.x + b.w / 2, b.y + b.h / 2, 190);
      rg.addColorStop(0, `rgba(${col},.18)`);
      rg.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = rg;
      ctx.fillRect(b.x - 200, b.y - 200, b.w + 400, b.h + 400);
    });
  }

  // A request card: colour and letter for its prefix, a patience ring, wide and striped when long-context,
  // ◆ when hard, gold when VIP.
  function drawRequest(r, x, y, scale, t) {
    const p = SIM.prefixOf(r.prefix);
    const s = scale || 1;
    const w = (r.long ? 78 : 60) * s;
    const h = 34 * s;
    const left = t != null ? Math.max(0, (r.deadline - t) / r.patience) : 1;
    const urgent = left < 0.2;
    const jx = urgent && !reducedMotion() ? Math.sin(clock * 40) * 1.5 : 0;
    ctx.save();
    ctx.translate(x + jx, y);
    // Shadow.
    ctx.fillStyle = "rgba(0,0,0,.35)";
    rr(-w / 2 + 2, -h / 2 + 4, w, h, 7 * s);
    ctx.fill();
    rr(-w / 2, -h / 2, w, h, 7 * s);
    const bg = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    bg.addColorStop(0, r.vip ? "#3a2e10" : "#1e2737");
    bg.addColorStop(1, r.vip ? "#211a08" : "#131a26");
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = r.vip ? 2.5 : 2;
    ctx.strokeStyle = urgent ? "#ff6b6b" : r.vip ? "#ffd166" : p.color;
    if (r.vip) glow("#ffd166", 10);
    ctx.stroke();
    noGlow();
    if (r.long) {
      ctx.save();
      rr(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4, 6 * s);
      ctx.clip();
      ctx.strokeStyle = p.color + "30";
      ctx.lineWidth = 3 * s;
      for (let i = -w; i < w; i += 8 * s) {
        ctx.beginPath();
        ctx.moveTo(i, h / 2);
        ctx.lineTo(i + h, -h / 2);
        ctx.stroke();
      }
      ctx.restore();
    }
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
    text(r.long ? "32k" : "chat", bx + 16 * s, 0, "#e8eef8", 10 * s, "left", 700);
    if (r.hard) {
      ctx.fillStyle = "#c792ff";
      ctx.beginPath();
      const hx = w / 2 - 8 * s;
      const hy = -h / 2 + 2 * s;
      ctx.moveTo(hx, hy - 6 * s);
      ctx.lineTo(hx + 6 * s, hy);
      ctx.lineTo(hx, hy + 6 * s);
      ctx.lineTo(hx - 6 * s, hy);
      ctx.closePath();
      ctx.fill();
    }
    if (r.vip) text("♛", -w / 2 + 4 * s, -h / 2 - 1 * s, "#ffd166", 12 * s, "center", 900);
    if (r.retry) text("↻", w / 2 - 8 * s, h / 2 - 7 * s, "#ffd166", 11 * s, "center", 900);
    ctx.restore();
  }

  function drawIngress() {
    const a = game.map.ingress;
    ctx.fillStyle = "rgba(0,0,0,.35)";
    rr(a.x + 3, a.y + 6, a.w, a.h, 10);
    ctx.fill();
    rr(a.x, a.y, a.w, a.h, 10);
    const g = ctx.createLinearGradient(a.x, 0, a.x + a.w, 0);
    g.addColorStop(0, "#151e2e");
    g.addColorStop(0.5, "#1b2638");
    g.addColorStop(1, "#151e2e");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = "#2e4060";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = "rgba(140,170,220,.1)";
    const off = reducedMotion() ? 0 : (clock * 24) % 12;
    for (let y = a.y + 6 + off; y < a.y + a.h - 4; y += 12) {
      ctx.beginPath();
      ctx.moveTo(a.x + 8, y);
      ctx.lineTo(a.x + a.w - 8, y);
      ctx.stroke();
    }
    // Side rail lights.
    for (let i = 0; i < 12; i++) {
      const on = Math.floor(clock * 6 + i) % 12 === 0;
      ctx.fillStyle = on ? "#4dd2ff" : "#1f2d44";
      ctx.fillRect(a.x + a.w - 4, a.y + 14 + i * 38, 2, 10);
    }
    const n = game.queue.filter(Boolean).length;
    const full = n === game.queue.length;
    text(`QUEUE ${n}/${game.queue.length}`, a.x + a.w / 2, a.y - 9, full ? "#ff6b6b" : "#7f93b5", 10, "center", 800);
    if (full && Math.floor(clock * 3) % 2 === 0) text("FULL · 503", a.x + a.w / 2, a.y + a.h + 7, "#ff6b6b", 10, "center", 900);
    game.queue.forEach((r, i) => {
      if (!r) return;
      const s = game.map.queueSlots[i];
      const age = game.t - (r.arrivedAt != null ? r.arrivedAt : (r.arrivedAt = game.t));
      const slide = Math.max(0, 1 - age / 0.3);
      drawRequest(r, s.x - slide * 70, s.y, 1, game.t);
    });
  }

  function drawBin() {
    const b = game.map.bin;
    ctx.fillStyle = "rgba(0,0,0,.35)";
    rr(b.x + 3, b.y + 5, b.w, b.h, 8);
    ctx.fill();
    rr(b.x, b.y, b.w, b.h, 8);
    const g = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
    g.addColorStop(0, "#3a1a24");
    g.addColorStop(1, "#22101a");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = "#ff6b6b";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#14080d";
    rr(b.x + 8, b.y + 6, b.w - 16, 8, 3);
    ctx.fill();
    text("429", b.x + b.w / 2, b.y + 30, "#ff9b9b", 17, "center", 900);
    text("SHED", b.x + b.w / 2, b.y + 47, "#c77", 9, "center", 800);
  }

  function drawRack() {
    const r = game.map.rack;
    ctx.fillStyle = "rgba(0,0,0,.4)";
    rr(r.x + 4, r.y + 6, r.w, r.h, 4);
    ctx.fill();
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
      ctx.fillStyle = Math.sin(clock * 5 + i) > 0.6 ? "#4dd2ff" : "#1d3346";
      ctx.fillRect(r.x + r.w - 18, r.y + 9 + i * 13, 3, 3);
    }
  }

  function drawFan(x, y, r, speed, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = "#0b1018";
    ctx.fill();
    ctx.strokeStyle = "#2a3850";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.rotate(reducedMotion() ? 0 : clock * speed);
    ctx.fillStyle = color;
    for (let i = 0; i < 5; i++) {
      ctx.rotate((Math.PI * 2) / 5);
      ctx.beginPath();
      ctx.ellipse(r * 0.45, 0, r * 0.45, r * 0.16, 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.18, 0, Math.PI * 2);
    ctx.fillStyle = "#2a3850";
    ctx.fill();
    ctx.restore();
  }

  function drawTray(gpu, m, focusColor) {
    const { tray } = m;
    const cap = gpu.spec.memory;
    ctx.fillStyle = "rgba(0,0,0,.35)";
    rr(tray.x + 3, tray.y + 5, tray.w, tray.h, 8);
    ctx.fill();
    rr(tray.x, tray.y, tray.w, tray.h, 8);
    ctx.fillStyle = "#141c2a";
    ctx.fill();
    ctx.lineWidth = focusColor ? 3 : 2;
    ctx.strokeStyle = focusColor || "#2e4060";
    if (focusColor) glow(focusColor, 14);
    ctx.stroke();
    noGlow();
    m.slots.forEach((s, i) => {
      const r = gpu.tray[i];
      if (r) {
        drawRequest(r, s.x, s.y, 0.92, game.t);
        if (r.hard && !gpu.spec.smart) text("✗", s.x + 26, s.y + 10, "#ff6b6b", 14, "center", 900);
      } else {
        rr(s.x - 24, s.y - 14, 48, 28, 6);
        ctx.strokeStyle = "rgba(140,170,220,.15)";
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });
    // KV memory gauge: what the staged batch (static) or the next request (continuous) needs.
    const mem = gpu.continuous ? gpu.mem : SIM.trayMem(gpu);
    const over = !gpu.continuous && mem > cap;
    const gx = tray.x - 14;
    const gy = tray.y + 8;
    const gh = tray.h - 16;
    rr(gx - 1, gy - 1, 9, gh + 2, 3);
    ctx.fillStyle = "#0b1018";
    ctx.fill();
    const fill = Math.min(1, mem / cap);
    ctx.fillStyle = over ? "#ff6b6b" : fill > 0.8 ? "#ffd166" : "#4dd2ff";
    if (mem) {
      glow(ctx.fillStyle, 8);
      ctx.fillRect(gx + 1, gy + gh - fill * gh, 5, fill * gh);
      noGlow();
    }
    for (let k = 1; k < cap; k++) {
      ctx.fillStyle = "rgba(0,0,0,.6)";
      ctx.fillRect(gx, gy + gh - (k / cap) * gh, 7, 1);
    }
    text(gpu.continuous ? "INBOX" : "TRAY", tray.x + tray.w / 2, tray.y - 9, "#7f93b5", 10, "center", 800);
    if (mem) text(`${mem}/${cap} GB`, tray.x + tray.w / 2, tray.y + tray.h + 9, over ? "#ff6b6b" : "#9fb3d4", 10, "center", 800);
    if (over && Math.floor(clock * 4) % 2 === 0) text("OOM RISK", tray.x + tray.w / 2, tray.y + tray.h + 22, "#ff6b6b", 10, "center", 900);
  }

  function drawGpu(gpu, m) {
    const b = m.body;
    const crashed = gpu.state === "crashed";
    const running = gpu.state === "running";
    // Chassis.
    ctx.fillStyle = "rgba(0,0,0,.45)";
    rr(b.x + 5, b.y + 8, b.w, b.h, 12);
    ctx.fill();
    rr(b.x, b.y, b.w, b.h, 12);
    const bg = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
    bg.addColorStop(0, crashed ? "#40141c" : "#223049");
    bg.addColorStop(0.08, crashed ? "#33101a" : "#1a2536");
    bg.addColorStop(1, crashed ? "#1f080d" : "#0f1622");
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 2;
    const pulse = 0.5 + 0.5 * Math.sin(clock * 6);
    const edge = crashed ? (Math.floor(clock * 4) % 2 ? "#ff6b6b" : "#7a2030") : running ? "#4dd2ff" : "#33476a";
    if (running) glow("#4dd2ff", 8 + pulse * 10);
    if (crashed) glow("#ff6b6b", 16);
    ctx.strokeStyle = edge;
    ctx.stroke();
    noGlow();
    // Header.
    ctx.fillStyle = "rgba(255,255,255,.04)";
    ctx.fillRect(b.x + 2, b.y + 2, b.w - 4, 28);
    text(`GPU ${gpu.index + 1}`, b.x + 12, b.y + 16, "#e8eef8", 14, "left", 900);
    rr(b.x + 70, b.y + 8, 34, 16, 5);
    ctx.fillStyle = gpu.spec.smart ? "#24406a" : "#3d2a5e";
    ctx.fill();
    text(gpu.spec.label, b.x + 87, b.y + 16.5, gpu.spec.smart ? "#9fd0ff" : "#d9b8ff", 10, "center", 900);
    const status = crashed ? (gpu.reason === "oom" ? "CUDA OOM" : "XID 79") : running ? (gpu.continuous ? `${gpu.batch.length} LIVE` : gpu.oom ? "ALLOC…" : gpu.elapsed < gpu.prefill ? "PREFILL" : "DECODE") : "IDLE";
    text(status, b.x + 112, b.y + 16, crashed ? "#ff6b6b" : running ? "#4dd2ff" : "#7f93b5", 10, "left", 800);
    // Fans.
    const fanSpeed = crashed ? 0.5 : running ? 22 : 4;
    drawFan(b.x + b.w - 30, b.y + 52, 17, fanSpeed, crashed ? "#5a2a30" : "#3c5272");
    drawFan(b.x + b.w - 30, b.y + 92, 17, fanSpeed * 0.9, crashed ? "#5a2a30" : "#3c5272");
    // KV cache: the prefixes this GPU remembers.
    text("KV CACHE", b.x + 12, b.y + 44, "#7f93b5", 9, "left", 800);
    for (let i = 0; i < SIM.RULES.cacheSlots; i++) {
      const id = gpu.cache[i];
      const cx = b.x + 86 + i * 32;
      const cy = b.y + 44;
      rr(cx - 13, cy - 11, 26, 22, 6);
      if (id) {
        const p = SIM.prefixOf(id);
        ctx.fillStyle = p.color;
        glow(p.color, 8);
        ctx.fill();
        noGlow();
        text(p.letter, cx, cy + 1, "#0b0f16", 12, "center", 900);
      } else {
        ctx.strokeStyle = "rgba(140,170,220,.25)";
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    const area = { x: b.x + 12, y: b.y + 64, w: b.w - 66 };
    if (running && gpu.continuous) {
      // One lane per request: each one leaves as soon as it is done.
      gpu.batch.forEach((r, i) => {
        const y = area.y + i * 17;
        const p = SIM.prefixOf(r.prefix);
        const done = 1 - Math.max(0, r.left) / r.total;
        const preF = r.pre / r.total;
        rr(area.x, y, 16, 13, 3);
        ctx.fillStyle = p.color;
        ctx.fill();
        text(p.letter, area.x + 8, y + 7, "#0b0f16", 9, "center", 900);
        ctx.fillStyle = "#0b1018";
        ctx.fillRect(area.x + 20, y + 3, area.w - 20, 7);
        ctx.fillStyle = "#ff9f43";
        ctx.fillRect(area.x + 20, y + 3, (area.w - 20) * Math.min(done, preF), 7);
        if (done > preF) {
          ctx.fillStyle = "#9dff8a";
          ctx.fillRect(area.x + 20 + (area.w - 20) * preF, y + 3, (area.w - 20) * (done - preF), 7);
        }
        if (r.hit) text("⚡", area.x + area.w + 6, y + 7, "#ffd166", 10, "center", 900);
      });
    } else if (running) {
      gpu.batch.forEach((r, i) => {
        const p = SIM.prefixOf(r.prefix);
        const x = area.x + i * 34;
        rr(x, area.y, r.long ? 32 : 28, 20, 5);
        ctx.fillStyle = p.color + (r.hit ? "ff" : "aa");
        ctx.fill();
        text(p.letter + (r.hit ? "⚡" : ""), x + (r.long ? 16 : 14), area.y + 10, "#0b0f16", 10, "center", 900);
      });
      const py = area.y + 30;
      ctx.fillStyle = "#0b1018";
      rr(area.x, py, area.w, 10, 4);
      ctx.fill();
      const preW = (gpu.prefill / gpu.dur) * area.w;
      const done = Math.min(1, gpu.elapsed / gpu.dur) * area.w;
      ctx.fillStyle = "#ff9f43";
      ctx.fillRect(area.x, py, Math.min(done, preW), 10);
      if (done > preW) {
        ctx.fillStyle = "#9dff8a";
        glow("#9dff8a", 8);
        ctx.fillRect(area.x + preW, py, done - preW, 10);
        noGlow();
      }
      if (gpu.oom) text("⚠ OVER MEMORY", area.x, py + 22, "#ff6b6b", 11, "left", 900);
    } else if (crashed) {
      text(gpu.reason === "oom" ? "out of KV memory" : "GPU fell off the bus", area.x + area.w / 2, area.y + 4, "#ffb3b3", 10, "center", 700);
      const cx = area.x + area.w / 2;
      const cy = area.y + 36;
      ctx.beginPath();
      ctx.arc(cx, cy, 18, 0, Math.PI * 2);
      ctx.strokeStyle = "#4a1a22";
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * gpu.restart);
      ctx.strokeStyle = "#9dff8a";
      glow("#9dff8a", 10);
      ctx.stroke();
      noGlow();
      text("⟲", cx, cy + 1, gpu.restarting > 0 ? "#9dff8a" : "#ffb3b3", 16, "center", 900);
    } else {
      text(gpu.continuous ? "waiting for requests" : "idle: launch a batch", area.x + area.w / 2, area.y + 20, "#5f7393", 10, "center", 700);
    }
    // Memory LEDs along the bottom: one per GB.
    const cap = gpu.spec.memory;
    const used = crashed ? 0 : gpu.mem;
    const lw = (b.w - 24) / cap;
    for (let k = 0; k < cap; k++) {
      const on = k < used;
      ctx.fillStyle = on ? (used > cap * 0.8 ? "#ffd166" : "#4dd2ff") : "#162030";
      if (on) glow(ctx.fillStyle, 6);
      ctx.fillRect(b.x + 12 + k * lw, b.y + b.h - 14, lw - 3, 5);
      noGlow();
    }
    text("KV GB", b.x + 12, b.y + b.h - 24, "#4c5f80", 8, "left", 800);
  }

  function drawUsers() {
    const e = game.map.egress;
    ctx.fillStyle = "rgba(0,0,0,.35)";
    rr(e.x + 3, e.y + 6, e.w, e.h, 12);
    ctx.fill();
    rr(e.x, e.y, e.w, e.h, 12);
    const g = ctx.createLinearGradient(e.x, 0, e.x + e.w, 0);
    g.addColorStop(0, "#121b2a");
    g.addColorStop(1, "#0f1622");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = "#2e4060";
    ctx.lineWidth = 2;
    ctx.stroke();
    text("USERS", e.x + e.w / 2, e.y - 9, "#7f93b5", 10, "center", 800);
    const hues = ["#7f8fb0", "#8fa6c9", "#a59bc4", "#8fb5a8", "#b0a08a", "#9aa7b8"];
    users.forEach((u, i) => {
      const { x, y } = userPos(i);
      const mood = u.mood;
      const ring = mood === 1 ? "#9dff8a" : mood === 2 ? "#ffd166" : mood === -1 ? "#ff6b6b" : null;
      const bob = mood === 1 && !reducedMotion() ? -Math.abs(Math.sin(clock * 10)) * 3 : 0;
      ctx.save();
      ctx.translate(x, y + bob);
      if (ring) glow(ring, 12);
      ctx.fillStyle = "#24324a";
      rr(-11, 9, 22, 14, 7);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fillStyle = ring || hues[u.hue];
      ctx.fill();
      noGlow();
      ctx.fillStyle = "#0b0f16";
      ctx.fillRect(-4, -2, 2, 2);
      ctx.fillRect(2, -2, 2, 2);
      ctx.beginPath();
      ctx.strokeStyle = "#0b0f16";
      ctx.lineWidth = 1.5;
      if (mood === 1) ctx.arc(0, 2, 3.5, 0.1 * Math.PI, 0.9 * Math.PI);
      else if (mood === -1) ctx.arc(0, 6.5, 3.5, 1.15 * Math.PI, 1.85 * Math.PI);
      else {
        ctx.moveTo(-3, 4);
        ctx.lineTo(3, 4);
      }
      ctx.stroke();
      ctx.restore();
      if (mood === -1 && u.t > 1.4) text("!", x + 11, y - 10, "#ff6b6b", 12, "center", 900);
    });
    game.flying.forEach((f) => {
      const to = userPos(f.user);
      const k = f.t;
      const x = f.x + (to.x - f.x) * k;
      const y = f.y + (to.y - f.y) * k - Math.sin(k * Math.PI) * 40;
      const col = f.outcome === "ok" ? f.color : f.outcome === "late" ? "#ffd166" : "#ff6b6b";
      ctx.fillStyle = col;
      glow(col, 10);
      for (let j = 0; j < 4; j++) {
        ctx.globalAlpha = 1 - j * 0.22;
        const tk = Math.max(0, k - j * 0.025);
        const tx = f.x + (to.x - f.x) * tk;
        const ty = f.y + (to.y - f.y) * tk - Math.sin(tk * Math.PI) * 40;
        ctx.fillRect(tx - 3, ty - 3, f.vip ? 8 : 6, f.vip ? 8 : 6);
      }
      ctx.globalAlpha = 1;
      noGlow();
      if (f.vip) text("★", x, y - 10, "#ffd166", 10, "center", 900);
    });
  }
  function userPos(i) {
    const e = game.map.egress;
    return { x: e.x + 24 + (i % 4) * 33, y: e.y + 36 + Math.floor(i / 4) * 74 };
  }

  function drawPlayer(p) {
    const op = OPS[p.index];
    const walk = p.moving && !reducedMotion() ? p.walk : 0;
    const bob = p.moving ? Math.abs(Math.sin(walk)) * 2 : Math.sin(clock * 2 + p.index) * 0.8;
    const face = p.fx < -0.2 ? -1 : 1;
    ctx.save();
    ctx.translate(p.x, p.y);
    // Shadow.
    ctx.fillStyle = "rgba(0,0,0,.4)";
    ctx.beginPath();
    ctx.ellipse(0, 16, 13, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.translate(0, -bob);
    // Legs.
    const sw = Math.sin(walk) * 4;
    ctx.fillStyle = "#1d2636";
    rr(-6 + sw * 0.3, 6, 5, 10 + (p.moving ? sw * 0.4 : 0), 2);
    ctx.fill();
    rr(1 - sw * 0.3, 6, 5, 10 - (p.moving ? sw * 0.4 : 0), 2);
    ctx.fill();
    // Body (hoodie).
    const bg = ctx.createLinearGradient(0, -6, 0, 10);
    bg.addColorStop(0, op.color);
    bg.addColorStop(1, op.dark);
    ctx.fillStyle = bg;
    rr(-10, -6, 20, 16, 6);
    ctx.fill();
    // Lanyard badge.
    ctx.fillStyle = "#e8eef8";
    ctx.fillRect(face * 3 - 2, 0, 4, 5);
    // Arms: up when carrying.
    ctx.strokeStyle = op.dark;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    if (p.carry.length) {
      ctx.moveTo(-9, -3);
      ctx.lineTo(-8, -17);
      ctx.moveTo(9, -3);
      ctx.lineTo(8, -17);
    } else {
      ctx.moveTo(-10, -2);
      ctx.lineTo(-12, 7 + sw * 0.5);
      ctx.moveTo(10, -2);
      ctx.lineTo(12, 7 - sw * 0.5);
    }
    ctx.stroke();
    // Head with headset.
    ctx.beginPath();
    ctx.arc(0, -13, 8, 0, Math.PI * 2);
    ctx.fillStyle = "#d8dde6";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -14, 9, Math.PI * 1.05, Math.PI * 1.95);
    ctx.strokeStyle = "#2a3446";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = "#2a3446";
    ctx.fillRect(-10, -15, 3, 6);
    ctx.fillRect(7, -15, 3, 6);
    // Eyes look where the operator walks.
    ctx.fillStyle = "#0b0f16";
    const ex = face * 2 + p.fx * 1.5;
    const ey = -13 + p.fy * 1.5;
    ctx.fillRect(ex - 3.5, ey - 1, 2, 3);
    ctx.fillRect(ex + 1.5, ey - 1, 2, 3);
    ctx.restore();
    // Ring under the operator, in their colour.
    ctx.strokeStyle = op.color;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 16, 15, 5.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (game.players.length > 1) text(`P${p.index + 1}`, p.x, p.y + 29, op.color, 10, "center", 900);
    // The stack being carried.
    p.carry.forEach((r, i) => drawRequest(r, p.x, p.y - 36 - bob - i * 15, 0.6, game.t));
  }

  // The prompt above an operator: what the button does here.
  function drawPrompt(p) {
    const pr = SIM.promptFor(game, p);
    if (!pr) return;
    const key = buttonName(p);
    const y = p.y - 50 - p.carry.length * 15;
    ctx.font = `800 11px ${FONT}`;
    const tw = ctx.measureText(pr.text).width;
    ctx.font = `900 10px ${FONT}`;
    const kw = ctx.measureText(key).width + 10;
    const w = tw + kw + 16;
    const x = p.x - w / 2;
    ctx.globalAlpha = pr.ok ? 1 : 0.7;
    rr(x, y - 11, w, 22, 11);
    ctx.fillStyle = "rgba(8,12,20,.92)";
    ctx.fill();
    ctx.strokeStyle = pr.ok ? OPS[p.index].color : "#3a4a66";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    rr(x + 4, y - 8, kw, 16, 5);
    ctx.fillStyle = pr.ok ? OPS[p.index].color : "#3a4a66";
    ctx.fill();
    text(key, x + 4 + kw / 2, y + 0.5, "#0b0f16", 10, "center", 900);
    text(pr.text, x + kw + 10, y + 0.5, pr.ok ? "#fff" : "#9fb0cc", 11, "left", 800);
    ctx.globalAlpha = 1;
  }

  function drawSay(p) {
    if (p.sayT <= 0) return;
    ctx.globalAlpha = Math.min(1, p.sayT * 2);
    const y = p.y - 74 - p.carry.length * 15;
    ctx.font = `800 11px ${FONT}`;
    const w = ctx.measureText(p.say).width + 14;
    rr(p.x - w / 2, y - 10, w, 20, 8);
    ctx.fillStyle = "rgba(40,16,20,.92)";
    ctx.fill();
    text(p.say, p.x, y, "#ffb3b3", 11, "center", 800);
    ctx.globalAlpha = 1;
  }

  function drawFocus(p) {
    const f = p.focus;
    if (!f || f.kind === "gpu") return;
    const color = OPS[p.index].color;
    const m = game.map;
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = color;
    glow(color, 14);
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
    const g = ctx.createLinearGradient(0, 0, 0, 48);
    g.addColorStop(0, "#0d1420");
    g.addColorStop(1, "#090d15");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, 48);
    ctx.fillStyle = "#1f2b40";
    ctx.fillRect(0, 47, W, 1);
    // Left: shift and phase.
    rr(10, 9, 34, 30, 7);
    ctx.fillStyle = "#1a2538";
    ctx.fill();
    text(shift.day, 27, 24.5, "#ffd166", shift.day.length > 2 ? 11 : 16, "center", 900);
    text(shift.name.toUpperCase(), 52, 16, "#ffd166", 12, "left", 900);
    const ph = shift.endless ? null : shift.phases[Math.max(0, game.phase)];
    text(shift.endless ? `Traffic level ${game.level + 1}` : ph.title, 52, 33, ph && ph.incident ? "#ff6b6b" : "#9fb3d4", 11, "left", 700);
    // Centre: clock and timeline.
    if (shift.endless) {
      text(fmtTime(game.t), W / 2, 19, "#e8eef8", 22, "center", 900);
      for (let i = 0; i < shift.lives; i++) text(i < game.lives ? "♥" : "♡", W / 2 - (shift.lives - 1) * 7 + i * 14, 38, i < game.lives ? "#ff6b8a" : "#3a4a66", 12, "center", 900);
    } else {
      const tl = Math.max(0, shift.duration - game.t);
      text(fmtTime(tl), W / 2, 19, tl < 15 ? "#ff6b6b" : "#e8eef8", 22, "center", 900);
      const tx = W / 2 - 90;
      const tw = 180;
      ctx.fillStyle = "#151d2b";
      ctx.fillRect(tx, 36, tw, 4);
      ctx.fillStyle = "#4dd2ff";
      ctx.fillRect(tx, 36, tw * Math.min(1, game.t / shift.duration), 4);
      shift.phases.forEach((p) => {
        ctx.fillStyle = p.incident ? "#ff6b6b" : "#9fb3d4";
        ctx.fillRect(tx + tw * (p.at / shift.duration) - 1, 33, 2, 10);
      });
    }
    // Goodput (SLO) and score.
    const gp = s.arrived ? s.onTime / s.arrived : 1;
    const bx = 600;
    const bw = 150;
    text("SLO", bx - 30, 17, "#7f93b5", 10, "left", 800);
    ctx.fillStyle = "#151d2b";
    rr(bx, 10, bw, 14, 4);
    ctx.fill();
    if (!shift.endless) {
      ctx.fillStyle = gp >= shift.stars[2] ? "#9dff8a" : gp >= shift.stars[0] ? "#ffd166" : "#ff6b6b";
      rr(bx, 10, Math.max(8, bw * gp), 14, 4);
      ctx.fill();
      shift.stars.forEach((x) => {
        ctx.fillStyle = "#0b0f16";
        ctx.fillRect(bx + bw * x - 1, 8, 2, 18);
        text("★", bx + bw * x, 33, gp >= x ? "#ffd166" : "#3a4a66", 10, "center", 900);
      });
    } else {
      ctx.fillStyle = "#4dd2ff";
      rr(bx, 10, Math.max(8, bw * gp), 14, 4);
      ctx.fill();
      shift.stars.forEach((x) => text("★", bx + bw * Math.min(1, x / shift.stars[2]), 33, game.t >= x ? "#ffd166" : "#3a4a66", 10, "center", 900));
    }
    text(pct(gp), bx + bw + 6, 17, "#e8eef8", 11, "left", 900);
    text(`${s.score}`, W - 14, 16, "#e8eef8", 17, "right", 900);
    // Streak multiplier.
    const mult = s.mult;
    const into = (s.streak % SIM.STREAK_STEP) / SIM.STREAK_STEP;
    const mx = W - 104;
    ctx.fillStyle = "#151d2b";
    rr(mx, 30, 90, 10, 4);
    ctx.fill();
    ctx.fillStyle = mult > 1 ? "#ffd166" : "#4dd2ff";
    rr(mx, 30, Math.max(6, 90 * (mult >= 3 ? 1 : into)), 10, 4);
    ctx.fill();
    text(`×${mult}`, mx - 6, 35, mult > 1 ? "#ffd166" : "#7f93b5", 11, "right", 900);
  }

  function render() {
    ctx.save();
    if (shake > 0 && !reducedMotion()) ctx.translate((Math.random() - 0.5) * 10 * shake, (Math.random() - 0.5) * 10 * shake);
    if (!game) {
      drawAttract();
      ctx.restore();
      return;
    }
    if (bgCanvas) ctx.drawImage(bgCanvas, 0, 0, W, H);
    else drawFloor(ctx);
    drawLights();
    drawCables();
    drawIngress();
    drawBin();
    drawRack();
    game.gpus.forEach((gpu, i) => {
      const fp = game.players.find((p) => p.focus && p.focus.kind === "gpu" && p.focus.index === i);
      drawTray(gpu, game.map.gpus[i], fp ? OPS[fp.index].color : null);
      drawGpu(gpu, game.map.gpus[i]);
    });
    drawUsers();
    game.players.forEach(drawFocus);
    game.players.slice().sort((a, b) => a.y - b.y).forEach(drawPlayer);
    particles.forEach((p) => {
      const k = 1 - p.t / p.life;
      ctx.globalAlpha = p.kind === "smoke" ? k * 0.5 : k;
      ctx.fillStyle = p.color;
      if (p.kind === "smoke") {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    });
    ctx.globalAlpha = 1;
    game.effects.forEach((e) => {
      ctx.globalAlpha = Math.max(0, 1 - e.t / 1.2);
      text(e.text, e.x, e.y - e.t * 30, e.color, 13, "center", 900);
    });
    ctx.globalAlpha = 1;
    game.players.forEach(drawPrompt);
    game.players.forEach(drawSay);
    popups.forEach((p) => {
      const k = p.t / 1.4;
      const sc = k < 0.15 ? 0.5 + (k / 0.15) * 0.7 : k < 0.25 ? 1.2 - ((k - 0.15) / 0.1) * 0.2 : 1;
      ctx.save();
      ctx.globalAlpha = k > 0.75 ? (1 - k) / 0.25 : 1;
      ctx.translate(p.x, p.y - k * 24);
      ctx.scale(sc, sc);
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(0,0,0,.7)";
      ctx.font = `900 ${p.size}px ${FONT}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.strokeText(p.text, 0, 0);
      glow(p.color, 12);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, 0, 0);
      noGlow();
      ctx.restore();
    });
    if (flash > 0) {
      const a = Math.min(1, flash) * 0.35 * (0.6 + 0.4 * Math.sin(clock * 20));
      const rg = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.65);
      rg.addColorStop(0, "rgba(255,40,60,0)");
      rg.addColorStop(1, `rgba(255,40,60,${a})`);
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
    }
    drawHud();
    if (mode === "countdown") {
      ctx.fillStyle = "rgba(5,8,12,.5)";
      ctx.fillRect(0, 48, W, H - 48);
      const n = countdown > 0.4 ? String(Math.ceil(countdown)) : "GO!";
      const k = countdown % 1;
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.scale(1 + k * 0.4, 1 + k * 0.4);
      glow("#ffd166", 30);
      text(n, 0, 0, "#ffd166", 80, "center", 900);
      noGlow();
      ctx.restore();
      text(game.shift.name.toUpperCase(), W / 2, H / 2 + 70, "#9fb3d4", 16, "center", 900);
    }
    ctx.restore();
  }

  // Background for the menus: a quiet, animated stream of requests.
  function drawAttract() {
    if (!bgCanvas) bgCanvas = makeBackground();
    if (bgCanvas) ctx.drawImage(bgCanvas, 0, 0, W, H);
    else drawFloor(ctx);
    for (let i = 0; i < 16; i++) {
      const k = (clock * (0.06 + (i % 3) * 0.02) + i / 16) % 1;
      const p = PREFIXES[i % PREFIXES.length];
      const y = 80 + ((i * 97) % 440);
      ctx.globalAlpha = 0.4;
      drawRequest({ prefix: p.id, long: i % 4 === 0, hard: i % 5 === 0, vip: i % 7 === 0, deadline: 1, patience: 1 }, -60 + k * (W + 120), y, 0.9);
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
        AUDIO.unlock();
        const fn = handlers[el.dataset.go];
        if (fn) fn(el);
      };
    });
  }
  function toMenu() {
    game = null;
    mode = "menu";
    hideBanner();
    showCoach(null);
    AUDIO.music(false);
    updateHelp();
  }

  function renderTitle() {
    toMenu();
    const campaign = SHIFTS.filter((s) => !s.endless);
    const stars = campaign.reduce((n, s) => n + ((record(s) && record(s).stars) || 0), 0);
    showScreen(`
      <div class="title">
        <a class="back" href="../../index.html">← All games</a>
        <p class="kicker">A co-op game about serving LLMs</p>
        <h1 class="logo" aria-label="Peak Load"><span>PEAK</span><span>LOAD</span></h1>
        <p class="pitch">Requests flood in. GPUs wait. You run the floor. Batch them, keep caches warm, don't blow the memory, route to the right model, and keep the users smiling.</p>
        <div class="menu">
          <button class="btn primary" data-go="play">▶ ${saved.started ? "Continue" : "Play"}</button>
          <button class="btn" data-go="manual">📖 Field manual <small>${Object.keys(saved.manual).length}/${MANUAL.length}</small></button>
          <button class="btn" data-go="how">? How to play</button>
        </div>
        <p class="meta">${campaign.length} shifts + Overload · ★ ${stars}/${campaign.length * 3}</p>
        <div class="toggles">
          <button class="chip" data-go="sound">${saved.sound ? "🔊 Sound" : "🔇 Sound"}</button>
          <button class="chip" data-go="music">${saved.music ? "♫ Music" : "♫ Music off"}</button>
        </div>
        <p class="fine">${BRAND.img ? BRAND.img("wikimedia", "fine-logo", "") : ""} Part of the learning games. Original game; no data leaves your browser.</p>
      </div>`, "title-screen");
    bind({
      play: renderCampaign,
      manual: () => renderManual(),
      how: renderHow,
      sound: () => {
        saved.sound = !saved.sound;
        save();
        renderTitle();
      },
      music: () => {
        saved.music = !saved.music;
        save();
        renderTitle();
      },
    });
  }

  function renderCampaign() {
    toMenu();
    const next = SHIFTS.findIndex((s, i) => !s.endless && isOpen(i) && !cleared(i));
    showScreen(`
      <div class="campaign">
        <header>
          <button class="btn ghost" data-go="title">← Title</button>
          <h2>The week</h2>
          <div class="seg" role="group" aria-label="Operators">
            <button class="seg-btn ${players === 1 ? "on" : ""}" data-go="p1">1 operator</button>
            <button class="seg-btn ${players === 2 ? "on" : ""}" data-go="p2">👥 2 operators</button>
          </div>
        </header>
        <ol class="days">${SHIFTS.map((s, i) => {
          const r = record(s);
          const open = isOpen(i);
          const best = r ? (s.endless ? `best ${fmtTime(r.survived || 0)}` : `best ${pct(r.goodput)}`) : open ? "new" : s.endless ? `clear ${esc(SHIFTS[ENDLESS_UNLOCK].name)}` : "locked";
          return `<li><button class="day ${open ? "" : "locked"} ${i === next ? "next" : ""} ${s.endless ? "endless" : ""}" data-go="${open ? "shift" : "nope"}" data-i="${i}" ${open ? "" : 'aria-disabled="true"'}>
            <span class="d">${esc(s.day)}</span>
            <span class="n">${esc(s.name)}</span>
            <span class="sub">${esc(s.subtitle)}</span>
            <span class="stars">${starText(r ? r.stars : 0)}</span>
            <span class="best">${open ? "" : "🔒 "}${best}</span>
          </button></li>`;
        }).join("")}</ol>
        <p class="small center">Earn a star to open the next day. Co-op: same keyboard, or plug in gamepads.</p>
      </div>`);
    bind({
      title: renderTitle,
      p1: () => {
        players = 1;
        saved.players = 1;
        save();
        renderCampaign();
      },
      p2: () => {
        players = 2;
        saved.players = 2;
        save();
        renderCampaign();
      },
      shift: (el) => renderBriefing(Number(el.dataset.i)),
      nope: () => AUDIO.play("reject"),
    });
  }

  function controlsHtml(n) {
    if (n === 1) return `<p class="ctl"><b>Move</b> <kbd>WASD</kbd>/<kbd>arrows</kbd> · <b>Action</b> <kbd>Space</kbd> — does whatever the bubble above you says. Hold it to grab several or to restart a GPU. Gamepad: stick + <kbd>A</kbd>. <b>Pause</b> <kbd>Esc</kbd></p>`;
    return `<div class="two"><p class="ctl p1"><b>Operator 1</b> <kbd>WASD</kbd> + <kbd>Space</kbd></p><p class="ctl p2"><b>Operator 2</b> <kbd>arrows</kbd> + <kbd>Enter</kbd></p></div>
      <p class="small">One action button each: it does whatever the bubble above you says. Gamepads: stick + <kbd>A</kbd>. Split the work and talk to each other!</p>`;
  }

  function renderBriefing(i) {
    const shift = SHIFTS[i];
    const go = () => startShift(i, players);
    showScreen(`
      <div class="panel briefing">
        <p class="kicker">${esc(shift.day)} · ${esc(shift.subtitle)}${players === 2 ? " · co-op" : ""}</p>
        <h2>${esc(shift.name)}</h2>
        <p class="lede">${esc(shift.intro)}</p>
        <h3>New today</h3>
        <ul class="news">${shift.news.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
        ${controlsHtml(players)}
        <p class="small">${shift.endless ? `Stars for surviving ${shift.stars.map(fmtTime).join(", ")}.` : `Goal: answer requests inside their deadline. Stars at ${shift.stars.map(pct).join(", ")}.`}</p>
        <div class="menu row"><button class="btn ghost" data-go="back">← The week</button><button class="btn primary" data-go="start" autofocus>Start shift ▶</button></div>
      </div>`, "", (e) => {
      if (e.code === "Enter" || e.code === "Space") go();
    });
    bind({ back: renderCampaign, start: go });
  }

  function renderHow() {
    showScreen(`
      <div class="panel">
        <h2>How to play</h2>
        <p class="lede">You run an LLM serving floor. Requests arrive in the queue on the left; answers stream to the users on the right.</p>
        <ol class="rules">
          <li><b>Grab</b> requests at the queue (you carry up to 3), <b>drop</b> them on a GPU tray, and <b>launch</b> the batch. One button does all of it: the bubble above you says what it will do.</li>
          <li><b>Batch.</b> A batch of 4 takes barely longer than a batch of 1.</li>
          <li><b>Keep caches warm.</b> Each colour is a system prompt; a GPU remembers its last 2. Give each colour a home GPU.</li>
          <li><b>Mind the memory.</b> Chats need 2 GB of KV cache, contracts (wide, striped) 5 GB. Over the limit the GPU crashes: hold the button at its tray to restart.</li>
          <li><b>Route.</b> Hard requests (◆) need the big model. <b>VIPs</b> (gold) are worth 3×. <b>Shed</b> what cannot make it in the 429 bin.</li>
          <li><b>Streak.</b> Every 8 on-time answers in a row raise your score multiplier, up to ×3.</li>
        </ol>
        <h3>Controls</h3>${controlsHtml(1)}${controlsHtml(2)}
        <div class="menu row"><button class="btn primary" data-go="back">← Back</button></div>
      </div>`);
    bind({ back: renderTitle });
  }

  function renderManual(openId, back) {
    const entry = MANUAL.find((m) => m.id === openId);
    const backTo = back || (() => renderManual());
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
          <div class="menu row"><button class="btn primary" data-go="back">← Back</button></div>
        </div>`);
      bind({ back: backTo });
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
    AUDIO.music(false);
    showScreen(`
      <div class="panel small-panel">
        <h2>Paused</h2>
        <div class="menu"><button class="btn primary" data-go="resume">▶ Resume</button><button class="btn" data-go="restart">↺ Restart shift</button><button class="btn" data-go="manual">📖 Field manual</button><button class="btn ghost" data-go="quit">Quit to the week</button></div>
      </div>`, "", (e) => {
      if (e.code === "Escape" || e.code === "KeyP") resume();
    });
    bind({ resume, restart: () => startShift(shiftIndex, players), quit: renderCampaign, manual: pausedManual });
  }
  function pausedManual() {
    showScreen(`
      <div class="panel manual">
        <h2>Field manual</h2>
        ${MANUAL.map((m) => `<details><summary><span class="glyph">${esc(m.glyph)}</span> <b>${esc(m.title)}</b></summary>${m.body.map((p) => `<p>${esc(p)}</p>`).join("")}</details>`).join("")}
        <div class="menu row"><button class="btn primary" data-go="back">← Back</button></div>
      </div>`);
    bind({
      back: () => {
        mode = "play";
        pause();
      },
    });
  }
  function resume() {
    if (mode !== "paused") return;
    closeScreen();
    mode = "play";
    AUDIO.music(saved.music);
  }

  // ------------------------------------------------------------ debrief
  // Up to three lessons from what happened, most useful first. Only concepts this shift uses.
  function insights(r, shift) {
    const out = [];
    const prefixes = new Set();
    (shift.endless ? [shift.ramp] : shift.phases).forEach((p) => p.prefixes.forEach((x) => prefixes.add(x)));
    const longs = (shift.endless ? [shift.ramp] : shift.phases).some((p) => p.long > 0);
    const spike = shift.endless || shift.phases.some((p) => p.incident);
    if (!r.continuous && r.avgBatch > 0) {
      if (r.avgBatch < 2.4) out.push({ manual: "batching", bad: true, text: `Your batches averaged ${r.avgBatch.toFixed(1)} requests. A full batch of 4 takes about 3.6 s on the big GPU, a batch of 1 about 3.2 s: filling the tray nearly quadruples what each launch serves.` });
      else out.push({ manual: "batching", bad: false, text: `Batches averaged ${r.avgBatch.toFixed(1)} requests, ${r.fullBatches} full batch${r.fullBatches === 1 ? "" : "es"}. Decoding is bound by memory bandwidth, so a fuller batch costs little extra time.` });
    } else {
      out.push({ manual: "continuous", bad: r.utilization < 0.6, text: r.utilization < 0.6 ? `The GPUs were busy only ${pct(r.utilization)} of the time. With continuous batching the GPU takes work as soon as it is on the tray: keep the trays stocked.` : `The GPUs were busy ${pct(r.utilization)} of the time. Continuous batching kept them full without waiting for whole batches.` });
    }
    if (prefixes.size > 1 && r.onTime > 0) {
      if (r.hitRate < 0.55) out.push({ manual: "prefix-cache", bad: true, text: `Only ${pct(r.hitRate)} of requests hit the prefix cache. Give each colour a home GPU: mixing all prefixes on both GPUs keeps evicting them.` });
      else out.push({ manual: "prefix-cache", bad: false, text: `${pct(r.hitRate)} of requests hit the prefix cache (⚡) and skipped most of their prefill. That is cache-aware routing.` });
    }
    if (r.oom) out.push({ manual: "memory", bad: true, text: `${r.oom === 1 ? "A GPU" : `GPUs ${r.oom} times`} ran out of KV memory. Each crash lost the batch, cost a restart and emptied the cache. Two contracts (10 GB) fit; a contract and three chats (11 GB) do not.` });
    else if (longs && r.longServed && !r.continuous) out.push({ manual: "memory", bad: false, text: `No out-of-memory crashes, with ${plural(r.longServed, "long-context request")} served. You sized batches by memory, not by count.` });
    if (r.small) {
      if (r.wrong) out.push({ manual: "routing", bad: true, text: `The small model gave ${plural(r.wrong, "wrong answer")} to hard (◆) requests. Fast and wrong is worse than slow and right: route ◆ to the big model.` });
      else if (r.easyOnSmall) out.push({ manual: "routing", bad: false, text: `No wrong answers, and ${plural(r.easyOnSmall, "easy request")} served cheaply by the small model. That is model routing.` });
    }
    if (r.faults) out.push({ manual: "faults", bad: r.timeout > 8, text: `${plural(r.faults, "hardware fault")} took GPUs down with their in-flight work. Restarting fast and shedding while short of capacity keeps the rest on time.` });
    if (spike) {
      if (r.timeout + r.rejected >= 6 && r.shed < (r.timeout + r.rejected) / 2) out.push({ manual: "shedding", bad: true, text: `${plural(r.timeout, "request")} timed out and ${r.rejected} ${r.rejected === 1 ? "was" : "were"} turned away by a full queue, but you shed ${r.shed}. In a spike, a fast 429 for requests that cannot make it keeps the queue moving.` });
      else if (r.shedVip) out.push({ manual: "shedding", bad: true, text: `You shed ${plural(r.shedVip, "VIP request")}. Shed the least valuable work first.` });
      else if (r.shed) out.push({ manual: "shedding", bad: false, text: `You shed ${plural(r.shed, "request")} on purpose, which kept the queue short for the rest.` });
    }
    out.sort((a, b) => b.bad - a.bad);
    return out.slice(0, 3);
  }

  function finishShift() {
    mode = "done";
    hideBanner();
    showCoach(null);
    AUDIO.music(false);
    const shift = game.shift;
    const r = SIM.results(game);
    const prev = record(shift);
    const firstClear = r.stars >= 1 && !(prev && prev.stars >= 1);
    saved.shifts[shift.id] = {
      stars: Math.max(r.stars, prev ? prev.stars : 0),
      goodput: Math.max(r.goodput, prev ? prev.goodput : 0),
      score: Math.max(r.score, prev ? prev.score : -Infinity),
      survived: Math.max(r.survived, (prev && prev.survived) || 0),
      plays: ((prev && prev.plays) || 0) + 1,
      review: prev ? prev.review || 0 : 0,
    };
    save();
    AUDIO.play(r.stars >= 1 ? "win" : "lose");
    const tips = insights(r, shift);
    const verdict = r.endless ? `You held for ${fmtTime(r.survived)}.` : r.stars === 3 ? "Flawless." : r.stars === 2 ? "Solid shift." : r.stars === 1 ? "You kept it up. Mostly." : "The pager is going off.";
    const nextI = shiftIndex + 1;
    const unlocked = firstClear && SHIFTS[nextI] && isOpen(nextI) ? SHIFTS[nextI] : null;
    const finale = firstClear && shift.id === "always-on";
    const best = record(shift);
    setTimeout(() => {
      if (r.stars >= 1 && !reducedMotion()) burst(W / 2, 140, 60, ["#ffd166", "#9dff8a", "#4dd2ff", "#ff7ad9"], 320, "confetti");
      showScreen(`
        <div class="panel debrief">
          <p class="kicker">Shift report · ${esc(shift.day)} · ${esc(shift.name)}</p>
          <h2>${verdict} <span class="stars big">${starText(r.stars)}</span></h2>
          ${unlocked ? `<p class="unlock">🔓 Unlocked: <b>${esc(unlocked.day)} · ${esc(unlocked.name)}</b> — ${esc(unlocked.subtitle)}</p>` : ""}
          ${finale ? `<p class="unlock">🏆 You survived the week. You are on call now. Overload is waiting.</p>` : ""}
          <div class="kpis">
            ${r.endless ? `<div><b>${fmtTime(r.survived)}</b><span>survived (best ${fmtTime(best.survived)})</span></div>` : `<div><b>${pct(r.goodput)}</b><span>SLO met (${r.onTime}/${r.arrived})</span></div>`}
            <div><b>${r.score}</b><span>points</span></div>
            <div><b>${r.bestStreak}</b><span>best streak</span></div>
            <div><b>${pct(r.hitRate)}</b><span>cache hits</span></div>
            <div><b>${pct(r.utilization)}</b><span>GPU busy</span></div>
            <div><b>${r.p95.toFixed(0)} s</b><span>p95 latency</span></div>
          </div>
          <p class="small">${r.late} late · ${r.timeout} timed out · ${r.rejected} rejected · ${r.shed} shed${r.small ? ` · ${r.wrong} wrong` : ""} · ${r.oom} OOM${r.faults ? ` · ${r.faults} faults` : ""} · VIPs ${r.vipServed} served, ${r.vipLost} lost</p>
          <ul class="insights">${tips.map((t) => `<li class="${t.bad ? "bad" : "good"}"><span>${t.bad ? "▲" : "✓"}</span><p>${esc(t.text)} <button class="link" data-go="manual" data-id="${t.manual}">Read more</button></p></li>`).join("")}</ul>
          <div class="menu row">
            ${shift.review.length ? `<button class="btn ${unlocked ? "" : "primary"}" data-go="review">Review · ${shift.review.length} questions</button>` : ""}
            ${unlocked ? `<button class="btn primary" data-go="next">Next: ${esc(unlocked.name)} ▶</button>` : ""}
            <button class="btn" data-go="again">↺ Again</button>
            <button class="btn ghost" data-go="week">The week</button>
          </div>
        </div>`);
      bind({
        review: () => renderReview(0, 0),
        next: () => renderBriefing(nextI),
        again: () => startShift(shiftIndex, players),
        week: renderCampaign,
        manual: (el) => renderManual(el.dataset.id, () => renderReview(0, 0)),
      });
    }, 1100);
  }

  function renderReview(i, correct) {
    const shift = SHIFTS[shiftIndex];
    const qs = shift.review;
    if (i >= qs.length) {
      const rec = record(shift);
      if (rec) {
        rec.review = Math.max(rec.review || 0, correct);
        save();
      }
      const nextI = shiftIndex + 1;
      const next = SHIFTS[nextI] && isOpen(nextI) ? SHIFTS[nextI] : null;
      showScreen(`
        <div class="panel small-panel">
          <h2>Review: ${correct}/${qs.length}</h2>
          <p class="lede">${correct === qs.length ? "You know why the floor works, not just how." : "The field manual explains each one."}</p>
          <div class="menu">${next ? `<button class="btn primary" data-go="next">Next: ${esc(next.name)} ▶</button>` : ""}<button class="btn ${next ? "" : "primary"}" data-go="again">↺ Play the shift again</button><button class="btn" data-go="manual">📖 Field manual</button><button class="btn ghost" data-go="week">The week</button></div>
        </div>`);
      bind({ next: () => renderBriefing(nextI), again: () => startShift(shiftIndex, players), manual: () => renderManual(), week: renderCampaign });
      return;
    }
    const q = qs[i];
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
        AUDIO.play(ok ? "ok" : "wrong");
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
        const nb = ex.querySelector(".btn");
        if (nb) nb.focus();
      },
    });
  }

  // ------------------------------------------------------------ help line and touch controls
  function updateHelp() {
    if (helpEl) {
      if (!game) helpEl.innerHTML = "Keyboard, gamepad or touch. One or two operators on one screen.";
      else if (players === 1) helpEl.innerHTML = "<b>Move</b> WASD / arrows · <b>Action</b> Space (hold to repeat) · <b>Pause</b> Esc";
      else helpEl.innerHTML = "<b>Operator 1</b> WASD + Space &nbsp;|&nbsp; <b>Operator 2</b> arrows + Enter &nbsp;|&nbsp; <b>Pause</b> Esc";
    }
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
      device = "touch";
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
    const actBtn = touchEl.querySelector(".act");
    if (actBtn) {
      actBtn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        device = "touch";
        AUDIO.unlock();
        touch.act = true;
      });
      ["pointerup", "pointercancel", "pointerleave"].forEach((t) => actBtn.addEventListener(t, () => (touch.act = false)));
    }
    const pauseBtn = touchEl.querySelector(".pause");
    if (pauseBtn) pauseBtn.addEventListener("click", pause);
  }

  // ------------------------------------------------------------ keyboard
  const GAME_KEYS = new Set(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Slash", "Period", "Enter", "Tab"]);
  document.addEventListener("keydown", (e) => {
    const tag = e.target && e.target.tagName;
    if (mode === "play" || mode === "countdown") {
      if (e.code === "Escape" || e.code === "KeyP") {
        pause();
        e.preventDefault();
        return;
      }
      device = "keys";
      held.add(e.code);
      if (!e.repeat) tapped.add(e.code);
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      AUDIO.unlock();
      return;
    }
    if (screenKeys && tag !== "INPUT") {
      if (e.code === "Escape" && mode === "paused") return resume();
      const onButton = tag === "BUTTON" || tag === "A";
      if (onButton && (e.code === "Enter" || e.code === "Space")) return;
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
    if (/[?&]debug\b/.test((window.location && window.location.search) || "")) {
      window.PL_DEBUG = { start: startShift, game: () => game, pause, finish: () => game && (game.t = game.shift.duration - 0.01), unlockAll: () => SHIFTS.forEach((s) => (saved.shifts[s.id] = saved.shifts[s.id] || { stars: 1, goodput: 0.6, score: 0, plays: 1 })) };
    }
  }
  boot();
})();
