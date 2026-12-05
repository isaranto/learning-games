#!/usr/bin/env node
// Smoke test for Peak Load. It needs no browser.
// 1. Rules: static batches, OOM crashes and restarts, prefix-cache hits, continuous batching with
//    admission control, model routing (wrong answers), hardware faults, holding the button to scoop.
// 2. A scripted bot plays every shift, solo and co-op, through the real simulation. It routes by model and
//    prefix, respects memory, launches, restarts and sheds. Each campaign shift must earn it a star, must not
//    be trivial, and the books must balance (every request ends in exactly one outcome).
// 3. The engine loads with a stub DOM and walks the menus, a shift, the debrief and the review.
// Usage: node tools/smoke-test.js [--verbose]
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const verbose = process.argv.includes("--verbose");
const check = (ok, message) => {
  if (!ok) throw new Error(message);
};
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const scripts = [...html.matchAll(/<script src="([^"?]+)(?:\?v=[^"]*)?"><\/script>/g)].map((m) => m[1]);

// ------------------------------------------------------------ part 1: rules
const simCtx = { console, Math, Date, JSON };
simCtx.window = simCtx;
vm.createContext(simCtx);
for (const src of scripts.filter((s) => s.startsWith("js/") && !s.endsWith("engine.js"))) {
  vm.runInContext(fs.readFileSync(path.join(root, src), "utf8"), simCtx, { filename: src });
}
const SIM = simCtx.PL_SIM;
const SHIFTS = simCtx.PL_SHIFTS;
const PREFIXES = simCtx.PL_PREFIXES;
const byId = (id) => SHIFTS.find((s) => s.id === id);
let nextId = 1000;
const req = (o) => Object.assign({ id: nextId++, prefix: "support", long: false, hard: false, vip: false, born: 0, deadline: 999, patience: 999, retry: false }, o);
const idle = (n) => Array.from({ length: n }, () => ({ x: 0, y: 0 }));
const standAt = (g, p, i) => {
  p.x = g.map.gpus[i].spot.x + 6;
  p.y = g.map.gpus[i].spot.y;
};

