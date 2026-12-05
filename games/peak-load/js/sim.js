// Peak Load simulation: the serving floor, requests, GPUs and operators. No DOM and no drawing,
// so tools/smoke-test.js can play whole shifts headlessly. engine.js draws it and reads input.
//
// PL_SIM.create(shift, { players, seed }) returns a game; PL_SIM.step(game, dt, controls) advances it.
// controls[i] = { x, y, act, actHeld } for operator i: x and y in -1..1, act true on the frame the
// action button is pressed, actHeld while it is held. One button does everything, by context:
// grab at the queue, drop or launch at a tray, hold to restart a failed GPU, shed at the 429 bin.
(function () {
  "use strict";

  const PREFIXES = window.PL_PREFIXES || [];

  // ------------------------------------------------------------ tuning
  const W = 960;
  const H = 544;
  const TOP = 52; // the HUD bar is above this line
  // A big model (70B) and a small one (8B). The small one is fast but answers hard requests wrongly.
  const KINDS = {
    big: { label: "70B", memory: 10, decode: 3.0, perRequest: 0.15, prefillShort: 0.8, prefillLong: 2.4, smart: true },
    small: { label: "8B", memory: 6, decode: 1.5, perRequest: 0.08, prefillShort: 0.35, prefillLong: 1.1, smart: false },
  };
  const RULES = {
    queueSlots: 8,
    traySlots: 4,
    batchMax: 4,
    carry: 3,
    memShort: 2, // GB of KV cache for a chat
    memLong: 5, // GB for a 32k-token contract
    cacheSlots: 2, // prefixes each GPU remembers
    hitFactor: 0.25, // prefill time left on a prefix-cache hit
    oomAfter: 1.0, // seconds before an over-full static batch crashes
    restart: 2.4, // seconds of holding the button to restart after an OOM (two operators: half)
    faultRestart: 3.4, // ... after a hardware fault
    patienceShort: 30,
    patienceLong: 44,
    patienceVip: 22,
    speed: 270,
    radius: 14,
    reach: 64,
    scoopEvery: 0.2, // holding the button at the queue or the bin repeats it
  };
  const SCORE = { served: 20, servedLong: 35, vipFactor: 3, fullBatch: 10, late: 5, timeout: -10, reject: -5, shed: -2, shedVip: -20, oom: -20, wrong: -12, unfinished: -5 };
  const STREAK_STEP = 8; // every 8 on-time answers in a row raise the multiplier by 0.5, up to ×3

  // ------------------------------------------------------------ the floor
  function layout(gpuCount) {
    const solids = [];
    const ingress = { x: 14, y: 64, w: 96, h: 468 };
    solids.push(ingress);
    const queueSlots = [];
    for (let i = 0; i < RULES.queueSlots; i++) queueSlots.push({ x: ingress.x + ingress.w / 2, y: ingress.y + 30 + i * 58 });
    const bin = { x: 168, y: 470, w: 64, h: 60 };
    solids.push(bin);
    // A rack of servers in the middle of the floor; with one GPU it stands aside, out of the main path.
    const rack = gpuCount === 1 ? { x: 286, y: 84, w: 44, h: 96 } : { x: 286, y: 236, w: 44, h: 96 };
    solids.push(rack);
    const gpus = [];
    const gpuH = 168;
    const ys = gpuCount === 1 ? [210] : [74, 344];
    for (let i = 0; i < gpuCount; i++) {
      const y = ys[i];
      const tray = { x: 452, y: y + 4, w: 64, h: gpuH - 8 };
      const body = { x: 518, y, w: 206, h: gpuH };
      solids.push(tray, body);
      const slots = [];
      for (let s = 0; s < RULES.traySlots; s++) slots.push({ x: tray.x + tray.w / 2, y: tray.y + 22 + s * ((tray.h - 44) / (RULES.traySlots - 1)) });
      gpus.push({ tray, body, slots, spot: { x: tray.x - 22, y: y + gpuH / 2 } });
    }
    const egress = { x: 800, y: 64, w: 146, h: 468 };
    return { W, H, TOP, solids, ingress, queueSlots, bin, rack, gpus, egress, bounds: { x0: 14, x1: 744, y0: TOP + 6, y1: H - 10 } };
  }

  // ------------------------------------------------------------ random numbers (seeded, so a shift can be replayed)
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ------------------------------------------------------------ create
  function create(shift, opts) {
    opts = opts || {};
    const players = Math.max(1, Math.min(2, opts.players || 1));
    const map = layout(shift.gpus.length);
    const g = {
      shift,
      map,
      rules: RULES,
      rand: rng(opts.seed == null ? Date.now() : opts.seed),
      t: 0,
      over: false,
      players: [],
      queue: new Array(RULES.queueSlots).fill(null),
      gpus: shift.gpus.map((def, i) => ({
        index: i, kind: def.kind, spec: KINDS[def.kind], continuous: !!def.continuous,
        state: "idle", tray: new Array(RULES.traySlots).fill(null), batch: [], cache: [],
        elapsed: 0, dur: 0, prefill: 0, mem: 0, oom: false, restart: 0, restartNeed: RULES.restart, reason: "", busy: 0, launches: 0,
      })),
      phase: -1,
      level: 0,
      lives: shift.lives || 0,
      nextArrival: 1.2,
      nextFault: shift.ramp ? shift.ramp.faultEvery : 0,
      nextId: 1,
      events: [], // { type, ... } for the engine: sounds, banners, popups. The engine empties it.
      effects: [], // floating score text
      flying: [], // finished answers streaming to the users
      coach: shift.coach ? 0 : -1,
      stats: {
        arrived: 0, served: 0, onTime: 0, late: 0, timeout: 0, rejected: 0, shed: 0, shedVip: 0, oom: 0, faults: 0, wrong: 0,
        launches: 0, batched: 0, full: 0, hits: 0, misses: 0, retried: 0, unfinished: 0, latency: [], busy: 0, score: 0,
        longServed: 0, vipServed: 0, vipLost: 0, hardServed: 0, easyOnSmall: 0, streak: 0, bestStreak: 0, mult: 1, survived: 0,
      },
      rate: players === 1 ? shift.soloRate : 1,
    };
    const starts = [{ x: 220, y: 160 }, { x: 220, y: 400 }];
    for (let i = 0; i < players; i++) g.players.push({ index: i, x: starts[i].x, y: starts[i].y, fx: 1, fy: 0, carry: [], focus: null, walk: 0, moving: false, scoop: 0, say: "", sayT: 0 });
    return g;
  }

  // ------------------------------------------------------------ helpers
  const memOf = (r) => (r.long ? RULES.memLong : RULES.memShort);
  const prefixOf = (id) => PREFIXES.find((p) => p.id === id) || { id, letter: "?", name: id, color: "#ccc" };
  const trayMem = (gpu) => gpu.tray.reduce((s, r) => s + (r ? memOf(r) : 0), 0);
  const trayCount = (gpu) => gpu.tray.filter(Boolean).length;

  function mix(g) {
    if (g.shift.endless) {
      const r = g.shift.ramp;
      return { rate: r.start + r.step * g.level, prefixes: r.prefixes, long: r.long, hard: r.hard, vip: r.vip };
    }
    return g.shift.phases[Math.max(0, g.phase)];
  }

  function addScore(g, n, x, y) {
    g.stats.score += n;
    if (x != null) g.effects.push({ x, y, text: (n > 0 ? "+" : "") + n, color: n > 0 ? "#9dff8a" : "#ff6b6b", t: 0 });
  }
  function emit(g, type, data) {
    g.events.push(Object.assign({ type }, data || {}));
  }
  function say(p, text) {
    p.say = text;
    p.sayT = 1.6;
  }

  // A user was let down: the streak ends, and in Overload a life is lost.
  function letDown(g, kind) {
    const s = g.stats;
    if (s.streak >= STREAK_STEP) emit(g, "streakLost", { streak: s.streak });
    s.streak = 0;
    s.mult = 1;
    if (g.shift.endless) {
      g.lives--;
      emit(g, "life", { lives: g.lives, kind });
    }
  }

  function makeRequest(g) {
    const m = mix(g);
    const prefix = m.prefixes[Math.floor(g.rand() * m.prefixes.length)];
    const long = g.rand() < (m.long || 0);
    const hard = g.rand() < (m.hard || 0);
    const vip = g.rand() < (m.vip || 0);
    const patience = vip ? RULES.patienceVip + (long ? 10 : 0) : long ? RULES.patienceLong : RULES.patienceShort;
    return { id: g.nextId++, prefix, long, hard, vip, born: g.t, deadline: g.t + patience, patience, retry: false };
  }

  function arrive(g) {
    const r = makeRequest(g);
    g.stats.arrived++;
    const slot = g.queue.indexOf(null);
    if (slot < 0) {
      g.stats.rejected++;
      if (r.vip) g.stats.vipLost++;
      addScore(g, SCORE.reject, g.map.ingress.x + 60, g.map.ingress.y + 10);
      emit(g, "reject");
      letDown(g, "reject");
      return;
    }
    g.queue[slot] = r;
    emit(g, "arrive", { slot, vip: r.vip });
  }

  // ------------------------------------------------------------ GPUs
  function prefillOf(gpu, r) {
    const full = r.long ? gpu.spec.prefillLong : gpu.spec.prefillShort;
    return r.hit ? full * RULES.hitFactor : full;
  }
  function touchCache(gpu, prefix) {
    gpu.cache = [prefix, ...gpu.cache.filter((p) => p !== prefix)].slice(0, RULES.cacheSlots);
  }

  // Static batching: the tray becomes the batch; it runs and finishes as one.
  function launch(g, gpu, who) {
    const batch = gpu.tray.filter(Boolean);
    if (!batch.length || gpu.state !== "idle" || gpu.continuous) return false;
    gpu.tray = new Array(RULES.traySlots).fill(null);
    gpu.batch = batch;
    gpu.mem = batch.reduce((s, r) => s + memOf(r), 0);
    gpu.oom = gpu.mem > gpu.spec.memory;
    // Prefill: a prefix already in this GPU's cache, or earlier in the same batch, is mostly skipped.
    const seen = new Set(gpu.cache);
    let prefill = 0;
    batch.forEach((r) => {
      r.hit = seen.has(r.prefix);
      seen.add(r.prefix);
      prefill += prefillOf(gpu, r);
    });
    gpu.prefill = prefill;
    gpu.dur = prefill + gpu.spec.decode + gpu.spec.perRequest * batch.length;
    gpu.elapsed = 0;
    gpu.state = "running";
    gpu.launches++;
    g.stats.launches++;
    g.stats.batched += batch.length;
    if (!gpu.oom) {
      batch.forEach((r) => (r.hit ? g.stats.hits++ : g.stats.misses++));
      batch.forEach((r) => touchCache(gpu, r.prefix));
      if (batch.length === RULES.batchMax) {
        g.stats.full++;
        const m = g.map.gpus[gpu.index].body;
        addScore(g, SCORE.fullBatch, m.x + m.w / 2, m.y - 6);
      }
    }
    emit(g, "launch", { gpu: gpu.index, size: batch.length, oom: gpu.oom, who, hits: batch.filter((r) => r.hit).length });
    return true;
  }

  // Continuous batching: requests move from the tray into the running batch whenever a slot and memory are free.
  function feed(g, gpu) {
    if (gpu.state === "crashed") return;
    for (;;) {
      const slot = gpu.tray.findIndex(Boolean);
      if (slot < 0 || gpu.batch.length >= RULES.batchMax) return;
      const r = gpu.tray[slot];
      if (gpu.mem + memOf(r) > gpu.spec.memory) return; // admission control: wait until it fits
      gpu.tray[slot] = null;
      // Keep the tray packed from the top.
      gpu.tray = [...gpu.tray.filter(Boolean), ...gpu.tray.filter((x) => !x)];
      r.hit = gpu.cache.includes(r.prefix) || gpu.batch.some((b) => b.prefix === r.prefix);
      r.hit ? g.stats.hits++ : g.stats.misses++;
      touchCache(gpu, r.prefix);
      r.total = prefillOf(gpu, r) + gpu.spec.decode + gpu.spec.perRequest * (gpu.batch.length + 1);
      r.left = r.total;
      r.pre = prefillOf(gpu, r);
      gpu.batch.push(r);
      gpu.mem += memOf(r);
      gpu.state = "running";
      g.stats.launches++;
      g.stats.batched++;
      emit(g, "join", { gpu: gpu.index, hit: r.hit });
    }
  }

  function crash(g, gpu, reason) {
    gpu.state = "crashed";
    gpu.reason = reason;
    gpu.restart = 0;
    gpu.restartNeed = reason === "fault" ? RULES.faultRestart : RULES.restart;
    gpu.cache = [];
    gpu.mem = 0;
    const m = g.map.gpus[gpu.index].body;
    if (reason === "oom") {
      g.stats.oom++;
      addScore(g, SCORE.oom, m.x + m.w / 2, m.y + 20);
    } else g.stats.faults++;
    // The in-flight work is lost. Clients retry: each request goes back into the queue if there is room.
    const lost = gpu.batch;
    gpu.batch = [];
    lost.forEach((r) => {
      const slot = g.queue.indexOf(null);
      if (slot >= 0) {
        r.retry = true;
        r.hit = false;
        g.queue[slot] = r;
        g.stats.retried++;
      } else {
        g.stats.timeout++;
        if (r.vip) g.stats.vipLost++;
        letDown(g, "lost");
      }
    });
    emit(g, reason === "oom" ? "oom" : "fault", { gpu: gpu.index, mem: lost.reduce((s, r) => s + memOf(r), 0), cap: gpu.spec.memory, lost: lost.length });
  }

  function finishOne(g, gpu, r, i) {
    const s = g.stats;
    const m = g.map.gpus[gpu.index].body;
    s.served++;
    s.latency.push(g.t - r.born);
    let outcome;
    if (r.hard && !gpu.spec.smart) {
      outcome = "wrong";
      s.wrong++;
      if (r.vip) s.vipLost++;
      addScore(g, SCORE.wrong, m.x + m.w / 2, m.y + 30 + i * 22);
      letDown(g, "wrong");
    } else if (g.t <= r.deadline) {
      outcome = "ok";
      s.onTime++;
      if (r.long) s.longServed++;
      if (r.vip) s.vipServed++;
      if (r.hard) s.hardServed++;
      if (!gpu.spec.smart) s.easyOnSmall++;
      s.streak++;
      s.bestStreak = Math.max(s.bestStreak, s.streak);
      const mult = 1 + Math.min(2, Math.floor(s.streak / STREAK_STEP) * 0.5);
      if (mult > s.mult) emit(g, "mult", { mult });
      s.mult = mult;
      const base = (r.long ? SCORE.servedLong : SCORE.served) * (r.vip ? SCORE.vipFactor : 1);
      addScore(g, Math.round(base * mult));
    } else {
      outcome = "late";
      s.late++;
      if (r.vip) s.vipLost++;
      addScore(g, SCORE.late);
      letDown(g, "late");
    }
    g.flying.push({ x: m.x + m.w, y: m.y + 40 + i * 28, user: Math.floor(g.rand() * 24), t: 0, color: prefixOf(r.prefix).color, outcome, vip: r.vip });
    emit(g, "served", { gpu: gpu.index, outcome, vip: r.vip });
  }

  function stepGpus(g, dt) {
    g.gpus.forEach((gpu) => {
      if (gpu.continuous) {
        feed(g, gpu);
        if (gpu.state !== "running") return;
        gpu.busy += dt;
        gpu.elapsed += dt;
        const done = [];
        gpu.batch.forEach((r) => {
          r.left -= dt;
          if (r.left <= 0) done.push(r);
        });
        done.forEach((r, i) => {
          gpu.batch.splice(gpu.batch.indexOf(r), 1);
          gpu.mem -= memOf(r);
          finishOne(g, gpu, r, i);
        });
        if (!gpu.batch.length) {
          gpu.state = "idle";
          gpu.mem = 0;
        }
        feed(g, gpu);
        return;
      }
      if (gpu.state !== "running") return;
      gpu.elapsed += dt;
      gpu.busy += dt;
      if (gpu.oom && gpu.elapsed >= RULES.oomAfter) crash(g, gpu, "oom");
      else if (gpu.elapsed >= gpu.dur) {
        gpu.batch.forEach((r, i) => finishOne(g, gpu, r, i));
        emit(g, "done", { gpu: gpu.index, size: gpu.batch.length });
        gpu.batch = [];
        gpu.mem = 0;
        gpu.state = "idle";
      }
    });
  }

  // ------------------------------------------------------------ operators
  function collide(g, p) {
    const r = RULES.radius;
    const b = g.map.bounds;
    p.x = Math.max(b.x0 + r, Math.min(b.x1 - r, p.x));
    p.y = Math.max(b.y0 + r, Math.min(b.y1 - r, p.y));
    g.map.solids.forEach((s) => {
      const cx = Math.max(s.x, Math.min(s.x + s.w, p.x));
      const cy = Math.max(s.y, Math.min(s.y + s.h, p.y));
      const dx = p.x - cx;
      const dy = p.y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r * r) return;
      if (d2 > 0.0001) {
        const d = Math.sqrt(d2);
        p.x = cx + (dx / d) * r;
        p.y = cy + (dy / d) * r;
      } else {
        const outs = [[s.x - r - p.x, 0], [s.x + s.w + r - p.x, 0], [0, s.y - r - p.y], [0, s.y + s.h + r - p.y]];
        outs.sort((a, c) => Math.abs(a[0] + a[1]) - Math.abs(c[0] + c[1]));
        p.x += outs[0][0];
        p.y += outs[0][1];
      }
    });
  }

  // The nearest station within reach. An empty queue slot is not a target, so a grab always reaches a request.
  function focusOf(g, p) {
    let best = null;
    let bestD = Infinity;
    const consider = (t, d) => {
      if (d < RULES.reach && d < bestD) {
        best = t;
        bestD = d;
      }
    };
    g.map.queueSlots.forEach((s, i) => {
      if (g.queue[i]) consider({ kind: "queue", index: i }, Math.hypot(p.x - (s.x + 58), p.y - s.y));
    });
    g.map.gpus.forEach((m, i) => {
      const ty = Math.max(m.tray.y, Math.min(m.tray.y + m.tray.h, p.y));
      consider({ kind: "gpu", index: i }, Math.hypot(p.x - m.spot.x, p.y - ty));
    });
    const bin = g.map.bin;
    consider({ kind: "bin" }, Math.hypot(p.x - (bin.x + bin.w / 2), p.y - (bin.y - 10)));
    return best;
  }

  // What the action button would do now, for the on-screen prompt. { text, ok }
  function promptFor(g, p) {
    const f = p.focus;
    if (!f) return null;
    if (f.kind === "queue") return p.carry.length >= RULES.carry ? { text: "Hands full", ok: false } : { text: "Grab", ok: true };
    if (f.kind === "bin") return p.carry.length ? { text: p.carry[p.carry.length - 1].vip ? "Shed a VIP?!" : "Shed (429)", ok: !p.carry[p.carry.length - 1].vip } : { text: "429 bin", ok: false };
    const gpu = g.gpus[f.index];
    if (gpu.state === "crashed") return { text: "Hold: restart", ok: true, hold: true };
    const room = gpu.tray.filter((x) => !x).length;
    if (p.carry.length) {
      if (room) return { text: `Drop ${Math.min(room, p.carry.length)}`, ok: true };
      if (!gpu.continuous && gpu.state === "idle") return { text: `Launch ×${trayCount(gpu)}`, ok: true };
      return { text: "Tray full", ok: false };
    }
    if (gpu.continuous) return { text: "Auto-feeding", ok: false };
    if (gpu.state === "running") return { text: "Running…", ok: false };
    if (trayCount(gpu)) return { text: `Launch ×${trayCount(gpu)}`, ok: true };
    return { text: "Bring requests", ok: false };
  }

  function grab(g, p) {
    const r = g.queue[p.focus.index];
    if (!r) return;
    if (p.carry.length >= RULES.carry) return say(p, `Hands full (${RULES.carry})`);
    g.queue[p.focus.index] = null;
    p.carry.push(r);
    emit(g, "pick", { who: p.index });
  }

  function shed(g, p) {
    if (!p.carry.length) return say(p, "Bring a request to shed it");
    const r = p.carry.pop();
    const b = g.map.bin;
    g.stats.shed++;
    if (r.vip) {
      g.stats.shedVip++;
      g.stats.vipLost++;
      addScore(g, SCORE.shedVip, b.x + b.w / 2, b.y - 20);
      letDown(g, "shedVip");
    } else addScore(g, SCORE.shed, b.x + b.w / 2, b.y - 20);
    emit(g, "shed", { who: p.index, vip: r.vip });
  }

  function act(g, p, pressed, held, dt) {
    const f = p.focus;
    p.scoop -= dt;
    if (!f) return;
    const repeat = pressed || (held && p.scoop <= 0);
    if (f.kind === "queue") {
      if (repeat) {
        grab(g, p);
        p.scoop = pressed ? RULES.scoopEvery * 1.5 : RULES.scoopEvery;
      }
      return;
    }
    if (f.kind === "bin") {
      if (repeat && (p.carry.length || pressed)) {
        shed(g, p);
        p.scoop = pressed ? RULES.scoopEvery * 2 : RULES.scoopEvery * 1.5;
      }
      return;
    }
    const gpu = g.gpus[f.index];
    if (gpu.state === "crashed") {
      if (held) {
        gpu.restart += dt / gpu.restartNeed;
        gpu.restarting = 0.15;
        if (gpu.restart >= 1) {
          gpu.state = "idle";
          gpu.restart = 0;
          gpu.reason = "";
          emit(g, "restart", { gpu: gpu.index });
        }
      }
      return;
    }
    if (!pressed) return;
    if (p.carry.length) {
      let n = 0;
      while (p.carry.length && gpu.tray.includes(null)) {
        gpu.tray[gpu.tray.indexOf(null)] = p.carry.shift();
        n++;
      }
      if (n) emit(g, "drop", { who: p.index, gpu: gpu.index, n });
      else if (!gpu.continuous && gpu.state === "idle") launch(g, gpu, p.index);
      else say(p, "Tray full");
      return;
    }
    if (gpu.continuous) return say(p, "This GPU feeds itself");
    if (gpu.state === "running") return say(p, "Busy: stage the next batch");
    if (!trayCount(gpu)) return say(p, "Bring requests first");
    launch(g, gpu, p.index);
  }

  function stepPlayers(g, dt, controls) {
    g.players.forEach((p, i) => {
      const c = controls[i] || {};
      let x = c.x || 0;
      let y = c.y || 0;
      const len = Math.hypot(x, y);
      if (len > 1) {
        x /= len;
        y /= len;
      }
      const speed = RULES.speed * (1 - 0.05 * p.carry.length);
      p.x += x * speed * dt;
      p.y += y * speed * dt;
      p.moving = len > 0.1;
      if (p.moving) {
        p.fx = x;
        p.fy = y;
        p.walk += dt * 12;
      }
      collide(g, p);
      p.focus = focusOf(g, p);
      act(g, p, !!c.act, !!c.actHeld, dt);
      if (p.sayT > 0) p.sayT -= dt;
    });
    g.gpus.forEach((gpu) => {
      if (gpu.restarting > 0) gpu.restarting -= dt;
    });
  }

  // ------------------------------------------------------------ requests that wait too long
  function expire(g) {
    const gone = (r, x, y) => {
      g.stats.timeout++;
      if (r.vip) g.stats.vipLost++;
      addScore(g, SCORE.timeout, x, y);
      emit(g, "timeout", { vip: r.vip });
      letDown(g, "timeout");
    };
    g.queue.forEach((r, i) => {
      if (r && g.t > r.deadline) {
        g.queue[i] = null;
        const s = g.map.queueSlots[i];
        gone(r, s.x, s.y);
      }
    });
    g.gpus.forEach((gpu, gi) => {
      gpu.tray.forEach((r, i) => {
        if (r && g.t > r.deadline) {
          gpu.tray[i] = null;
          const s = g.map.gpus[gi].slots[i];
          gone(r, s.x, s.y);
        }
      });
    });
    g.players.forEach((p) => {
      p.carry = p.carry.filter((r) => {
        if (g.t <= r.deadline) return true;
        gone(r, p.x, p.y - 30);
        return false;
      });
    });
  }

  // ------------------------------------------------------------ coach (first shift): one step at a time
  function stepCoach(g) {
    if (g.coach < 0) return;
    const s = g.stats;
    const next = [
      () => g.players.some((p) => p.carry.length),
      () => g.gpus.some((gpu) => trayCount(gpu)) || s.launches > 0,
      () => s.launches > 0,
      () => s.served > 0,
      () => s.full > 0 || g.t > 50,
    ];
    while (g.coach >= 0 && g.coach < next.length && next[g.coach]()) {
      g.coach++;
      emit(g, "coach", { step: g.coach });
    }
    if (g.coach >= next.length) g.coach = -1;
  }

  // ------------------------------------------------------------ step
  function step(g, dt, controls) {
    if (g.over) return;
    g.t += dt;
    const shift = g.shift;
    if (shift.endless) {
      const level = Math.floor(g.t / shift.ramp.every);
      if (level !== g.level) {
        g.level = level;
        emit(g, "level", { level });
      }
      if (g.phase < 0) {
        g.phase = 0;
        emit(g, "phase", { phase: 0 });
      }
      g.nextFault -= dt;
      if (g.nextFault <= 0) {
        const up = g.gpus.filter((gpu) => gpu.state !== "crashed");
        if (up.length > 1) crash(g, up[Math.floor(g.rand() * up.length)], "fault");
        g.nextFault = shift.ramp.faultEvery * (0.7 + g.rand() * 0.6);
      }
    } else {
      let ph = g.phase;
      while (ph + 1 < shift.phases.length && g.t >= shift.phases[ph + 1].at) ph++;
      if (ph !== g.phase) {
        g.phase = ph;
        const def = shift.phases[ph];
        if (def.fault != null && g.gpus[def.fault]) crash(g, g.gpus[def.fault], "fault");
        emit(g, "phase", { phase: ph });
      }
    }
    // Arrivals: a Poisson process at the current rate, until the quiet end of the shift.
    if (g.t < shift.duration - shift.quiet) {
      g.nextArrival -= dt;
      while (g.nextArrival <= 0) {
        arrive(g);
        g.nextArrival += -Math.log(1 - g.rand()) / (mix(g).rate * g.rate);
      }
    }
    stepPlayers(g, dt, controls || []);
    stepGpus(g, dt);
    expire(g);
    stepCoach(g);
    g.flying = g.flying.filter((f) => (f.t += dt * 1.5) < 1);
    g.effects = g.effects.filter((e) => (e.t += dt) < 1.2);
    if (g.t >= shift.duration || (shift.endless && g.lives <= 0)) end(g);
  }

  function end(g) {
    g.over = true;
    const pending = g.queue.filter(Boolean).length + g.gpus.reduce((s, gpu) => s + trayCount(gpu) + gpu.batch.length, 0) + g.players.reduce((s, p) => s + p.carry.length, 0);
    g.stats.unfinished = pending;
    if (!g.shift.endless) g.stats.score += pending * SCORE.unfinished;
    g.stats.busy = g.gpus.reduce((s, gpu) => s + gpu.busy, 0) / (g.gpus.length * Math.max(1, g.t));
    g.stats.survived = g.t;
    emit(g, "end");
  }

  // ------------------------------------------------------------ results
  function results(g) {
    const s = g.stats;
    const total = Math.max(1, s.arrived - (g.shift.endless ? s.unfinished : 0));
    const goodput = s.onTime / total;
    const measure = g.shift.endless ? s.survived : goodput;
    const stars = g.shift.stars.filter((x) => measure >= x).length;
    const lat = s.latency.slice().sort((a, b) => a - b);
    const p = (q) => (lat.length ? lat[Math.min(lat.length - 1, Math.floor(q * lat.length))] : 0);
    return {
      endless: !!g.shift.endless,
      score: s.score, goodput, stars, arrived: s.arrived, onTime: s.onTime, late: s.late, timeout: s.timeout, rejected: s.rejected,
      shed: s.shed, shedVip: s.shedVip, oom: s.oom, faults: s.faults, wrong: s.wrong, unfinished: s.unfinished,
      avgBatch: s.launches ? s.batched / s.launches : 0, fullBatches: s.full,
      hitRate: s.hits + s.misses ? s.hits / (s.hits + s.misses) : 0,
      utilization: s.busy || 0, p50: p(0.5), p95: p(0.95),
      longServed: s.longServed, vipServed: s.vipServed, vipLost: s.vipLost, hardServed: s.hardServed, easyOnSmall: s.easyOnSmall,
      bestStreak: s.bestStreak, survived: s.survived, continuous: g.gpus.some((x) => x.continuous), small: g.gpus.some((x) => !x.spec.smart),
    };
  }

  window.PL_SIM = { create, step, results, layout, prefixOf, memOf, trayMem, trayCount, promptFor, launch, crash, KINDS, RULES, SCORE, STREAK_STEP };
})();
