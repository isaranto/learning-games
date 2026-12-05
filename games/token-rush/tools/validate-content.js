#!/usr/bin/env node
// Check Token Rush content: stages, techniques, failure modes, stand-up questions and SEV-1 bosses.
// Usage: node tools/validate-content.js
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const context = { console };
context.window = context;
vm.createContext(context);
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
for (const [, src] of html.matchAll(/<script src="(js\/stages\/[^"?]+)(?:\?v=[^"]*)?"><\/script>/g)) {
  vm.runInContext(fs.readFileSync(path.join(root, src), "utf8"), context, { filename: src });
}

const stages = context.TR_STAGES || [];
const problems = [];
const fail = (where, message) => problems.push(`${where}: ${message}`);
const ids = new Set();
const unique = (where, id) => {
  if (!id) return fail(where, "missing id");
  if (ids.has(id)) fail(where, `duplicate id ${id}`);
  ids.add(id);
};
const checkSource = (where, source) => {
  if (source === undefined) return;
  if (!source.title || !/^https:\/\//.test(source.url || "")) fail(where, "a source needs a title and an https url");
};

if (stages.length !== 6) fail("stages", `expected 6 stages, found ${stages.length}`);
let terminalCount = 0;
let enemyCount = 0;
for (const stage of stages) {
  const where = `stage ${stage.id}`;
  unique(where, stage.id);
  for (const key of ["name", "subtitle", "intro"]) if (!stage[key]) fail(where, `missing ${key}`);
  const p = stage.palette || {};
  if (!/^#[0-9a-f]{6}$/i.test(p.accent || "")) fail(where, "palette.accent must be #rrggbb");
  if (!Array.isArray(p.sky) || p.sky.length !== 2 || !p.sky.every((c) => /^#[0-9a-f]{6}$/i.test(c))) fail(where, "palette.sky needs two #rrggbb colours");

  const techniques = stage.techniques || [];
  if (techniques.length !== 4) fail(where, "needs 4 techniques");
  techniques.forEach((t) => {
    unique(`${where} technique`, t.id);
    if (!t.name || !t.glyph || !t.desc || !/^#[0-9a-f]{6}$/i.test(t.color || "")) fail(`${where} technique ${t.id}`, "needs name, glyph, desc and a #rrggbb color");
  });
  const techIds = new Set(techniques.map((t) => t.id));

  const enemies = stage.enemies || [];
  if (enemies.length !== 4) fail(where, "needs 4 enemies");
  const countered = new Set();
  enemies.forEach((e) => {
    enemyCount++;
    const ew = `${where} enemy ${e.id}`;
    unique(ew, e.id);
    for (const key of ["name", "symptom", "note"]) if (!e[key]) fail(ew, `missing ${key}`);
    if (!techIds.has(e.counter)) fail(ew, `unknown counter ${e.counter}`);
    if (countered.has(e.counter)) fail(ew, `${e.counter} already counters another enemy`);
    countered.add(e.counter);
    checkSource(ew, e.source);
  });

  const terminals = stage.terminals || [];
  if (terminals.length < 5) fail(where, "needs at least 5 stand-up questions");
  terminals.forEach((t, i) => {
    terminalCount++;
    const tw = `${where} terminal ${i + 1}`;
    if (!t.q || !t.explain) fail(tw, "needs q and explain");
    if (!Array.isArray(t.options) || t.options.length !== 4 || new Set(t.options).size !== 4) fail(tw, "needs 4 different options");
    if (!Number.isInteger(t.answer) || t.answer < 0 || t.answer > 3) fail(tw, "answer out of range");
    checkSource(tw, t.source);
  });

  const boss = stage.boss || {};
  if (!boss.name || !boss.intro || !boss.outro) fail(where, "the boss needs name, intro and outro");
  if (!Array.isArray(boss.phases) || boss.phases.length !== 3) fail(where, "the boss needs 3 phases");
  else boss.phases.forEach((ph, i) => {
    if (!ph.symptom || !ph.taunt) fail(`${where} boss phase ${i + 1}`, "needs symptom and taunt");
    if (!techIds.has(ph.counter)) fail(`${where} boss phase ${i + 1}`, `unknown counter ${ph.counter}`);
  });
  // Three symptoms, three different fixes.
  if (Array.isArray(boss.phases) && new Set(boss.phases.map((ph) => ph.counter)).size !== boss.phases.length) fail(where, "each boss phase needs a different counter");
  // A ticket shows only the symptom, so two failure modes must not share one.
  if (new Set(enemies.map((e) => e.symptom)).size !== enemies.length) fail(where, "two failure modes share a symptom");

}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} problem(s).`);
  process.exit(1);
}
console.log(`Content OK: ${stages.length} stages, ${enemyCount} failure modes, ${terminalCount} stand-up questions.`);