{
  // Static batch over memory: crash, retries, restart by holding the button.
  const g = SIM.create(byId("fine-print"), { players: 1, seed: 7 });
  g.nextArrival = 1e9;
  const gpu = g.gpus[0];
  gpu.cache = ["support"];
  gpu.tray = [req({ long: true, prefix: "legal" }), req({}), req({}), req({ prefix: "code" })];
  const p = g.players[0];
  standAt(g, p, 0);
  SIM.step(g, 1 / 60, [{ x: 0, y: 0, act: true, actHeld: true }]);
  check(gpu.state === "running" && gpu.oom && gpu.mem === 11, "an 11 GB batch on a 10 GB GPU should launch and be flagged");
  for (let i = 0; i < 90; i++) SIM.step(g, 1 / 60, idle(1));
  check(gpu.state === "crashed" && gpu.cache.length === 0 && gpu.reason === "oom", "the GPU should crash with a cold cache");
  check(g.queue.filter((r) => r && r.retry).length === 4, "the crashed batch should come back as retries");
  for (let i = 0; i < 60 * 3 && gpu.state === "crashed"; i++) SIM.step(g, 1 / 60, [{ x: 0, y: 0, act: i === 0, actHeld: true }]);
  check(gpu.state === "idle", "holding the button should restart the GPU");
  // Prefix-cache hits: same prefix twice in a batch, one already cached.
  gpu.cache = ["code"];
  gpu.tray = [req({ prefix: "code" }), req({}), req({}), null];
  check(SIM.launch(g, gpu, 0), "launch failed");
  check(gpu.batch.map((r) => r.hit).join() === "true,false,true", "prefix-cache hits are wrong");
  check(Math.abs(gpu.prefill - (0.2 + 0.8 + 0.2)) < 1e-9, `prefill time is wrong: ${gpu.prefill}`);
}
{
  // One button: grab (and hold to scoop), drop all that fit, launch with empty hands, shed at the bin.
  const g = SIM.create(byId("soft-launch"), { players: 1, seed: 3 });
  g.nextArrival = 1e9;
  g.queue = [req({}), req({}), req({}), req({}), null, null, null, null];
  const p = g.players[0];
  p.x = g.map.queueSlots[1].x + 64;
  p.y = g.map.queueSlots[1].y;
  for (let i = 0; i < 40; i++) SIM.step(g, 1 / 60, [{ x: 0, y: 0, act: i === 0, actHeld: true }]);
  check(p.carry.length === 3, `holding at the queue should scoop 3 requests, got ${p.carry.length}`);
  const pr = SIM.promptFor(g, p);
  check(!pr || pr.text === "Hands full", "prompt should say hands full");
  standAt(g, p, 0);
  SIM.step(g, 1 / 60, idle(1));
  check(SIM.promptFor(g, p).text === "Drop 3", `prompt: ${JSON.stringify(SIM.promptFor(g, p))}`);
  SIM.step(g, 1 / 60, [{ x: 0, y: 0, act: true, actHeld: true }]);
  check(p.carry.length === 0 && SIM.trayCount(g.gpus[0]) === 3, "drop should put all 3 on the tray");
  SIM.step(g, 1 / 60, idle(1));
  check(SIM.promptFor(g, p).text === "Launch ×3", "prompt should offer a launch");
  SIM.step(g, 1 / 60, [{ x: 0, y: 0, act: true, actHeld: true }]);
  check(g.gpus[0].state === "running", "act with empty hands should launch");
  p.carry = [req({})];
  p.x = g.map.bin.x + g.map.bin.w / 2;
  p.y = g.map.bin.y - 18;
  SIM.step(g, 1 / 60, [{ x: 0, y: 0, act: true, actHeld: true }]);
  check(g.stats.shed === 1 && !p.carry.length, "act at the bin should shed");
}
{
  // Continuous batching: requests join a running GPU, only what fits in memory is admitted, no OOM.
  const g = SIM.create(byId("always-on"), { players: 1, seed: 5 });
  g.nextArrival = 1e9;
  g.phase = 0;
  const gpu = g.gpus[0];
  gpu.tray = [req({ long: true }), req({ long: true }), req({ long: true }), req({})];
  SIM.step(g, 1 / 60, idle(1));
  check(gpu.batch.length === 2 && gpu.mem === 10 && SIM.trayCount(gpu) === 2, `admission control: batch ${gpu.batch.length}, mem ${gpu.mem}`);
  for (let i = 0; i < 60 * 12; i++) SIM.step(g, 1 / 60, idle(1));
  check(g.stats.onTime === 4 && g.stats.oom === 0 && gpu.state === "idle", `continuous batch should serve all 4: ${g.stats.onTime}`);
  // A fault takes the GPU down; restarting takes longer than after an OOM.
  gpu.tray = [req({}), null, null, null];
  SIM.step(g, 1 / 60, idle(1));
  SIM.crash(g, gpu, "fault");
  check(gpu.state === "crashed" && gpu.restartNeed > SIM.RULES.restart && g.queue.some((r) => r && r.retry), "fault should requeue the batch");
}
{
  // Routing: a hard request on the small model is a wrong answer; on the big one it is fine.
  const g = SIM.create(byId("right-sizing"), { players: 1, seed: 9 });
  g.nextArrival = 1e9;
  g.gpus[1].tray = [req({ hard: true }), req({}), null, null];
  g.gpus[0].tray = [req({ hard: true }), null, null, null];
  SIM.launch(g, g.gpus[1], 0);
  SIM.launch(g, g.gpus[0], 0);
  for (let i = 0; i < 60 * 6; i++) SIM.step(g, 1 / 60, idle(1));
  check(g.stats.wrong === 1 && g.stats.onTime === 2, `routing: wrong ${g.stats.wrong}, on time ${g.stats.onTime}`);
  check(g.gpus[1].dur < g.gpus[0].dur || g.gpus[1].state === "idle", "the small model should be faster");
}

