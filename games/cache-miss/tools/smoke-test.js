#!/usr/bin/env node
// Smoke test for Cache Miss. It needs no browser.
// It loads the content and the engine with a stub DOM, rides every station in order with
// correct answers, replays one station with wrong answers, and solves every bastion session
// with its own solution. It fails on any exception or unexpected state.
// Usage: node tools/smoke-test.js
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");

function makeElement(id) {
  return {
    id,
    innerHTML: "",
    textContent: "",
    value: "",
    disabled: false,
    dataset: {},
    style: {},
    scrollTop: 0,
    scrollHeight: 0,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    focus() {},
    scrollIntoView() {},
    setAttribute() {},
    removeAttribute() {},
    remove() {},
    appendChild() {},
    insertAdjacentHTML(position, html) { this.innerHTML += html; },
    closest() { return makeElement(); },
    querySelector() { return makeElement(); },
    querySelectorAll() { return []; },
  };
}

const elements = {};
const keyListeners = [];
const storage = {};
const context = {
  document: {
    documentElement: makeElement("html"),
    body: makeElement("body"),
    getElementById(id) {
      if (!elements[id]) elements[id] = makeElement(id);
      return elements[id];
    },
    createElement() { return makeElement(); },
    querySelector() { return makeElement(); },
    addEventListener(type, listener) { if (type === "keydown") keyListeners.push(listener); },
  },
  localStorage: {
    getItem: (k) => (k in storage ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
  },
  // Run timers at once, so that delayed steps (the next myth card) happen during the test.
  setTimeout: (fn) => { fn(); return 0; },
  setInterval: () => 0,
  clearInterval: () => {},
  console,
  Date,
};
context.window = context;
context.window.confirm = () => true;
context.window.scrollTo = () => {};
vm.createContext(context);

const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const scripts = [...html.matchAll(/<script src="([^"?]+)(?:\?v=[^"]*)?"><\/script>/g)].map((m) => m[1]);
for (const src of scripts) {
  let code = fs.readFileSync(path.join(root, src), "utf8");
  if (src.endsWith("engine.js")) {
    // Expose internal functions to the test. The product code stays unchanged.
    code = code.replace(/\n  boot\(\);\n\}\)\(\);\s*$/, `
  window.__test = { getState: () => state, getRun: () => run, getDojoRun: () => dojoRun, startGame, renderTitle, renderMap,
    renderRack, renderBastion, renderGuide, glossify, confirmLeave, openStation, travelTo, nextChallenge, answerSignal, answerRoute, answerHost, answerReview,
    answerMyth, answerTimeline, answerActions, openSession, runShellCommand, shellWriteFile, isStationOpen, isLineOpen,
    isDojoOpen, cycleTheme, resetProgress, totalRequests, inModal: () => !!modalKeyHandler };
  boot();
})();`);
    if (!code.includes("window.__test")) throw new Error("smoke-test: cannot find the boot call in engine.js");
  }
  vm.runInContext(code, context, { filename: src });
}

const t = context.__test;
const LINES = context.CM_LINES;
const DOJO = context.CM_DOJO;
const pressEnter = () => keyListeners.forEach((listener) => listener({ key: "Enter", preventDefault() {}, target: { tagName: "BODY" } }));
// Press Enter through an open announcement, and no further.
const drain = () => { for (let i = 0; i < 20 && t.inModal(); i++) pressEnter(); };
const check = (condition, message) => { if (!condition) throw new Error(message); };

// Answer the current challenge, correctly or wrongly.
function answer(correct) {
  const run = t.getRun();
  const { challenge } = run.view;
  switch (challenge.type) {
    case "signal": {
      const right = run.view.order.indexOf(challenge.answer);
      t.answerSignal(correct ? right : (right + 1) % 4);
      break;
    }
    case "route":
      run.view.picked = correct
        ? challenge.hops.map((_, hop) => run.view.pool.findIndex((p) => p.hop === hop))
        : [run.view.pool.findIndex((p) => p.hop === -1)];
      t.answerRoute();
      break;
    case "host":
      run.view.site = correct ? challenge.site : challenge.site === "eqiad" ? "codfw" : "eqiad";
      t.answerHost(correct ? challenge.answer : (challenge.answer + 1) % 4);
      break;
    case "review":
      t.answerReview(correct ? challenge.answer : challenge.answer === "ok" ? 0 : "ok");
      break;
    case "myth":
      for (const index of [...run.view.items]) {
        const statement = challenge.statements[index];
        t.answerMyth(correct ? statement.truth : !statement.truth);
      }
      break;
    case "timeline":
      run.view.order = correct ? challenge.events.map((_, i) => i) : challenge.events.map((_, i) => i).reverse();
      t.answerTimeline();
      break;
    case "actions":
      run.view.chosen = new Set(correct ? challenge.correct : challenge.options.map((_, i) => i).filter((i) => !challenge.correct.includes(i)).slice(0, challenge.correct.length));
      t.answerActions();
      break;
    default:
      throw new Error(`unknown type ${challenge.type}`);
  }
  check(t.getRun().view.answered, `${challenge.type}: the answer did not resolve`);
  const result = t.getRun().results[t.getRun().index];
  check(correct ? result.fraction === 1 : result.fraction < 1, `${challenge.type}: unexpected score ${result.fraction} (correct=${correct})`);
}

