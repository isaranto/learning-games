#!/usr/bin/env node
// Play Gradient Travel's cases: run every round's broken setup and every fix, and check each does
// what the text says. Used by validate-content.js, and on its own to tune levels:
//   node tools/solve.js [level-id]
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

// The settings at the start of each round: the round's config over what the last right fix left.
// (A round with a config starts a fresh run from the case's setup; one without continues the run.)
function roundSettings(level) {
  const out = [];
  let s = {};
  level.rounds.forEach((round, i) => {
    s = Object.assign({}, s, round.config || {});
    out.push(Object.assign({}, s));
    const right = (round.fixes || []).find((f) => f.right);
    if (right) s = Object.assign({}, s, right.set);
  });
  return out;
}

// Play a level. Returns, per round: the broken run, every fix's run, and the problems found.
function play(core, causes, level) {
  const starts = roundSettings(level);
  return level.rounds.map((round, i) => {
    const problems = [];
    const broken = core.run(level, starts[i]);
    const cause = causes[round.cause];
    if (!cause) problems.push(`unknown cause ${round.cause}`);
    else if (!cause.shows.includes(broken.diagnosis)) problems.push(`the broken run is "${broken.diagnosis}", not one of ${cause.shows.join("/")} for ${round.cause}`);
    if (broken.ok) problems.push("the broken run already reaches the goal");
    if (round.cause === "spike" && !broken.path.some((q) => q.spike)) problems.push("a spike cause, but no lightning struck");
    const next = level.rounds[i + 1];
    const continues = next && !next.config;
    const fixes = (round.fixes || []).map((fix) => {
      const r = core.run(level, Object.assign({}, starts[i], fix.set));
      let good = r.ok;
      if (continues) good = !r.ok && causes[next.cause] && causes[next.cause].shows.includes(r.diagnosis) && (next.cause !== "spike" || r.path.some((q) => q.spike));
      if (fix.right && !good) problems.push(`right fix ${JSON.stringify(fix.set)} gives "${r.diagnosis}" (val ${fmt(r.result.val)})${continues ? `, not the next problem ${next.cause}` : ", not the goal"}`);
      if (!fix.right && r.ok) problems.push(`wrong fix ${JSON.stringify(fix.set)} reaches the goal (val ${fmt(r.result.val)})`);
      if (!fix.right && continues && good) problems.push(`wrong fix ${JSON.stringify(fix.set)} also leads to the next problem`);
      return { fix, r };
    });
    return { round, settings: starts[i], broken, fixes, problems };
  });
}
const fmt = (v) => (Number.isFinite(v) ? v.toFixed(3) : "NaN");

module.exports = { load, play, roundSettings };

if (require.main === module) {
  const ctx = load();
  const core = ctx.GT_CORE;
  const only = process.argv[2];
  for (const level of ctx.GT_LEVELS) {
    if (only && level.id !== only) continue;
    console.log(`${level.id} (goal ${level.goal})`);
    (level.clues || []).forEach((c) => {
      if (c.curv) {
        const [hi, lo] = core.curvature(level, c.curv[0], c.curv[1]);
        console.log(`  clue ${c.label}: curvature ${hi.toFixed(3)} / ${lo.toFixed(3)} → stable below ${(2 / hi).toFixed(3)}`);
      }
      if (c.slope) {
        core.prepare(level);
        const [gx, gy] = core.grad(level.train, c.slope[0], c.slope[1]);
        console.log(`  clue ${c.label}: slope ${Math.hypot(gx, gy).toFixed(3)}`);
      }
    });
    play(core, ctx.GT_CAUSES, level).forEach((p, i) => {
      const d = (r) => `${r.diagnosis.padEnd(9)} val ${fmt(r.result.val).padStart(7)} steps ${r.steps}${r.diverged > 0 ? ` div@${r.diverged}` : ""}`;
      console.log(`  round ${i + 1} ${JSON.stringify(p.settings)} → ${d(p.broken)}`);
      p.fixes.forEach((f) => console.log(`    ${f.fix.right ? "✓" : "✗"} ${JSON.stringify(f.fix.set).padEnd(36)} → ${d(f.r)}`));
      p.problems.forEach((m) => console.log(`    !! ${m}`));
    });
  }
}
