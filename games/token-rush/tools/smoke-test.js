#!/usr/bin/env node
// Smoke test for Token Rush. It needs no browser: the canvas and the DOM are stubs.
// For every stage it runs the physics with a player holding "right", then beats every
// enemy with its counter (and one with a wrong technique), answers the first-meeting quiz
// and the terminals, fights the boss through its three symptoms, and runs to the finish.
// It also checks co-op, losing a life and game over. It fails on any exception.
// Usage: node tools/smoke-test.js
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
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

function element(id) {
  return {
    id, innerHTML: "", hidden: false, className: "", dataset: {}, style: {}, width: 960, height: 544,
    getContext: () => ctx2d, focus: noop, querySelector: () => element(), querySelectorAll: () => [], setAttribute: noop,
    classList: { add: noop, remove: noop, toggle: noop },
  };
}
const elements = {};
const listeners = {};
const storage = {};
const context = {
  console, Math, Date, JSON,
  document: {
    getElementById: (id) => (elements[id] = elements[id] || element(id)),
    addEventListener: (type, fn) => (listeners[type] = listeners[type] || []).push(fn),
    activeElement: null,
  },
  localStorage: { getItem: (k) => (k in storage ? storage[k] : null), setItem: (k, v) => (storage[k] = String(v)) },
  navigator: {},
  setInterval: () => 0, clearInterval: noop, setTimeout: noop,
  devicePixelRatio: 1,
};
context.window = context;
context.addEventListener = (type, fn) => (listeners[type] = listeners[type] || []).push(fn);
vm.createContext(context);

const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
for (const [, src] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
  let code = fs.readFileSync(path.join(root, src), "utf8");
  if (src.endsWith("engine.js")) {
    code = code.replace(/\n  boot\(\);\n\}\)\(\);\s*$/, `
  window.__test = { startStage, update, render, hitEnemy, hitBoss, openTerminal, openEncounter, closeScreen, renderTitle, renderStages,
    renderCodex, renderHow, openPause, lose, getGame: () => game, getSaved: () => saved, getModal: () => modal, TILE, BOSS_HP };
  boot();
})();`);
    if (!code.includes("__test")) throw new Error("smoke-test: cannot find the boot call in engine.js");
  }
  vm.runInContext(code, context, { filename: src });
}

const t = context.__test;
const STAGES = context.TR_STAGES;
const check = (ok, message) => { if (!ok) throw new Error(message); };
const run = (seconds) => { for (let i = 0; i < seconds * 60; i++) { t.update(1 / 60); if (i % 6 === 0) t.render(); } };
const key = (type, code) => (listeners[type] || []).forEach((fn) => fn({ code, key: code, preventDefault: noop, target: { tagName: "BODY" } }));

t.renderTitle();
t.renderHow();
t.renderCodex();
t.renderStages(false);
for (let i = 0; i < 10; i++) t.render();

let enemies = 0;
for (let index = 0; index < STAGES.length; index++) {
  const stage = STAGES[index];
  t.startStage(index, false);
  check(t.getModal(), `${stage.id}: the stage should open with a briefing`);
  t.closeScreen();
  let g = t.getGame();

  // Run right for a while: physics, enemies and the camera must not throw.
  key("keydown", "ArrowRight");
  run(3);
  key("keyup", "ArrowRight");
  if (t.getModal()) t.closeScreen();

  // The first-meeting quiz: answer it with the right technique.
  t.openEncounter(stage.enemies[0]);
  check(t.getModal(), `${stage.id}: the encounter quiz did not open`);
  t.closeScreen();

  // A wrong technique bounces off; the right one fixes the failure mode.
  g = t.getGame();
  const first = g.enemies.find((e) => !e.dead);
  const wrong = stage.techniques.find((x) => x.id !== first.type.counter);
  check(t.hitEnemy(first, wrong) === false && !first.dead, `${stage.id}: a wrong technique beat ${first.type.name}`);
  for (const e of g.enemies) {
    if (e.dead) continue;
    check(t.hitEnemy(e, stage.techniques.find((x) => x.id === e.type.counter)) === true && e.dead, `${stage.id}: the counter did not beat ${e.type.name}`);
    enemies++;
  }
  check(g.stats.wrong >= 1 && g.stats.right >= g.level.enemies.length, `${stage.id}: hits were not counted`);

  // Terminals: open each one and answer.
  for (const terminal of g.terminals) {
    t.openTerminal(terminal);
    terminal.answer(terminal.order.indexOf(terminal.q.answer));
    t.closeScreen();
  }
  check(g.stats.terminalsRight === g.terminals.length, `${stage.id}: terminal answers were not counted`);

  // Walk into the arena: the boss wakes up and the arena closes.
  const p = g.players[0];
  p.x = (g.level.arena.x0 + 6) * t.TILE;
  p.y = 13 * t.TILE;
  run(0.5);
  check(g.boss.state === "fight" && g.arenaLocked, `${stage.id}: the boss did not wake up`);
  t.closeScreen();
  run(1);
  // Each symptom needs its own fix.
  for (const phase of stage.boss.phases) {
    g.boss.state = "fight";
    const bad = stage.techniques.find((x) => x.id !== phase.counter);
    check(t.hitBoss(bad) === false, `${stage.id}: a wrong technique hurt the boss`);
    for (let i = 0; i < t.BOSS_HP; i++) t.hitBoss(stage.techniques.find((x) => x.id === phase.counter));
    run(0.1);
  }
  check(g.boss.state === "dead" && g.gateOpen, `${stage.id}: the boss is not beaten after three symptoms`);
  // Run to the finish.
  p.inv = 5;
  p.context = 0;
  p.x = (g.level.finish.x - 3) * t.TILE;
  p.y = 13 * t.TILE;
  key("keydown", "ArrowRight");
  run(2);
  key("keyup", "ArrowRight");
  check(g.finished, `${stage.id}: the finish was not reached`);
  const result = t.getSaved().stages[stage.id];
  check(result && result.stars === 3, `${stage.id}: expected 3 stars, got ${JSON.stringify(result)}`);
}

// Co-op: two players, and a downed player reboots next to the partner.
t.startStage(0, true);
t.closeScreen();
let g = t.getGame();
check(g.players.length === 2, "co-op needs two players");
key("keydown", "KeyD");
key("keydown", "ArrowRight");
run(2);
key("keyup", "KeyD");
key("keyup", "ArrowRight");
if (t.getModal()) t.closeScreen();
g.players[0].inv = 0;
t.lose(g.players[0], "test");
check(g.players[0].downed && g.lives === 3, "a downed co-op player should not cost a life");
g.players[0].respawn = 0;
run(0.2);
check(!g.players[0].downed, "the downed player did not reboot");

// Solo: losing all lives ends the stage.
t.startStage(1, false);
t.closeScreen();
g = t.getGame();
for (let i = 0; i < 3; i++) t.lose(g.players[0], "test");
check(!g.running && t.getModal(), "losing every life should end the stage");
t.openPause();
t.renderCodex();
check(Object.keys(t.getSaved().codex).length === STAGES.length * 4, "every failure mode should be in the codex");

console.log(`Played ${STAGES.length} stages: beat ${enemies} enemies with their counters, every boss through 3 symptoms, co-op and game over.`);
console.log("OK");
