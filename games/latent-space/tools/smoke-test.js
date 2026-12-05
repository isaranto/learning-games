#!/usr/bin/env node
// Smoke test for Latent Space. It needs no browser.
// It checks the rules in core.js, then loads the whole game with a stub DOM and plays
// complete matches: clues, reveals, the Rogue AI, lightning rounds, a tiebreaker,
// the Codex and the Prompter key. It fails on any exception or unexpected state.
// Usage: node tools/smoke-test.js
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const root = path.join(__dirname, "..");

function makeElement(id) {
  return {
    id, innerHTML: "", textContent: "", value: "", disabled: false, dataset: {}, style: {}, outerHTML: "",
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    focus() {}, setSelectionRange() {}, setAttribute() {}, removeAttribute() {}, remove() {}, appendChild() {},
    addEventListener() {}, getContext() { return null; },
    closest() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
  };
}

const elements = {};
const storage = {};
const context = {
  document: {
    documentElement: makeElement("html"),
    body: makeElement("body"),
    getElementById(id) { if (!elements[id]) elements[id] = makeElement(id); return elements[id]; },
    createElement() { return makeElement(); },
    addEventListener() {},
  },
  localStorage: { getItem: (k) => (k in storage ? storage[k] : null), setItem: (k, v) => { storage[k] = String(v); } },
  location: { href: "file:///games/latent-space/index.html", hash: "" },
  navigator: {},
  // Run timers at once, so delayed steps (the end of a round) happen during the test.
  setTimeout: (fn) => { fn(); return 0; },
  clearTimeout: () => {},
  setInterval: () => 0,
  clearInterval: () => {},
  console, Date, Math, JSON,
};
context.window = context;
context.window.confirm = () => true;
context.window.scrollTo = () => {};
context.window.addEventListener = () => {};
vm.createContext(context);

const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
assert.deepStrictEqual(scripts, ["js/words.js", "js/core.js", "js/fx.js", "js/engine.js"]);
for (const src of scripts) {
  let code = fs.readFileSync(path.join(root, src), "utf8");
  if (src.endsWith("engine.js")) {
    const hook = `
  window.__test = { getState: () => state, getView: () => view, go, startMatch, deal, setClueNumber, sendClue, clickCard, endTurn,
    startLightning, answerLightning, passSteal, nextQuestion, nextStep, newRound, rematch, togglePeek, openPrompter, prompterCard,
    renderCodex, renderTitle, renderSetup, showCode, showMenu, howTo, abandon, ACTIONS, onInput, setDraft: (d) => { clueDraft = d; },
    setSetup: (d) => { setupDraft = d; }, getSetup: () => setupDraft, getPv: () => pv, routeFromHash };
  boot();
})();`;
    const before = code;
    code = code.replace(/\n  boot\(\);\n\}\)\(\);\s*$/, hook);
    assert.notStrictEqual(code, before, "could not install the test hook in engine.js");
  }
  vm.runInContext(code, context, { filename: src });
}

const CORE = context.LS_CORE;
const T = context.__test;
const app = elements.app;

// ---------- core rules
const allPacks = context.LS_PACKS.map((p) => p.id);
const code = CORE.makeCode(allPacks);
assert.strictEqual(code.length, 6);
assert.strictEqual(CORE.normalizeCode(CORE.formatCode(code).toLowerCase()), code, "codes survive formatting and lower case");
assert.strictEqual(CORE.normalizeCode("nope"), null);
assert.deepStrictEqual(CORE.decodeCode(code).packs, allPacks);
const llmOnly = CORE.makeCode(["llm"]);
assert.ok(CORE.buildBoard(llmOnly, 1).cards.every((c) => c.pack === "llm"), "single-pack boards use that pack");

const b1 = CORE.buildBoard(code, 1);
const b1again = CORE.buildBoard(code, 1);
assert.deepStrictEqual(b1, b1again, "same code and round give the same board");
assert.notDeepStrictEqual(CORE.buildBoard(code, 2).cards.map((c) => c.word), b1.cards.map((c) => c.word), "rounds differ");
assert.strictEqual(new Set(b1.cards.map((c) => c.word)).size, 25);
const counts = (cards) => cards.reduce((acc, c) => ((acc[c.key] = (acc[c.key] || 0) + 1), acc), {});
const k = counts(b1.cards);
assert.strictEqual(k[b1.starter], 9);
assert.strictEqual(k[CORE.other(b1.starter)], 8);
assert.strictEqual(k.n, 7);
assert.strictEqual(k.x, 1);

