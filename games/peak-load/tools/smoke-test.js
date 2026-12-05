#!/usr/bin/env node
// Smoke test for Peak Load. It needs no browser.
// 1. A scripted bot plays every shift, solo and co-op, through the real simulation (js/sim.js):
//    it carries requests, routes each prefix to a home GPU, launches batches, sheds and restarts.
//    The test checks that a decent strategy earns stars, that an over-full batch crashes the GPU,
//    and that the books balance (every request that arrived ends in exactly one outcome).
// 2. The engine loads with a stub DOM, draws the title, every menu and a few seconds of a shift,
//    pauses, ends the shift and walks the review. It fails on any exception.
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
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);

// ------------------------------------------------------------ part 1: the simulation
const simCtx = { console, Math, Date, JSON };
simCtx.window = simCtx;
vm.createContext(simCtx);
for (const src of scripts.filter((s) => s.startsWith("js/") && !s.endsWith("engine.js"))) {
  vm.runInContext(fs.readFileSync(path.join(root, src), "utf8"), simCtx, { filename: src });
}
const SIM = simCtx.PL_SIM;
const SHIFTS = simCtx.PL_SHIFTS;

// A bot operator. Each prefix has a home GPU (cache-aware routing).
function makeBot(g, index) {
  const home = {};
  simCtx.PL_PREFIXES.forEach((p, i) => (home[p.id] = i % g.gpus.length));
  const rack = g.map.rack;
  const bot = { index, wait: 0 };
  // Walk toward (x, y), going around the rack in the middle of the floor.
  function steer(p, x, y) {
    let tx = x;
    let ty = y;
    const crosses = (Math.min(p.x, x) < rack.x + rack.w + 20 && Math.max(p.x, x) > rack.x - 20) && !((p.y < rack.y - 20 && y < rack.y - 20) || (p.y > rack.y + rack.h + 20 && y > rack.y + rack.h + 20));
    if (crosses && Math.abs(p.x - (rack.x + rack.w / 2)) > 8) {
      const above = rack.y - 26;
      const below = rack.y + rack.h + 26;
      tx = rack.x + rack.w / 2;
      ty = Math.abs(p.y - above) + Math.abs(y - above) < Math.abs(p.y - below) + Math.abs(y - below) ? above : below;
      if (Math.abs(p.x - tx) < 40) tx = x; // past the corner: carry on
    }
    const dx = tx - p.x;
    const dy = ty - p.y;
    const d = Math.hypot(dx, dy);
    return d < 4 ? { x: 0, y: 0 } : { x: dx / d, y: dy / d };
  }
  bot.control = function () {
    const p = g.players[index];
    const c = { x: 0, y: 0, grab: false, use: false, useHeld: false };
    if (bot.wait > 0) {
      bot.wait--;
      return c;
    }
    const gpuSpot = (i) => g.map.gpus[i].spot;
    const at = (kind, i) => p.focus && p.focus.kind === kind && (i == null || p.focus.index === i);
    // 1. Restart a crashed GPU.
    const crashed = g.gpus.findIndex((gpu) => gpu.state === "crashed");
    if (crashed >= 0 && (index === 0 || g.players.length === 1 || crashed === index)) {
      if (at("gpu", crashed)) return Object.assign(c, { useHeld: true, use: true });
      return Object.assign(c, steer(p, gpuSpot(crashed).x + 6, gpuSpot(crashed).y));
    }
    // 2. Launch: a full tray, a tray whose oldest request is in a hurry, or an idle GPU with a waiting tray.
    for (let i = 0; i < g.gpus.length; i++) {
      const gpu = g.gpus[i];
      const tray = gpu.tray.filter(Boolean);
      if (gpu.state !== "idle" || !tray.length) continue;
      const urgent = tray.some((r) => r.deadline - g.t < 14);
      const queued = g.queue.filter((r) => r && home[r.prefix] === i).length + p.carry.filter((r) => home[r.prefix] === i).length;
      if ((tray.length >= 4 || urgent || (queued === 0 && tray.length >= 2)) && (at("gpu", i) || !p.carry.length)) {
        if (at("gpu", i)) {
          bot.wait = 2;
          return Object.assign(c, { use: true });
        }
        return Object.assign(c, steer(p, gpuSpot(i).x + 6, gpuSpot(i).y));
      }
    }
    // 3. Deliver what we carry to its home GPU tray, if it fits in memory there; otherwise the other GPU, otherwise shed.
    if (p.carry.length) {
      const r = p.carry[p.carry.length - 1];
      // A tray has room, or is full on an idle GPU (launch it, then drop), and the request fits in memory.
      const trayMem = (gpu) => gpu.tray.reduce((s, x) => s + (x ? SIM.memOf(x) : 0), 0);
      const launchable = (gpu) => gpu.state === "idle" && gpu.tray.some(Boolean);
      const fits = (i) => {
        const gpu = g.gpus[i];
        if (gpu.state === "crashed") return false;
        if (launchable(gpu) && (!gpu.tray.includes(null) || trayMem(gpu) + SIM.memOf(r) > SIM.RULES.gpuMemory)) return true;
        return gpu.tray.includes(null) && trayMem(gpu) + SIM.memOf(r) <= SIM.RULES.gpuMemory;
      };
      let target = home[r.prefix];
      if (!fits(target)) target = g.gpus.findIndex((_, i) => fits(i));
      if (target < 0 || r.deadline - g.t < 6) {
        if (at("bin")) {
          bot.wait = 2;
          return Object.assign(c, { grab: true });
        }
        return Object.assign(c, steer(p, g.map.bin.x + g.map.bin.w / 2, g.map.bin.y - 18));
      }
      const tg = g.gpus[target];
      if (at("gpu", target) && launchable(tg) && (!tg.tray.includes(null) || trayMem(tg) + SIM.memOf(r) > SIM.RULES.gpuMemory)) {
        bot.wait = 2;
        return Object.assign(c, { use: true });
      }
      if (at("gpu", target)) {
        bot.wait = 2;
        return Object.assign(c, { grab: true });
      }
      return Object.assign(c, steer(p, gpuSpot(target).x + 6, gpuSpot(target).y));
    }
    // 4. Pick up: the oldest waiting request (in co-op, each bot prefers its own GPU's prefixes), then more of the same home.
    const want = g.queue
      .map((r, i) => ({ r, i }))
      .filter((x) => x.r && (g.players.length === 1 || home[x.r.prefix] === index || g.queue.filter(Boolean).length > 5))
      .sort((a, b) => a.r.deadline - b.r.deadline)[0];
    if (!want) return Object.assign(c, steer(p, 200, 280));
    const slot = g.map.queueSlots[want.i];
    if (at("queue", want.i)) {
      bot.wait = 2;
      return Object.assign(c, { grab: true });
    }
    return Object.assign(c, steer(p, slot.x + 64, slot.y));
  };
  // After the first pick-up, grab more requests for the same GPU before leaving (up to 3).
  const base = bot.control;
  bot.control = function () {
    const p = g.players[index];
    if (p.carry.length && p.carry.length < SIM.RULES.carry && bot.wait === 0 && p.focus && p.focus.kind === "queue") {
      const homeOf = home[p.carry[0].prefix];
      // Prefer the same home GPU; when the queue is long, take anything (it gets sorted at the trays).
      const busy = g.queue.filter(Boolean).length >= 4;
      const more = g.queue.map((r, i) => ({ r, i })).filter((x) => x.r && (busy || home[x.r.prefix] === homeOf)).sort((a, b) => Math.abs(g.map.queueSlots[a.i].y - p.y) - Math.abs(g.map.queueSlots[b.i].y - p.y));
      if (more.length) {
        const slot = g.map.queueSlots[more[0].i];
        if (p.focus.index === more[0].i) {
          bot.wait = 2;
          return { x: 0, y: 0, grab: true, use: false, useHeld: false };
        }
        const dy = slot.y - p.y;
        return { x: (slot.x + 64 - p.x) / 60, y: Math.sign(dy) * Math.min(1, Math.abs(dy) / 20), grab: false, use: false, useHeld: false };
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
    check(++guard < 60 * (shift.duration + 5), "the shift did not end");
  }
  const r = SIM.results(g);
  const s = g.stats;
  // Every request that arrived ends in exactly one outcome.
  const outcomes = s.onTime + s.late + s.timeout + s.rejected + s.shed + s.unfinished;
  check(outcomes === s.arrived, `books do not balance: ${JSON.stringify({ arrived: s.arrived, onTime: s.onTime, late: s.late, timeout: s.timeout, rejected: s.rejected, shed: s.shed, unfinished: s.unfinished, lost: s.lost })}`);
  return r;
}

const summary = [];
for (const shift of SHIFTS) {
  for (const players of [1, 2]) {
    const runs = [1, 2, 3, 4, 5].map((seed) => play(shift, players, seed));
    const avg = (k) => runs.reduce((s, r) => s + r[k], 0) / runs.length;
    const line = `${shift.id} ${players}p: SLO ${(avg("goodput") * 100).toFixed(0)}%, stars ${avg("stars").toFixed(1)}, batch ${avg("avgBatch").toFixed(1)}, hits ${(avg("hitRate") * 100).toFixed(0)}%, arrived ${avg("arrived").toFixed(0)}, timeouts ${avg("timeout").toFixed(1)}, shed ${avg("shed").toFixed(1)}, OOM ${avg("oom").toFixed(1)}`;
    summary.push(line);
    if (verbose) console.log(line);
    check(avg("stars") >= 1, `${shift.id} ${players}p: the bot earned no stars (${line})`);
    check(avg("goodput") < 0.99, `${shift.id} ${players}p: too easy, the bot met the SLO on everything (${line})`);
  }
}

// An over-full batch crashes the GPU, the requests come back as retries, and a restart brings it back cold.
{
  const g = SIM.create(SHIFTS[0], { players: 1, seed: 7 });
  const gpu = g.gpus[0];
  const req = (long, prefix) => ({ id: 900 + Math.random(), prefix, long, born: 0, deadline: 999, patience: 999, retry: false });
  gpu.cache = ["support"];
  gpu.tray = [req(true, "legal"), req(false, "support"), req(false, "support"), req(false, "code")];
  g.queue.fill(null);
  check(SIM.launch(g, gpu, 0), "launch failed");
  check(gpu.oom && gpu.mem === 11, "11 GB on a 10 GB GPU should be flagged as out of memory");
  for (let i = 0; i < 120; i++) SIM.step(g, 1 / 60, []);
  check(gpu.state === "crashed" && gpu.cache.length === 0, "the GPU should crash and lose its cache");
  check(g.queue.filter((r) => r && r.retry).length === 4, "the crashed batch should come back as retries");
  const p = g.players[0];
  p.x = g.map.gpus[0].spot.x + 6;
  p.y = g.map.gpus[0].spot.y;
  for (let i = 0; i < 60 * 3 && gpu.state === "crashed"; i++) SIM.step(g, 1 / 60, [{ x: 0, y: 0, use: i === 0, useHeld: true }]);
  check(gpu.state === "idle", "holding use should restart the GPU");
  // Prefix-cache hits: same prefix twice in one batch, one of them already cached.
  gpu.cache = ["code"];
  gpu.tray = [req(false, "code"), req(false, "support"), req(false, "support"), null];
  SIM.launch(g, gpu, 0);
  check(gpu.batch.map((r) => r.hit).join() === "true,false,true", "prefix-cache hits are wrong");
  check(Math.abs(gpu.prefill - (0.2 + 0.8 + 0.2)) < 1e-9, `prefill time is wrong: ${gpu.prefill}`);
}

// ------------------------------------------------------------ part 2: the engine with a stub DOM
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
    getContext: () => ctx2d, focus: noop, setAttribute: noop, addEventListener: noop, setPointerCapture: noop,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    classList: { add: noop, remove: noop, toggle: noop },
    querySelector: (sel) => queryAll(el, sel)[0] || null,
    querySelectorAll: (sel) => queryAll(el, sel),
  };
  return el;
}
// A tiny selector engine over innerHTML: enough for [data-go], [data-go="x"], .class, [autofocus] and [data-touch].
// The child elements parsed from one innerHTML keep their identity, so handlers set on them stay set.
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
  if (sel === "[data-touch]") return node.dataset.touch != null;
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
    addEventListener: (type, fn) => (listeners[type] = listeners[type] || []).push(fn),
    currentScript: null,
  },
  localStorage: { getItem: (k) => (k in storage ? storage[k] : null), setItem: (k, v) => (storage[k] = String(v)) },
  navigator: {},
  matchMedia: () => ({ matches: false }),
  requestAnimationFrame: (fn) => frames.push(fn),
  setTimeout: (fn) => fn(),
  devicePixelRatio: 1,
};
context.window = context;
context.addEventListener = (type, fn) => (listeners[type] = listeners[type] || []).push(fn);
vm.createContext(context);
for (const src of scripts) {
  let code = fs.readFileSync(path.join(root, src), "utf8");
  if (src.endsWith("engine.js")) {
    code = code.replace(/\n  boot\(\);\n\}\)\(\);\s*$/, `
  window.__test = { startShift, renderTitle, renderHow, renderManual, renderBriefing, renderReview, pause, resume, finishShift,
    getGame: () => game, getMode: () => mode, setMode: (m) => (mode = m) };
  boot();
})();`);
    check(code.includes("__test"), "smoke-test: cannot find the boot call in engine.js");
  }
  vm.runInContext(code, context, { filename: src });
}
const t = context.__test;
const screen = elements.screen;
const click = (go) => {
  const el = screen.querySelector(`[data-go="${go}"]`);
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
runFrames(5);
check(screen.innerHTML.includes("PEAK"), "the title screen did not render");
click("how");
click("back");
click("manual");
t.renderManual("prefix-cache");
click("back");
click("back");
click("coop");
click("start");
check(t.getMode() === "countdown", "the shift did not start");
const key = (type, code) => (listeners[type] || []).forEach((fn) => fn({ code, key: code, preventDefault: noop, target: { tagName: "BODY" } }));
runFrames(60 * 4);
check(t.getMode() === "play", "the countdown did not end");
key("keydown", "KeyD");
key("keydown", "ArrowLeft");
runFrames(60 * 6);
key("keyup", "KeyD");
key("keyup", "ArrowLeft");
check(t.getGame().t > 5, "time did not advance");
key("keydown", "Escape");
check(t.getMode() === "paused", "Esc did not pause");
click("resume");
check(t.getMode() === "play", "resume failed");
// Jump to the end of the shift.
const g = t.getGame();
g.t = g.shift.duration - 0.05;
runFrames(10);
check(t.getMode() === "done", "the shift did not end");
check(screen.innerHTML.includes("Shift report"), "no shift report");
check(JSON.parse(storage["peakload.v1"]).shifts["launch-day"], "the result was not saved");
click("review");
for (let i = 0; i < SHIFTS[0].review.length; i++) {
  screen.querySelectorAll(".opt")[0].onclick();
  click("next");
}
check(/Review: \d\/3/.test(screen.innerHTML), "the review did not finish");
click("title");
runFrames(5);

console.log(`${verbose ? "" : summary.join("\n") + "\n"}Smoke test passed: ${SHIFTS.length} shift(s), bot runs solo and co-op, OOM and cache rules, engine menus and a shift.`);
