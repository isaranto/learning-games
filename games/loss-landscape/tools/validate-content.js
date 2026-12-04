#!/usr/bin/env node
// Validate content packs for Loss Landscape.
// Usage: node tools/validate-content.js js/content/chapter1.js [more packs...]
// With no arguments, the script checks every file in js/content/.
// The script exits with code 1 when it finds an error.
"use strict";

const fs = require("fs");
const path = require("path");

const REGIONS = new Set(["theory", "data", "infra", "liftwing", "boss"]);
const TYPES = new Set(["mcq", "estimate", "bug", "order", "incident"]);
// A correct option longer than this factor times the longest wrong option is a giveaway.
const MAX_OPTION_LENGTH_RATIO = 1.25;

const contentDir = path.join(__dirname, "..", "js", "content");
const packPaths = process.argv.length > 2
  ? process.argv.slice(2).map((p) => path.resolve(p))
  : fs.readdirSync(contentDir).filter((f) => f.endsWith(".js")).sort().map((f) => path.join(contentDir, f));

global.window = {};
for (const packPath of packPaths) require(packPath);

const errors = [];
const warnings = [];
const levelIds = new Set();
const chapterIds = new Set();

function requireText(value, where) {
  if (typeof value !== "string" || !value.trim()) errors.push(`${where}: missing text`);
}

function checkIncident(challenge, where) {
  if (!challenge.steps || !challenge.steps[challenge.start]) {
    errors.push(`${where}: start step "${challenge.start}" not found`);
    return;
  }
  for (const [stepId, step] of Object.entries(challenge.steps)) {
    requireText(step.text, `${where} step ${stepId}.text`);
    if (!Array.isArray(step.terminal)) errors.push(`${where} step ${stepId}: terminal must be an array`);
    if (!Array.isArray(step.choices) || step.choices.length < 2) errors.push(`${where} step ${stepId}: needs at least 2 choices`);
    for (const choice of step.choices || []) {
      requireText(choice.label, `${where} step ${stepId} choice.label`);
      requireText(choice.feedback, `${where} step ${stepId} choice.feedback`);
      if (!(choice.cost >= 0)) errors.push(`${where} step ${stepId}: cost must be >= 0`);
      if (choice.next !== "end" && !challenge.steps[choice.next]) errors.push(`${where} step ${stepId}: next "${choice.next}" not found`);
    }
  }
  // Find cycles, and the cheapest and the most expensive path to "end".
  const visiting = new Set();
  const memo = {};
  const walk = (stepId) => {
    if (stepId === "end") return { best: 0, worst: 0 };
    if (memo[stepId]) return memo[stepId];
    if (visiting.has(stepId)) throw new Error(`${where}: cycle through step "${stepId}"`);
    visiting.add(stepId);
    const costs = challenge.steps[stepId].choices.map((c) => {
      const rest = walk(c.next);
      return { best: c.cost + rest.best, worst: c.cost + rest.worst };
    });
    visiting.delete(stepId);
    memo[stepId] = { best: Math.min(...costs.map((c) => c.best)), worst: Math.max(...costs.map((c) => c.worst)) };
    return memo[stepId];
  };
  try {
    const totals = walk(challenge.start);
    if (totals.best > 20) warnings.push(`${where}: best path costs ${totals.best}%, so "Zero Downtime" (>= 80% left) is out of reach`);
    if (totals.worst < challenge.budget) warnings.push(`${where}: worst path costs ${totals.worst}%, so the player can never breach the SLO`);
    return totals;
  } catch (e) {
    errors.push(e.message);
  }
}

