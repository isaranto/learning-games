#!/usr/bin/env node
// Smoke test for Office Hours. It needs no browser: the DOM is a stub.
// It loads the page exactly as index.html does, then:
// - plays every course from the diagnostic to a passed final, as a strong student who
//   is right, sure, and holds under pushback; then takes one course to full mastery (5/5);
// - checks the tutor's rules as a struggling student: a wrong answer gets a narrower
//   question, not the answer; three failures get a direct explanation and an immediate
//   re-test; a guess doesn't count; a failed review lowers a level; a failed final sends
//   you back to the loop;
// - runs every command, round-trips "save state" through "resume from:", and renders
//   every screen and message type.
// It fails on any exception or broken rule.
// Usage: node tools/smoke-test.js
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const noop = () => {};

function element(id) {
  return {
    id, innerHTML: "", hidden: false, value: "", textContent: "", dataset: {}, style: {}, scrollTop: 0, scrollHeight: 0,
    focus: noop, blur: noop, addEventListener: noop, querySelector: () => null, querySelectorAll: () => [], setAttribute: noop, removeAttribute: noop,
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
  };
}
const elements = {};
const storage = {};
let hooks = null;
// A seeded random generator, so runs are repeatable.
let seed = 12345;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const SeededMath = Object.create(Math);
SeededMath.random = random;

const context = {
  console, Math: SeededMath, Date, JSON, URLSearchParams,
  btoa: (s) => Buffer.from(s, "binary").toString("base64"),
  atob: (s) => Buffer.from(s, "base64").toString("binary"),
  escape, unescape, encodeURIComponent, decodeURIComponent,
  document: {
    getElementById: (id) => (elements[id] = elements[id] || element(id)),
    addEventListener: noop,
    documentElement: element("html"),
    activeElement: null,
  },
  localStorage: { getItem: (k) => (k in storage ? storage[k] : null), setItem: (k, v) => (storage[k] = String(v)) },
  navigator: {},
  location: { search: "" },
  OH_TEST_HOOK: (h) => (hooks = h),
};
context.window = context;
context.addEventListener = noop;
vm.createContext(context);

const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
for (const [, src] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
  vm.runInContext(fs.readFileSync(path.join(root, src), "utf8"), context, { filename: src });
}
if (!hooks) throw new Error("the page did not call OH_TEST_HOOK");
const T = context.OH_TUTOR;
const COURSES = context.OH_COURSES;
const app = elements.app;

function assert(ok, message) {
  if (!ok) throw new Error(message);
}
const st = () => hooks.session.state;
// Every message type the page has rendered, across sessions (resume replaces a log).
const everTypes = new Set();
const collectTypes = () => Object.values(hooks.store.sessions).forEach((x) => x.log.forEach((m) => everTypes.add(m.t)));
const view = () => hooks.session.view();
const lastOf = (t) => st().log.filter((m) => m.t === t).pop();

// The right move for whatever is on screen.
function rightMove(v, state) {
  const q = v.q;
  const cur = (state || st()).cur;
  if (v.type === "push") return { type: "push", hold: !!T.isCorrect(q, cur.pushChoice) };
  if (v.mode === "probe") return { type: "pick", choice: q.probes[cur.probe].answer };
  if (v.mode === "why") return { type: "pick", choice: q.why.answer };
  if (v.mode === "fix") return { type: "pick", choice: q.fix.answer };
  if (v.type === "input") return { type: "answer", choice: String(q.input.answer), conf: "sure" };
  return { type: "answer", choice: q.answer, conf: "sure" };
}
function wrongChoice(q) {
  if (q.kind === "compute") return String(q.input.answer * 3 + 7);
  if (q.kind === "teach") return (q.answer + 1) % q.lines.length;
  return (q.answer + 1) % q.options.length;
}

