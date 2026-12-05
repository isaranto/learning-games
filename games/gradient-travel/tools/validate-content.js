#!/usr/bin/env node
// Validate Gradient Travel's content, then solve every level by searching the knob values:
// - the default settings must not earn a star (the player has something to do);
// - some settings must earn three stars (the level is fair);
// - without the level's new knob, three stars must be out of reach (the level teaches that knob).
// Usage: node tools/validate-content.js
"use strict";

const { load, solve } = require("./solve.js");

const ctx = load();
const CORE = ctx.GT_CORE;
const LEVELS = ctx.GT_LEVELS;
const CHAPTERS = ctx.GT_CHAPTERS;
const MANUAL = ctx.GT_MANUAL;
const errors = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);
const text = (v) => typeof v === "string" && v.trim().length > 0;

// ------------------------------------------------------------ manual
const manualIds = new Set();
MANUAL.forEach((m, i) => {
  const where = `manual[${i}] ${m.id}`;
  if (!/^[a-z0-9-]+$/.test(m.id || "")) fail(where, "bad id");
  if (manualIds.has(m.id)) fail(where, "duplicate id");
  manualIds.add(m.id);
  ["title", "glyph", "summary"].forEach((k) => text(m[k]) || fail(where, `missing ${k}`));
  if (!Array.isArray(m.body) || !m.body.length || !m.body.every(text)) fail(where, "body must be a list of paragraphs");
  if (!Array.isArray(m.sources) || !m.sources.length) fail(where, "needs at least one source");
  (m.sources || []).forEach((s) => {
    if (!text(s.title) || !/^https:\/\//.test(s.url || "")) fail(where, `bad source ${JSON.stringify(s)}`);
  });
});

// ------------------------------------------------------------ levels
const DIAGNOSES = ["diverged", "zigzag", "slow", "stuck", "plateau", "bouncing", "overfit"];
const TERMS = { bowl: ["x", "y", "a"], well: ["x", "y", "d", "w"], mesa: ["x", "y", "h", "s"], cliff: ["dir", "at", "h", "w"], slope: ["dir", "g"], ripple: ["a", "k"] };
const levelIds = new Set();
if (!Array.isArray(CHAPTERS) || !CHAPTERS.length) fail("chapters", "missing");
LEVELS.forEach((l, i) => {
  const where = `level ${i + 1} ${l.id}`;
  if (!/^[a-z0-9-]+$/.test(l.id || "")) fail(where, "bad id");
  if (levelIds.has(l.id)) fail(where, "duplicate id");
  levelIds.add(l.id);
  ["name", "intro", "lesson"].forEach((k) => text(l[k]) || fail(where, `missing ${k}`));
  if (!CHAPTERS[l.chapter]) fail(where, `unknown chapter ${l.chapter}`);
  if (i > 0 && l.chapter < LEVELS[i - 1].chapter) fail(where, "chapters must not go backwards");
  if (!manualIds.has(l.manual)) fail(where, `unknown manual entry ${l.manual}`);
  if (!Array.isArray(l.knobs) || !l.knobs.length) fail(where, "needs knobs");
  (l.knobs || []).forEach((k) => CORE.KNOBS[k] || fail(where, `unknown knob ${k}`));
  if (l.learn !== null && !(l.knobs || []).includes(l.learn)) fail(where, `learn knob ${l.learn} is not one of its knobs`);
  Object.entries(l.fixed || {}).forEach(([k, v]) => {
    if (!CORE.KNOBS[k]) fail(where, `unknown fixed knob ${k}`);
    else if (!CORE.KNOBS[k].values.includes(v)) fail(where, `fixed ${k}=${v} is not a value the knob can take`);
  });
  const [x, y] = l.start || [];
  if (!(x >= CORE.BOUNDS.x0 && x <= CORE.BOUNDS.x1 && y >= CORE.BOUNDS.y0 && y <= CORE.BOUNDS.y1)) fail(where, "start is off the map");
  if (!(l.budget > 0)) fail(where, "budget must be positive");
  if (!(l.noise >= 0)) fail(where, "noise must be >= 0");
  if (!Number.isInteger(l.seed)) fail(where, "seed must be an integer");
  if (!Array.isArray(l.stars) || l.stars.length !== 3 || !(l.stars[0] > l.stars[1] && l.stars[1] > l.stars[2] && l.stars[2] > 0.02)) fail(where, "stars must be 3 decreasing losses above 0.02");
  (l.terrain || []).forEach((t, k) => {
    if (!TERMS[t.t]) return fail(where, `terrain[${k}] unknown type ${t.t}`);
    TERMS[t.t].forEach((f) => (typeof t[f] === "number" ? 0 : fail(where, `terrain[${k}] ${t.t} needs ${f}`)));
    if (t.only && t.only !== "train" && t.only !== "val") fail(where, `terrain[${k}] only must be train or val`);
  });
  if (l.spikes && !(l.spikes.size > 0 && l.spikes.at.length === l.spikes.dir.length && l.spikes.at.every((f) => f >= 0 && f < 1))) fail(where, "bad spikes");
  Object.keys(l.hints || {}).forEach((k) => DIAGNOSES.includes(k) || fail(where, `hint for unknown diagnosis ${k}`));
  Object.values(l.hints || {}).forEach((h) => text(h) || fail(where, "empty hint"));
});
// The levels introduce knobs in order: a level only opens knobs introduced by it or earlier.
const seen = new Set();
LEVELS.forEach((l, i) => {
  if (l.learn) seen.add(l.learn);
  (l.knobs || []).forEach((k) => seen.has(k) || fail(`level ${i + 1} ${l.id}`, `opens ${k} before any level introduces it`));
});

if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\n${errors.length} problem(s) in the content.`);
  process.exit(1);
}

// ------------------------------------------------------------ solve every level
const fmt = (v) => (Number.isFinite(v) ? v.toFixed(3) : "∞");
const lines = [];
LEVELS.forEach((l, i) => {
  const where = `level ${i + 1} ${l.id}`;
  const s = solve(CORE, l, 4000);
  if (s.def.stars > 0) fail(where, `the default settings already earn ${s.def.stars} star(s) (validation ${fmt(s.def.result.val)})`);
  if (s.best.r.stars < 3) fail(where, `no settings earn three stars; best ${fmt(s.best.r.result.val)} with ${JSON.stringify(s.best.c)}`);
  if (l.learn && s.bestWithout.r.stars >= 3) fail(where, `three stars without touching ${l.learn}: ${JSON.stringify(s.bestWithout.c)}`);
  const share = s.counts[3] / s.total;
  if (share > 0.5) fail(where, `too easy: ${(share * 100).toFixed(0)}% of settings earn three stars`);
  lines.push(`  ${String(i + 1).padStart(2)} ${l.id.padEnd(14)} default ${fmt(s.def.result.val).padStart(6)} · best ${fmt(s.best.r.result.val)} · ★★★ in ${(share * 100).toFixed(1)}% of ${s.total} settings`);
});
if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\n${errors.length} problem(s) in the levels.`);
  process.exit(1);
}
console.log(lines.join("\n"));
console.log(`Content OK: ${LEVELS.length} levels in ${CHAPTERS.length} chapters, ${MANUAL.length} manual entries. Every level is solvable and needs its new knob.`);
