// Peak Load simulation: the serving floor, requests, GPUs and operators. No DOM and no drawing,
// so tools/smoke-test.js can play a whole shift headlessly. engine.js draws it and reads input.
// window.PL_SIM.create(shift, { players, seed }) returns a game; PL_SIM.step(game, dt, controls)
// advances it. controls[i] = { x, y, grab, use, useHeld } for operator i (x and y in -1..1;
// grab and use are true on the frame the button is pressed, useHeld while it is held).
(function () {
  "use strict";

  const PREFIXES = window.PL_PREFIXES || [];

  // ------------------------------------------------------------ tuning
  const W = 960;
  const H = 544;
  const TOP = 52; // the HUD bar is above this line
  const RULES = {
    queueSlots: 8,
    traySlots: 4,
    carry: 3,
    gpuMemory: 10, // GB of KV-cache memory per GPU
    memShort: 2,
    memLong: 5,
    cacheSlots: 2, // prefixes each GPU remembers
    decode: 3.0, // seconds to generate the answers of a batch, almost independent of its size
    perRequest: 0.15, // a little extra decode time per request in the batch
    prefillShort: 0.8,
    prefillLong: 2.4,
    hitFactor: 0.25, // prefill time left on a prefix-cache hit
    oomAfter: 1.1, // seconds before an over-full batch crashes
    restart: 2.6, // seconds of holding "use" to restart a crashed GPU (two operators: half)
    patienceShort: 30,
    patienceLong: 44,
    speed: 255,
    radius: 14,
    reach: 62,
  };
  const SCORE = { served: 20, servedLong: 40, late: 5, timeout: -10, reject: -5, shed: -2, oom: -20, unfinished: -5 };

  // ------------------------------------------------------------ the floor
  // Solid blocks (operators cannot walk through them) and interaction points.
  function layout(gpuCount) {
    const solids = [];
    const ingress = { x: 14, y: 64, w: 96, h: 468 };
    solids.push(ingress);
    const queueSlots = [];
    for (let i = 0; i < RULES.queueSlots; i++) queueSlots.push({ x: ingress.x + ingress.w / 2, y: ingress.y + 30 + i * 58 });
    const bin = { x: 168, y: 470, w: 64, h: 60 };
    solids.push(bin);
    const rack = { x: 286, y: 236, w: 44, h: 96 };
    solids.push(rack);
    const gpus = [];
    const gpuH = 168;
    const ys = gpuCount === 1 ? [H / 2 + TOP / 2 - gpuH / 2] : [74, 344];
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
    const map = layout(shift.gpus);
    const g = {
      shift,
      map,
      rules: RULES,
      rand: rng(opts.seed == null ? Date.now() : opts.seed),
      t: 0,
      over: false,
      players: [],
      queue: new Array(RULES.queueSlots).fill(null),
      gpus: map.gpus.map((m, i) => ({ index: i, state: "idle", tray: new Array(RULES.traySlots).fill(null), batch: [], cache: [], elapsed: 0, dur: 0, mem: 0, oom: false, restart: 0, busy: 0 })),
      phase: -1,
      nextArrival: 1.2,
      nextId: 1,
      events: [], // { type, ... } for the engine: sounds, banners, floating text. The engine empties it.
      effects: [], // { kind, x, y, text, color, t } short-lived visuals
      flying: [], // finished answers streaming to the users
      stats: { arrived: 0, served: 0, onTime: 0, late: 0, timeout: 0, rejected: 0, shed: 0, oom: 0, launches: 0, batched: 0, hits: 0, misses: 0, retried: 0, lost: 0, unfinished: 0, latency: [], busy: 0, score: 0, longServed: 0, phaseLate: {} },
      rate: players === 1 ? shift.soloRate : 1,
    };
    const starts = [{ x: 220, y: 150 }, { x: 220, y: 400 }];
    for (let i = 0; i < players; i++) g.players.push({ index: i, x: starts[i].x, y: starts[i].y, fx: 1, fy: 0, carry: [], focus: null, walk: 0, flash: 0, say: "", sayT: 0 });
    return g;
  }

  // ------------------------------------------------------------ helpers
  const memOf = (r) => (r.long ? RULES.memLong : RULES.memShort);
  const prefixOf = (id) => PREFIXES.find((p) => p.id === id) || { id, letter: "?", name: id, color: "#ccc" };
  const currentPhase = (g) => g.shift.phases[Math.max(0, g.phase)];
  const left = (g, r) => r.deadline - g.t;

  function addScore(g, n, x, y) {
    g.stats.score += n;
    if (x != null) g.effects.push({ kind: "text", x, y, text: (n > 0 ? "+" : "") + n, color: n > 0 ? "#9dff8a" : "#ff6b6b", t: 0 });
  }
  function emit(g, type, data) {
    g.events.push(Object.assign({ type }, data || {}));
  }
  function say(p, text) {
    p.say = text;
    p.sayT = 1.6;
  }

  function makeRequest(g) {
    const phase = currentPhase(g);
    const pick = phase.prefixes[Math.floor(g.rand() * phase.prefixes.length)];
    const long = g.rand() < (phase.long || 0);
    const patience = long ? RULES.patienceLong : RULES.patienceShort;
    return { id: g.nextId++, prefix: pick, long, born: g.t, deadline: g.t + patience, patience, retry: false };
  }

  function arrive(g) {
    const r = makeRequest(g);
    g.stats.arrived++;
    const slot = g.queue.indexOf(null);
    if (slot < 0) {
      g.stats.rejected++;
      addScore(g, SCORE.reject, g.map.ingress.x + 60, g.map.ingress.y + 10);
      emit(g, "reject");
      return;
    }
    g.queue[slot] = r;
    emit(g, "arrive", { slot });
  }

  // ------------------------------------------------------------ GPUs
  function launch(g, gpu, who) {
    const batch = gpu.tray.filter(Boolean);
    if (!batch.length || gpu.state !== "idle") return false;
    gpu.tray = new Array(RULES.traySlots).fill(null);
    gpu.batch = batch;
    gpu.mem = batch.reduce((s, r) => s + memOf(r), 0);
    gpu.oom = gpu.mem > RULES.gpuMemory;
    // Prefill: a prefix already in this GPU's cache, or earlier in the same batch, is mostly skipped.
    const seen = new Set(gpu.cache);
    let prefill = 0;
    batch.forEach((r) => {
      r.hit = seen.has(r.prefix);
      seen.add(r.prefix);
      const full = r.long ? RULES.prefillLong : RULES.prefillShort;
      prefill += r.hit ? full * RULES.hitFactor : full;
    });
    gpu.prefill = prefill;
    gpu.dur = prefill + RULES.decode + RULES.perRequest * batch.length;
    gpu.elapsed = 0;
    gpu.state = "running";
    g.stats.launches++;
    g.stats.batched += batch.length;
    if (!gpu.oom) {
      batch.forEach((r) => (r.hit ? g.stats.hits++ : g.stats.misses++));
      // The batch's prefixes become the most recent entries of the cache (least recently used ones are evicted).
      batch.forEach((r) => {
        gpu.cache = [r.prefix, ...gpu.cache.filter((p) => p !== r.prefix)];
      });
      gpu.cache = gpu.cache.slice(0, RULES.cacheSlots);
    }
    emit(g, "launch", { gpu: gpu.index, size: batch.length, oom: gpu.oom, who });
    return true;
  }

  function crash(g, gpu) {
    gpu.state = "crashed";
    gpu.restart = 0;
    gpu.cache = [];
    g.stats.oom++;
    const m = g.map.gpus[gpu.index].body;
    addScore(g, SCORE.oom, m.x + m.w / 2, m.y + 20);
    // The batch is lost. Clients retry: each request goes back into the queue if there is room.
    gpu.batch.forEach((r) => {
      const slot = g.queue.indexOf(null);
      if (slot >= 0) {
        r.retry = true;
        g.queue[slot] = r;
        g.stats.retried++;
      } else {
        g.stats.lost++;
        g.stats.timeout++;
      }
    });
    emit(g, "oom", { gpu: gpu.index, mem: gpu.mem });
    gpu.batch = [];
  }

  function finish(g, gpu) {
    const m = g.map.gpus[gpu.index].body;
    gpu.batch.forEach((r, i) => {
      const latency = g.t - r.born;
      g.stats.served++;
      g.stats.latency.push(latency);
      if (g.t <= r.deadline) {
        g.stats.onTime++;
        if (r.long) g.stats.longServed++;
        addScore(g, r.long ? SCORE.servedLong : SCORE.served);
      } else {
        g.stats.late++;
        addScore(g, SCORE.late);
      }
      g.flying.push({ x: m.x + m.w, y: m.y + 30 + i * 30, tx: g.map.egress.x + 40 + (i % 2) * 50, ty: g.map.egress.y + 40 + g.rand() * (g.map.egress.h - 80), t: 0, color: prefixOf(r.prefix).color, late: g.t > r.deadline });
    });
    emit(g, "done", { gpu: gpu.index, size: gpu.batch.length });
    gpu.batch = [];
    gpu.state = "idle";
  }

  function stepGpus(g, dt) {
    g.gpus.forEach((gpu) => {
      if (gpu.state !== "running") return;
      gpu.elapsed += dt;
      gpu.busy += dt;
      if (gpu.oom && gpu.elapsed >= RULES.oomAfter) crash(g, gpu);
      else if (gpu.elapsed >= gpu.dur) finish(g, gpu);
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
        // The centre is inside the block: push out on the shortest side.
        const outs = [[s.x - r - p.x, 0], [s.x + s.w + r - p.x, 0], [0, s.y - r - p.y], [0, s.y + s.h + r - p.y]];
        outs.sort((a, c) => Math.abs(a[0] + a[1]) - Math.abs(c[0] + c[1]));
        p.x += outs[0][0];
        p.y += outs[0][1];
      }
    });
  }

  // What an operator would act on: the nearest station within reach.
  function targets(g) {
    const list = [];
    g.map.queueSlots.forEach((s, i) => list.push({ kind: "queue", index: i, x: s.x + 58, y: s.y }));
    g.map.gpus.forEach((m, i) => list.push({ kind: "gpu", index: i, x: m.spot.x, y: m.spot.y, h: m.tray.h }));
    list.push({ kind: "bin", x: g.map.bin.x + g.map.bin.w / 2, y: g.map.bin.y - 10 });
    return list;
  }
  function focusOf(g, p) {
    let best = null;
    let bestD = Infinity;
    targets(g).forEach((t) => {
      // A GPU tray is tall, so measure to the nearest point of its front edge.
      const ty = t.kind === "gpu" ? Math.max(t.y - t.h / 2, Math.min(t.y + t.h / 2, p.y)) : t.y;
      // An empty queue slot is not a target, so a grab always reaches the nearest waiting request.
      if (t.kind === "queue" && !g.queue[t.index]) return;
      const d = Math.hypot(p.x - t.x, p.y - ty);
      if (d < RULES.reach && d < bestD) {
        best = t;
        bestD = d;
      }
    });
    return best;
  }

  function grab(g, p) {
    const f = p.focus;
    if (!f) return;
    if (f.kind === "queue") {
      const r = g.queue[f.index];
      if (!r) return;
      if (p.carry.length >= RULES.carry) return say(p, `Hands full (${RULES.carry})`);
      g.queue[f.index] = null;
      p.carry.push(r);
      emit(g, "pick", { who: p.index });
    } else if (f.kind === "gpu") {
      const gpu = g.gpus[f.index];
      if (p.carry.length) {
        const slot = gpu.tray.indexOf(null);
        if (slot < 0) return say(p, "Tray full: launch it");
        gpu.tray[slot] = p.carry.pop();
        emit(g, "drop", { who: p.index, gpu: gpu.index });
      } else {
        // Take the last request back off the tray.
        for (let s = RULES.traySlots - 1; s >= 0; s--) {
          if (gpu.tray[s]) {
            p.carry.push(gpu.tray[s]);
            gpu.tray[s] = null;
            emit(g, "pick", { who: p.index });
            return;
          }
        }
      }
    } else if (f.kind === "bin") {
      if (!p.carry.length) return say(p, "Bring a request to shed it");
      const r = p.carry.pop();
      g.stats.shed++;
      addScore(g, SCORE.shed, f.x, f.y - 20);
      emit(g, "shed", { who: p.index, prefix: r.prefix });
    }
  }

  function use(g, p, pressed, held, dt) {
    const f = p.focus;
    if (!f || f.kind !== "gpu") {
      if (pressed && f && f.kind === "queue") say(p, "Grab requests here");
      return;
    }
    const gpu = g.gpus[f.index];
    if (gpu.state === "crashed") {
      if (held) {
        gpu.restart += dt / RULES.restart;
        gpu.restarting = 0.15;
        if (gpu.restart >= 1) {
          gpu.state = "idle";
          gpu.restart = 0;
          emit(g, "restart", { gpu: gpu.index });
        }
      }
      return;
    }
    if (!pressed) return;
    if (gpu.state === "running") return say(p, "Busy: stage the next batch");
    if (!gpu.tray.some(Boolean)) return say(p, "Tray is empty");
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
      // Carrying a full stack slows you a little.
      const speed = RULES.speed * (1 - 0.05 * p.carry.length);
      p.x += x * speed * dt;
      p.y += y * speed * dt;
      if (len > 0.1) {
        p.fx = x;
        p.fy = y;
        p.walk += dt * 10;
      }
      collide(g, p);
      p.focus = focusOf(g, p);
      if (c.grab) grab(g, p);
      use(g, p, !!c.use, !!c.useHeld, dt);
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
      addScore(g, SCORE.timeout, x, y);
      emit(g, "timeout", { prefix: r.prefix });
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

  // ------------------------------------------------------------ step
  function step(g, dt, controls) {
    if (g.over) return;
    g.t += dt;
    const shift = g.shift;
    // Phases.
    let ph = g.phase;
    while (ph + 1 < shift.phases.length && g.t >= shift.phases[ph + 1].at) ph++;
    if (ph !== g.phase) {
      g.phase = ph;
      emit(g, "phase", { phase: ph });
    }
    // Arrivals: a Poisson process at the phase's rate, until the quiet end of the shift.
    if (g.t < shift.duration - shift.quiet) {
      g.nextArrival -= dt;
      while (g.nextArrival <= 0) {
        arrive(g);
        const rate = currentPhase(g).rate * g.rate;
        g.nextArrival += -Math.log(1 - g.rand()) / rate;
      }
    }
    stepPlayers(g, dt, controls || []);
    stepGpus(g, dt);
    expire(g);
    g.flying = g.flying.filter((f) => (f.t += dt * 1.6) < 1);
    g.effects = g.effects.filter((e) => (e.t += dt) < 1.2);
    if (g.t >= shift.duration) end(g);
  }

  function end(g) {
    g.over = true;
    // Requests still waiting, on a tray, in someone's hands or in a running batch did not get an answer.
    const pending = g.queue.filter(Boolean).length + g.gpus.reduce((s, gpu) => s + gpu.tray.filter(Boolean).length + gpu.batch.length, 0) + g.players.reduce((s, p) => s + p.carry.length, 0);
    g.stats.unfinished = pending;
    g.stats.score += pending * SCORE.unfinished;
    g.stats.busy = g.gpus.reduce((s, gpu) => s + gpu.busy, 0) / (g.gpus.length * g.t);
    emit(g, "end");
  }

  // ------------------------------------------------------------ results
  function results(g) {
    const s = g.stats;
    const total = Math.max(1, s.arrived);
    const goodput = s.onTime / total;
    const stars = g.shift.stars.filter((x) => goodput >= x).length;
    const lat = s.latency.slice().sort((a, b) => a - b);
    const p = (q) => (lat.length ? lat[Math.min(lat.length - 1, Math.floor(q * lat.length))] : 0);
    return {
      score: s.score,
      goodput,
      stars,
      arrived: s.arrived,
      onTime: s.onTime,
      late: s.late,
      timeout: s.timeout,
      rejected: s.rejected,
      shed: s.shed,
      oom: s.oom,
      unfinished: s.unfinished,
      avgBatch: s.launches ? s.batched / s.launches : 0,
      hitRate: s.hits + s.misses ? s.hits / (s.hits + s.misses) : 0,
      utilization: s.busy || 0,
      p50: p(0.5),
      p95: p(0.95),
      longServed: s.longServed,
    };
  }

  window.PL_SIM = { create, step, results, layout, prefixOf, memOf, left, RULES, SCORE, launch };
})();