// Play as a strong student until the phase is `until` (or a move limit).
function playStrong(until, limit) {
  for (let i = 0; i < limit; i++) {
    if (st().phase === until) return i;
    const v = view();
    if (v.type === "plan") hooks.act({ type: "start" });
    else if (v.type === "done") return i;
    else {
      hooks.act(rightMove(v));
      // Render each step, as the page does after every move.
      assert(typeof app.innerHTML === "string" && app.innerHTML.length > 0, "the page rendered nothing");
    }
  }
  throw new Error(`${st().course}: stuck in phase ${st().phase} after ${limit} moves (levels ${JSON.stringify(st().levels)})`);
}

// ------------------------------------------------------------ a strong student, every course

const summaries = [];
const collectAfterCourse = () => collectTypes();
for (const course of COURSES) {
  hooks.openCourse(course.id);
  assert(/target/i.test(st().log.map((m) => m.text || "").join(" ")) || st().phase === "target", `${course.id}: no greeting`);
  assert(view().type === "target", `${course.id}: no target choice`);
  hooks.act({ type: "target", value: 4 });
  assert(st().phase === "diag", `${course.id}: the diagnostic did not start`);
  // The diagnostic gives no feedback and no teaching.
  const before = st().log.length;
  let n = 0;
  while (st().phase === "diag") {
    const v = view();
    assert(v.ctx === "diag" && v.conf && v.idk, "a diagnostic question must ask for confidence and allow “I don't know”");
    // Answer the first one "I don't know", the rest right and sure.
    if (n++ === 0) hooks.act({ type: "answer", choice: T.IDK });
    else hooks.act(rightMove(v));
  }
  const diagLog = st().log.slice(before);
  assert(!diagLog.some((m) => m.t === "explain" || m.t === "probe" || m.t === "intro"), `${course.id}: the diagnostic taught something`);
  assert(st().phase === "plan", `${course.id}: no plan after the diagnostic`);
  assert(lastOf("map"), `${course.id}: no skill map after the diagnostic`);
  const first = course.diagnostic.map((id) => course.questions.find((q) => q.id === id))[0];
  assert(st().levels[first.skill] === 0, `${course.id}: “I don't know” should place at 0`);
  assert(st().focus === first.skill, `${course.id}: the plan should suggest the lowest subskill`);
  assert(Object.values(st().levels).some((l) => l === 2), `${course.id}: a sure right answer should place at 2`);

  const moves = playStrong("done", 900);
  assert(st().phase === "done", `${course.id}: the course did not finish`);
  assert(course.skills.every((s) => st().levels[s.id] >= 4), `${course.id}: finished below target`);
  assert(lastOf("final") && lastOf("final").pass, `${course.id}: no passed final`);
  assert(lastOf("summary"), `${course.id}: no summary`);
  assert(st().completed === 4, `${course.id}: completion not recorded`);
  assert(st().stats.reviews > 0, `${course.id}: no spaced review happened`);
  assert(st().log.some((m) => m.t === "intro"), `${course.id}: no introduction for new material`);
  assert(st().log.some((m) => m.t === "level"), `${course.id}: no level change was announced`);
  const levelMsgs = st().log.filter((m) => m.t === "level").length;
  collectAfterCourse();
  summaries.push(`${course.id} in ${moves} moves (${st().stats.asked} questions, ${st().stats.defended} defended, ${levelMsgs}+ level-ups)`);
}

// Full mastery on the first course: edge cases and teach-backs to 5/5, then a final at 5.
hooks.openCourse(COURSES[0].id);
hooks.act({ type: "mastery" });
assert(st().target === 5 && st().phase === "loop", "full mastery did not start");
playStrong("done", 900);
assert(COURSES[0].skills.every((s) => st().levels[s.id] === 5), "full mastery did not reach 5/5");
assert(st().completed === 5, "5/5 completion not recorded");

// Library progress reads the save.
const saved = JSON.parse(storage["officehours.v1"]);
assert(saved.started && Object.keys(saved.sessions).length === COURSES.length, "the save does not hold every course");

// ------------------------------------------------------------ the rules, with a fresh tutor

