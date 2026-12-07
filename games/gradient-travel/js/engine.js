// Gradient Travel engine: draws the map and the loss chart, runs each case (watch the broken run,
// name the cause, pick a fix), the menus and the sound. The training itself lives in js/core.js (window.GT_CORE); content in js/content/*.js.
(function () {
  "use strict";

  const CORE = window.GT_CORE;
  const LEVELS = window.GT_LEVELS || [];
  const CAUSES = window.GT_CAUSES || {};
  const CHAPTERS = window.GT_CHAPTERS || [];
  const MANUAL = window.GT_MANUAL || [];
  const BRAND = window.LL_BRAND || { img: () => "" };
  const STORE = "gradienttravel.v1";
  const B = CORE.BOUNDS;
  const MW = 960; // map canvas size: the world is 3.2 × 2, so 300 px per unit
  const MH = 600;
  const CW = 960; // loss chart canvas size
  const CH = 210;
  const TW = MW; // terrain sample grid: one sample per map pixel, so contours stay crisp
  const TH = MH;

  // ------------------------------------------------------------ saved state
  function fresh() {
    return { version: 1, started: false, levels: {}, manual: {}, sound: true, fast: false, last: 0 };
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
  const saved = load();
  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(saved));
    } catch (e) {
      /* Storage is full or blocked: progress stays in memory. */
    }
  }
  const record = (id) => saved.levels[id] || { stars: 0, attempts: 0 };
  const starsOf = (id) => record(id).stars || 0;
  const unlocked = (i) => i === 0 || starsOf(LEVELS[i - 1].id) >= 1 || starsOf(LEVELS[i].id) > 0;
  const totalStars = () => LEVELS.reduce((s, l) => s + starsOf(l.id), 0);

  // ------------------------------------------------------------ DOM
  const $ = (id) => document.getElementById(id);
  const mapCanvas = $("map");
  const chartCanvas = $("chart");
  const panel = $("panel");
  const card = $("card");
  const screen = $("screen");
  const toast = $("toast");
  const mctx = mapCanvas.getContext("2d");
  const cctx = chartCanvas.getContext("2d");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  function wire(root, handlers) {
    root.querySelectorAll("[data-go]").forEach((el) => {
      const fn = handlers[el.dataset.go];
      if (fn) el.onclick = () => fn(el);
    });
  }

  // ------------------------------------------------------------ sound (tiny WebAudio synth)
  let audio = null;
  function tone(freq, dur, type, vol, delay, slide) {
    if (!saved.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = audio.currentTime + (delay || 0);
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = type || "sine";
      o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.12, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(audio.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
    } catch (e) {
      /* No audio. */
    }
  }
  const sfx = {
    go: () => tone(330, 0.12, "triangle", 0.1, 0, 520),
    star: (i) => tone([660, 880, 1175][i] || 1175, 0.25, "triangle", 0.13, i * 0.18),
    fail: () => tone(220, 0.35, "sawtooth", 0.06, 0, 110),
    boom: () => {
      tone(120, 0.5, "sawtooth", 0.12, 0, 40);
      tone(80, 0.6, "square", 0.06, 0.05, 30);
    },
    zap: () => tone(1800, 0.18, "sawtooth", 0.07, 0, 200),
    click: () => tone(900, 0.04, "square", 0.03),
  };

  // ------------------------------------------------------------ geometry
  const sx = (x) => ((x - B.x0) / (B.x1 - B.x0)) * MW;
  const sy = (y) => ((B.y1 - y) / (B.y1 - B.y0)) * MH;

  // ------------------------------------------------------------ terrain
  // Hypsometric colours, low to high: deep valley, meadow, dry grass, sand, rock, high ground, snow.
  const RAMP = [
    [0, [18, 84, 92]],
    [0.12, [34, 122, 104]],
    [0.28, [92, 156, 88]],
    [0.45, [176, 180, 98]],
    [0.6, [214, 186, 120]],
    [0.75, [176, 118, 80]],
    [0.88, [128, 98, 112]],
    [1, [236, 232, 242]],
  ];
  function ramp(t) {
    t = Math.max(0, Math.min(1, t));
    for (let i = 1; i < RAMP.length; i++) {
      if (t <= RAMP[i][0]) {
        const [t0, c0] = RAMP[i - 1];
        const [t1, c1] = RAMP[i];
        const f = (t - t0) / (t1 - t0);
        return [c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f, c0[2] + (c1[2] - c0[2]) * f];
      }
    }
    return RAMP[RAMP.length - 1][1];
  }
  function makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  // Paint a level's landscape (training loss) with hill shading, contours and the goal rings.
  function paintTerrain(level) {
    CORE.prepare(level);
    const vals = new Float64Array(TW * TH);
    const vv = new Float64Array(TW * TH);
    const all = [];
    for (let j = 0; j < TH; j++) {
      for (let i = 0; i < TW; i++) {
        const x = B.x0 + ((i + 0.5) / TW) * (B.x1 - B.x0);
        const y = B.y1 - ((j + 0.5) / TH) * (B.y1 - B.y0);
        const v = level.train(x, y);
        vals[j * TW + i] = v;
        vv[j * TW + i] = level.val(x, y);
        if (i % 4 === 0 && j % 4 === 0) all.push(v);
      }
    }
    all.sort((a, b) => a - b);
    const lo = Math.log(0.02);
    const hi = Math.log(Math.max(all[Math.floor(all.length * 0.985)] || 1, 0.3));
    const height = (v) => (Math.log(Math.max(v, 0.005)) - lo) / (hi - lo);
    const terrain = makeCanvas(TW, TH);
    const tctx = terrain.getContext("2d");
    const img = tctx.createImageData ? tctx.createImageData(TW, TH) : null;
    let homeI = 0;
    for (let k = 1; k < vv.length; k++) if (vv[k] < vv[homeI]) homeI = k;
    if (img) {
      const d = img.data;
      const band = (v) => Math.floor(height(v) * 14);
      for (let j = 0; j < TH; j++) {
        for (let i = 0; i < TW; i++) {
          const k = j * TW + i;
          const h = height(vals[k]);
          const hl = height(vals[j * TW + Math.max(0, i - 1)]);
          const hr = height(vals[j * TW + Math.min(TW - 1, i + 1)]);
          const hu = height(vals[Math.max(0, j - 1) * TW + i]);
          const hd = height(vals[Math.min(TH - 1, j + 1) * TW + i]);
          // Light from the north-west.
          const nx = (hr - hl) * 44;
          const ny = (hd - hu) * 44;
          const shade = Math.max(0.55, Math.min(1.3, 1 - (nx * 0.7 + ny * 0.7) * 0.9 / Math.sqrt(1 + nx * nx + ny * ny)));
          let [r, g, b] = ramp(h);
          r *= shade;
          g *= shade;
          b *= shade;
          // Contour lines between height bands.
          const bnd = band(vals[k]);
          if (i < TW - 1 && j < TH - 1 && (band(vals[k + 1]) !== bnd || band(vals[k + TW]) !== bnd)) {
            const major = bnd % 3 === 0;
            const f = major ? 0.62 : 0.8;
            r *= f;
            g *= f;
            b *= f;
          }
          // The goal: a ring where the validation loss crosses it.
          const inside = vv[k] <= level.goal;
          if ((i < TW - 1 && inside !== (vv[k + 1] <= level.goal)) || (j < TH - 1 && inside !== (vv[k + TW] <= level.goal))) {
            r = r * 0.15 + 255 * 0.85;
            g = g * 0.15 + 214 * 0.85;
            b = b * 0.15 + 90 * 0.85;
          }
          const p = k * 4;
          d[p] = r;
          d[p + 1] = g;
          d[p + 2] = b;
          d[p + 3] = 255;
        }
      }
      tctx.putImageData(img, 0, 0);
    }
    const base = makeCanvas(MW, MH);
    const bctx = base.getContext("2d");
    bctx.imageSmoothingEnabled = true;
    bctx.drawImage(terrain, 0, 0, MW, MH);
    // Soft vignette, like an old map.
    const vg = bctx.createRadialGradient(MW / 2, MH / 2, MH * 0.35, MW / 2, MH / 2, MW * 0.62);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(10,6,20,.42)");
    bctx.fillStyle = vg;
    bctx.fillRect(0, 0, MW, MH);
    const hx = B.x0 + (((homeI % TW) + 0.5) / TW) * (B.x1 - B.x0);
    const hy = B.y1 - ((Math.floor(homeI / TW) + 0.5) / TH) * (B.y1 - B.y0);
    return { base, home: [hx, hy], height };
  }

  // ------------------------------------------------------------ state
  // A level is a case in rounds. Each round goes: watch the broken run, name the cause, pick a fix
  // and watch it. phase: watch | watching | diagnose | fix | trying | result | done
  let screenName = "title";
  let levelIndex = 0;
  let level = null;
  let terrain = null;
  let roundIndex = 0;
  let phase = "watch";
  let base = {}; // the settings at the start of this round
  let current = {}; // the settings of the run on the map
  let broken = null; // this round's broken run
  let wrongCauses = []; // causes picked wrongly this round
  let tried = {}; // fix index → its run, this round
  let lastFix = -1; // the fix being shown
  let mistakes = 0; // wrong picks in this attempt at the level
  let runResult = null; // the current (or last) training run
  let ghost = null; // the path of the run before it
  let ghostRun = null; // and the run itself
  let anim = null; // { k, speed, done }
  let flash = 0;
  let shake = 0;
  let particles = [];
  let lastT = 0;
  let manualFrom = "title";

  const round = () => level.rounds[roundIndex];
  const starsFor = (m) => Math.max(1, 3 - m);

  function openLevel(i) {
    levelIndex = Math.max(0, Math.min(LEVELS.length - 1, i));
    level = LEVELS[levelIndex];
    terrain = paintTerrain(level);
    mistakes = 0;
    base = {};
    saved.last = levelIndex;
    saved.started = true;
    save();
    openRound(0);
  }

  function openRound(i) {
    roundIndex = i;
    base = Object.assign({}, base, round().config || {});
    current = Object.assign({}, base);
    phase = "watch";
    broken = null;
    wrongCauses = [];
    tried = {};
    lastFix = -1;
    runResult = null;
    ghost = null;
    ghostRun = null;
    anim = null;
    particles = [];
    hideCard();
    renderPanel();
    drawChart();
  }

  // ------------------------------------------------------------ the case file
  const fmtNum = (v) => (v >= 1 ? String(v) : String(+v.toPrecision(2)));
  const KNOB_TEXT = {
    optimizer: (v) => ({ sgd: "SGD", adam: "Adam" })[v],
    lr: fmtNum,
    momentum: (v) => (v ? String(v) : "off"),
    batch: (v) => String(v),
    schedule: (v) => ({ constant: "constant", step: "step decay", cosine: "cosine decay" })[v],
    warmup: (v) => (v ? `${Math.round(v * 100)}% of steps` : "off"),
    clip: (v) => (v ? `at ${v}` : "off"),
    decay: (v) => (v ? String(v) : "off"),
    early: (v) => (v ? "on" : "off"),
  };
  // Knobs the setup always lists; the rest only once they are on.
  const ALWAYS = ["optimizer", "lr", "momentum", "batch"];
  const knobLabel = (k) => CORE.KNOBS[k].label;

  function setupHtml(s, changed) {
    const full = CORE.settingsFor(level, s);
    const keys = Object.keys(CORE.KNOBS).filter((k) => ALWAYS.includes(k) || full[k] !== CORE.DEFAULTS[k]);
    const rows = keys.map((k) => `<li class="${changed && k in changed ? "changed" : ""}"><span>${esc(knobLabel(k))}</span><b>${esc(KNOB_TEXT[k](full[k]))}</b></li>`).join("");
    const steps = CORE.stepsFor(level, full);
    const noise = (level.noise || 0) * Math.sqrt(32 / full.batch);
    return `<ul class="setup">${rows}<li class="derived"><span>Steps</span><b>${steps}</b></li><li class="derived"><span>Gradient noise</span><b>${noise ? noise.toFixed(2) : "none"}</b></li></ul>`;
  }

  // Clues: facts about the landscape, measured on the map where the case says.
  function clueHtml(c) {
    if (c.text) return `<li>${esc(c.text)}</li>`;
    const s = CORE.settingsFor(level, current);
    if (c.curv) {
      const [hi, lo] = CORE.curvature(level, c.curv[0], c.curv[1]);
      const two = hi > lo * 1.5;
      const bend = two ? `curvature <b>${fmtC(hi)}</b> across, <b>${fmtC(lo)}</b> along` : `curvature <b>${fmtC(hi)}</b>`;
      let limit = `plain gradient descent is stable below 2 ÷ ${fmtC(hi)} = <b>${fmtC(2 / hi)}</b>`;
      if (s.optimizer === "sgd" && s.momentum) limit += `; with momentum ${s.momentum}, below <b>${fmtC((2 * (1 + s.momentum)) / hi)}</b>`;
      if (s.optimizer === "adam") limit = "Adam's steps are about the learning rate long, whatever the curvature";
      return `<li><span class="cl">${esc(c.label)}</span>: ${bend}. ${limit}.</li>`;
    }
    if (c.slope) {
      CORE.prepare(level);
      const [gx, gy] = CORE.grad(level.train, c.slope[0], c.slope[1]);
      const g = Math.hypot(gx, gy);
      return `<li><span class="cl">${esc(c.label)}</span>: slope <b>${g < 0.001 ? "almost 0" : fmtC(g)}</b>${g < 0.01 ? " (nearly flat)" : g > 5 ? " (very steep)" : ""}.</li>`;
    }
    return "";
  }
  const fmtC = (v) => (v >= 10 ? v.toFixed(0) : v >= 1 ? String(+v.toFixed(2)) : String(+v.toPrecision(2)));

  // What changes, in words: "Learning rate 0.005 → 0.5".
  function fixLabel(fix) {
    const s = CORE.settingsFor(level, base);
    return Object.entries(fix.set)
      .map(([k, v]) => `${knobLabel(k)} ${KNOB_TEXT[k](s[k])} → ${KNOB_TEXT[k](v)}`)
      .join(", ");
  }

  // What the run did, in numbers only: the player draws the conclusion.
  function readout(r) {
    if (r.diverged > 0) return `Lost at step ${r.diverged} of ${r.steps}: the loss went to NaN.`;
    const at = r.settings.early && r.result.at < r.path.length - 1 ? ` (checkpoint from step ${r.result.at})` : "";
    return `After ${r.steps} steps: validation loss <b>${fmtLoss(r.result.val)}</b>${at}, training ${fmtLoss(r.result.train)}. Goal: ${level.goal}.`;
  }

  function renderPanel() {
    if (!level) return;
    const rec = record(level.id);
    const R = round();
    const multi = level.rounds.length > 1;
    const stars = [0, 1, 2].map((i) => `<span class="${i < rec.stars ? "got" : ""}">★</span>`).join("");
    const running = anim && !anim.done;
    let step = "";
    if (phase === "watch" || phase === "watching") {
      step = `<div class="step"><p class="q">Watch the run.</p>
        <div class="actions"><button class="btn go" data-go="watch" ${running ? "disabled" : ""}>${running ? "Training…" : "Run it ▶"}</button>${running ? `<button class="btn ghost" data-go="skip">Skip ⏭</button>` : ""}</div></div>`;
    } else if (phase === "diagnose") {
      const opts = R.causes
        .map((c, i) => {
          const wrong = wrongCauses.includes(c);
          return `<button class="opt${wrong ? " wrong" : ""}" data-go="cause" data-i="${i}" ${wrong ? "disabled" : ""}><kbd>${i + 1}</kbd><span>${esc(CAUSES[c].label)}${wrong ? `<small>No: that would look different. ${esc(CAUSES[c].looks)}</small>` : ""}</span></button>`;
        })
        .join("");
      step = `<div class="step"><p class="evidence">${readout(broken)}</p><p class="q">What went wrong?</p><div class="opts">${opts}</div></div>`;
    } else if (phase === "fix" || phase === "trying") {
      const opts = R.fixes
        .map((f, i) => {
          const r = tried[i];
          const bad = r && !f.right;
          return `<button class="opt${bad ? " wrong" : ""}${phase === "trying" && i === lastFix ? " on" : ""}" data-go="fix" data-i="${i}" ${bad || phase === "trying" ? "disabled" : ""}><kbd>${i + 1}</kbd><span>${esc(fixLabel(f))}${bad ? `<small>Tried: ${r.diverged > 0 ? `lost at step ${r.diverged}` : `validation ${fmtLoss(r.result.val)}`}. ${esc(f.why)}</small>` : ""}</span></button>`;
        })
        .join("");
      step = `<div class="step"><p class="right">✓ ${esc(CAUSES[R.cause].label)}.</p><p class="explain">${esc(R.explain)}</p>
        <p class="q">What do you change?</p><div class="opts">${opts}</div>${running ? `<div class="actions"><button class="btn ghost" data-go="skip">Skip ⏭</button></div>` : ""}</div>`;
    } else {
      step = `<div class="step"><p class="right">✓ ${esc(CAUSES[R.cause].label)}.</p></div>`;
    }
    panel.innerHTML = `
      <div class="ph">
        <button class="link" data-go="levels" aria-label="Back to the map of levels">◂ ${esc((CHAPTERS[level.chapter] || {}).name || "Levels")}</button>
        <div class="pstars" aria-label="${rec.stars} of 3 stars">${stars}</div>
      </div>
      <h2><span class="num">${levelIndex + 1}</span>${esc(level.name)}</h2>
      ${multi ? `<p class="roundn">Problem ${roundIndex + 1} of ${level.rounds.length}${mistakes ? ` · ${mistakes} wrong pick${mistakes === 1 ? "" : "s"}` : ""}</p>` : mistakes ? `<p class="roundn">${mistakes} wrong pick${mistakes === 1 ? "" : "s"}</p>` : ""}
      ${R.story ? `<p class="story">${esc(R.story)}</p>` : ""}
      <h4>The setup</h4>
      ${setupHtml(current, phase === "trying" || phase === "result" ? R.fixes[lastFix].set : null)}
      <h4>Clues</h4>
      <ul class="clues">${(level.clues || []).map(clueHtml).join("")}</ul>
      ${step}
      <div class="tools">
        <button class="link" data-go="speed" aria-pressed="${saved.fast}">Speed ${saved.fast ? "3×" : "1×"}</button>
        <button class="link" data-go="manual-entry">Field manual</button>
        <button class="link" data-go="sound" aria-pressed="${saved.sound}">Sound ${saved.sound ? "on" : "off"}</button>
      </div>`;
    wire(panel, {
      levels: () => showLevels(),
      watch: () => watch(),
      skip: () => finishAnim(),
      cause: (el) => pickCause(+el.dataset.i),
      fix: (el) => pickFix(+el.dataset.i),
      speed: () => {
        saved.fast = !saved.fast;
        save();
        if (anim) anim.speed = saved.fast ? 3 : 1;
        renderPanel();
      },
      sound: () => {
        saved.sound = !saved.sound;
        save();
        renderPanel();
      },
      "manual-entry": () => showManual(level.manual, "play"),
    });
  }

  // ------------------------------------------------------------ the round: watch, diagnose, fix
  function startRun(settings, prev) {
    current = Object.assign({}, settings);
    ghost = prev ? prev.path : null;
    ghostRun = prev;
    runResult = CORE.run(level, current);
    anim = { k: 0, speed: saved.fast ? 3 : 1, done: false, zapped: {} };
    particles = [];
    hideCard();
    sfx.go();
  }

  function watch() {
    if (phase !== "watch" || (anim && !anim.done)) return;
    const rec = record(level.id);
    if (roundIndex === 0) rec.attempts = (rec.attempts || 0) + 1;
    saved.levels[level.id] = rec;
    save();
    startRun(base, null);
    broken = runResult;
    phase = "watching";
    renderPanel();
  }

  function pickCause(i) {
    if (phase !== "diagnose") return;
    const c = round().causes[i];
    if (!c || wrongCauses.includes(c)) return;
    if (c === round().cause) {
      sfx.star(0);
      phase = "fix";
    } else {
      sfx.fail();
      wrongCauses.push(c);
      mistakes++;
    }
    renderPanel();
    focusFirst();
  }

  function pickFix(i) {
    if (phase !== "fix") return;
    const fix = round().fixes[i];
    if (!fix || (tried[i] && !fix.right)) return;
    lastFix = i;
    startRun(Object.assign({}, base, fix.set), broken);
    tried[i] = runResult;
    phase = "trying";
    renderPanel();
  }

  // Animate a run in about 3 seconds (1 second at 3×), however many steps it has.
  function stepsPerSecond() {
    const n = runResult.path.length - 1;
    return Math.max(10, n / 3) * anim.speed;
  }

  function finishAnim() {
    if (!anim || anim.done) return;
    anim.k = runResult.path.length - 1;
    endRun();
  }

  function endRun() {
    anim.done = true;
    const r = runResult;
    const last = r.path[r.path.length - 1];
    if (r.diverged > 0) {
      sfx.boom();
      shake = 14;
      burst(sx(clampX(last.x)), sy(clampY(last.y)), 60, ["#ff6b6b", "#ffd166", "#fff"]);
    }
    if (phase === "watching") {
      if (r.diverged < 0) sfx.fail();
      phase = "diagnose";
      renderPanel();
      focusFirst();
      return;
    }
    // A fix's run.
    const fix = round().fixes[lastFix];
    if (fix.right) {
      base = Object.assign({}, base, fix.set);
      if (roundIndex === level.rounds.length - 1) return finishLevel();
      sfx.star(1);
      phase = "result";
      showFixCard(fix, r, true);
    } else {
      mistakes++;
      if (r.diverged < 0) sfx.fail();
      phase = "result";
      showFixCard(fix, r, false);
    }
    renderPanel();
  }
  const clampX = (x) => Math.max(B.x0, Math.min(B.x1, x));
  const clampY = (y) => Math.max(B.y0, Math.min(B.y1, y));

  function finishLevel() {
    const rec = record(level.id);
    const before = rec.stars || 0;
    const stars = starsFor(mistakes);
    if (stars > before) rec.stars = stars;
    saved.levels[level.id] = rec;
    save();
    phase = "done";
    const last = runResult.path[runResult.path.length - 1];
    for (let i = 0; i < stars; i++) sfx.star(i);
    if (stars === 3) burst(sx(last.x), sy(last.y), 90, ["#ffd166", "#9dff8a", "#4dd2ff", "#fff"]);
    showDoneCard(stars, before);
    renderPanel();
  }

  function burst(x, y, n, colors) {
    if (reduced) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 260;
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, life: 1 + Math.random() * 0.8, color: colors[i % colors.length], size: 2 + Math.random() * 3 });
    }
  }

  // ------------------------------------------------------------ the result cards
  const fmtLoss = (v) => (Number.isFinite(v) ? (v < 0.1 ? v.toFixed(3) : v.toFixed(2)) : "NaN");

  function showFixCard(fix, r, right) {
    const next = right ? level.rounds[roundIndex + 1] : null;
    card.innerHTML = `
      <div class="cbody">
        <h3 class="${right ? "good" : "bad"}">${right ? "That fixed it" : "Not fixed"}</h3>
        <p class="cm">${readout(r)}</p>
        <p>${esc(fix.why)}</p>
        ${next && !next.config && r.diagnosis !== "ok" ? `<p class="dim">But the run still fails, further on: a new problem.</p>` : ""}
      </div>
      <div class="cbtns">
        <button class="btn go" data-go="${right ? "next-round" : "again"}">${right ? "Next problem ▸" : "Try another fix"}</button>
      </div>`;
    card.hidden = false;
    card.className = `card ${right ? "win" : "lost"}`;
    wire(card, {
      "next-round": () => openRound(roundIndex + 1),
      again: () => {
        hideCard();
        phase = "fix";
        renderPanel();
        focusFirst();
      },
    });
    const focus = card.querySelector(".btn");
    if (focus && focus.focus) focus.focus();
  }

  function showDoneCard(stars, before) {
    const fix = round().fixes[lastFix];
    const r = runResult;
    const shown = [0, 1, 2].map((i) => `<span class="${i < stars ? "got" : ""}" style="animation-delay:${i * 0.18}s">★</span>`).join("");
    const next = levelIndex < LEVELS.length - 1;
    const unlockedNow = before === 0 && next;
    card.innerHTML = `
      <div class="cstars ${stars === 3 ? "full" : ""}">${shown}</div>
      <div class="cbody">
        <h3 class="good">Home!</h3>
        <p class="cm">${readout(r)}</p>
        <p>${esc(fix.why)}</p>
        <p class="dim">${mistakes ? `${mistakes} wrong pick${mistakes === 1 ? "" : "s"}: ${stars} star${stars === 1 ? "" : "s"}.` : "No wrong picks: three stars."}</p>
        <p class="lesson">${esc(level.lesson)}</p>
        ${unlockedNow ? `<p class="unlock">Unlocked: ${esc(LEVELS[levelIndex + 1].name)}</p>` : ""}
      </div>
      <div class="cbtns">
        ${next ? `<button class="btn go" data-go="next">Next case ▸</button>` : `<button class="btn go" data-go="finale">Journey's end ▸</button>`}
        <button class="btn ghost" data-go="again">Play it again</button>
        <button class="link" data-go="read">Read: ${esc((MANUAL.find((m) => m.id === level.manual) || {}).title || "field manual")}</button>
      </div>`;
    card.hidden = false;
    card.className = `card ${stars === 3 ? "win" : ""}`;
    wire(card, {
      next: () => startLevel(levelIndex + 1),
      again: () => openLevel(levelIndex),
      read: () => showManual(level.manual, "play"),
      finale: () => showFinale(),
    });
    const focus = card.querySelector(".btn");
    if (focus && focus.focus) focus.focus();
  }
  function hideCard() {
    card.hidden = true;
    card.innerHTML = "";
  }
  function focusFirst() {
    const el = Array.from(panel.querySelectorAll(".opt")).find((o) => !o.disabled) || panel.querySelector(".btn");
    if (el && el.focus) el.focus();
  }

  // ------------------------------------------------------------ drawing: the map
  function drawTent(x, y) {
    mctx.save();
    mctx.translate(x, y);
    mctx.fillStyle = "rgba(0,0,0,.35)";
    mctx.beginPath();
    mctx.ellipse(0, 4, 18, 5, 0, 0, Math.PI * 2);
    mctx.fill();
    mctx.fillStyle = "#ff9f43";
    mctx.strokeStyle = "#3b1f0b";
    mctx.lineWidth = 2;
    mctx.beginPath();
    mctx.moveTo(-15, 3);
    mctx.lineTo(0, -18);
    mctx.lineTo(15, 3);
    mctx.closePath();
    mctx.fill();
    mctx.stroke();
    mctx.fillStyle = "#3b1f0b";
    mctx.beginPath();
    mctx.moveTo(-4, 3);
    mctx.lineTo(0, -8);
    mctx.lineTo(4, 3);
    mctx.closePath();
    mctx.fill();
    mctx.restore();
  }

  function drawHome(x, y, t) {
    mctx.save();
    mctx.translate(x, y);
    const glow = mctx.createRadialGradient(0, 0, 2, 0, 0, 34);
    glow.addColorStop(0, "rgba(255,214,90,.55)");
    glow.addColorStop(1, "rgba(255,214,90,0)");
    mctx.fillStyle = glow;
    mctx.beginPath();
    mctx.arc(0, 0, 34 + Math.sin(t * 2) * 3, 0, Math.PI * 2);
    mctx.fill();
    // A little house: home is where the validation loss is lowest.
    mctx.fillStyle = "rgba(0,0,0,.35)";
    mctx.beginPath();
    mctx.ellipse(0, 7, 15, 4, 0, 0, Math.PI * 2);
    mctx.fill();
    mctx.fillStyle = "#fff4d6";
    mctx.strokeStyle = "#4a2c10";
    mctx.lineWidth = 2;
    mctx.fillRect(-10, -6, 20, 13);
    mctx.strokeRect(-10, -6, 20, 13);
    mctx.fillStyle = "#c8432b";
    mctx.beginPath();
    mctx.moveTo(-14, -5);
    mctx.lineTo(0, -18);
    mctx.lineTo(14, -5);
    mctx.closePath();
    mctx.fill();
    mctx.stroke();
    mctx.fillStyle = "#4a2c10";
    mctx.fillRect(-3, -1, 6, 8);
    mctx.restore();
  }

  function drawTraveller(x, y, t, dir, moving, lost) {
    mctx.save();
    mctx.translate(x, y);
    if (lost) mctx.rotate(t * 14);
    const bob = moving ? Math.abs(Math.sin(t * 16)) * 3 : 0;
    mctx.fillStyle = "rgba(0,0,0,.38)";
    mctx.beginPath();
    mctx.ellipse(0, 9, 9, 3.5, 0, 0, Math.PI * 2);
    mctx.fill();
    mctx.translate(0, -bob);
    mctx.scale(dir < 0 ? -1 : 1, 1);
    mctx.lineWidth = 2;
    mctx.strokeStyle = "#1b1030";
    // Backpack.
    mctx.fillStyle = "#6b4ba1";
    mctx.fillRect(-9, -10, 6, 12);
    mctx.strokeRect(-9, -10, 6, 12);
    // Body.
    mctx.fillStyle = "#ffd166";
    mctx.beginPath();
    mctx.moveTo(-4, 6);
    mctx.lineTo(-5, -9);
    mctx.quadraticCurveTo(0, -13, 5, -9);
    mctx.lineTo(4, 6);
    mctx.closePath();
    mctx.fill();
    mctx.stroke();
    // Legs.
    const step = moving ? Math.sin(t * 16) * 3 : 0;
    mctx.beginPath();
    mctx.moveTo(-2, 6);
    mctx.lineTo(-2 - step, 10);
    mctx.moveTo(2, 6);
    mctx.lineTo(2 + step, 10);
    mctx.stroke();
    // Head and hat.
    mctx.fillStyle = "#f4c7a1";
    mctx.beginPath();
    mctx.arc(1, -16, 5, 0, Math.PI * 2);
    mctx.fill();
    mctx.stroke();
    mctx.fillStyle = "#2f7d5b";
    mctx.beginPath();
    mctx.ellipse(1, -20, 8, 2.2, 0, 0, Math.PI * 2);
    mctx.fill();
    mctx.stroke();
    mctx.fillRect(-3, -25, 8, 5);
    mctx.strokeRect(-3, -25, 8, 5);
    // Walking stick.
    mctx.strokeStyle = "#7a4a1e";
    mctx.beginPath();
    mctx.moveTo(7, -8);
    mctx.lineTo(9, 9);
    mctx.stroke();
    mctx.restore();
  }

  function drawBolt(x, y, a) {
    mctx.save();
    mctx.globalAlpha = a;
    mctx.translate(x, y);
    mctx.fillStyle = "#fff6a8";
    mctx.strokeStyle = "#7a5a00";
    mctx.lineWidth = 1.5;
    mctx.beginPath();
    mctx.moveTo(4, -28);
    mctx.lineTo(-6, -4);
    mctx.lineTo(1, -4);
    mctx.lineTo(-4, 14);
    mctx.lineTo(8, -10);
    mctx.lineTo(1, -10);
    mctx.closePath();
    mctx.fill();
    mctx.stroke();
    mctx.restore();
  }

  function trailPoints(path, upto) {
    const pts = [];
    const n = Math.min(path.length - 1, Math.floor(upto));
    // Long runs: thin the trail so drawing stays cheap.
    const every = Math.max(1, Math.floor(n / 900));
    for (let i = 0; i <= n; i += every) pts.push([sx(path[i].x), sy(path[i].y)]);
    if (n % every) pts.push([sx(path[n].x), sy(path[n].y)]);
    return pts;
  }
  function strokePts(pts) {
    if (pts.length < 2) return;
    mctx.beginPath();
    mctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) mctx.lineTo(pts[i][0], pts[i][1]);
    mctx.stroke();
  }

  function drawMap(t, dt) {
    mctx.save();
    if (shake > 0) {
      mctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      shake = Math.max(0, shake - dt * 40);
    }
    if (terrain) mctx.drawImage(terrain.base, 0, 0);
    else {
      mctx.fillStyle = "#0b1020";
      mctx.fillRect(0, 0, MW, MH);
    }
    if (!level) {
      mctx.restore();
      return;
    }
    drawHome(sx(terrain.home[0]), sy(terrain.home[1]), t);
    drawTent(sx(level.start[0]), sy(level.start[1]) + 2);
    // The previous attempt, faintly.
    if (ghost) {
      mctx.save();
      mctx.strokeStyle = "rgba(255,255,255,.35)";
      mctx.lineWidth = 2;
      if (mctx.setLineDash) mctx.setLineDash([5, 6]);
      strokePts(trailPoints(ghost, ghost.length));
      mctx.restore();
    }
    let tx = sx(level.start[0]);
    let ty = sy(level.start[1]);
    let dir = 1;
    let moving = false;
    let lostFly = 0;
    if (runResult && anim) {
      const p = runResult.path;
      if (!anim.done) {
        anim.k = Math.min(p.length - 1, anim.k + dt * stepsPerSecond());
        if (anim.k >= p.length - 1) endRun();
      }
      const k = anim.k;
      // The glowing trail.
      const pts = trailPoints(p, k);
      mctx.save();
      mctx.lineJoin = "round";
      mctx.lineCap = "round";
      mctx.strokeStyle = "rgba(20,10,40,.55)";
      mctx.lineWidth = 6;
      strokePts(pts);
      mctx.strokeStyle = "#fff3b0";
      mctx.shadowColor = "#ffd166";
      mctx.shadowBlur = 12;
      mctx.lineWidth = 2.6;
      strokePts(pts);
      mctx.restore();
      // Lightning strikes and clipped steps along the way.
      const n = Math.floor(k);
      for (let i = 1; i <= n; i++) {
        const q = p[i];
        if (q.spike) {
          if (!anim.zapped[i]) {
            anim.zapped[i] = true;
            flash = 1;
            sfx.zap();
          }
          drawBolt(sx(p[i - 1].x), sy(p[i - 1].y), 0.9);
          if (q.clipped) {
            mctx.fillStyle = "#9dff8a";
            mctx.font = "bold 14px sans-serif";
            mctx.fillText("✂", sx(p[i - 1].x) + 9, sy(p[i - 1].y) - 12);
          }
        }
      }
      // Early stopping: mark the best checkpoint once it has been passed.
      if (runResult.settings.early && runResult.best.i <= k && runResult.diverged < 0) {
        const b = p[runResult.best.i];
        mctx.save();
        mctx.strokeStyle = "#9dff8a";
        mctx.fillStyle = "rgba(157,255,138,.25)";
        mctx.lineWidth = 2;
        mctx.beginPath();
        mctx.arc(sx(b.x), sy(b.y), 9, 0, Math.PI * 2);
        mctx.fill();
        mctx.stroke();
        mctx.fillStyle = "#e9ffe3";
        mctx.font = "bold 12px sans-serif";
        mctx.fillText("checkpoint", sx(b.x) + 12, sy(b.y) + 4);
        mctx.restore();
      }
      // Where the traveller is now (between two steps).
      const i0 = Math.min(p.length - 1, Math.floor(k));
      const i1 = Math.min(p.length - 1, i0 + 1);
      const f = k - i0;
      const a = p[i0];
      const b = p[i1];
      const ax = a.x + (b.x - a.x) * f;
      const ay = a.y + (b.y - a.y) * f;
      tx = sx(ax);
      ty = sy(ay);
      dir = b.x - a.x < 0 ? -1 : 1;
      moving = !anim.done;
      if (anim.done && runResult.diverged > 0) {
        // Off the map: the traveller is gone. Show where they flew.
        lostFly = 1;
        tx = sx(clampX(a.x));
        ty = sy(clampY(a.y));
      }
    }
    if (lostFly) {
      mctx.save();
      mctx.fillStyle = "#ff6b6b";
      mctx.font = "bold 22px sans-serif";
      mctx.textAlign = "center";
      mctx.fillText("✖ lost", Math.max(50, Math.min(MW - 50, tx)), Math.max(30, Math.min(MH - 20, ty)));
      mctx.restore();
    } else {
      drawTraveller(tx, ty, t, dir, moving, false);
      if (anim && anim.done && runResult && (runResult.diagnosis === "stuck" || runResult.diagnosis === "plateau")) {
        mctx.save();
        mctx.fillStyle = "#fff";
        mctx.font = "bold 15px sans-serif";
        for (let i = 0; i < 3; i++) {
          const ph = (t * 0.7 + i / 3) % 1;
          mctx.globalAlpha = 1 - ph;
          mctx.fillText("z", tx + 10 + ph * 14 + i * 2, ty - 26 - ph * 26);
        }
        mctx.restore();
      }
    }
    // Particles.
    particles = particles.filter((q) => (q.life -= dt) > 0);
    particles.forEach((q) => {
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.vy += 240 * dt;
      mctx.globalAlpha = Math.min(1, q.life);
      mctx.fillStyle = q.color;
      mctx.fillRect(q.x, q.y, q.size, q.size);
    });
    mctx.globalAlpha = 1;
    if (flash > 0) {
      mctx.fillStyle = `rgba(255,255,230,${(flash * 0.45).toFixed(3)})`;
      mctx.fillRect(0, 0, MW, MH);
      flash = Math.max(0, flash - dt * 4);
    }
    // Legend.
    mctx.fillStyle = "rgba(10,8,22,.72)";
    mctx.fillRect(10, MH - 34, 560, 24);
    mctx.font = "12px sans-serif";
    mctx.fillStyle = "#fff4d6";
    mctx.fillText("Map: training loss (green is low).   House: lowest validation loss.   Gold ring: the goal.   Dashed: the run before", 18, MH - 18);
    mctx.restore();
  }

  // ------------------------------------------------------------ drawing: the loss chart
  function drawChart() {
    const c = cctx;
    c.fillStyle = "#0d1120";
    c.fillRect(0, 0, CW, CH);
    if (!level) return;
    const L = 56;
    const R = CW - 70;
    const T = 14;
    const Bt = CH - 28;
    const s = CORE.settingsFor(level, current);
    const steps = runResult ? runResult.steps : CORE.stepsFor(level, s);
    const p = runResult ? runResult.path : null;
    const top = Math.max(level.goal * 12, CORE.prepare(level).train(level.start[0], level.start[1]) * 1.4, level.val(level.start[0], level.start[1]) * 1.4);
    const lo = Math.log(0.015);
    const hi = Math.log(top);
    const X = (i) => L + ((R - L) * i) / Math.max(1, steps);
    const Y = (v) => Bt - ((Math.log(Math.max(0.015, Math.min(top, v))) - lo) / (hi - lo)) * (Bt - T);
    // Learning-rate schedule as a faint area (scaled to its own peak).
    const lrs = [];
    const sSched = runResult ? runResult.settings : s;
    for (let i = 0; i < steps; i += Math.max(1, Math.floor(steps / 300))) lrs.push([i, CORE.lrAt(sSched, i, steps)]);
    const peak = Math.max(...lrs.map((q) => q[1]), 1e-9);
    c.fillStyle = "rgba(160,120,255,.16)";
    c.beginPath();
    c.moveTo(X(0), Bt);
    lrs.forEach(([i, v]) => c.lineTo(X(i), Bt - (v / peak) * (Bt - T) * 0.35));
    c.lineTo(X(steps), Bt);
    c.closePath();
    c.fill();
    // Axes and grid.
    c.strokeStyle = "rgba(255,255,255,.12)";
    c.lineWidth = 1;
    c.font = "11px sans-serif";
    c.fillStyle = "#8fa0c0";
    [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10].forEach((v) => {
      if (v > top) return;
      c.beginPath();
      c.moveTo(L, Y(v));
      c.lineTo(R, Y(v));
      c.stroke();
      c.fillText(String(v), 8, Y(v) + 4);
    });
    c.fillText("step", R - 22, CH - 10);
    c.fillText("0", L, CH - 10);
    c.fillText(String(steps), R - 60, CH - 10);
    c.fillStyle = "rgba(160,120,255,.8)";
    c.fillText("learning rate", L + 6, Bt - 4);
    // The goal.
    c.strokeStyle = "rgba(255,214,90,.9)";
    if (c.setLineDash) c.setLineDash([6, 5]);
    c.beginPath();
    c.moveTo(L, Y(level.goal));
    c.lineTo(R, Y(level.goal));
    c.stroke();
    if (c.setLineDash) c.setLineDash([]);
    c.fillStyle = "#ffd166";
    c.fillText("goal", R + 6, Y(level.goal) + 4);
    // The run before, faintly.
    if (ghost && ghostRun) {
      const gp = ghostRun.path;
      const gx = (i) => L + ((R - L) * i) / Math.max(1, ghostRun.steps);
      c.save();
      if (c.setLineDash) c.setLineDash([3, 4]);
      c.strokeStyle = "rgba(255,179,71,.4)";
      c.lineWidth = 1.5;
      c.beginPath();
      gp.forEach((q, i) => {
        const yy = Number.isFinite(q.val) ? Y(q.val) : T;
        if (i === 0) c.moveTo(gx(i), yy);
        else c.lineTo(gx(i), yy);
      });
      c.stroke();
      c.restore();
    }
    if (!p) {
      c.fillStyle = "#cfd8ee";
      c.font = "13px sans-serif";
      c.fillText("Training and validation loss appear here as the run goes.", L + 14, T + 22);
      return;
    }
    const upto = anim ? Math.floor(anim.k) : p.length - 1;
    const line = (key, color, width) => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      const every = Math.max(1, Math.floor(upto / 600));
      for (let i = 0; i <= upto; i += every) {
        const v = p[i][key];
        const yy = Number.isFinite(v) ? Y(v) : T;
        if (i === 0) c.moveTo(X(i), yy);
        else c.lineTo(X(i), yy);
      }
      if (upto % every) c.lineTo(X(upto), Number.isFinite(p[upto][key]) ? Y(p[upto][key]) : T);
      c.stroke();
    };
    line("train", "#4dd2ff", 2);
    line("val", "#ffb347", 2.5);
    p.slice(1, upto + 1).forEach((q, i) => {
      if (q.spike) {
        c.fillStyle = "#fff6a8";
        c.fillText("⚡", X(i + 1) - 4, T + 10);
      }
    });
    if (runResult.settings.early && runResult.best.i <= upto && runResult.diverged < 0) {
      c.strokeStyle = "#9dff8a";
      c.lineWidth = 2;
      c.beginPath();
      c.arc(X(runResult.best.i), Y(runResult.best.val), 5, 0, Math.PI * 2);
      c.stroke();
    }
    c.font = "12px sans-serif";
    c.fillStyle = "#4dd2ff";
    c.fillText("━ training", L + 8, T + 12);
    c.fillStyle = "#ffb347";
    c.fillText("━ validation", L + 90, T + 12);
  }

  // ------------------------------------------------------------ screens
  function openScreen(html, cls, handlers) {
    screen.innerHTML = html;
    screen.className = `screen open ${cls || ""}`;
    wire(screen, Object.assign({ back: () => closeScreen() }, handlers || {}));
    const first = screen.querySelector("[autofocus]") || screen.querySelector(".btn");
    if (first && first.focus) first.focus();
  }
  function closeScreen() {
    screen.className = "screen";
    screen.innerHTML = "";
    screenName = "play";
  }

  function showTitle() {
    screenName = "title";
    const started = saved.started;
    openScreen(
      `<div class="title-card">
        <div class="brand">${BRAND.img("wikimedia", "title-logo", "")}</div>
        <p class="kicker">A puzzle game about training neural networks</p>
        <h1>Gradient <span>Travel</span></h1>
        <p class="lede">Your traveller is a model's weights, crossing a landscape of loss by gradient descent. In each case a training run goes wrong. Watch it, read the clues, say what went wrong, and pick the change that gets the traveller home.</p>
        <div class="row">
          <button class="btn go big" data-go="play" autofocus>${started ? "Continue" : "Start the journey"} ▸</button>
          <button class="btn ghost" data-go="levels">Levels</button>
          <button class="btn ghost" data-go="manual">Field manual</button>
          <button class="btn ghost" data-go="how">How to play</button>
        </div>
        <p class="meta">${LEVELS.length} levels · ★ ${totalStars()}/${LEVELS.length * 3} · <a href="../../index.html">All games</a></p>
      </div>`,
      "title-screen",
      {
        play: () => startLevel(firstOpen()),
        levels: () => showLevels(),
        manual: () => showManualList("title"),
        how: () => showHow("title"),
      }
    );
  }
  function firstOpen() {
    if (saved.started && unlocked(saved.last) && starsOf(LEVELS[saved.last].id) < 3) return saved.last;
    const i = LEVELS.findIndex((l, k) => unlocked(k) && starsOf(l.id) === 0);
    return i < 0 ? saved.last || 0 : i;
  }

  function showHow(from) {
    screenName = "how";
    openScreen(
      `<div class="sheet">
        <h2>How to play</h2>
        <ol class="how">
          <li><b>The map is the loss.</b> Green valleys are low training loss; high ground is bad. The traveller's position is the model's weights, and every step goes downhill, by gradient descent.</li>
          <li><b>Each level is a case.</b> The setup lists the optimizer's settings; the clues give facts about the landscape, like how sharply a valley curves. Press <kbd>Run it</kbd> and watch the run go wrong.</li>
          <li><b>Say what went wrong.</b> Read the path, the loss chart and the clues. A wrong answer tells you what that problem would have looked like.</li>
          <li><b>Pick the fix.</b> Every option really runs, so a wrong fix shows you why it is wrong. Some cases have several problems: each fix gets you to the next.</li>
          <li><b>Stars:</b> three, minus one for each wrong pick (at least one). The goal is the validation loss: the house, inside the gold ring.</li>
        </ol>
        <p class="dim">Keys: <kbd>Space</kbd> or <kbd>Enter</kbd> run · <kbd>1</kbd>–<kbd>4</kbd> pick an answer · <kbd>S</kbd> skip the animation · <kbd>Esc</kbd> levels.</p>
        <button class="btn go" data-go="back" autofocus>Got it</button>
      </div>`,
      "",
      { back: () => (from === "title" ? showTitle() : closeScreen()) }
    );
  }

  function showLevels() {
    screenName = "levels";
    const chapters = CHAPTERS.map((ch, ci) => {
      const cards = LEVELS.map((l, i) => [l, i])
        .filter(([l]) => l.chapter === ci)
        .map(([l, i]) => {
          const open = unlocked(i);
          const st = starsOf(l.id);
          const stars = [0, 1, 2].map((k) => `<span class="${k < st ? "got" : ""}">★</span>`).join("");
          const knob = (MANUAL.find((m) => m.id === l.manual) || {}).title || "";
          return `<button class="lvl${open ? "" : " locked"}${i === levelIndex && level ? " current" : ""}" data-go="lvl" data-i="${i}" ${open ? "" : "disabled"} aria-label="Level ${i + 1}: ${esc(l.name)}${open ? `, ${st} stars` : ", locked"}">
            <span class="ln">${i + 1}</span><span class="lt">${esc(l.name)}</span><span class="lk">${open ? esc(knob) : "🔒 locked"}</span><span class="ls">${stars}</span></button>`;
        })
        .join("");
      return `<section class="chapter"><h3>${esc(ch.name)} <span class="dim">${esc(ch.blurb)}</span></h3><div class="lvls">${cards}</div></section>`;
    }).join("");
    openScreen(
      `<div class="sheet wide">
        <div class="sheet-head"><h2>The journey</h2><span class="tot">★ ${totalStars()}/${LEVELS.length * 3}</span></div>
        ${chapters}
        <div class="row"><button class="btn ghost" data-go="title">◂ Title</button><button class="btn ghost" data-go="manual">Field manual</button>${level ? `<button class="btn go" data-go="back">Back to level ${levelIndex + 1}</button>` : ""}</div>
      </div>`,
      "",
      {
        lvl: (el) => startLevel(+el.dataset.i),
        title: () => showTitle(),
        manual: () => showManualList("levels"),
      }
    );
  }

  // The level's briefing: what is new, then the map.
  function startLevel(i) {
    if (!unlocked(i)) return;
    openLevel(i);
    screenName = "brief";
    const l = level;
    const entry = MANUAL.find((m) => m.id === l.manual);
    openScreen(
      `<div class="sheet brief">
        <p class="kicker">${esc((CHAPTERS[l.chapter] || {}).name || "")} · Level ${i + 1} of ${LEVELS.length}</p>
        <h2>${esc(l.name)}</h2>
        <p class="lede">${esc(l.intro)}</p>
        ${l.rounds.length > 1 ? `<p class="newknob">${l.rounds.length} problems, one after the other: each fix gets you to the next.</p>` : ""}
        ${entry ? `<p class="dim">Field manual: <button class="link" data-go="read">${esc(entry.title)}</button></p>` : ""}
        <div class="row"><button class="btn go big" data-go="back" autofocus>To the map ▸</button><button class="btn ghost" data-go="levels">Levels</button></div>
      </div>`,
      "",
      { levels: () => showLevels(), read: () => showManual(l.manual, "brief") }
    );
  }

  function showManualList(from) {
    screenName = "manual";
    manualFrom = from;
    const items = MANUAL.map(
      (m) => `<button class="mitem${saved.manual[m.id] ? " read" : ""}" data-go="open" data-id="${m.id}"><span class="glyph">${esc(m.glyph)}</span><span><b>${esc(m.title)}</b><br /><span class="dim">${esc(m.summary)}</span></span></button>`
    ).join("");
    openScreen(
      `<div class="sheet wide">
        <div class="sheet-head"><h2>Field manual</h2><span class="tot">${Object.keys(saved.manual).length}/${MANUAL.length} read</span></div>
        <div class="mlist">${items}</div>
        <div class="row"><button class="btn go" data-go="back" autofocus>◂ Back</button></div>
      </div>`,
      "",
      { open: (el) => showManual(el.dataset.id, "list"), back: () => backFromManual(from) }
    );
  }
  function backFromManual(from) {
    if (from === "title") showTitle();
    else if (from === "levels") showLevels();
    else if (from === "brief") startLevel(levelIndex);
    else closeScreen();
  }
  function showManual(id, from) {
    const m = MANUAL.find((x) => x.id === id);
    if (!m) return;
    screenName = "manual";
    saved.manual[id] = true;
    save();
    const sources = m.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join("");
    openScreen(
      `<div class="sheet entry">
        <p class="kicker">Field manual</p>
        <h2><span class="glyph">${esc(m.glyph)}</span> ${esc(m.title)}</h2>
        <p class="lede">${esc(m.summary)}</p>
        ${m.body.map((p) => `<p>${esc(p)}</p>`).join("")}
        <h4>Sources</h4><ul class="sources">${sources}</ul>
        <div class="row"><button class="btn go" data-go="back" autofocus>◂ Back</button>${from !== "list" ? `<button class="btn ghost" data-go="all">All entries</button>` : ""}</div>
      </div>`,
      "",
      {
        back: () => (from === "list" ? showManualList(manualFrom) : backFromManual(from)),
        all: () => showManualList(from === "play" ? "play" : from),
      }
    );
  }

  function showFinale() {
    screenName = "finale";
    openScreen(
      `<div class="sheet brief">
        <p class="kicker">Journey's end</p>
        <h2>Home, every time</h2>
        <p class="lede">You have trained through ravines, plateaus, storms and mirages, with ★ ${totalStars()} of ${LEVELS.length * 3}. The problems you diagnosed are the ones real training runs hit, and the fixes are the ones engineers reach for: learning rate and its schedule, warmup, momentum or Adam, batch size, clipping, weight decay and early stopping.</p>
        <p>Go back for the stars you missed, or read the field manual's training recipe.</p>
        <div class="row"><button class="btn go" data-go="levels" autofocus>Levels</button><button class="btn ghost" data-go="recipe">Training recipe</button><a class="btn ghost" href="../../index.html">All games</a></div>
      </div>`,
      "",
      { levels: () => showLevels(), recipe: () => showManual("recipe", "levels") }
    );
  }

  // ------------------------------------------------------------ input
  document.addEventListener("keydown", (e) => {
    const tag = e.target && e.target.tagName;
    if (e.repeat) return;
    if (e.code === "Escape") {
      if (screenName === "play") showLevels();
      else if (screenName === "levels" && level) closeScreen();
      return;
    }
    if (screenName !== "play") return;
    if ((e.code === "Space" || e.code === "Enter") && tag !== "BUTTON" && tag !== "A") {
      if (e.preventDefault) e.preventDefault();
      if (anim && !anim.done) finishAnim();
      else if (phase === "watch") watch();
    } else if (e.code === "KeyS") finishAnim();
    else if (/^Digit[1-9]$/.test(e.code)) {
      const i = +e.code.slice(5) - 1;
      if (phase === "diagnose") pickCause(i);
      else if (phase === "fix") pickFix(i);
    }
  });

  // ------------------------------------------------------------ main loop
  function frame(now) {
    const t = now / 1000;
    const dt = Math.min(0.05, lastT ? t - lastT : 0.016);
    lastT = t;
    drawMap(t, dt);
    if (anim && (!anim.done || particles.length)) drawChart();
    requestAnimationFrame(frame);
  }

  function boot() {
    if (!CORE || !LEVELS.length) {
      document.body.innerHTML = '<p class="fatal">Gradient Travel could not load its content.</p>';
      return;
    }
    openLevel(Math.min(saved.last || 0, LEVELS.length - 1));
    if (window.location && /[?&]debug\b/.test(window.location.search || "")) {
      window.GT_DEBUG = {
        open: (i) => {
          openLevel(i);
          closeScreen();
        },
        round: (i) => openRound(i),
        watch: () => watch(),
        cause: (i) => pickCause(i),
        fix: (i) => pickFix(i),
        get phase() {
          return phase;
        },
        finish: () => finishAnim(),
        at: (f) => {
          if (anim && runResult) anim.k = Math.floor(f * (runResult.path.length - 1));
        },
        hideCard: () => hideCard(),
        get result() {
          return runResult;
        },
        screen: (name) => ({ title: showTitle, levels: showLevels, how: () => showHow("title"), manual: () => showManual("momentum", "title"), brief: () => startLevel(levelIndex) })[name](),
      };
    }
    showTitle();
    requestAnimationFrame(frame);
  }

  boot();
})();