for (const chapter of window.LL_CHAPTERS || []) {
  const chapterWhere = `chapter ${chapter.id}`;
  if (chapterIds.has(chapter.id)) errors.push(`${chapterWhere}: duplicate chapter id`);
  chapterIds.add(chapter.id);
  requireText(chapter.title, `${chapterWhere}.title`);
  if (!Array.isArray(chapter.intro) || !chapter.intro.length) errors.push(`${chapterWhere}: intro dialog missing`);
  const counts = { challenges: 0, types: {} };
  const bosses = chapter.levels.filter((l) => l.boss);
  if (bosses.length !== 1) errors.push(`${chapterWhere}: needs exactly one boss level`);

  for (const level of chapter.levels) {
    const levelWhere = `${level.id}`;
    if (levelIds.has(level.id)) errors.push(`${levelWhere}: duplicate level id`);
    levelIds.add(level.id);
    if (!REGIONS.has(level.region)) errors.push(`${levelWhere}: unknown region "${level.region}"`);
    requireText(level.title, `${levelWhere}.title`);
    if (!Array.isArray(level.requires)) errors.push(`${levelWhere}: requires must be an array`);

    level.challenges.forEach((c, i) => {
      const where = `${level.id}#${i}`;
      counts.challenges++;
      counts.types[c.type] = (counts.types[c.type] || 0) + 1;
      if (!TYPES.has(c.type)) errors.push(`${where}: unknown type "${c.type}"`);
      if (!(Number.isInteger(c.difficulty) && c.difficulty >= 1 && c.difficulty <= 5)) errors.push(`${where}: difficulty must be 1-5`);
      requireText(c.explain, `${where}.explain`);
      if (!c.source || !/^https:\/\//.test(c.source.url || "") || !c.source.title) errors.push(`${where}: source needs a title and an https url`);
      if (c.type !== "incident") requireText(c.prompt, `${where}.prompt`);

      if (c.type === "mcq") {
        if (!Array.isArray(c.options) || c.options.length < 3) errors.push(`${where}: needs at least 3 options`);
        else if (!(Number.isInteger(c.answer) && c.answer >= 0 && c.answer < c.options.length)) errors.push(`${where}: answer index out of range`);
        else {
          const lengths = c.options.map((o) => o.length);
          const longestWrong = Math.max(...lengths.filter((_, j) => j !== c.answer));
          if (lengths[c.answer] > longestWrong * MAX_OPTION_LENGTH_RATIO) {
            errors.push(`${where}: correct option is ${lengths[c.answer]} chars, longest wrong is ${longestWrong}. Balance the lengths.`);
          }
        }
      }
      if (c.type === "estimate") {
        if (!(c.answer > 0)) errors.push(`${where}: answer must be > 0`);
        if (!(c.tolerance > 1)) errors.push(`${where}: tolerance must be > 1`);
        requireText(c.unit, `${where}.unit`);
      }
      if (c.type === "bug") {
        if (!Array.isArray(c.lines) || !(Number.isInteger(c.answer) && c.answer >= 0 && c.answer < c.lines.length)) errors.push(`${where}: answer line out of range`);
        else console.log(`  ${where} bug line ${c.answer + 1}: ${c.lines[c.answer].trim()}`);
      }
      if (c.type === "order" && (!Array.isArray(c.steps) || c.steps.length < 3)) errors.push(`${where}: needs at least 3 steps`);
      if (c.type === "incident") {
        if (!(c.budget > 0)) errors.push(`${where}: budget must be > 0`);
        requireText(c.title, `${where}.title`);
        const totals = checkIncident(c, where);
        if (totals) console.log(`  ${where} incident path cost: best ${totals.best}%, worst ${totals.worst}%`);
      }
    });
  }
  const typeSummary = Object.entries(counts.types).map(([t, n]) => `${t} ${n}`).join(", ");
  console.log(`${chapter.id}: ${chapter.levels.length} levels, ${counts.challenges} challenges (${typeSummary})`);
}

// ---- Debug Dojo scenarios
const dojoDir = path.join(__dirname, "..", "js", "dojo");
if (process.argv.length <= 2 && fs.existsSync(dojoDir)) {
  for (const f of fs.readdirSync(dojoDir).filter((f) => f.endsWith(".js")).sort()) require(path.join(dojoDir, f));
}
const scenarioIds = new Set();
for (const scenario of window.LL_DOJO || []) {
  const where = `dojo ${scenario.id}`;
  if (scenarioIds.has(scenario.id)) errors.push(`${where}: duplicate id`);
  scenarioIds.add(scenario.id);
  for (const field of ["title", "brief", "explain", "teaser"]) requireText(scenario[field], `${where}.${field}`);
  if (!REGIONS.has(scenario.track)) errors.push(`${where}: unknown track "${scenario.track}"`);
  if (!(Number.isInteger(scenario.difficulty) && scenario.difficulty >= 1 && scenario.difficulty <= 5)) errors.push(`${where}: difficulty must be 1-5`);
  if (scenario.unlockAfter && !chapterIds.has(scenario.unlockAfter)) errors.push(`${where}: unlockAfter "${scenario.unlockAfter}" is not a chapter id`);
  if (!scenario.source || !/^https:\/\//.test(scenario.source.url || "")) errors.push(`${where}: source needs an https url`);
  const objectiveIds = new Set((scenario.objectives || []).map((o) => o.id));
  if (!objectiveIds.size) errors.push(`${where}: needs objectives`);
  const completed = new Set();
  const noteComplete = (ids, from) => {
    for (const id of [].concat(ids || [])) {
      if (!objectiveIds.has(id)) errors.push(`${where}: ${from} completes unknown objective "${id}"`);
      completed.add(id);
    }
  };
  (scenario.commands || []).forEach((c, i) => {
    try {
      new RegExp(c.match);
    } catch (e) {
      errors.push(`${where}: command #${i} has a bad regex: ${e.message}`);
    }
    noteComplete(c.complete, `command #${i}`);
  });
  (scenario.fileRules || []).forEach((r, i) => {
    if (!scenario.files || !(r.file in scenario.files)) errors.push(`${where}: fileRule #${i} names unknown file "${r.file}"`);
    noteComplete(r.complete, `fileRule #${i}`);
  });
  for (const id of objectiveIds) if (!completed.has(id)) errors.push(`${where}: nothing completes objective "${id}"`);
  if (!Array.isArray(scenario.solution) || !scenario.solution.length) errors.push(`${where}: needs a solution`);
  if (!Array.isArray(scenario.hints) || !scenario.hints.length) warnings.push(`${where}: has no hints`);
  console.log(`${scenario.id}: ${(scenario.commands || []).length} commands, ${objectiveIds.size} objectives, tier ${scenario.difficulty}`);
}

for (const w of warnings) console.log("WARN  " + w);
for (const e of errors) console.log("ERROR " + e);
console.log(errors.length ? `${errors.length} error(s)` : "OK");
process.exit(errors.length ? 1 : 0);
