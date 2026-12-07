#!/usr/bin/env node
// Validate Gradient Travel's content, then play every case with the real simulation:
// - each round's broken run must fail the way its cause says (and not reach the goal);
// - each right fix must reach the goal, or the next round's problem when the run continues;
// - each wrong fix must not.
// Usage: node tools/validate-content.js
"use strict";

const { load, play } = require("./solve.js");

const ctx = load();
const CORE = ctx.GT_CORE;
const LEVELS = ctx.GT_LEVELS;
const CHAPTERS = ctx.GT_CHAPTERS;
const MANUAL = ctx.GT_MANUAL;
const CAUSES = ctx.GT_CAUSES;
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

// ------------------------------------------------------------ causes
const DIAGNOSES = ["diverged", "zigzag", "slow", "stuck", "plateau", "bouncing", "overfit"];
Object.entries(CAUSES || {}).forEach(([id, c]) => {
  const where = `cause ${id}`;
  ["label", "looks"].forEach((k) => text(c[k]) || fail(where, `missing ${k}`));
  if (!Array.isArray(c.shows) || !c.shows.length || !c.shows.every((d) => DIAGNOSES.includes(d))) fail(where, "shows must list diagnoses");
});

// ------------------------------------------------------------ levels
const TERMS = { bowl: ["x", "y", "a"], well: ["x", "y", "d", "w"], mesa: ["x", "y", "h", "s"], cliff: ["dir", "at", "h", "w"], slope: ["dir", "g"], ripple: ["a", "k"] };
const onMap = (p) => Array.isArray(p) && p[0] >= CORE.BOUNDS.x0 && p[0] <= CORE.BOUNDS.x1 && p[1] >= CORE.BOUNDS.y0 && p[1] <= CORE.BOUNDS.y1;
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
  if (!onMap(l.start)) fail(where, "start is off the map");
  if (!(l.budget > 0)) fail(where, "budget must be positive");
  if (!(l.noise >= 0)) fail(where, "noise must be >= 0");
  if (!Number.isInteger(l.seed)) fail(where, "seed must be an integer");
  if (!(l.goal > 0.02)) fail(where, "goal must be a validation loss above 0.02 (the floor of every map)");
  (l.terrain || []).forEach((t, k) => {
    if (!TERMS[t.t]) return fail(where, `terrain[${k}] unknown type ${t.t}`);
    TERMS[t.t].forEach((f) => (typeof t[f] === "number" ? 0 : fail(where, `terrain[${k}] ${t.t} needs ${f}`)));
    if (t.only && t.only !== "train" && t.only !== "val") fail(where, `terrain[${k}] only must be train or val`);
  });
  if (l.spikes && !(l.spikes.size > 0 && l.spikes.at.length === l.spikes.dir.length && l.spikes.at.every((f) => f >= 0 && f < 1))) fail(where, "bad spikes");
  (l.clues || []).forEach((c, k) => {
    if (c.text != null ? !text(c.text) : !((c.curv && onMap(c.curv)) || (c.slope && onMap(c.slope))) || !text(c.label)) fail(where, `clue ${k} needs text, or a label and a point on the map`);
  });
  if (!Array.isArray(l.rounds) || !l.rounds.length) return fail(where, "needs rounds");
  if (!l.rounds[0].config) fail(where, "the first round needs a config: the whole setup");
  l.rounds.forEach((r, k) => {
    const w = `${where} round ${k + 1}`;
    Object.entries(r.config || {}).forEach(([key, v]) => {
      if (!CORE.KNOBS[key]) fail(w, `unknown knob ${key}`);
      else if (!CORE.KNOBS[key].values.includes(v)) fail(w, `${key}=${v} is not a value the knob can take`);
    });
    if (r.story != null && !text(r.story)) fail(w, "empty story");
    text(r.explain) || fail(w, "missing explain");
    if (!CAUSES[r.cause]) fail(w, `unknown cause ${r.cause}`);
    if (!Array.isArray(r.causes) || r.causes.length < 2 || r.causes.length > 4 || !r.causes.includes(r.cause)) fail(w, "causes must list 2 to 4 choices, including the cause");
    (r.causes || []).forEach((c) => CAUSES[c] || fail(w, `unknown cause choice ${c}`));
    if (new Set(r.causes).size !== (r.causes || []).length) fail(w, "duplicate cause choices");
    if (!Array.isArray(r.fixes) || r.fixes.length < 2 || r.fixes.length > 4) fail(w, "needs 2 to 4 fixes");
    if (!(r.fixes || []).some((f) => f.right)) fail(w, "no right fix");
    if (!(r.fixes || []).some((f) => !f.right)) fail(w, "no wrong fix");
    (r.fixes || []).forEach((f, j) => {
      if (!f.set || !Object.keys(f.set).length) fail(w, `fix ${j} changes nothing`);
      Object.entries(f.set || {}).forEach(([key, v]) => {
        if (!CORE.KNOBS[key]) fail(w, `fix ${j}: unknown knob ${key}`);
        else if (!CORE.KNOBS[key].values.includes(v)) fail(w, `fix ${j}: ${key}=${v} is not a value the knob can take`);
      });
      text(f.why) || fail(w, `fix ${j} needs a why`);
      if (typeof f.right !== "boolean") fail(w, `fix ${j}: right must be true or false`);
    });
  });
});

if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\n${errors.length} problem(s) in the content.`);
  process.exit(1);
}

// ------------------------------------------------------------ play every case
const lines = [];
LEVELS.forEach((l, i) => {
  const rounds = play(CORE, CAUSES, l);
  rounds.forEach((p, k) => p.problems.forEach((m) => fail(`level ${i + 1} ${l.id} round ${k + 1}`, m)));
  lines.push(`  ${String(i + 1).padStart(2)} ${l.id.padEnd(14)} ${rounds.map((p) => `${p.round.cause} (${p.broken.diagnosis})`).join(" → ")}`);
});
if (errors.length) {
  console.error(errors.join("\n"));
  console.error(`\n${errors.length} problem(s) in the cases.`);
  process.exit(1);
}
console.log(lines.join("\n"));
console.log(`Content OK: ${LEVELS.length} cases in ${CHAPTERS.length} chapters, ${MANUAL.length} manual entries. Every broken run fails as its cause says; every right fix works and every wrong one does not.`);