// ------------------------------------------------------------ part 2: the bot
function makeBot(g, index) {
  const big = g.gpus.findIndex((x) => x.spec.smart);
  const small = g.gpus.findIndex((x) => !x.spec.smart);
  const pIdx = {};
  PREFIXES.forEach((p, i) => (pIdx[p.id] = i));
  const allowed = (r) => g.gpus.map((_, i) => i).filter((i) => !(r.hard && !g.gpus[i].spec.smart));
  const homeOf = (r) => (small >= 0 ? (r.hard || r.long ? big : small) : pIdx[r.prefix] % g.gpus.length);
  const fits = (i, rs) => {
    const gpu = g.gpus[i];
    if (gpu.state === "crashed") return false;
    if (gpu.tray.filter((x) => !x).length < rs.length) return false;
    if (gpu.continuous) return true;
    const mem = SIM.trayMem(gpu) + rs.reduce((s, r) => s + SIM.memOf(r), 0);
    return mem <= gpu.spec.memory;
  };
  const placeFor = (rs) => {
    const ok = allowed(rs[0]).filter((i) => rs.every((r) => allowed(r).includes(i)));
    const order = [homeOf(rs[0]), ...ok.filter((i) => i !== homeOf(rs[0]))].filter((i) => ok.includes(i));
    const found = order.find((i) => fits(i, rs));
    return found == null ? -1 : found;
  };
  const rack = g.map.rack;
  const bot = { wait: 0, target: -1, since: 0 };
  // Walk toward (x, y); if the rack is in the way, go via the best corner around it.
  const pad = 18;
  const inside = (x, y) => x > rack.x - pad && x < rack.x + rack.w + pad && y > rack.y - pad && y < rack.y + rack.h + pad;
  const blocked = (ax, ay, bx, by) => {
    for (let k = 0; k <= 24; k++) if (inside(ax + ((bx - ax) * k) / 24, ay + ((by - ay) * k) / 24)) return true;
    return false;
  };
  const corners = [[rack.x - 26, rack.y - 26], [rack.x + rack.w + 26, rack.y - 26], [rack.x - 26, rack.y + rack.h + 26], [rack.x + rack.w + 26, rack.y + rack.h + 26]];
  function steer(p, x, y) {
    let tx = x;
    let ty = y;
    if (blocked(p.x, p.y, x, y)) {
      let best = Infinity;
      corners.forEach(([cx, cy]) => {
        if (blocked(p.x, p.y, cx, cy)) return;
        const d = Math.hypot(cx - p.x, cy - p.y) + Math.hypot(x - cx, y - cy) + (blocked(cx, cy, x, y) ? 200 : 0);
        if (d < best) {
          best = d;
          tx = cx;
          ty = cy;
        }
      });
    }
    const dx = tx - p.x;
    const dy = ty - p.y;
    const d = Math.hypot(dx, dy);
    return d < 4 ? { x: 0, y: 0 } : { x: dx / d, y: dy / d };
  }
  const press = () => {
    bot.wait = 3;
    return { x: 0, y: 0, act: true, actHeld: true };
  };
  const go = (p, x, y) => Object.assign({ act: false, actHeld: false }, steer(p, x, y));
  const spot = (i) => g.map.gpus[i].spot;
  bot.control = function () {
    const p = g.players[index];
    if (bot.wait > 0) {
      bot.wait--;
      return { x: 0, y: 0, act: false, actHeld: false };
    }
    const at = (kind, i) => p.focus && p.focus.kind === kind && (i == null || p.focus.index === i);
    // 1. Restart a failed GPU (in co-op, each bot looks after "its" GPU first).
    const crashed = g.gpus.map((x, i) => i).filter((i) => g.gpus[i].state === "crashed");
    const mine = crashed.find((i) => g.players.length === 1 || i === index) ?? (p.carry.length ? undefined : crashed[0]);
    if (mine != null) {
      if (at("gpu", mine)) return { x: 0, y: 0, act: false, actHeld: true };
      return go(p, spot(mine).x + 6, spot(mine).y);
    }
    // 2. Launch a static GPU's tray when it is worth it (hands empty).
    if (!p.carry.length) {
      for (let i = 0; i < g.gpus.length; i++) {
        const gpu = g.gpus[i];
        const n = SIM.trayCount(gpu);
        if (gpu.continuous || gpu.state !== "idle" || !n) continue;
        const urgent = gpu.tray.some((r) => r && r.deadline - g.t < 13);
        const waiting = g.queue.filter((r) => r && placeFor([r]) === i).length;
        const memFull = SIM.trayMem(gpu) + 2 > gpu.spec.memory;
        if (n >= 4 || urgent || memFull || (waiting === 0 && n >= 2) || (waiting === 0 && g.t > 20)) {
          if (at("gpu", i)) return press();
          return go(p, spot(i).x + 6, spot(i).y);
        }
      }
    }
    // 3. Deliver.
    if (p.carry.length) {
      bot.since++;
      if (bot.target < 0 || !fits(bot.target, p.carry)) bot.target = placeFor(p.carry);
      const top = p.carry[p.carry.length - 1];
      if (bot.target < 0) {
        if (top.vip && bot.since < 60 * 10) return go(p, spot(homeOf(top)).x + 6, spot(homeOf(top)).y);
        if (at("bin")) return press();
        return go(p, g.map.bin.x + g.map.bin.w / 2, g.map.bin.y - 18);
      }
      if (at("gpu", bot.target)) {
        bot.since = 0;
        return press();
      }
      return go(p, spot(bot.target).x + 6, spot(bot.target).y);
    }
    // 4. Pick up: VIPs first, then the oldest that has a place, then more for the same GPU.
    const candidates = g.queue
      .map((r, i) => ({ r, i }))
      .filter((x) => x.r && placeFor([x.r]) >= 0)
      .sort((a, b) => (b.r.vip - a.r.vip) || a.r.deadline - b.r.deadline);
    const want = candidates.find((x) => g.players.length === 1 || g.players.every((o) => o === p || !o.focus || o.focus.kind !== "queue" || o.focus.index !== x.i)) || candidates[0];
    if (!want) return go(p, 220, g.players.length === 1 ? 280 : 160 + index * 240);
    const slot = g.map.queueSlots[want.i];
    if (at("queue", want.i)) {
      bot.target = placeFor([want.r]);
      return press();
    }
    return go(p, slot.x + 64, slot.y);
  };
  // After a pick-up, grab more for the same GPU while they fit (up to 3).
  const base = bot.control;
  bot.control = function () {
    const p = g.players[index];
    if (p.carry.length && p.carry.length < SIM.RULES.carry && bot.wait === 0 && p.focus && p.focus.kind === "queue" && bot.target >= 0) {
      const more = g.queue
        .map((r, i) => ({ r, i }))
        .filter((x) => x.r && fits(bot.target, [...p.carry, x.r]) && allowed(x.r).includes(bot.target) && (homeOf(x.r) === bot.target || g.queue.filter(Boolean).length >= 5))
        .sort((a, b) => Math.abs(g.map.queueSlots[a.i].y - p.y) - Math.abs(g.map.queueSlots[b.i].y - p.y));
      if (more.length && Math.abs(g.map.queueSlots[more[0].i].y - p.y) < 130) {
        if (p.focus.index === more[0].i) return press();
        const slot = g.map.queueSlots[more[0].i];
        const dy = slot.y - p.y;
        return { x: (slot.x + 64 - p.x) / 40, y: Math.sign(dy) * Math.min(1, Math.abs(dy) / 20), act: false, actHeld: false };
      }
    }
    return base();
  };
  return bot;
}

