#!/usr/bin/env node
// Smoke test for Office Hours. It needs no browser: the DOM is a stub.
// It loads the page exactly as index.html does, then:
// - plays every course from the diagnostic to a passed final, as a strong student who
//   is right, sure, and holds under pushback; then takes one course to full mastery (5/5);
// - checks the tutor's rules as a struggling student: a wrong answer gets a narrower
//   question, not the answer; three failures get a direct explanation and an immediate
//   re-test; a guess doesn't count; a failed review lowers a level; a failed final sends
//   you back to the loop;
// - turns on the optional AI tutor with a stub in place of LiftWing: written "why?"
//   explanations and teach-backs, partial and wrong grades, fallbacks when the API
//   fails or is rate limited, and AI quick answers;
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
// The AI tutor is on by default. The classic runs below play with it off; it is tested at the end.
const storage0 = { "officehours.ai": "off" };
// The stub for LiftWing: each call takes the next queued reply (an object, or a status number).
const aiCalls = [];
const aiReplies = [];
async function fakeFetch(url, init) {
  aiCalls.push({ url, body: JSON.parse(init.body), headers: init.headers });
  const next = aiReplies.length ? aiReplies.shift() : { verdict: "right", reply: "Yes: that's the reason." };
  if (typeof next === "number") return { ok: false, status: next, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(next) } }] }) };
}
const storage = storage0;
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
  setTimeout, clearTimeout, AbortController,
  // The AI tutor's requests go to this stub, never to the network.
  fetch: (url, init) => fakeFetch(url, init),
  OH_TEST_HOOK: (h) => (hooks = h),
};
context.window = context;
context.addEventListener = noop;
vm.createContext(context);

