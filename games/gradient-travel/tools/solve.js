#!/usr/bin/env node
// Solve Gradient Travel levels by searching the knob values. Used by validate-content.js, and on its
// own to tune levels: node tools/solve.js [level-id]
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

function load() {
  const root = path.join(__dirname, "..");
  const context = { console, Math };
  context.window = context;
  vm.createContext(context);
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  for (const [, src] of html.matchAll(/<script src="(js\/(?:core\.js|content\/[^"?]+))(?:\?v=[^"]*)?"><\/script>/g)) {
    vm.runInContext(fs.readFileSync(path.join(root, src), "utf8"), context, { filename: src });
  }
  return context;
}

// Every combination of the given knobs' values (sampled when there are too many).
function combos(core, knobs, limit) {
  let list = [{}];
  for (const k of knobs) {
    const next = [];
    for (const c of list) for (const v of core.KNOBS[k].values) next.push(Object.assign({}, c, { [k]: v }));
    list = next;
  }
  if (list.length > limit) {
    let seed = 42;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    list = list.slice(0, limit);
  }
  return list;
}

// Search the level: the best result, the best without the level's new knob, and the default.
function solve(core, level, limit) {
  const all = combos(core, level.knobs, limit || 30000);
  let best = null;
  let bestWithout = null;
  const counts = [0, 0, 0, 0];
  const learnDefault = core.settingsFor(level, {})[level.learn];
  for (const c of all) {
    const r = core.run(level, c);
    counts[r.stars]++;
    if (!best || r.result.val < best.r.result.val) best = { c, r };
    if (c[level.learn] === learnDefault && (!bestWithout || r.result.val < bestWithout.r.result.val)) bestWithout = { c, r };
  }
  const def = core.run(level, {});
  return { best, bestWithout, def, counts, total: all.length };
}

module.exports = { load, solve, combos };

if (require.main === module) {
  const ctx = load();
  const core = ctx.GT_CORE;
  const only = process.argv[2];
  for (const level of ctx.GT_LEVELS) {
    if (only && level.id !== only) continue;
    const s = solve(core, level, Number(process.env.LIMIT) || 30000);
    const fmt = (x) => (Number.isFinite(x) ? x.toFixed(3) : "∞");
    console.log(`${level.id.padEnd(13)} stars ${level.stars.join("/")} | default ${fmt(s.def.result.val)} (${s.def.diagnosis}) | best ${fmt(s.best.r.result.val)} ${JSON.stringify(s.best.c)} | without ${level.learn}: ${fmt(s.bestWithout.r.result.val)} ${JSON.stringify(s.bestWithout.c)} | combos by stars ${s.counts.join("/")} of ${s.total}`);
  }
}