function play(shift, players, seed) {
  const g = SIM.create(shift, { players, seed });
  const bots = g.players.map((_, i) => makeBot(g, i));
  let guard = 0;
  while (!g.over) {
    SIM.step(g, 1 / 60, bots.map((b) => b.control()));
    g.events.length = 0;
    check(++guard < 60 * (shift.endless ? 1200 : shift.duration + 5), `${shift.id}: the shift did not end`);
  }
  const s = g.stats;
  const outcomes = s.onTime + s.late + s.wrong + s.timeout + s.rejected + s.shed + s.unfinished;
  check(outcomes === s.arrived, `${shift.id}: books do not balance: ${JSON.stringify({ arrived: s.arrived, onTime: s.onTime, late: s.late, wrong: s.wrong, timeout: s.timeout, rejected: s.rejected, shed: s.shed, unfinished: s.unfinished })}`);
  return SIM.results(g);
}

const summary = [];
for (const shift of SHIFTS) {
  for (const players of [1, 2]) {
    const runs = [1, 2, 3].map((seed) => play(shift, players, seed));
    const avg = (k) => runs.reduce((s, r) => s + r[k], 0) / runs.length;
    const line = `${shift.id.padEnd(12)} ${players}p: ${shift.endless ? `survived ${avg("survived").toFixed(0)} s` : `SLO ${(avg("goodput") * 100).toFixed(0)}%`}, stars ${avg("stars").toFixed(1)}, batch ${avg("avgBatch").toFixed(1)}, hits ${(avg("hitRate") * 100).toFixed(0)}%, timeouts ${avg("timeout").toFixed(1)}, shed ${avg("shed").toFixed(1)}, wrong ${avg("wrong").toFixed(1)}, OOM ${avg("oom").toFixed(1)}, score ${avg("score").toFixed(0)}`;
    summary.push(line);
    if (verbose) console.log(line);
    if (shift.endless) check(avg("survived") > 60, `${shift.id} ${players}p: the bot did not survive a minute (${line})`);
    else {
      check(avg("stars") >= 1, `${shift.id} ${players}p: the bot earned no stars (${line})`);
      if (!shift.coach) check(avg("goodput") < 0.98, `${shift.id} ${players}p: too easy (${line})`);
    }
  }
}