const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
for (const [, src] of html.matchAll(/<script src="([^"?]+)(?:\?v=[^"]*)?"><\/script>/g)) {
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
  if (v.type === "open") return { type: "write", text: "The right answer.", conf: "think" };
  if (v.type === "text") return { type: "say", text: "Because of the reason in the explanation." };
  if (v.type === "wait") return { type: "graded", verdict: "right", reply: "Yes." };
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
  // A course opens straight into the diagnostic, aiming at 4/5.
  assert(st().phase === "diag" && st().target === 4, `${course.id}: the diagnostic did not start`);
  assert(st().log[0].t === "tutor" && st().log[0].text.includes(course.title), `${course.id}: no greeting`);
  // The diagnostic gives no feedback and no teaching.
  const before = 1;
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

function freshSession(courseId, ai) {
  seed = 777;
  const course = COURSES.find((c) => c.id === courseId);
  return T.session(course, null, { random, courses: COURSES, ai: ai ? () => true : undefined });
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
  // The panel shows the map; the chat only announces the change.
  const idx = s.state.log.indexOf(ups[0]);
  assert(!(s.state.log[idx + 1] && s.state.log[idx + 1].t === "map"), "the chat repeated the map after a level change");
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

// 7. The AI tutor: "why?" in your own words. A partial answer gets a narrower question,
//    two misses get the direct explanation, a right one counts, a failed request falls back.
{
  const s = freshSession("learning", true);
  toLoop(s);
  const toText = () => {
    for (let i = 0; i < 80 && s.view().type !== "text"; i++) s.act(rightMove(s.view(), s.state));
    assert(s.view().type === "text", "the AI tutor never asked for a written explanation");
  };
  // A right explanation, first time: evidence without help.
  toText();
  let q = s.view().q;
  s.act({ type: "say", text: "   " });
  assert(s.view().type === "text", "an empty explanation was accepted");
  s.act({ type: "say", text: "The gradient points uphill." });
  assert(s.view().type === "wait" && s.state.cur.said === "The gradient points uphill.", "sending an explanation did not wait for the grade");
  s.act({ type: "graded", verdict: "right", reply: "Yes: uphill." });
  const aiMsg = s.state.log.filter((m) => m.t === "tutor" && m.ai).pop();
  assert(aiMsg && aiMsg.text === "Yes: uphill.", "the AI tutor's reply was not shown");
  // It counts: either it's in the evidence, or it just raised the level (which clears the evidence).
  const ev = s.state.ev[q.skill].find((e) => e.q === q.id);
  assert((ev && ev.un && !ev.as) || s.state.log.slice(-6).some((m) => m.t === "level" && m.skill === q.skill), "a right written explanation did not count as evidence");
  // Partial, then wrong: a narrower question, then the direct explanation and a re-test.
  toText();
  q = s.view().q;
  s.act({ type: "say", text: "It's just how it works." });
  s.act({ type: "graded", verdict: "partial", reply: "Which way does the loss rise?" });
  assert(s.view().type === "text" && s.state.cur.q === q.id, "a partial explanation did not get another try");
  assert(s.state.log.some((m) => m.t === "say" && m.again), "the second try was not asked for");
  s.act({ type: "say", text: "Still no idea." });
  s.act({ type: "graded", verdict: "wrong", reply: "What does the sign tell you?" });
  const told = s.state.log.filter((m) => m.t === "explain").pop();
  assert(told && told.q === q.id, "two weak explanations did not lead to the direct explanation");
  assert(!s.state.ev[q.skill].some((e) => e.q === q.id), "an explanation that didn't hold counted as evidence");
  assert(!s.state.cur || s.state.cur.q !== q.id, "the question stayed open after the explanation");
  // The request failed: the tutor says so and moves on (or offers the reason as a choice).
  toText();
  q = s.view().q;
  s.act({ type: "say", text: "Because." });
  s.act({ type: "graded", failed: "LiftWing answered with an error (500)." });
  assert(/500.*skip/.test(s.state.log.filter((m) => m.t === "tutor").map((m) => m.text).join(" ")), "a failed request was not reported");
  assert(q.why ? s.view().mode === "why" : !s.state.cur || s.state.cur.q !== q.id, "a failed request did not fall back");
  // A late answer for a question that has moved on is ignored.
  const before = s.state.log.length;
  s.act({ type: "graded", verdict: "right", reply: "late" });
  assert(s.state.log.length === before, "a late grade changed the session");
}

// 7b. The AI tutor: answers in your own words. A wrong one keeps the question open with the tutor's
//     narrower question; a "close" follow-up isn't another miss; a reasoned right answer needs no "why?".
{
  const s = freshSession("learning", true);
  toLoop(s);
  let guard = 0;
  while (!(s.view().type === "open" && s.view().ctx === "loop") && guard++ < 40) s.act(rightMove(s.view(), s.state));
  assert(s.view().type === "open" && s.view().idk && !s.view().followup, "a loop question did not ask for a typed answer");
  const q = s.view().q;
  const mis = (q.probes || []).map((p) => p.mis).find(Boolean) || "";
  s.act({ type: "write", text: "Wrong idea.", conf: "think" });
  assert(s.view().type === "wait", "a typed answer did not wait for its grade");
  s.act({ type: "graded", verdict: "wrong", reply: "What if w were 0?", mis });
  assert(s.view().type === "open" && s.view().followup && s.state.cur.fails === 1, "a wrong typed answer did not keep the question open");
  if (mis) assert(s.state.mis[mis] === 1, "the misconception was not recorded");
  s.act({ type: "write", text: "Getting there.", conf: "think" });
  s.act({ type: "graded", verdict: "wrong", close: true, reply: "So, back to the question?" });
  assert(s.state.cur.fails === 1 && s.view().type === "open", "a close follow-up counted as another miss");
  s.act({ type: "write", text: "The right answer, because of the reason.", conf: "think" });
  s.act({ type: "graded", verdict: "right", reasoned: true, reply: "Yes." });
  if (s.view().type === "push") s.act({ type: "push", hold: true });
  assert(!s.state.cur || s.state.cur.q !== q.id, "a reasoned right answer was asked why");
  assert(s.state.due.some((d) => d.skill === q.skill), "a right answer after a miss was not scheduled for recall");
  // "Show choices" switches the question to multiple choice; a failed request does too.
  guard = 0;
  while (s.view().type !== "open" && guard++ < 40) s.act(rightMove(s.view(), s.state));
  s.act({ type: "choices" });
  assert(s.view().type === "choice", "show choices did not show the choices");
  s.act(rightMove(s.view(), s.state));
  guard = 0;
  while (s.view().type !== "open" && guard++ < 40) s.act(rightMove(s.view(), s.state));
  s.act({ type: "write", text: "x", conf: "think" });
  s.act({ type: "graded", failed: "The AI tutor took too long to answer." });
  assert(s.view().type === "choice" && /choices instead/.test(s.state.log[s.state.log.length - 1].text), "a failed grade did not fall back to choices");
  // Three misses: the direct explanation.
  s.act(rightMove(s.view(), s.state));
  guard = 0;
  while (!(s.view().type === "open" && s.view().ctx === "loop") && guard++ < 40) s.act(rightMove(s.view(), s.state));
  const q2 = s.view().q;
  for (let k = 0; k < 3 && s.state.cur && s.state.cur.q === q2.id; k++) {
    if (s.view().type !== "open") break;
    s.act({ type: "write", text: "Wrong.", conf: "think" });
    s.act({ type: "graded", verdict: "wrong", reply: "Hmm?" });
    if (s.view().type === "push") s.act({ type: "push", hold: true });
  }
  assert(s.state.log.some((m) => m.t === "explain" && m.q === q2.id), "three wrong typed answers did not get the direct explanation");
}

// 8. The AI tutor: a teach-back in your own words after the correction.
{
  const s = freshSession("attention", true);
  for (const sk of COURSES[1].skills) s.state.levels[sk.id] = 4;
  s.state.target = 5;
  s.state.phase = "done";
  s.act({ type: "practice" });
  let seenTeach = false;
  for (let i = 0; i < 120 && !seenTeach; i++) {
    const v = s.view();
    if (v.type === "text" && v.kind === "teach") seenTeach = true;
    else s.act(rightMove(v, s.state));
  }
  assert(seenTeach, "a teach-back never asked for a written explanation");
  s.act({ type: "say", text: "Here is how I'd explain it to a newcomer." });
  s.act({ type: "graded", verdict: "right", reply: "A newcomer would learn the right thing from that." });
  const skill = s.state.log.filter((m) => m.t === "say" && m.k === "teach").pop();
  assert(skill, "no teach-back message");
}

// 9. The AI tutor: one-off questions it doesn't have a hand-written answer for.
{
  const s = freshSession("serving", true);
  toLoop(s);
  const open = s.state.cur.q;
  const r = s.command("is the sky blue?");
  assert(r.ai && s.state.aiq && s.state.aiq.open === open, "a question was not handed to the AI tutor");
  s.command("why is it blue?");
  assert(s.state.log.slice(-2).some((m) => /One at a time/.test(m.text)), "a second question while one was pending was not refused");
  s.act({ type: "aiquick", answer: "Outside office hours." });
  assert(!s.state.aiq && s.state.log.some((m) => m.t === "aiquick"), "the AI answer was not shown");
  assert(s.state.cur && s.state.cur.q === open, "a quick question lost the open question");
  s.command("what is softmax?");
  assert(s.state.log.filter((m) => m.t === "quick").pop().skill === "softmax", "a hand-written quick answer was not preferred");
  // Not during the diagnostic.
  const d = freshSession("serving", true);
  d.act({ type: "target", value: 4 });
  d.command("is the sky blue?");
  assert(!d.state.aiq && d.state.log.slice(-2).some((m) => /Not during the diagnostic/.test(m.text)), "an AI question was allowed during the diagnostic");
}

// 10. A whole course with the AI tutor on still reaches a passed final.
{
  const s = freshSession("learning", true);
  toLoop(s);
  let written = 0;
  for (let i = 0; i < 1200 && s.state.phase !== "done"; i++) {
    const v = s.view();
    if (v.type === "text") written++;
    s.act(rightMove(v, s.state));
  }
  assert(s.state.phase === "done", `with the AI tutor on, the course did not finish (levels ${JSON.stringify(s.state.levels)})`);
  assert(written >= 3, "the AI tutor rarely asked for a written explanation");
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
assert(/Office Hours/.test(app.innerHTML) && /Quick answers/.test(app.innerHTML) && COURSES.every((c) => app.innerHTML.includes(c.title)), "the home screen is missing a course or the quick answers");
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

// ------------------------------------------------------------ the AI tutor on the page, with the LiftWing stub

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};
// Play on the page as a strong student; the page sends typed answers to the stub, so wait for each.
async function playPage(until, limit) {
  for (let i = 0; i < limit; i++) {
    const v = view();
    if (until(v)) return v;
    if (v.type === "wait") await settle();
    else if (v.type === "plan") hooks.act({ type: "start" });
    else hooks.act(rightMove(v));
  }
  throw new Error("the page got stuck with the AI tutor on: " + view().type);
}

(async () => {
  // On by default, and the switch says so.
  delete storage["officehours.ai"];
  hooks.setScreen("home");
  assert(/role="switch" aria-checked="true"/.test(app.innerHTML) && /AI tutor on/.test(app.innerHTML), "the AI tutor should be on by default, and say what it sends");
  hooks.toggleAI();
  assert(storage["officehours.ai"] === "off" && /AI tutor off/.test(app.innerHTML), "the AI switch did not turn it off");
  hooks.toggleAI();

  delete hooks.store.sessions.learning;
  hooks.openCourse("learning");
  assert(/AI on/.test(app.innerHTML), "the session does not show the AI tutor is on");
  // The diagnostic takes typed answers too, and gives no feedback on them.
  assert(view().type === "open" && view().ctx === "diag", "the diagnostic did not ask for a typed answer");
  aiReplies.push({ verdict: "wrong", reasoned: false, mis: "", reply: "What happens to the loss if you step uphill?" });
  context.document.getElementById("say-input").value = "No idea, maybe up?";
  hooks.submitText();
  assert(view().type === "wait" && hooks.inflight, "the page did not send the typed answer");
  await settle();
  let call = aiCalls[aiCalls.length - 1];
  assert(/api\.wikimedia\.org\/service\/lw\/inference\/v1\/models\/llm-qwen38-27b\/openai\/v1\/chat\/completions$/.test(call.url), "the wrong endpoint");
  assert(call.body.model === "llm-qwen38-27b" && call.body.response_format.type === "json_schema" && call.headers["Api-User-Agent"], "the request is wrong");
  assert(/No idea, maybe up\?/.test(call.body.messages[1].content) && /Right answer:/.test(call.body.messages[1].content), "the answer or the answer key was not sent");
  assert(!st().log.some((m) => m.t === "tutor" && m.ai), "the diagnostic showed the AI tutor's reply");
  assert(st().diag.res.length === 1 && !st().diag.res[0].ok, "the typed diagnostic answer was not recorded");

  // Into the loop: a wrong typed answer gets the tutor's narrower question, and the box stays open.
  await playPage((v) => st().phase === "loop" && v.type === "open" && !v.followup, 60);
  const q = view().q;
  aiReplies.push({ verdict: "wrong", reasoned: false, mis: "", reply: "Try $w = 0$: which way is downhill?" });
  context.document.getElementById("say-input").value = "It goes the other way.";
  hooks.submitText();
  await settle();
  // Devil's advocate can come first, for wrong answers too.
  if (view().type === "push") hooks.act({ type: "push", hold: true });
  const reply = st().log.filter((m) => m.t === "tutor" && m.ai).pop();
  assert(reply && reply.text === "Try `w = 0`: which way is downhill?", "the narrower question was not shown, or LaTeX was not tidied: " + (reply && reply.text));
  assert(view().type === "open" && view().followup && st().cur.q === q.id, "after a wrong typed answer, the question did not stay open");
  // Rate limited: the tutor says so and offers the choices.
  aiReplies.push(429);
  context.document.getElementById("say-input").value = "Downhill, so subtract.";
  hooks.submitText();
  await settle();
  assert(/100 requests an hour/.test(st().log.map((m) => m.text || "").join(" ")), "a rate limit was not explained");
  assert(view().type === "choice", "after a failed request, the choices were not offered");
  hooks.act(rightMove(view()));

  // A question for the tutor through the ask bar.
  aiReplies.push({ answer: "That's outside office hours." });
  hooks.runCommand("who won the world cup in 2018");
  assert(/thinking about your question/.test(app.innerHTML), "the page did not show it was waiting for the tutor");
  await settle();
  assert(lastOf("aiquick") && /outside office hours/.test(lastOf("aiquick").text), "the tutor's answer was not shown");

  // A late result for a question the player has moved on from is dropped.
  await playPage((v) => v.type === "open", 60);
  context.document.getElementById("say-input").value = "Something.";
  hooks.submitText();
  const was = st().cur.q;
  hooks.runCommand("just tell me");
  await settle();
  assert(!st().cur || st().cur.q !== was, "just tell me did not move on");
  assert(!(st().cur && st().cur.mode === "grading" && st().cur.q !== was && st().log.filter((m) => m.t === "you").pop().text === "Something."), "a late grade was applied to the next question");

  // The whole course still finishes with the AI tutor on.
  await playPage((v) => st().phase === "done", 1500);
  assert(lastOf("final") && lastOf("final").pass, "the course did not finish with the AI tutor on");

  // Turned off: choices, and nothing more is sent.
  storage["officehours.ai"] = "off";
  const calls = aiCalls.length;
  hooks.openCourse("attention");
  hooks.act({ type: "practice" });
  for (let i = 0; i < 40; i++) hooks.act(rightMove(view()));
  await settle();
  assert(aiCalls.length === calls && view().type !== "open" && view().type !== "text", "the AI tutor was used while off");

  console.log(`Smoke test OK: ${summaries.join("; ")}; full mastery to 5/5; probes, explanations, guesses, reviews, pushback, failed final, commands, save and resume; the AI tutor (${aiCalls.length} stubbed requests).`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
