#!/usr/bin/env node
// Smoke test for Loss Landscape. It needs no browser.
// It loads the content packs and the engine with a stub DOM.
// Then it plays every level of every chapter in order, and fails on any exception.
// Usage: node tools/smoke-test.js
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");

function makeElement(id) {
  const element = {
    id,
    innerHTML: "",
    textContent: "",
    value: "1",
    disabled: false,
    dataset: {},
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    focus() {},
    scrollIntoView() {},
    setAttribute() {},
    removeAttribute() {},
    remove() {},
    appendChild() {},
    closest() { return makeElement(); },
    querySelector() { return makeElement(); },
    querySelectorAll() { return []; },
  };
  return element;
}

const elements = {};
const keyListeners = [];
const storage = {};
const documentStub = {
  documentElement: makeElement("html"),
  activeElement: null,
  getElementById(id) {
    if (!elements[id]) elements[id] = makeElement(id);
    return elements[id];
  },
  createElement() { return makeElement(); },
  querySelector() { return makeElement(); },
  body: makeElement("body"),
  addEventListener(type, listener) { if (type === "keydown") keyListeners.push(listener); },
};
const context = {
  document: documentStub,
  window: {},
  localStorage: {
    getItem: (k) => (k in storage ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
  },
  setTimeout: () => 0,
  console,
};
context.window = context;
context.window.confirm = () => true;
context.window.scrollTo = () => {};
vm.createContext(context);

// Load scripts in the order of index.html.
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const scripts = [...html.matchAll(/<script src="([^"?]+)(?:\?v=[^"]*)?"><\/script>/g)].map((m) => m[1]);
for (const src of scripts) {
  if (!fs.existsSync(path.join(root, src))) {
    console.log(`SKIP  ${src} (file not found)`);
    continue;
  }
  let code = fs.readFileSync(path.join(root, src), "utf8");
  if (src.endsWith("game.js")) {
    // Expose internal functions to the test. The product code stays unchanged.
    code = code.replace(/\n  renderTitle\(\);\n\}\)\(\);\s*$/, `
  window.__test = { getState: () => state, getRun: () => run, renderMap, renderProfile, openLevel, openChapter, startGame,
    answerMcq, answerEstimate, answerBug, answerOrder, chooseIncident, nextChallenge, cycleTheme, isUnlocked, isChapterUnlocked,
    renderDojo, openScenario, runShellCommand, shellWriteFile, getDojoRun: () => dojoRun, isScenarioUnlocked };
  renderTitle();
})();`);
    if (!code.includes("window.__test")) throw new Error("smoke-test: cannot find the boot call in game.js");
  }
  vm.runInContext(code, context, { filename: src });
}

const t = context.__test;
const chapters = context.LL_CHAPTERS;
const pressEnter = () => keyListeners.forEach((listener) => listener({ key: "Enter", preventDefault() {}, target: { tagName: "BODY" } }));

// Click through every open dialog.
function drainDialogs() {
  for (let i = 0; i < 20; i++) pressEnter();
}

let played = 0;
t.startGame();
drainDialogs();
t.cycleTheme();
t.renderProfile();
pressEnter();

for (let chapterIndex = 0; chapterIndex < chapters.length; chapterIndex++) {
  const chapter = chapters[chapterIndex];
  if (!t.isChapterUnlocked(chapterIndex)) throw new Error(`${chapter.id} is locked after the previous chapter`);
  t.openChapter(chapterIndex);
  drainDialogs();
  const ordered = [...chapter.levels.filter((l) => !l.boss), ...chapter.levels.filter((l) => l.boss)];
  for (const level of ordered) {
    if (!t.isUnlocked(level)) throw new Error(`${level.id} is locked when it should be open`);
    t.openLevel(level.id);
    pressEnter(); // The level intro dialog may have more than one line.
    pressEnter();
    let run = t.getRun();
    if (!run || run.levelId !== level.id) throw new Error(`${level.id}: the level did not start`);
    for (let i = 0; i < level.challenges.length; i++) {
      run = t.getRun();
      const challenge = level.challenges[run.index];
      // Answer correctly, so that every level passes and the next chapter opens.
      if (challenge.type === "mcq") t.answerMcq(run.view.order.indexOf(challenge.answer));
      else if (challenge.type === "estimate") t.answerEstimate(challenge.answer);
      else if (challenge.type === "bug") t.answerBug(challenge.answer);
      else if (challenge.type === "order") {
        run.view.order.sort((a, b) => a - b);
        t.answerOrder();
      } else if (challenge.type === "incident") {
        if (!run.view.incident.acked) pressEnter(); // Acknowledge the page.
        if (!run.view.incident.acked) throw new Error(`${level.id}: the page was not acknowledged`);
        for (let step = 0; step < 50 && !run.view.incident.done; step++) {
          const choices = challenge.steps[run.view.incident.step].choices;
          const cheapest = choices.reduce((best, c, idx) => (c.cost < choices[best].cost ? idx : best), 0);
          t.chooseIncident(cheapest);
        }
        if (!run.view.incident.done) throw new Error(`${level.id}: incident did not end`);
      }
      if (!run.view.answered) throw new Error(`${level.id}#${i}: challenge was not answered`);
      played++;
      t.nextChallenge();
    }
    drainDialogs();
    const record = t.getState().levels[level.id];
    if (!record || record.stars < 1) throw new Error(`${level.id}: level did not pass with all answers correct`);
  }
}

// Debug Dojo: open each scenario and run its solution. Every scenario must end solved.
const scenarios = context.LL_DOJO || [];
t.renderDojo();
for (const scenario of scenarios) {
  if (!t.isScenarioUnlocked(scenario)) throw new Error(`${scenario.id} is locked after all chapters`);
  t.openScenario(scenario.id);
  t.runShellCommand("help");
  t.runShellCommand("this-command-does-not-exist");
  for (const step of scenario.solution) {
    const dojoRun = t.getDojoRun();
    if (dojoRun.finished) throw new Error(`${scenario.id}: finished before the solution ended`);
    if (typeof step === "string") t.runShellCommand(step);
    else {
      let text = dojoRun.files[step.edit];
      if (text === undefined) throw new Error(`${scenario.id}: solution edits unknown file ${step.edit}`);
      for (const [from, to] of step.replace) {
        if (!text.includes(from)) throw new Error(`${scenario.id}: "${from}" not found in ${step.edit}`);
        text = text.replace(from, to);
      }
      t.shellWriteFile(step.edit, text);
    }
  }
  const dojoRun = t.getDojoRun();
  if (!dojoRun.finished || dojoRun.outcome !== "solved") {
    const missing = scenario.objectives.filter((o) => !dojoRun.done.has(o.id)).map((o) => o.id);
    throw new Error(`${scenario.id}: solution did not solve it. Missing objectives: ${missing.join(", ")}`);
  }
  played++;
}

const finalState = t.getState();
const xp = Object.values(finalState.levels).reduce((sum, r) => sum + r.bestXp, 0);
console.log(`Played ${played} challenges in ${chapters.length} chapter(s) and ${scenarios.length} dojo scenario(s). Total XP ${xp}. Achievements: ${Object.keys(finalState.achievements).join(", ")}`);
const dojoStars = Object.entries(finalState.dojo || {}).map(([id, r]) => `${id}:${r.stars}★/${r.bestXp}xp`).join(", ");
if (scenarios.length && Object.keys(finalState.dojo || {}).length !== scenarios.length) throw new Error("dojo results were not saved");
console.log(`Dojo: ${dojoStars}`);
console.log("OK");