function ride(station, correct) {
  t.openStation(station.id);
  drain(); // intro announcement (termini only)
  pressEnter(); // the platform briefing, or the incident cover
  let run = t.getRun();
  check(run && run.station.id === station.id, `${station.id}: the station did not open`);
  for (let i = 0; i < station.challenges.length; i++) {
    run = t.getRun();
    check(run.index === i, `${station.id}: expected challenge ${i}, at ${run.index}`);
    answer(correct);
    t.nextChallenge();
  }
  check(run.finished, `${station.id}: the run did not finish`);
  drain(); // outro announcement
  pressEnter(); // from the arrival screen back to the map
}

t.cycleTheme();
t.startGame();
check(t.inModal(), "the first ride starts with an announcement");
drain();
t.renderMap();
check(t.isStationOpen(LINES[0].stations[0]), "the first station must be open");
check(!t.isStationOpen(LINES[0].stations[1]), "the second station must be locked at the start");
check(!t.isLineOpen(1), "line 2 must be locked at the start");
check(!t.isDojoOpen(DOJO[0]), "the first bastion session must be locked at the start");

let rides = 0;
let challenges = 0;
for (const [lineIndex, line] of LINES.entries()) {
  check(t.isLineOpen(lineIndex), `${line.id} is locked after the previous line`);
  for (const station of line.stations) {
    check(t.isStationOpen(station), `${station.id} is locked when it should be open`);
    t.travelTo(station.id);
    ride(station, true);
    const record = t.getState().stations[station.id];
    check(record && record.tier === 3 && record.ratio === 1, `${station.id}: expected 3 lights, got ${JSON.stringify(record)}`);
    rides++;
    challenges += station.challenges.length;
    t.renderMap();
  }
}

// Ride the first station again with wrong answers: the best result must stay.
const first = LINES[0].stations[0];
const before = t.getState().stations[first.id];
ride(first, false);
const after = t.getState().stations[first.id];
check(after.tier === 3 && after.best === before.best && after.attempts === before.attempts + 1, `${first.id}: a worse run changed the best result`);

t.renderRack();
t.renderBastion();
t.renderGuide();
check(elements.app.innerHTML.includes("Field guide") && elements.app.innerHTML.includes("Glossary"), "the field guide did not render");

// Glossary links: the first mention of a term becomes a link, the second does not, and links are not nested.
const linked = t.glossify("Varnish talks to Varnish via <code>confctl</code>. <a href=\"x\">Kafka</a>");
check((linked.match(/class="gloss"/g) || []).length === 2, `glossify linked the wrong number of terms: ${linked}`);
check(!/<a href="x">[^<]*<a/.test(linked), "glossify nested a link");

// Leaving a station mid-run asks first, and "Stay" keeps the run.
t.openStation(first.id);
pressEnter();
answer(true);
let left = false;
t.confirmLeave(() => { left = true; });
check(t.inModal() && !left, "leaving a run did not ask first");
keyListeners.forEach((listener) => listener({ key: "Escape", preventDefault() {}, target: { tagName: "BODY" } }));
check(!left && t.getRun(), "Escape did not keep the run");
t.renderMap();

// Solve every bastion session with its own solution.
for (const scenario of DOJO) {
  check(t.isDojoOpen(scenario), `${scenario.id} is locked after all lines are cleared`);
  t.openSession(scenario.id);
  for (const step of scenario.solution) {
    const run = t.getDojoRun();
    if (run.finished) break;
    if (typeof step === "string") t.runShellCommand(step);
    else {
      let text = run.files[step.edit];
      for (const [from, to] of step.replace) {
        check(text.includes(from), `${scenario.id}: the solution edit cannot find "${from}" in ${step.edit}`);
        text = text.replace(from, to);
      }
      t.shellWriteFile(step.edit, text);
    }
  }
  const run = t.getDojoRun();
  const missing = scenario.objectives.filter((o) => !run.done.has(o.id)).map((o) => o.id);
  check(run.outcome === "solved", `${scenario.id}: the solution does not solve it (missing: ${missing.join(", ")}; budget ${run.budget})`);
  check(run.budget === 100, `${scenario.id}: the solution costs budget (${run.budget})`);
  check(t.getState().dojo[scenario.id].tier === 3, `${scenario.id}: expected 3 lights`);
}

// A risky command costs budget, and help, objectives, hint and unknown commands do not crash.
t.openSession(DOJO[0].id);
for (const command of ["help", "objectives", "hint", "ls", "history", "nosuchcommand", "cat nosuchfile", "grep x alerts.txt", "confctl select 'dc=esams' set/pooled=no"]) t.runShellCommand(command);
check(t.getDojoRun().budget < 100, "the risky command in the first session did not cost budget");

const total = t.totalRequests();
check(total > 0, "no requests were served");
t.renderTitle();
t.resetProgress();
check(!t.getState().started, "reset did not clear the progress");

console.log(`Rode ${rides} stations (${challenges} challenges), replayed 1 with wrong answers, solved ${DOJO.length} bastion sessions. ${total.toLocaleString("en-US")} requests served.`);
console.log("OK");