function freshSession(courseId) {
  seed = 777;
  const course = COURSES.find((c) => c.id === courseId);
  return T.session(course, null, { random, courses: COURSES });
}
function toLoop(s) {
  s.act({ type: "target", value: 4 });
  while (s.state.phase === "diag") s.act({ type: "answer", choice: T.IDK });
  s.act({ type: "start" });
  assert(s.state.phase === "loop" && s.state.cur, "the loop did not start");
}

// 1. A wrong answer gets a narrower question, not the answer. Three failures: a direct explanation, then a re-test.
{
  const s = freshSession("learning");
  toLoop(s);
  // The first question on new material follows an introduction.
  assert(s.state.log.some((m) => m.t === "intro"), "no introduction before the first question on new material");
  // Make sure there is no pushback in the way: answer wrong with "guess".
  let q = s.view().q;
  if (q.kind === "teach") throw new Error("the first question should not be a teach-back");
  s.act({ type: "answer", choice: wrongChoice(q), conf: "sure" });
  if (s.view().type === "push") s.act({ type: "push", hold: true });
  assert(s.view().mode === "probe", "a wrong answer did not get a narrower question");
  assert(!s.state.log.slice(-3).some((m) => m.t === "explain"), "a first wrong answer was explained directly");
  // Fail the probe, then the question again: that's three failures.
  const p = q.probes[s.state.cur.probe];
  s.act({ type: "pick", choice: (p.answer + 1) % p.options.length });
  assert(s.view().mode === "ask", "after the probe, the original question should come back");
  s.act({ type: "answer", choice: wrongChoice(q), conf: "think" });
  if (s.view().type === "push") s.act({ type: "push", hold: true });
  const explained = s.state.log.filter((m) => m.t === "explain").pop();
  assert(explained && explained.q === q.id, "three failures did not lead to a direct explanation");
  assert(s.state.cur && s.state.cur.ctx === "retest" && s.state.cur.q !== q.id, "the explanation was not followed by a re-test from another angle");
  assert(s.state.due.some((d) => d.skill === q.skill), "no later re-test was scheduled");
  // A right answer to the re-test is prompted: it must not count as unprompted.
  const r = s.view().q;
  s.act(rightMove(s.view(), s.state));
  while (s.state.cur && s.state.cur.q === r.id) s.act(rightMove(s.view(), s.state));
  const ev = s.state.ev[r.skill].find((e) => e.q === r.id);
  assert(!ev || !ev.un, "a re-test right after an explanation counted as unprompted recall");
}

// 2. A lucky guess doesn't count as evidence.
{
  const s = freshSession("attention");
  toLoop(s);
  const q = s.view().q;
  const skill = q.skill;
  const right = rightMove(s.view(), s.state);
  right.conf = "guess";
  s.act(right);
  while (s.state.cur && s.state.cur.q === q.id) s.act(rightMove(s.view(), s.state));
  assert(!s.state.ev[skill].some((e) => e.q === q.id), "a guessed answer counted as evidence");
  assert(s.state.stats.conf.guess[0] === 1, "the guess was not recorded for calibration");
}

// 3. Levels need two separate checks, one of them unprompted.
{
  const s = freshSession("serving");
  toLoop(s);
  const skill = s.state.focus;
  let guard = 0;
  while (s.state.levels[skill] === 0 && guard++ < 30) s.act(rightMove(s.view(), s.state));
  assert(s.state.levels[skill] === 1, "level 0 → 1 never happened");
  const ups = s.state.log.filter((m) => m.t === "level");
  assert(ups.length === 1 && ups[0].to === 1, "a level jumped more than one step");
  // Every level change is followed by the map.
  const idx = s.state.log.indexOf(ups[0]);
  assert(s.state.log[idx + 1] && s.state.log[idx + 1].t === "map", "the map did not follow a level change");
}

