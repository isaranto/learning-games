#!/usr/bin/env node
// Check Token Rush content: stages, techniques, enemies, terminals, bosses and levels.
// For each level it also checks, with a simple model of the jump (3 tiles up, 4 across),
// that the finish, every terminal and every checkpoint can be reached from the start.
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
for (const [, src] of html.matchAll(/<script src="(js\/(?:levels\.js|stages\/[^"]+))"><\/script>/g)) {
  vm.runInContext(fs.readFileSync(path.join(root, src), "utf8"), context, { filename: src });
}

const stages = context.TR_STAGES || [];
const LEVELS = context.TR_LEVELS;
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

// Segments: 17 rows, all the same width.
for (const [id, segment] of Object.entries(LEVELS.SEGMENTS)) {
  if (segment.rows.length !== LEVELS.ROWS) fail(`segment ${id}`, `has ${segment.rows.length} rows`);
  segment.rows.forEach((row, y) => row.length !== segment.width && fail(`segment ${id}`, `row ${y} is ${row.length} wide, not ${segment.width}`));
}

// Can the player get from the start to a tile? A coarse model of walking, falling and jumping.
const JUMP_UP = 3;
const JUMP_ACROSS = 4;
function reachable(level) {
  const { tiles, width, height } = level;
  const at = (x, y) => (x < 0 || x >= width ? "#" : y < 0 ? " " : y >= height ? " " : tiles[y][x]);
  // The gate counts as open: the boss is beaten by the time the player gets there.
  const solid = (c) => c === "#";
  const free = (x, y) => !solid(at(x, y)) && at(x, y) !== "^";
  const stands = (x, y) => y < height - 1 && free(x, y) && (solid(at(x, y + 1)) || at(x, y + 1) === "=");
  // Fall from (x, y) until standing. Returns the standing tile, or null for a pit or spikes.
  const land = (x, y) => {
    for (let yy = y; yy < height; yy++) {
      if (at(x, yy) === "^") return null;
      if (solid(at(x, yy))) return null;
      if (stands(x, yy)) return [x, yy];
    }
    return null;
  };
  const seen = new Set();
  const start = land(level.player.x, level.player.y);
  const queue = start ? [start] : [];
  const key = ([x, y]) => `${x},${y}`;
  while (queue.length) {
    const [x, y] = queue.shift();
    if (seen.has(key([x, y]))) continue;
    seen.add(key([x, y]));
    const push = (p) => p && !seen.has(key(p)) && queue.push(p);
    for (const dx of [-1, 1]) if (free(x + dx, y)) push(land(x + dx, y));
    // Jumps: rise up to JUMP_UP tiles while the head is clear, then move across and land.
    let top = y;
    while (top > y - JUMP_UP && free(x, top - 1)) top--;
    for (let peak = y; peak >= top; peak--) {
      for (const dir of [-1, 1]) {
        for (let dx = 1; dx <= JUMP_ACROSS + (y - peak < 2 ? 1 : 0); dx++) {
          const nx = x + dir * dx;
          let blocked = false;
          for (let s = 1; s <= dx; s++) if (!free(x + dir * s, peak)) blocked = true;
          if (blocked) break;
          if (stands(nx, peak)) push([nx, peak]);
          else push(land(nx, peak));
        }
      }
    }
  }
  return (x, y) => {
    const spot = land(x, y);
    return !!spot && seen.has(key(spot));
  };
}

if (stages.length !== 6) fail("stages", `expected 6 stages, found ${stages.length}`);
let terminalCount = 0;
let enemyCount = 0;
for (const stage of stages) {
  const where = `stage ${stage.id}`;
  unique(where, stage.id);
  for (const key of ["name", "subtitle", "intro"]) if (!stage[key]) fail(where, `missing ${key}`);
  const p = stage.palette || {};
  for (const key of ["far", "mid", "accent", "tile", "tileTop", "glow"]) if (!/^#[0-9a-f]{6}$/i.test(p[key] || "")) fail(where, `palette.${key} must be #rrggbb`);
  if (!Array.isArray(p.sky) || p.sky.length !== 2) fail(where, "palette.sky needs two colours");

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
  if (terminals.length < 5) fail(where, "needs at least 5 terminal questions");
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

  // The level.
  const layout = stage.layout || [];
  const unknown = layout.filter((id) => !LEVELS.SEGMENTS[id]);
  if (unknown.length) {
    fail(where, `unknown segments ${unknown.join(", ")}`);
    continue;
  }
  if (layout[0] !== "start" || layout[layout.length - 1] !== "arena") fail(where, "a layout starts with start and ends with arena");
  const level = LEVELS.build(stage);
  if (!level.player || !level.boss || !level.finish || !level.gate) {
    fail(where, "the level needs a start, a boss, a gate and a finish");
    continue;
  }
  if (level.terminals.length < 3) fail(where, `only ${level.terminals.length} terminals in the level; use at least 3`);
  if (level.terminals.length > terminals.length) fail(where, `the level has ${level.terminals.length} terminals but only ${terminals.length} questions`);
  if (level.enemies.length < 8) fail(where, `only ${level.enemies.length} enemies; use at least 8`);
  const can = reachable(level);
  if (!can(level.finish.x, level.finish.y)) fail(where, "the finish cannot be reached");
  level.terminals.forEach((t) => !can(t.x, t.y) && fail(where, `the terminal at column ${t.x} cannot be reached`));
  level.checkpoints.forEach((c) => !can(c.x, c.y) && fail(where, `the checkpoint at column ${c.x} cannot be reached`));
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} problem(s).`);
  process.exit(1);
}
console.log(`Content OK: ${stages.length} stages, ${enemyCount} enemy types, ${terminalCount} terminal questions; every level can be finished.`);
