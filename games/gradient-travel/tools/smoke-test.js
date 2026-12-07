#!/usr/bin/env node
// Smoke test for Gradient Travel. It needs no browser.
// 1. The optimizers: gradient descent converges or diverges where theory says, momentum, Adam, clipping,
//    warmup and schedules, batch noise, weight decay, early stopping, loss spikes and determinism.
// 2. The engine loads with a stub DOM: the title, a briefing, a case played with wrong and right picks,
//    stars and saves, every case played through, the level map, the field manual and the keyboard.
// Usage: node tools/smoke-test.js
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { load } = require("./solve.js");

const root = path.join(__dirname, "..");
const check = (ok, message) => {
  if (!ok) throw new Error(message);
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ------------------------------------------------------------ part 1: the optimizers
const ctx = load();
const CORE = ctx.GT_CORE;
const LEVELS = ctx.GT_LEVELS;
const bowl = (o) => Object.assign({ id: "t", start: [-1, 0.5], budget: 512 * 60, noise: 0, seed: 1, terrain: [{ t: "bowl", x: 0.5, y: 0, a: 1 }], goal: 0.03 }, o);
const B512 = { batch: 512 };
{
  // f = (x−.5)² + y²: curvature 2, so plain gradient descent is stable for lr < 2/2 = 1.
  const ok = CORE.run(bowl(), { ...B512, lr: 0.3 });
  check(ok.ok && ok.diagnosis === "ok", `lr 0.3 should arrive: ${ok.result.val}`);
  check(near(ok.path[ok.path.length - 1].x, 0.5, 1e-3), "gradient descent should reach the minimum");
  const edge = CORE.run(bowl(), { ...B512, lr: 0.7 });
  check(edge.diverged < 0 && edge.diagnosis === "ok", "lr 0.7 (< 1) oscillates but converges");
  const bad = CORE.run(bowl(), { ...B512, lr: 1.5 });
  check(bad.diverged > 0 && bad.diagnosis === "diverged" && !bad.ok && !Number.isFinite(bad.result.val), "lr 1.5 (> 1) must diverge");
  const slow = CORE.run(bowl(), { ...B512, lr: 0.001 });
  check(slow.diagnosis === "slow" && !slow.ok, `a tiny lr should run out of budget: ${slow.diagnosis}`);
  // One SGD step from (-1, .5) with lr .1 lands at θ − .1·∇f = (-1 + .3, .5 − .1).
  const one = CORE.run(bowl({ budget: 512 }), { ...B512, lr: 0.1 });
  check(near(one.path[1].x, -0.7, 1e-6) && near(one.path[1].y, 0.4, 1e-6), "one SGD step is wrong");
  // Momentum: the second step adds β times the first.
  const mom = CORE.run(bowl({ budget: 1024, start: [0, 0], terrain: [{ t: "slope", dir: 0, g: 1 }] }), { ...B512, lr: 0.1, momentum: 0.9 });
  check(near(mom.path[1].x, 0.1, 1e-6) && near(mom.path[2].x, 0.1 + 0.19, 1e-6), "momentum steps are wrong");
  // Adam: the first step is about lr in each direction, whatever the gradient's scale.
  const adam = CORE.run(bowl({ budget: 512, start: [0, 0], terrain: [{ t: "slope", dir: 0, g: 1000 }] }), { ...B512, optimizer: "adam", lr: 0.05 });
  check(near(adam.path[1].x, 0.05, 1e-4), `adam's first step should be lr: ${adam.path[1].x}`);
  // Clipping: a gradient of 1000 is capped at norm 1.
  const clip = CORE.run(bowl({ budget: 512, start: [0, 0], terrain: [{ t: "slope", dir: 0, g: 1000 }] }), { ...B512, lr: 0.1, clip: 1 });
  check(near(clip.path[1].x, 0.1, 1e-6) && clip.clips === 1 && clip.path[1].clipped, "clipping should cap the step");
  // Curvature: the bowl curves at 2 in every direction; the ravine at 2a and 2b.
  const [hi, lo] = CORE.curvature(bowl(), 0, 0.3);
  check(near(hi, 2, 1e-3) && near(lo, 2, 1e-3), `bowl curvature should be 2: ${hi}, ${lo}`);
  const [rh, rl] = CORE.curvature(bowl({ terrain: [{ t: "bowl", x: 0, y: 0, a: 0.2, b: 6, rot: 0.4 }] }), 0.1, 0.1);
  check(near(rh, 12, 1e-2) && near(rl, 0.4, 1e-2), `ravine curvature should be 12 and 0.4: ${rh}, ${rl}`);
  // Weight decay (L2 for SGD) pulls towards zero: a slope g against decay λ settles at g/λ.
  const wd = CORE.run(bowl({ budget: 512 * 400, start: [0, 0], terrain: [{ t: "slope", dir: 0, g: 0.3 }] }), { ...B512, lr: 0.3, decay: 1 });
  check(near(wd.path[wd.path.length - 1].x, 0.3, 1e-3), "weight decay should balance the slope at g/λ");
}
{
  // Schedules and warmup.
  const s = Object.assign({}, CORE.DEFAULTS, { lr: 1, warmup: 0.1, schedule: "cosine" });
  check(near(CORE.lrAt(s, 0, 100), 0.1, 1e-9) && near(CORE.lrAt(s, 9, 100), 1, 1e-9), "warmup should ramp up linearly over 10 steps");
  check(near(CORE.lrAt(s, 10, 100), 1, 1e-9) && near(CORE.lrAt(s, 99, 100), 0.02, 1e-9), "cosine should go from the peak to 2%");
  const st = Object.assign({}, CORE.DEFAULTS, { lr: 1, schedule: "step" });
  check(CORE.lrAt(st, 10, 100) === 1 && near(CORE.lrAt(st, 60, 100), 0.1, 1e-12) && near(CORE.lrAt(st, 90, 100), 0.01, 1e-12), "step decay is wrong");
  check(CORE.lrAt(CORE.DEFAULTS, 50, 100) === 0.01, "constant should stay constant");
}
{
  // Batch size: fewer steps for bigger batches, and noise that shrinks with √batch.
  const noisy = bowl({ noise: 1, budget: 4096 });
  check(CORE.stepsFor(noisy, Object.assign({}, CORE.DEFAULTS, { batch: 8 })) === 512 && CORE.stepsFor(noisy, Object.assign({}, CORE.DEFAULTS, { batch: 512 })) === 8, "steps = budget / batch");
  const spread = (b) => {
    const r = CORE.run(bowl({ noise: 1, budget: b * 400, start: [0.5, 0] }), { lr: 0.05, batch: b });
    const tail = r.path.slice(100);
    return tail.reduce((s, q) => s + (q.x - 0.5) ** 2 + q.y ** 2, 0) / tail.length;
  };
  check(spread(8) > spread(512) * 20, "small batches should be much noisier");
  // Same level, same settings: the same run (seeded noise).
  const a = CORE.run(bowl({ noise: 1 }), { lr: 0.1, batch: 32 });
  const b = CORE.run(bowl({ noise: 1 }), { lr: 0.1, batch: 32 });
  check(JSON.stringify(a.path) === JSON.stringify(b.path), "runs must be deterministic");
}
{
  // Early stopping keeps the best validation checkpoint, and overfitting is diagnosed.
  const lv = LEVELS.find((l) => l.id === "overfit");
  const late = CORE.run(lv, { ...B512, lr: 0.05, early: false });
  const early = CORE.run(lv, { ...B512, lr: 0.05, early: true });
  check(late.diagnosis === "overfit" && !late.ok, `the mirage should overfit: ${late.diagnosis}`);
  check(early.ok && early.result.at === early.best.i && early.result.at < early.path.length - 1, "early stopping should keep the best checkpoint");
  // Loss spikes strike on schedule; clipping survives them.
  const storm = LEVELS.find((l) => l.id === "lightning");
  const hit = CORE.run(storm, { ...B512, lr: 1, clip: 0 });
  const safe = CORE.run(storm, { ...B512, lr: 1, clip: 1 });
  check(hit.diverged > 0, "an unclipped lightning strike at lr 1 should throw the traveller off the map");
  check(safe.path.filter((q) => q.spike).length === storm.spikes.at.length && safe.ok, "with clipping the storm is survivable");
  // A clean gradient stays in a hollow; the diagnosis says so.
  const stuck = CORE.run(LEVELS.find((l) => l.id === "trapped"), { lr: 0.05, batch: 512 });
  check(!stuck.ok && (stuck.diagnosis === "stuck" || stuck.diagnosis === "slow"), `trapped: ${stuck.diagnosis}`);
  const plateau = CORE.run(LEVELS.find((l) => l.id === "plateau"), B512);
  check(plateau.diagnosis === "plateau", `plateau: ${plateau.diagnosis}`);
}

// ------------------------------------------------------------ part 2: the engine with a stub DOM
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const scripts = [...html.matchAll(/<script src="([^"?]+)(?:\?v=[^"]*)?"><\/script>/g)].map((m) => m[1]);
const noop = () => {};
const ctx2d = new Proxy({}, {
  get(target, key) {
    if (key in target) return target[key];
    if (key === "createLinearGradient" || key === "createRadialGradient") return () => ({ addColorStop: noop });
    if (key === "measureText") return () => ({ width: 40 });
    return noop;
  },
  set(target, key, value) {
    target[key] = value;
    return true;
  },
});
const elements = {};
function element(id) {
  const el = {
    id, innerHTML: "", textContent: "", hidden: false, className: "", dataset: {}, style: {}, width: 960, height: 600, disabled: false, value: "0",
    getContext: () => ctx2d, focus: noop, setAttribute: noop, addEventListener: noop,
    querySelector: (sel) => queryAll(el, sel)[0] || null,
    querySelectorAll: (sel) => queryAll(el, sel),
  };
  return el;
}
// A tiny selector engine over innerHTML: tag, .class, [attr] and [attr="v"], and lists with commas.
const parsed = new WeakMap();
function nodesOf(el) {
  const htmlText = el.innerHTML || "";
  const cache = parsed.get(el);
  if (cache && cache.html === htmlText) return cache.nodes;
  const nodes = [];
  const tagRe = /<(button|a|div|input|p|span)\b([^>]*)>/g;
  let m;
  while ((m = tagRe.exec(htmlText))) {
    const attrs = m[2];
    const child = element("child");
    child.tagName = m[1].toUpperCase();
    child.className = (attrs.match(/class="([^"]*)"/) || [, ""])[1];
    child.attrs = attrs;
    child.disabled = /\sdisabled\b/.test(attrs);
    const value = attrs.match(/\svalue="([^"]*)"/);
    if (value) child.value = value[1];
    for (const [, k, v] of attrs.matchAll(/data-([a-z]+)="([^"]*)"/g)) child.dataset[k] = v;
    nodes.push(child);
  }
  parsed.set(el, { html: htmlText, nodes });
  return nodes;
}
function matchOne(node, sel) {
  const m = sel.trim().match(/^([a-z]*)((?:\.[\w-]+)*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/);
  if (!m) throw new Error(`stub DOM: unsupported selector ${sel}`);
  const [, tag, classes, attr, val] = m;
  if (tag && node.tagName !== tag.toUpperCase()) return false;
  const cls = node.className.split(/\s+/);
  if (classes && !classes.split(".").filter(Boolean).every((c) => cls.includes(c))) return false;
  if (attr) {
    if (attr.startsWith("data-")) {
      const v = node.dataset[attr.slice(5)];
      if (v == null || (val != null && v !== val)) return false;
    } else if (!new RegExp(`\\s${attr}\\b`).test(node.attrs)) return false;
  }
  return true;
}
function queryAll(el, sel) {
  return nodesOf(el).filter((n) => sel.split(",").some((s) => matchOne(n, s)));
}
const listeners = {};
const storage = {};
const frames = [];
const context = {
  console, Math, Date, JSON,
  document: {
    getElementById: (id) => (elements[id] = elements[id] || element(id)),
    createElement: () => element("canvas"),
    addEventListener: (type, fn) => (listeners[type] = listeners[type] || []).push(fn),
    currentScript: null,
    body: element("body"),
  },
  localStorage: { getItem: (k) => (k in storage ? storage[k] : null), setItem: (k, v) => (storage[k] = String(v)) },
  navigator: {},
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame: (fn) => frames.push(fn),
  setTimeout: (fn) => fn(),
  devicePixelRatio: 1,
};
context.window = context;
context.addEventListener = noop;
vm.createContext(context);
for (const src of scripts) {
  let code = fs.readFileSync(path.join(root, src), "utf8");
  if (src.endsWith("engine.js")) {
    code = code.replace(/\n  boot\(\);\n\}\)\(\);\s*$/, `
  window.__test = { saved, get level() { return level; }, get run() { return runResult; }, get anim() { return anim; }, get screen() { return screenName; }, get phase() { return phase; }, get round() { return roundIndex; }, get mistakes() { return mistakes; } };
  boot();
})();`);
    check(code.includes("__test"), "smoke-test: cannot find the boot call in engine.js");
  }
  vm.runInContext(code, context, { filename: src });
}
const t = context.__test;
const screen = elements.screen;
const panel = elements.panel;
const card = elements.card;
const click = (root, go, i) => {
  const els = root.querySelectorAll(`[data-go="${go}"]`);
  const el = i == null ? els[0] : els.find((e) => e.dataset.i === String(i));
  check(el && el.onclick, `no "${go}" button`);
  el.onclick();
};
let now = 0;
const runFrames = (n) => {
  for (let i = 0; i < n; i++) {
    now += 1000 / 60;
    const fn = frames.shift();
    check(fn, "the render loop stopped");
    fn(now);
  }
};
const key = (code, tagName) => (listeners.keydown || []).forEach((fn) => fn({ code, key: code, repeat: false, preventDefault: noop, target: { tagName: tagName || "BODY" } }));