// 4. A failed review lowers the level and makes that subskill the focus.
{
  const s = freshSession("learning");
  toLoop(s);
  const first = s.state.focus;
  let guard = 0;
  while (s.state.levels[first] < 2 && guard++ < 60) s.act(rightMove(s.view(), s.state));
  assert(s.state.levels[first] >= 2, "could not raise the first subskill");
  // Move on and play until a review of the first subskill appears.
  const other = COURSES[0].skills.find((x) => x.id !== first).id;
  s.act({ type: "focus", skill: other });
  guard = 0;
  while (!(s.state.cur && s.state.cur.ctx === "review" && s.view().mode === "ask") && guard++ < 80) s.act(rightMove(s.view(), s.state));
  assert(s.state.cur && s.state.cur.ctx === "review", "no unannounced review came up");
  const reviewed = s.view().q.skill;
  const L = s.state.levels[reviewed];
  // The review must not announce itself before the answer.
  const qMsg = s.state.log[s.state.log.length - 1];
  assert(qMsg.t === "q" && !/review/i.test(JSON.stringify(s.state.log.slice(-2).filter((m) => m.t === "tutor"))), "the review was announced");
  s.act({ type: "answer", choice: wrongChoice(s.view().q), conf: "think" });
  if (s.view().type === "push") s.act({ type: "push", hold: true });
  assert(s.state.levels[reviewed] === L - 1, "a failed review did not lower the level");
  assert(s.state.focus === reviewed, "a failed review did not make that subskill the focus");
  assert(s.state.stats.slipped === 1, "the slip was not counted");
}

// 5. Devil's advocate: holding a right answer counts as defended; caving doesn't count.
{
  let defended = false;
  let caved = false;
  for (let attempt = 0; attempt < 40 && !(defended && caved); attempt++) {
    const s = freshSession("attention");
    seed = 1000 + attempt;
    toLoop(s);
    for (let i = 0; i < 25 && !(defended && caved); i++) {
      const v = s.view();
      if (v.type === "push") {
        const right = T.isCorrect(v.q, s.state.cur.pushChoice);
        if (right && !defended) {
          s.act({ type: "push", hold: true });
          assert(s.state.stats.defended >= 1, "holding a right answer was not counted");
          defended = true;
        } else if (right && !caved) {
          s.act({ type: "push", hold: false });
          s.act({ type: "answer", choice: wrongChoice(v.q), conf: "think" });
          assert(s.state.stats.caved === 1, "changing a right answer was not counted");
          caved = true;
        } else s.act(rightMove(v, s.state));
      } else s.act(rightMove(v, s.state));
    }
  }
  assert(defended && caved, "pushback never appeared on a right answer");
}

// 6. A failed final goes back to the loop with lower levels.
{
  const s = freshSession("serving");
  for (const sk of COURSES[2].skills) s.state.levels[sk.id] = 4;
  s.state.phase = "loop";
  s.state.target = 4;
  s.act({ type: "practice" }); // ignored outside "done"
  // next() starts the final at once, since everything is at target.
  s.state.phase = "done";
  s.act({ type: "practice" });
  assert(s.state.phase === "final", "the final did not start");
  while (s.state.phase === "final") {
    const v = s.view();
    assert(v.ctx === "final", "a non-final question during the final");
    s.act({ type: "answer", choice: wrongChoice(v.q), conf: "think" });
  }
  assert(s.state.log.some((m) => m.t === "final" && !m.pass), "no failed scorecard");
  assert(s.state.phase === "loop", "a failed final did not return to the loop");
  assert(COURSES[2].skills.some((sk) => s.state.levels[sk.id] < 4), "a failed final did not lower any level");
}

// ------------------------------------------------------------ commands and save state