// Guess limits: number + 1, then the turn ends.
{
  const r = CORE.newRound(code, 7);
  const t = r.turn;
  CORE.giveClue(r, "TEST", 1);
  assert.strictEqual(r.guessesLeft, 2);
  const own = r.cards.map((c, i) => [c, i]).filter(([c]) => c.key === t).map(([, i]) => i);
  let res = CORE.reveal(r, own[0]);
  assert.strictEqual(res.kind, "own");
  assert.strictEqual(res.turnEnded, false);
  res = CORE.reveal(r, own[1]);
  assert.strictEqual(res.turnEnded, true);
  assert.strictEqual(r.turn, CORE.other(t));
  assert.strictEqual(r.phase, "clue");
  // A neutral card ends the turn; the Rogue AI ends the round.
  CORE.giveClue(r, "OTHER", 0);
  assert.strictEqual(r.guessesLeft, CORE.UNLIMITED);
  const n = r.cards.findIndex((c) => c.key === "n");
  assert.strictEqual(CORE.reveal(r, n).kind, "neutral");
  assert.strictEqual(r.turn, t);
  CORE.giveClue(r, "DOOM", 2);
  const x = r.cards.findIndex((c) => c.key === "x");
  const doom = CORE.reveal(r, x);
  assert.strictEqual(doom.kind, "assassin");
  assert.strictEqual(r.winner, CORE.other(t));
  assert.strictEqual(r.reason, "assassin");
}
// Clue warnings.
{
  const r = CORE.newRound(code, 3);
  assert.ok(CORE.clueProblem(r, r.cards[0].word));
  assert.ok(CORE.clueProblem(r, ""));
  assert.strictEqual(CORE.clueProblem(r, "ZQXJ"), null);
}
// Every definition hides its own word in the lightning round.
for (const [word, , def] of context.LS_WORDS) {
  const prompt = CORE.maskWord(def, word);
  for (const part of [word, ...word.split(/[\s/-]+/)].filter((p) => p.length >= 3)) {
    assert.ok(!new RegExp(`\\b${part.replace(/[^A-Z0-9]/g, ".")}`, "i").test(prompt), `${word} shows in its lightning prompt: ${prompt}`);
  }
}
// Lightning questions: 4 distinct options including the answer, and the word is masked.
{
  const qs = CORE.lightningQuestions(b1.cards, 6, "seed");
  assert.strictEqual(qs.length, 6);
  for (const q of qs) {
    assert.strictEqual(new Set(q.options).size, 4);
    assert.ok(q.options.includes(q.answer));
    // The prompt must not show the answer, or any part of it with 3 or more letters.
    for (const part of [q.answer, ...q.answer.split(/[\s/-]+/)].filter((p) => p.length >= 3)) {
      assert.ok(!new RegExp(`\\b${part.replace(/[^A-Z0-9]/g, ".")}`, "i").test(q.prompt), `${q.answer} is masked in "${q.prompt}"`);
    }
  }
}

// ---------- the game, with a stub DOM
assert.ok(app.innerHTML.includes("LATENT"), "title renders");
T.ACTIONS["new-match"]();
assert.strictEqual(T.getView(), "setup");
assert.ok(app.innerHTML.includes("Concept packs"));
const setup = T.getSetup();
setup.names.a = "Gradient Gang";
setup.players.a = ["Ana", "Ben", "", ""];
setup.players.b = ["Cy", "Di", "Ed", ""];
setup.rounds = 3;
setup.timer = 90;
setup.lightning = 4;
T.startMatch();
let s = T.getState();
assert.strictEqual(s.match.phase, "intro");
assert.ok(app.innerHTML.includes("Prompters, take your positions"));
assert.ok(app.innerHTML.includes(CORE.formatCode(s.match.code)), "the intro shows the code");
assert.ok(app.innerHTML.includes("Prompter: <b>Ana</b>"), "the first player is the first Prompter");
T.showCode();
T.howTo();
T.deal();
assert.strictEqual(s.match.phase, "play");
assert.ok(app.innerHTML.includes("board"), "board renders");

function ownIndexes(r, team) {
  return r.cards.map((c, i) => [c, i]).filter(([c]) => c.key === team && !c.revealed).map(([, i]) => i);
}

