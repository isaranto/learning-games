// Gradient Travel core: loss landscapes and the optimizers that travel them. No DOM, so the tools
// can solve every level headlessly. engine.js draws it.
//
// A level's landscape is a sum of terms over the map (x in -1.6..1.6, y in -1..1). Terms marked
// only: "train" exist only in the training loss (they model fitting noise in the training set);
// only: "val" only in the validation loss. A run reaches the goal when the validation loss of the final
// model (or of the best checkpoint, with early stopping) is at most level.goal.
//
// A level may also have spikes: { size, at: [fractions of the run], dir: [radians] }. At those steps
// a bad batch adds a gradient of that size in that direction (the loss spikes of real training runs).
//
// GT_CORE.prepare(level) adds the loss functions .train(x, y) and .val(x, y) to a level.
// GT_CORE.run(level, settings) trains: it returns the path, the result and a diagnosis.
// GT_CORE.curvature(level, x, y) gives the loss's steepest and gentlest curvature at a point: plain
// gradient descent is stable there only while the learning rate is below 2 / the steepest one.
(function () {
  "use strict";

  const BOUNDS = { x0: -1.6, x1: 1.6, y0: -1, y1: 1 };
  const LOST = 0.7; // how far past the map edge the traveller may wander before the run counts as lost

  // The knobs, with the values a slider can take.
  const KNOBS = {
    lr: { label: "Learning rate", values: [0.001, 0.002, 0.005, 0.01, 0.02, 0.03, 0.05, 0.07, 0.1, 0.15, 0.2, 0.3, 0.5, 0.7, 1, 1.5, 2, 3] },
    momentum: { label: "Momentum", values: [0, 0.5, 0.8, 0.9, 0.95, 0.99] },
    batch: { label: "Batch size", values: [8, 32, 128, 512] },
    schedule: { label: "Schedule", values: ["constant", "step", "cosine"] },
    warmup: { label: "Warmup", values: [0, 0.05, 0.1, 0.2, 0.4] },
    clip: { label: "Gradient clipping", values: [0, 5, 2, 1, 0.5] },
    decay: { label: "Weight decay", values: [0, 0.01, 0.03, 0.1, 0.3, 1] },
    optimizer: { label: "Optimizer", values: ["sgd", "adam"] },
    early: { label: "Early stopping", values: [false, true] },
  };
  const DEFAULTS = { lr: 0.01, momentum: 0, batch: 128, schedule: "constant", warmup: 0, clip: 0, decay: 0, optimizer: "sgd", early: false };

  // ------------------------------------------------------------ landscape terms
  function term(t) {
    const cx = t.x || 0;
    const cy = t.y || 0;
    switch (t.t) {
      case "bowl": {
        // a·u² + b·v², rotated by `rot` radians.
        const c = Math.cos(t.rot || 0);
        const s = Math.sin(t.rot || 0);
        return (x, y) => {
          const dx = x - cx;
          const dy = y - cy;
          const u = c * dx + s * dy;
          const v = -s * dx + c * dy;
          return t.a * u * u + (t.b == null ? t.a : t.b) * v * v;
        };
      }
      case "well":
        // A dip of depth d and width w: a local (or global) minimum.
        return (x, y) => -t.d * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * t.w * t.w));
      case "mesa":
        // Quadratic near the centre, flat far away: a plateau with vanishing gradients.
        return (x, y) => t.h * Math.tanh(((x - cx) ** 2 + (y - cy) ** 2) / (t.s * t.s));
      case "cliff": {
        // A step of height h across the line n·p = at, w wide: crossing it means a huge gradient.
        const nx = Math.cos(t.dir || 0);
        const ny = Math.sin(t.dir || 0);
        return (x, y) => (t.h * (1 + Math.tanh((nx * x + ny * y - t.at) / t.w))) / 2;
      }
      case "slope": {
        // A plane tilted downhill towards dir, with gradient g.
        const nx = Math.cos(t.dir || 0);
        const ny = Math.sin(t.dir || 0);
        return (x, y) => -t.g * (nx * x + ny * y);
      }
      case "ripple":
        // Small bumps everywhere: many shallow local minima.
        return (x, y) => t.a * (Math.sin(t.k * x + (t.px || 0)) * Math.sin(t.k * y + (t.py || 0)) + 1);
      default:
        throw new Error(`unknown terrain term ${t.t}`);
    }
  }

  function prepare(level) {
    if (level.train) return level;
    const shared = [];
    const trainOnly = [];
    const valOnly = [];
    level.terrain.forEach((t) => (t.only === "train" ? trainOnly : t.only === "val" ? valOnly : shared).push(term(t)));
    const sum = (fs) => (x, y) => fs.reduce((s, f) => s + f(x, y), 0);
    const base = sum(shared);
    const tr = sum(trainOnly);
    const va = sum(valOnly);
    // Shift each loss so that its lowest point on the map is about 0.02. (Training loss is usually
    // lower than validation loss; shifting both to the same floor keeps the goal readable.)
    let minT = Infinity;
    let minV = Infinity;
    for (let i = 0; i <= 160; i++) {
      for (let j = 0; j <= 100; j++) {
        const x = BOUNDS.x0 + ((BOUNDS.x1 - BOUNDS.x0) * i) / 160;
        const y = BOUNDS.y0 + ((BOUNDS.y1 - BOUNDS.y0) * j) / 100;
        const b = base(x, y);
        minT = Math.min(minT, b + tr(x, y));
        minV = Math.min(minV, b + va(x, y));
      }
    }
    const offT = 0.02 - minT;
    const offV = 0.02 - minV;
    level.train = (x, y) => base(x, y) + tr(x, y) + offT;
    level.val = (x, y) => base(x, y) + va(x, y) + offV;
    return level;
  }

  function grad(f, x, y) {
    const h = 1e-5;
    return [(f(x + h, y) - f(x - h, y)) / (2 * h), (f(x, y + h) - f(x, y - h)) / (2 * h)];
  }

  // Seeded Gaussian noise: the same level gives the same noise to every attempt, so a run is a
  // pure function of the settings and players can compare attempts fairly.
  function gauss(seed) {
    let a = seed >>> 0;
    const rand = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  }

  // The settings a run uses: the defaults, overridden by the given knob values.
  function settingsFor(level, chosen) {
    const s = Object.assign({}, DEFAULTS);
    Object.keys(KNOBS).forEach((k) => {
      if (chosen && chosen[k] !== undefined) s[k] = chosen[k];
    });
    return s;
  }
  const stepsFor = (level, s) => Math.max(1, Math.floor(level.budget / s.batch));

  function lrAt(s, t, steps) {
    const warm = Math.round(s.warmup * steps);
    if (t < warm) return (s.lr * (t + 1)) / warm;
    const p = steps - warm > 1 ? (t - warm) / (steps - warm - 1) : 1;
    if (s.schedule === "step") return s.lr * (p < 0.5 ? 1 : p < 0.75 ? 0.1 : 0.01);
    if (s.schedule === "cosine") return s.lr * (0.02 + 0.98 * 0.5 * (1 + Math.cos(Math.PI * Math.min(1, p))));
    return s.lr;
  }

  // ------------------------------------------------------------ training
  function run(level, chosen) {
    prepare(level);
    const s = settingsFor(level, chosen);
    const steps = stepsFor(level, s);
    const noise = gauss(level.seed || 1);
    const sigma = (level.noise || 0) * Math.sqrt(32 / s.batch);
    let x = level.start[0];
    let y = level.start[1];
    let vx = 0;
    let vy = 0;
    let m2x = 0;
    let m2y = 0;
    const path = [{ x, y, train: level.train(x, y), val: level.val(x, y), lr: 0, clipped: false }];
    let best = { i: 0, val: path[0].val };
    let diverged = -1;
    let clips = 0;
    const spikes = new Map();
    if (level.spikes) level.spikes.at.forEach((f, i) => spikes.set(Math.min(steps - 1, Math.round(f * steps)), level.spikes.dir[i]));
    for (let t = 0; t < steps; t++) {
      let [gx, gy] = grad(level.train, x, y);
      gx += sigma * noise();
      gy += sigma * noise();
      const spike = spikes.has(t);
      if (spike) {
        gx += level.spikes.size * Math.cos(spikes.get(t));
        gy += level.spikes.size * Math.sin(spikes.get(t));
      }
      let clipped = false;
      const norm = Math.hypot(gx, gy);
      if (s.clip && norm > s.clip) {
        gx *= s.clip / norm;
        gy *= s.clip / norm;
        clipped = true;
        clips++;
      }
      const lr = lrAt(s, t, steps);
      if (s.optimizer === "adam") {
        const b1 = s.momentum || 0.9;
        const b2 = 0.999;
        vx = b1 * vx + (1 - b1) * gx;
        vy = b1 * vy + (1 - b1) * gy;
        m2x = b2 * m2x + (1 - b2) * gx * gx;
        m2y = b2 * m2y + (1 - b2) * gy * gy;
        const c1 = 1 - Math.pow(b1, t + 1);
        const c2 = 1 - Math.pow(b2, t + 1);
        // AdamW: weight decay is applied to the weights directly, not through the gradient.
        x -= lr * ((vx / c1) / (Math.sqrt(m2x / c2) + 1e-8) + s.decay * x);
        y -= lr * ((vy / c1) / (Math.sqrt(m2y / c2) + 1e-8) + s.decay * y);
      } else {
        gx += s.decay * x;
        gy += s.decay * y;
        vx = s.momentum * vx + gx;
        vy = s.momentum * vy + gy;
        x -= lr * vx;
        y -= lr * vy;
      }
      const train = level.train(x, y);
      const val = level.val(x, y);
      const lost = x < BOUNDS.x0 - LOST || x > BOUNDS.x1 + LOST || y < BOUNDS.y0 - LOST || y > BOUNDS.y1 + LOST;
      if (!Number.isFinite(train) || !Number.isFinite(x) || !Number.isFinite(y) || lost || train > 1e4) {
        diverged = t + 1;
        path.push({ x: Number.isFinite(x) ? x : path[path.length - 1].x, y: Number.isFinite(y) ? y : path[path.length - 1].y, train: Infinity, val: Infinity, lr, clipped, spike });
        break;
      }
      path.push({ x, y, train, val, lr, clipped, spike });
      if (val < best.val) best = { i: path.length - 1, val };
    }
    const last = path[path.length - 1];
    const pick = diverged > 0 ? last : s.early ? path[best.i] : last;
    const result = { val: diverged > 0 ? Infinity : pick.val, train: diverged > 0 ? Infinity : pick.train, at: s.early && diverged < 0 ? best.i : path.length - 1 };
    const ok = result.val <= level.goal;
    const out = { settings: s, steps, path, result, ok, diverged, clips, best };
    out.diagnosis = diagnose(level, out);
    return out;
  }

  // ------------------------------------------------------------ what went wrong (or right)
  // One of: diverged, overfit, stuck, plateau, zigzag, bouncing, slow, ok.
  function diagnose(level, r) {
    if (r.diverged > 0) return "diverged";
    if (r.ok) return "ok";
    // Near the goal: losses below this count as "almost there" for the noisy and overfit checks.
    const goal = level.goal * 3;
    const p = r.path;
    const last = p[p.length - 1];
    // Overfitting: the training loss is low, but validation is not, or was better earlier.
    if (last.train <= level.goal * 2 && last.val > Math.max(r.result.val, r.best.val) * 1.3 && r.best.val < last.val) return "overfit";
    if (last.train < goal && last.val > goal) return "overfit";
    const n = p.length - 1;
    const tail = p.slice(Math.floor(n * 0.75));
    const stepLen = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
    const tailMove = tail.length > 1 ? stepLen(tail[0], tail[tail.length - 1]) : 0;
    const tailPath = tail.slice(1).reduce((sum, q, i) => sum + stepLen(tail[i], q), 0);
    // Zig-zag: successive steps point in opposite directions most of the time.
    let flips = 0;
    let pairs = 0;
    for (let i = 2; i < p.length; i++) {
      const ax = p[i - 1].x - p[i - 2].x;
      const ay = p[i - 1].y - p[i - 2].y;
      const bx = p[i].x - p[i - 1].x;
      const by = p[i].y - p[i - 1].y;
      const la = Math.hypot(ax, ay);
      const lb = Math.hypot(bx, by);
      if (la < 1e-4 || lb < 1e-4) continue;
      pairs++;
      if ((ax * bx + ay * by) / (la * lb) < -0.5) flips++;
    }
    const [gx, gy] = grad(level.train, last.x, last.y);
    const flat = Math.hypot(gx, gy) < 0.08;
    if (tailPath > 0.15 && tailMove < tailPath * 0.35 && last.val < goal * 3 && (level.noise || 0) > 0) return "bouncing";
    if (pairs > 6 && flips / pairs > 0.4) return "zigzag";
    if (flat && tailPath < 0.02) {
      // A real dip (higher all around) is a local minimum; otherwise the traveller is on a plateau.
      const f = level.train;
      const d = 0.08;
      const around = [[d, 0], [-d, 0], [0, d], [0, -d]].every(([ox, oy]) => f(last.x + ox, last.y + oy) > f(last.x, last.y));
      return around ? "stuck" : "plateau";
    }
    if (tailMove > tailPath * 0.6) return "slow";
    if (last.val < goal * 3) return "bouncing";
    return "slow";
  }

  // The eigenvalues of the training loss's Hessian at (x, y): [steepest, gentlest] curvature.
  function curvature(level, x, y) {
    prepare(level);
    const f = level.train;
    const h = 1e-3;
    const fxx = (f(x + h, y) - 2 * f(x, y) + f(x - h, y)) / (h * h);
    const fyy = (f(x, y + h) - 2 * f(x, y) + f(x, y - h)) / (h * h);
    const fxy = (f(x + h, y + h) - f(x + h, y - h) - f(x - h, y + h) + f(x - h, y - h)) / (4 * h * h);
    const m = (fxx + fyy) / 2;
    const d = Math.sqrt(((fxx - fyy) / 2) ** 2 + fxy * fxy);
    return [m + d, m - d];
  }

  window.GT_CORE = { BOUNDS, KNOBS, DEFAULTS, prepare, run, grad, curvature, settingsFor, stepsFor, lrAt };
})();
