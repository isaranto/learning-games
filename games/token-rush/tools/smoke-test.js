#!/usr/bin/env node
// Smoke test for Token Rush. It needs no browser: the DOM is a stub.
// For every stage it plays a whole shift: it fixes tickets with their counter (and tries a
// wrong technique once), lets one ticket miss its SLA, answers the stand-ups, beats the SEV-1
// through its three symptoms and checks the saved result. It also checks game over, the menus
// and that the shift never stalls. It fails on any exception.
// Usage: node tools/smoke-test.js
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const noop = () => {};

function element(id) {
  return {
    id, innerHTML: "", hidden: false, className: "", dataset: {}, style: {},
    focus: noop, querySelector: () => element(), querySelectorAll: () => [], setAttribute: noop,
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
  };
}
const elements = {};
const listeners = {};
const storage = {};
let hooks = null;
const context = {
  console, Math, Date, JSON,
  document: {
    getElementById: (id) => (elements[id] = elements[id] || element(id)),
    addEventListener: (type, fn) => (listeners[type] = listeners[type] || []).push(fn),
    activeElement: null,
    hidden: false,
  },
  localStorage: { getItem: (k) => (k in storage ? storage[k] : null), setItem: (k, v) => (storage[k] = String(v)) },
  navigator: {},
  setInterval: () => 0, clearInterval: noop, setTimeout: noop,
  TR_TEST_HOOK: (h) => (hooks = h),
};
context.window = context;
context.addEventListener = (type, fn) => (listeners[type] = listeners[type] || []).push(fn);
vm.createContext(context);

const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
for (const [, src] of html.matchAll(/<script src="([^"?]+)(?:\?v=[^"]*)?"><\/script>/g)) {
  vm.runInContext(fs.readFileSync(path.join(root, src), "utf8"), context, { filename: src });
}
if (!hooks) throw new Error("the engine did not call TR_TEST_HOOK");
const STAGES = context.TR_STAGES;

function assert(ok, message) {
  if (!ok) throw new Error(message);
}
function key(k) {
  const event = { key: k, preventDefault: noop };
  (listeners.keydown || []).forEach((fn) => fn(event));
}
// Run the clock in small steps until done() or the time limit.
function run(seconds, done) {
  for (let t = 0; t < seconds; t += 1 / 30) {
    hooks.update(1 / 30);
    if (done && done()) return true;
  }
  return false;
}
const screen = () => elements.screen.innerHTML;

// Answer the stand-up shown on screen: right when `right`, else a wrong option.
function answerStandup(right) {
  const s = hooks.game.standup;
  assert(s, "no stand-up is open");
  const shown = s.order.indexOf(s.q.answer);
  s.answer(right ? shown : (shown + 1) % 4);
  assert(/Answer:/.test(screen()), "the stand-up did not show its answer");
  key("Enter");
}

function playStage(index) {
  const stage = STAGES[index];
  hooks.startStage(index);
  assert(hooks.modal, "the briefing did not open");
  key("Enter");
  const game = hooks.game;
  assert(game.running, "the shift did not start after the briefing");
  let wrongTried = false;
  let letOneExpire = index === 0;

  for (let wave = 0; wave < hooks.WAVES.length; wave++) {
    assert(game.step === "wave" && game.wave === wave, `${stage.id}: expected wave ${wave + 1}`);
    const ok = run(400, () => {
      if (hooks.modal) return true;
      const open = game.tickets.filter((t) => !t.leaving);
      for (const t of open) {
        if (letOneExpire) continue;
        hooks.select(t.id);
        const right = stage.techniques.findIndex((x) => x.id === t.enemy.counter);
        if (!wrongTried) {
          wrongTried = true;
          const before = game.budget;
          hooks.deploy((right + 1) % 4);
          assert(game.budget < before && t.tried.length === 1, "a wrong fix did not cost error budget");
        }
        key(String(right + 1));
        assert(t.leaving && t.result === "good", `${stage.id}: the right fix did not close ${t.enemy.id}`);
      }
      if (letOneExpire && game.stats.expired) letOneExpire = false;
      return false;
    });
    assert(ok, `${stage.id}: wave ${wave + 1} never ended`);
    assert(/Stand-up/.test(screen()), `${stage.id}: no stand-up after wave ${wave + 1}`);
    answerStandup(wave !== 1);
  }

  // The SEV-1.
  assert(game.step === "boss" && game.boss, `${stage.id}: the SEV-1 did not start`);
  assert(/SEV-1/.test(screen()), "no SEV-1 briefing");
  key("Enter");
  run(3);
  for (let p = 0; p < 3; p++) {
    const phase = stage.boss.phases[p];
    hooks.select("boss");
    const right = stage.techniques.findIndex((x) => x.id === phase.counter);
    if (p === 1) {
      hooks.deploy((right + 1) % 4);
      assert(game.boss.tried.length === 1, "a wrong fix on the SEV-1 was not recorded");
    }
    hooks.deploy(right);
  }
  assert(game.step === "done", `${stage.id}: the shift did not finish`);
  assert(/resolved/.test(screen()), `${stage.id}: no results screen`);
  const result = hooks.saved.stages[stage.id];
  assert(result && result.stars >= 1 && result.best > 0, `${stage.id}: the result was not saved`);
  return result;
}

const results = STAGES.map((_, i) => playStage(i));
const saved = JSON.parse(storage["tokenrush.v1"]);
assert(Object.keys(saved.codex).length === STAGES.length * 4, `the codex has ${Object.keys(saved.codex).length} entries`);
assert(saved.started, "the save is not marked as started");

// Game over: let every ticket of a shift miss its SLA.
hooks.startStage(0);
key("Enter");
assert(run(600, () => {
  if (hooks.game.step !== "done" && hooks.modal && hooks.game.standup && /Stand-up/.test(screen())) answerStandup(false);
  return hooks.game.step === "done";
}), "the error budget never ran out");
assert(/Error budget exhausted/.test(screen()), "no game over screen");

// Pause, keys and menus.
hooks.startStage(1);
key("Enter");
run(6);
key("ArrowDown");
key("Escape");
assert(/Paused/.test(screen()), "Esc did not pause");
const t = hooks.game.time;
run(2);
assert(hooks.game.time === t, "the clock ran while paused");
hooks.closeScreen();
hooks.renderCodex();
hooks.renderHow();
hooks.renderStages();
hooks.renderTitle();
assert(/TOKEN/.test(screen()), "the title did not render");

console.log(`Smoke test OK: ${STAGES.length} shifts played (stars ${results.map((r) => r.stars).join(" ")}), game over, pause and menus.`);