// ------------------------------------------------------------ part 3: the engine with a stub DOM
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
    id, innerHTML: "", textContent: "", hidden: false, className: "", dataset: {}, style: {}, width: 960, height: 544, disabled: false,
    getContext: () => ctx2d, focus: noop, click() { if (el.onclick) el.onclick(); }, setAttribute: noop, addEventListener: noop, setPointerCapture: noop,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    classList: { add: noop, remove: noop, toggle: noop },
    querySelector: (sel) => queryAll(el, sel)[0] || null,
    querySelectorAll: (sel) => queryAll(el, sel),
  };
  return el;
}
// A tiny selector engine over innerHTML. Child elements parsed from one innerHTML keep their identity.
const parsed = new WeakMap();
function nodesOf(el) {
  const htmlText = el.innerHTML || "";
  const cache = parsed.get(el);
  if (cache && cache.html === htmlText) return cache.nodes;
  const nodes = [];
  const tagRe = /<(button|a|div|input)\b([^>]*)>/g;
  let m;
  while ((m = tagRe.exec(htmlText))) {
    const attrs = m[2];
    const child = element("child");
    child.tagName = m[1].toUpperCase();
    child.className = (attrs.match(/class="([^"]*)"/) || [, ""])[1];
    child.attrs = attrs;
    for (const [, k, v] of attrs.matchAll(/data-([a-z]+)="([^"]*)"/g)) child.dataset[k] = v;
    nodes.push(child);
  }
  parsed.set(el, { html: htmlText, nodes });
  return nodes;
}
function matches(node, sel) {
  const cls = node.className.split(/\s+/);
  const go = node.dataset.go;
  if (sel === "[data-go]") return go != null;
  if (sel.startsWith("[data-go=")) return go === sel.slice(10, -2);
  if (sel.startsWith(".")) return sel.slice(1).split(".").every((c) => cls.includes(c));
  if (sel.includes("[autofocus]")) return /autofocus/.test(node.attrs) || cls.includes("btn");
  return false;
}
function queryAll(el, sel) {
  const out = [];
  nodesOf(el).forEach((n) => {
    if (matches(n, sel)) out.push(n);
    out.push(...queryAll(n, sel));
  });
  return out;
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
  },
  localStorage: { getItem: (k) => (k in storage ? storage[k] : null), setItem: (k, v) => (storage[k] = String(v)) },
  navigator: {},
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame: (fn) => frames.push(fn),
  setTimeout: (fn) => fn(),
  setInterval: () => 0,
  clearInterval: noop,
  devicePixelRatio: 1,
};
context.window = context;
context.addEventListener = (type, fn) => (listeners[type] = listeners[type] || []).push(fn);
vm.createContext(context);
for (const src of scripts) {
  let code = fs.readFileSync(path.join(root, src), "utf8");
  if (src.endsWith("engine.js")) {
    code = code.replace(/\n  boot\(\);\n\}\)\(\);\s*$/, `
  window.__test = { getGame: () => game, getMode: () => mode, getSaved: () => saved };
  boot();
})();`);
    check(code.includes("__test"), "smoke-test: cannot find the boot call in engine.js");
  }
  vm.runInContext(code, context, { filename: src });
}
const t = context.__test;
const screen = elements.screen;
const click = (go, i) => {
  const els = screen.querySelectorAll(`[data-go="${go}"]`);
  const el = i == null ? els[0] : els.find((e) => e.dataset.i === String(i));
  check(el && el.onclick, `no "${go}" button on the screen`);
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
const key = (type, code) => (listeners[type] || []).forEach((fn) => fn({ code, key: code, repeat: false, preventDefault: noop, target: { tagName: "BODY" } }));
runFrames(5);
check(screen.innerHTML.includes("PEAK"), "the title screen did not render");
click("how");
click("back");
click("manual");
click("open");
click("back");
click("back");
click("play");
check(screen.innerHTML.includes("The week"), "no campaign screen");
check((screen.innerHTML.match(/class="day /g) || []).length === SHIFTS.length, "every shift should have a card");
click("p2");
click("shift", 0);
click("start");
check(t.getMode() === "countdown", "the shift did not start");
runFrames(60 * 4);
check(t.getMode() === "play", "the countdown did not end");
check(!elements.coach.hidden, "the first shift should coach");
key("keydown", "KeyA");
key("keydown", "ArrowLeft");
runFrames(60 * 3);
key("keyup", "KeyA");
key("keyup", "ArrowLeft");
key("keydown", "Space");
key("keyup", "Space");
runFrames(5);
key("keydown", "Escape");
check(t.getMode() === "paused", "Esc did not pause");
click("resume");
check(t.getMode() === "play", "resume failed");
// Win the shift: pretend every request so far was served on time, and jump to the end.
const g = t.getGame();
g.stats.arrived = 40;
g.stats.onTime = 39;
g.queue.fill(null);
g.t = g.shift.duration - 0.05;
runFrames(10);
check(t.getMode() === "done", "the shift did not end");
check(screen.innerHTML.includes("Shift report") && screen.innerHTML.includes("Unlocked"), "no shift report with an unlock");
check(t.getSaved().shifts["soft-launch"].stars === 3, "the result was not saved");
click("review");
for (let i = 0; i < SHIFTS[0].review.length; i++) {
  screen.querySelectorAll(".opt")[0].onclick();
  click("next");
}
check(/Review: \d\/3/.test(screen.innerHTML), "the review did not finish");
click("next");
check(screen.innerHTML.includes("Many Voices"), "next should open the second shift's briefing");
click("start");
runFrames(60 * 5);
check(t.getGame().gpus.length === 2, "shift 2 should have two GPUs");
t.getGame().t = t.getGame().shift.duration - 0.05;
runFrames(10);
click("week");
runFrames(5);

console.log(`${verbose ? "" : summary.join("\n") + "\n"}Smoke test passed: rules, ${SHIFTS.length} shifts played by a bot solo and co-op, engine menus, a shift, the debrief and the review.`);