function giveClue(word, n) {
  T.setDraft({ word, number: n, override: true });
  T.sendClue();
}

function reveal(i) {
  T.clickCard(i); // select
  T.clickCard(i); // reveal
}

// Round 1: play it straight. The team on turn clears its cards in clues of 3; the other team
// passes. Includes one wrong guess on padding.
function playClean() {
  const m = T.getState().match;
  const r = m.round;
  let guard = 0;
  while (r.phase !== "over" && guard++ < 50) {
    const t = r.turn;
    // Selecting a card before a clue only shows a toast.
    T.clickCard(ownIndexes(r, t)[0]);
    assert.strictEqual(r.phase, "clue");
    giveClue(`CLUE${guard}`, 3);
    assert.strictEqual(r.phase, "guess");
    if (t === r.starter) {
      for (const i of ownIndexes(r, t).slice(0, 4)) if (r.phase === "guess" && r.turn === t) reveal(i);
    } else {
      const n = r.cards.findIndex((c) => c.key === "n" && !c.revealed);
      reveal(n);
      assert.strictEqual(r.turn, CORE.other(t), "padding ends the turn");
    }
  }
  assert.strictEqual(r.phase, "over");
  return r;
}

const r1 = playClean();
s = T.getState();
assert.strictEqual(s.match.phase, "debrief", "the round ends in the debrief");
assert.strictEqual(s.match.score[r1.winner], 3);
assert.ok(app.innerHTML.includes("wins the round"));
assert.ok(app.innerHTML.includes("Best clue"));
assert.strictEqual(Object.keys(s.learned).length >= 25, true, "the debrief teaches all 25 concepts");
T.ACTIONS["card-info"]({ dataset: { i: "0" } });

// Lightning round: right answer, wrong answer and steal, wrong answer and pass.
T.startLightning();
let L = s.match.lightning;
assert.strictEqual(L.team, CORE.other(r1.winner), "the team that lost answers first");
const scoreBefore = s.match.score[L.team];
T.answerLightning(L.questions[0].answer);
assert.strictEqual(s.match.score[L.team], scoreBefore + 1);
assert.ok(s.mastered[L.questions[0].answer]);
T.nextQuestion();
const wrong = (q) => q.options.find((o) => o !== q.answer);
T.answerLightning(wrong(L.questions[1]));
assert.strictEqual(L.stage, "steal");
const thief = CORE.other(L.team);
const thiefBefore = s.match.score[thief];
T.answerLightning(L.questions[1].answer);
assert.strictEqual(s.match.score[thief], thiefBefore + 1, "a steal scores for the other team");
T.nextQuestion();
T.answerLightning(wrong(L.questions[2]));
T.passSteal();
assert.strictEqual(L.stage, "result");
T.nextQuestion();
T.answerLightning(L.questions[3].answer);
T.nextQuestion();
assert.strictEqual(L.stage, "done");
assert.ok(app.innerHTML.includes("Lightning round complete"));
T.nextStep();
assert.strictEqual(s.match.phase, "intro");
assert.strictEqual(s.match.roundIndex, 2);
assert.ok(app.innerHTML.includes("Prompter: <b>Ben</b>"), "the Prompter role rotates");

// Round 2: the team on turn reveals the Rogue AI.
T.deal();
{
  const r = s.match.round;
  const t = r.turn;
  T.togglePeek();
  assert.ok(app.innerHTML.includes("PROMPTER VIEW"));
  T.togglePeek();
  giveClue("OOPS", 2);
  reveal(r.cards.findIndex((c) => c.key === "x"));
  assert.strictEqual(r.winner, CORE.other(t));
  assert.strictEqual(s.match.phase, "debrief");
  assert.ok(app.innerHTML.includes("Rogue AI"));
  assert.ok(s.stats.rogue >= 1);
}
T.nextStep(); // skip the lightning round
assert.strictEqual(s.match.roundIndex, 3);

// Round 3: end turns by hand, then finish. After it, the match ends.
T.deal();
T.ACTIONS["end-turn"]();
{
  const r = s.match.round;
  giveClue("PASS", 1);
  T.endTurn();
  assert.strictEqual(r.phase, "clue");
}
playClean();
T.nextStep();
assert.strictEqual(s.match.phase, "done");
assert.ok(app.innerHTML.includes("Final results"));
assert.strictEqual(s.stats.finished, 1);