runFrames(3);
check(screen.innerHTML.includes("Gradient") && t.screen === "title", "the title screen did not render");
click(screen, "how");
click(screen, "back");
click(screen, "manual");
check((screen.innerHTML.match(/class="mitem/g) || []).length === ctx.GT_MANUAL.length, "every manual entry should be listed");
click(screen, "open");
check(screen.innerHTML.includes("Sources") && Object.keys(t.saved.manual).length === 1, "a manual entry should open and count as read");
click(screen, "back");
click(screen, "back");
click(screen, "levels");
check((screen.innerHTML.match(/class="lvl[ "]/g) || []).length === LEVELS.length, "every level should have a card");
check((screen.innerHTML.match(/class="lvl locked/g) || []).length === LEVELS.length - 1, "only the first level is open at the start");
click(screen, "lvl", 0);
check(t.screen === "brief" && screen.innerHTML.includes(LEVELS[0].name) && screen.innerHTML.includes("2 problems"), "the briefing should name the case and its problems");
click(screen, "back");
check(t.screen === "play" && !screen.className.includes("open"), "the briefing should close onto the map");
check(panel.innerHTML.includes("The setup") && panel.innerHTML.includes("Learning rate") && panel.innerHTML.includes("Run it"), "the panel should show the setup and Run it");
check(panel.innerHTML.includes("stable below 2 ÷ 2 = <b>1</b>"), "the clue should measure the valley's curvature and its learning-rate limit");

// Round 1: watch the broken run, then name the cause (one wrong pick first).
const L0 = LEVELS[0];
click(panel, "watch");
check(t.anim && !t.anim.done && t.phase === "watching", "Run it should animate the broken run");
runFrames(60 * 4);
check(t.anim.done && t.phase === "diagnose" && panel.innerHTML.includes("What went wrong?"), "after the run, the panel should ask what went wrong");
check(panel.innerHTML.includes("After 30 steps"), "the evidence should give the run's numbers");
const wrongCause = L0.rounds[0].causes.findIndex((c) => c !== L0.rounds[0].cause);
click(panel, "cause", wrongCause);
check(t.mistakes === 1 && t.phase === "diagnose" && panel.innerHTML.includes("would look different"), "a wrong cause should cost a pick and say what it would look like");
key(`Digit${L0.rounds[0].causes.indexOf(L0.rounds[0].cause) + 1}`);
check(t.phase === "fix" && panel.innerHTML.includes("What do you change?"), "the right cause (by number key) should move on to the fix");
check(panel.innerHTML.includes("Learning rate 0.005 → 0.5"), "fixes should read as changes");
// A wrong fix runs, fails, and can be tried no more.
const wrongFix = L0.rounds[0].fixes.findIndex((f) => !f.right);
click(panel, "fix", wrongFix);
check(t.phase === "trying" && t.anim && !t.anim.done, "a fix should run");
key("KeyS");
check(t.phase === "result" && !card.hidden && card.innerHTML.includes("Not fixed") && t.mistakes === 2, "a wrong fix should say so and cost a pick");
click(card, "again");
check(t.phase === "fix" && panel.querySelectorAll('[data-go="fix"]').find((e) => e.dataset.i === String(wrongFix)).disabled, "the wrong fix should stay marked");
click(panel, "fix", L0.rounds[0].fixes.findIndex((f) => f.right));
key("KeyS");
check(card.innerHTML.includes("That fixed it") && card.innerHTML.includes("Next problem"), "the right fix should fix it and lead to the next problem");
click(card, "next-round");
check(t.round === 1 && t.phase === "watch" && panel.innerHTML.includes("Problem 2 of 2"), "the next round should open");
check(panel.innerHTML.includes("<b>1.5</b>"), "round 2's config should set the learning rate to 1.5");
key("Space");
key("KeyS");
check(t.run.diverged > 0 && t.phase === "diagnose" && panel.innerHTML.includes("Lost at step 1"), "lr 1.5 should diverge, and the evidence say so");
click(panel, "cause", L0.rounds[1].causes.indexOf(L0.rounds[1].cause));
click(panel, "fix", L0.rounds[1].fixes.findIndex((f) => f.right));
key("KeyS");
check(t.phase === "done" && card.innerHTML.includes("Home!") && card.innerHTML.includes("Unlocked"), "the last right fix should finish the case and unlock the next");
check(JSON.parse(storage["gradienttravel.v1"]).levels["first-steps"].stars === 1, "two wrong picks: one star, saved");
runFrames(30);
// Play it again, perfectly: three stars.
click(card, "again");
check(t.round === 0 && t.mistakes === 0 && t.phase === "watch", "play again should restart the case");
LEVELS[0].rounds.forEach((r, k) => {
  click(panel, "watch");
  key("KeyS");
  click(panel, "cause", r.causes.indexOf(r.cause));
  click(panel, "fix", r.fixes.findIndex((f) => f.right));
  key("KeyS");
  if (k < LEVELS[0].rounds.length - 1) click(card, "next-round");
});
check(t.saved.levels["first-steps"].stars === 3 && card.innerHTML.includes("three stars"), "no wrong picks should earn three stars");
click(card, "next");
check(t.level.id === LEVELS[1].id && t.screen === "brief", "next should brief the second case");
click(screen, "back");
runFrames(60);
// Every case can be played through in the engine.
LEVELS.forEach((l, i) => (t.saved.levels[l.id] = t.saved.levels[l.id] || { stars: 1, attempts: 1 }));
LEVELS.forEach((l, i) => {
  key("Escape");
  check(t.screen === "levels", "Esc should open the level map");
  click(screen, "lvl", i);
  click(screen, "back");
  l.rounds.forEach((r, k) => {
    click(panel, "watch");
    key("KeyS");
    check(t.phase === "diagnose", `${l.id} round ${k + 1}: the broken run should end in a diagnosis`);
    click(panel, "cause", r.causes.indexOf(r.cause));
    click(panel, "fix", r.fixes.findIndex((f) => f.right));
    key("KeyS");
    if (k < l.rounds.length - 1) click(card, "next-round");
  });
  check(t.phase === "done", `${l.id}: the right answers should finish the case`);
  runFrames(2);
});
check(card.innerHTML.includes("Journey's end"), "the last case should lead to the finale");
click(card, "finale");
check(screen.innerHTML.includes("Home, every time"), "the finale should open");
click(screen, "levels");
click(screen, "lvl", 9);
click(screen, "back");
click(panel, "manual-entry");
check(screen.innerHTML.includes("Overfitting and early stopping"), "the panel should open the case's manual entry");
click(screen, "back");
runFrames(10);

console.log(`Smoke test passed: optimizers, curvature, schedules, noise, clipping, decay, early stopping; engine menus, ${LEVELS.length} cases played through, wrong picks, stars and saves.`);