{
  hooks.openCourse("attention");
  hooks.act({ type: "practice" });
  assert(st().phase === "loop", "practice did not resume the loop");
  assert(!lastOf("final") || st().log.lastIndexOf(lastOf("final")) < st().log.length - 3, "practice restarted the final");
  // Fail one question all the way, on the page, so probes and explanations render.
  const shown = () => st().log.some((m) => m.t === "probe") && st().log.some((m) => m.t === "explain");
  for (let i = 0; i < 40 && !shown(); i++) {
    const v = view();
    if (v.type === "push") hooks.act({ type: "push", hold: true });
    else if (v.mode === "ask") hooks.act({ type: "answer", choice: wrongChoice(v.q), conf: "sure" });
    else if (v.mode === "probe") hooks.act({ type: "pick", choice: (v.q.probes[st().cur.probe].answer + 1) % v.q.probes[st().cur.probe].options.length });
    else hooks.act(rightMove(v));
  }
  assert(shown(), "the page never showed a probe and an explanation");
  collectTypes();
  const cmds = ["show progress", "harder", "harder", "easier", "help", "what is softmax?", "tell me about the kv cache", "nonsense", "save state"];
  for (const c of cmds) hooks.runCommand(c);
  assert(st().diff === 0, "harder, harder, easier should end at normal");
  const quick = st().log.filter((m) => m.t === "quick");
  assert(quick.length === 2 && quick[0].skill === "softmax" && quick[1].skill === "kv", "quick answers did not find the right subskills");
  const block = lastOf("save").text;
  assert(/^OFFICE HOURS · SAVED STATE/.test(block) && /code: OH1\./.test(block), "the save block is malformed");
  // "just tell me": answers the current question directly; it doesn't count.
  const q = st().cur.q;
  hooks.runCommand("just tell me");
  assert(lastOf("explain").q === q, "just tell me did not explain the current question");
  assert(st().cur && st().cur.q !== q, "just tell me did not move on");
  // Resume from the saved block: same levels.
  collectTypes();
  const levels = JSON.stringify(T.decode(block).levels);
  hooks.openCourse("learning");
  hooks.runCommand("resume from: " + block);
  assert(st().course === "attention" && JSON.stringify(st().levels) === levels, "resume did not restore the saved state");
  assert(st().cur, "resume lost the open question");
  hooks.runCommand("resume from: garbage");
  assert(/couldn't read/.test(lastOf("tutor").text), "a bad saved state was not rejected");
  // "just tell me" is refused in the diagnostic.
  const s = freshSession("learning");
  s.act({ type: "target", value: 5 });
  s.command("just tell me");
  assert(s.state.phase === "diag" && /spoil/.test(s.state.log[s.state.log.length - 1].text), "just tell me worked during the diagnostic");
}

// ------------------------------------------------------------ every screen and message type

hooks.setScreen("home");
assert(/Office Hours/.test(app.innerHTML) && /Teach me properly/.test(app.innerHTML) && /Just a quick answer/.test(app.innerHTML), "the home screen lacks the guard");
hooks.setScreen("reference");
assert(/Quick answers/.test(app.innerHTML) && /Softmax/.test(app.innerHTML), "the quick-answer desk did not render");
hooks.openCourse("serving");
collectTypes();
for (const t of ["tutor", "you", "q", "probe", "why", "fix", "explain", "intro", "map", "level", "final", "summary", "save", "quick"]) {
  assert(everTypes.has(t), `no “${t}” message was ever produced`);
}
for (const c of COURSES) {
  hooks.openCourse(c.id);
  assert(/Skill map/.test(app.innerHTML), `${c.id}: the session did not render`);
}
// Library progress function.
const gamesJs = fs.readFileSync(path.join(root, "../../games.js"), "utf8");
const libCtx = { localStorage: context.localStorage, console };
libCtx.window = libCtx;
vm.createContext(libCtx);
vm.runInContext(gamesJs, libCtx);
const entry = libCtx.LL_GAMES.find((g) => g.id === "office-hours");
assert(entry, "games.js has no office-hours entry");
const progress = entry.progress();
assert(progress && progress.percent > 0 && progress.stats.length === 3, "the library progress is wrong");

console.log(`Smoke test OK: ${summaries.join("; ")}; full mastery to 5/5; probes, explanations, guesses, reviews, pushback, failed final, commands, save and resume.`);