// Force a tie to check the tiebreaker.
s.match.score = { a: 6, b: 6 };
T.go("match");
assert.ok(app.innerHTML.includes("Tiebreaker"));
T.newRound();
assert.strictEqual(s.match.roundIndex, 4);
assert.ok(app.innerHTML.includes("Tiebreaker round"));
T.deal();
playClean();
T.nextStep();
assert.strictEqual(s.match.phase, "done");

// Rematch keeps the labs and deals a new code.
const oldCode = s.match.code;
T.rematch();
assert.strictEqual(s.match.teams.a.name, "Gradient Gang");
assert.strictEqual(s.match.phase, "intro");
assert.ok(s.match.code.length === 6);
void oldCode;

// The Prompter key on a second device shows the same board.
const hostBoard = s.match.round.cards.map((c) => `${c.word}:${c.key}`);
T.go("prompter");
assert.ok(app.innerHTML.includes("Enter the code"));
assert.strictEqual(T.openPrompter("bad", 1), false);
assert.ok(T.openPrompter(CORE.formatCode(s.match.code).toLowerCase(), 1));
const keyBoard = CORE.buildBoard(T.getPv().code, T.getPv().round).cards.map((c) => `${c.word}:${c.key}`);
assert.deepStrictEqual(keyBoard, hostBoard, "the Prompter key matches the host board");
assert.ok(app.innerHTML.includes(s.match.round.cards[0].word));
T.prompterCard(3);
assert.ok(JSON.parse(storage["latentspace.prompterMarks"])[`${s.match.code}#1`].includes(3), "marks are saved");
T.ACTIONS["set-opt"]({ dataset: { opt: "pv-team", value: "a" } });
assert.ok(app.innerHTML.includes("Your concepts still hidden"));
T.ACTIONS["set-opt"]({ dataset: { opt: "pv-mode", value: "info" } });
T.prompterCard(4);
// A link with #prompter= opens the key directly.
context.location.hash = `#prompter=${s.match.code}&round=2`;
T.routeFromHash();
assert.strictEqual(T.getPv().code, s.match.code);
assert.strictEqual(T.getPv().round, 2);
context.location.hash = "";

// Codex, menus and the title screen with a saved match.
T.go("codex");
assert.ok(app.innerHTML.includes("Concept Codex"));
T.ACTIONS["codex-pack"]({ dataset: { pack: "llm" } });
T.onInput({ target: { dataset: { field: "codex-search" }, value: "attention" } });
assert.ok(app.innerHTML.includes("ATTENTION") || !s.learned.ATTENTION, "a discovered concept shows its word");
T.onInput({ target: { dataset: { field: "codex-study" }, checked: true } });
assert.ok(app.innerHTML.includes("ATTENTION"), "study mode shows every concept");
T.go("title");
assert.ok(app.innerHTML.includes("Continue match"));
T.go("match");
T.showMenu();
T.abandon();
assert.strictEqual(s.match, null);
assert.ok(!app.innerHTML.includes("Continue match"));

// Saved state survives a reload, and the library can read it.
const saved = JSON.parse(storage["latentspace.v1"]);
assert.ok(saved.started);
assert.ok(Object.keys(saved.learned).length >= 50);
assert.ok(saved.stats.rounds >= 4);

// The service worker caches every file the page loads, and only files that exist.
{
  const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  const files = JSON.parse(sw.match(/const FILES = (\[[\s\S]*?\]);/)[1].replace(/,\s*\]/, "]"));
  for (const f of files) if (f !== "./") assert.ok(fs.existsSync(path.join(root, f)), `sw.js caches a missing file: ${f}`);
  const used = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => `./${m[1]}`.replace("./../", "../"));
  for (const f of used) assert.ok(files.includes(f), `sw.js does not cache ${f}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.webmanifest"), "utf8"));
  for (const icon of manifest.icons) assert.ok(files.includes(`./${icon.src}`), `sw.js does not cache ${icon.src}`);
  assert.ok(manifest.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable"), "a maskable 512 icon");
}

console.log(`Played ${saved.stats.rounds} rounds, ${saved.stats.cards} reveals, ${Object.keys(saved.learned).length} concepts discovered, ${Object.keys(saved.mastered).length} mastered.`);
console.log("OK");
