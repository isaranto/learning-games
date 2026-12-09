#!/usr/bin/env node
// Check Office Hours content: courses, subskills, questions, probes, diagnostics and finals.
// It enforces what the tutor relies on: every subskill can be taught from level 0 to 5
// (two questions per tier, an edge case and a teach-back), every teaching question has a
// narrower probe for wrong answers, and every explanation exists.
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
for (const [, src] of html.matchAll(/<script src="(js\/(?:courses\/[^"?]+|tutor\.js))(?:\?v=[^"]*)?"><\/script>/g)) {
  vm.runInContext(fs.readFileSync(path.join(root, src), "utf8"), context, { filename: src });
}

const T = context.OH_TUTOR;
const courses = context.OH_COURSES || [];
const problems = [];
const fail = (where, message) => problems.push(`${where}: ${message}`);
const ids = new Set();
const KINDS = Object.keys(T.KIND_LABELS);

function checkText(where, text) {
  if (typeof text !== "string" || !text.trim()) return fail(where, "empty text");
  if ((text.match(/`/g) || []).length % 2) fail(where, "unbalanced backticks");
  if ((text.match(/\*\*/g) || []).length % 2) fail(where, "unbalanced ** bold");
}
const LENGTH_TELL = 1.2;

function checkOptions(where, options, answer, isProbe) {
  if (!Array.isArray(options) || options.length < 2 || options.length > 6) return fail(where, "needs 2–6 options");
  options.forEach((o, i) => checkText(`${where} option ${i}`, o));
  if (new Set(options).size !== options.length) fail(where, "duplicate options");
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) fail(where, `answer ${answer} is not an option`);
  // Probes are scaffolding and may lean on a hint; elsewhere, with 3+ options, the right one must not stand out as the longest: that's a tell.
  if (!isProbe && options.length >= 3 && Number.isInteger(answer) && options[answer]) {
    const longest = Math.max(...options.filter((_, i) => i !== answer).map((o) => o.length));
    if (options[answer].length > longest * LENGTH_TELL) fail(where, `the answer is ${(options[answer].length / longest).toFixed(2)}× the longest distractor`);
  }
}
function checkSource(where, source) {
  if (source === undefined) return;
  if (!source.title || !/^https:\/\//.test(source.url || "")) fail(where, "a source needs a title and an https url");
}

if (courses.length !== 3) fail("courses", `expected 3 courses, found ${courses.length}`);
let questionCount = 0;
let probeCount = 0;
for (const course of courses) {
  const where = `course ${course.id}`;
  if (ids.has(course.id)) fail(where, "duplicate course id");
  ids.add(course.id);
  for (const key of ["title", "blurb", "icon", "accent"]) if (!course[key]) fail(where, `missing ${key}`);
  const skills = course.skills || [];
  if (skills.length < 4 || skills.length > 10) fail(where, `needs 4–10 subskills, has ${skills.length}`);
  const skillIds = new Set();
  for (const s of skills) {
    if (skillIds.has(s.id)) fail(where, `duplicate subskill ${s.id}`);
    skillIds.add(s.id);
    if (!s.name || s.name.length > 21) fail(`${where} ${s.id}`, "the name must be 1–21 characters (it's padded in the ASCII map)");
    checkText(`${where} ${s.id} intro`, s.intro);
    if (!Array.isArray(s.keywords) || !s.keywords.length) fail(`${where} ${s.id}`, "needs keywords for quick answers");
  }

  const byId = {};
  for (const q of course.questions || []) {
    const qw = `${where} ${q.id}`;
    questionCount++;
    if (!q.id || ids.has(q.id)) fail(qw, "missing or duplicate id");
    ids.add(q.id);
    byId[q.id] = q;
    if (!KINDS.includes(q.kind)) fail(qw, `unknown kind ${q.kind}`);
    if (![1, 2, 3, 4].includes(q.tier)) fail(qw, "tier must be 1–4");
    if ((q.kind === "edge" || q.kind === "teach") && q.tier !== 4) fail(qw, "edge cases and teach-backs are tier 4");
    if (q.use === "final") {
      if (!Array.isArray(q.skills) || !q.skills.length || q.skills.some((s) => !skillIds.has(s))) fail(qw, "a final question needs valid skills: []");
    } else if (!skillIds.has(q.skill)) fail(qw, `unknown subskill ${q.skill}`);
    if (q.use && !["diag", "final"].includes(q.use)) fail(qw, `unknown use ${q.use}`);
    checkText(`${qw} q`, q.q);
    checkSource(qw, q.source);
    if (q.kind === "compute") {
      if (!q.input || typeof q.input.answer !== "number") fail(qw, "a compute question needs input.answer");
      else if (!T.isCorrect(q, String(q.input.answer))) fail(qw, "its own answer doesn't check as correct");
    } else if (q.kind === "teach") {
      if (!Array.isArray(q.lines) || q.lines.length < 3 || q.lines.length > 5) fail(qw, "a teach-back needs 3–5 lines");
      else {
        q.lines.forEach((l, i) => checkText(`${qw} line ${i}`, l));
        if (!Number.isInteger(q.answer) || !q.lines[q.answer]) fail(qw, "answer must point at the wrong line");
      }
      if (!q.fix) fail(qw, "a teach-back needs a fix question");
      else {
        checkText(`${qw} fix`, q.fix.q);
        checkOptions(`${qw} fix`, q.fix.options, q.fix.answer);
      }
    } else checkOptions(qw, q.options, q.answer);
    if (q.why) {
      checkText(`${qw} why`, q.why.q);
      checkOptions(`${qw} why`, q.why.options, q.why.answer);
    }
    if (q.note !== undefined) checkText(`${qw} note`, q.note);
    if (q.use !== "diag") checkText(`${qw} explain`, q.explain);

    // Teaching questions: a narrower question for wrong answers.
    if (!q.use && q.kind !== "teach") {
      const probes = q.probes || [];
      if (!probes.length) fail(qw, "needs at least one probe");
      for (const [i, p] of probes.entries()) {
        const pw = `${qw} probe ${i}`;
        probeCount++;
        checkText(`${pw} q`, p.q);
        checkOptions(pw, p.options, p.answer, true);
        checkText(`${pw} after`, p.after);
        if (p.mis !== undefined) checkText(`${pw} mis`, p.mis);
        if (p.for !== undefined) {
          if (q.kind === "compute") fail(pw, "compute probes match a wrong value, not options");
          else if (!Array.isArray(p.for) || !p.for.length || p.for.some((k) => k === q.answer || !q.options[k])) fail(pw, "for: must list wrong option indices");
        }
        if (p.value !== undefined) {
          if (q.kind !== "compute") fail(pw, "only compute probes match a value");
          else if (T.isCorrect(q, String(p.value))) fail(pw, "the trap value counts as correct");
        }
      }
    }
  }

  // Every subskill can go from 0 to 5.
  for (const s of skills) {
    const pool = course.questions.filter((q) => !q.use && q.skill === s.id);
    for (const tier of [1, 2, 3]) {
      const n = pool.filter((q) => q.tier === tier).length;
      if (n < 2) fail(`${where} ${s.id}`, `needs at least 2 tier-${tier} questions, has ${n}`);
    }
    if (!pool.some((q) => q.kind === "edge")) fail(`${where} ${s.id}`, "needs an edge-case question");
    if (!pool.some((q) => q.kind === "teach")) fail(`${where} ${s.id}`, "needs a teach-back");
    if (!pool.some((q) => q.tier >= 3 && q.kind !== "teach")) fail(`${where} ${s.id}`, "needs a tier-3+ question for the final");
    const kinds = new Set(pool.map((q) => q.kind));
    if (kinds.size < 4) fail(`${where} ${s.id}`, `uses only ${kinds.size} question kinds; vary them`);
  }

  // The diagnostic: 3–5 questions, easy to hard, no teaching content needed.
  const diag = course.diagnostic || [];
  if (diag.length < 3 || diag.length > 5) fail(where, `the diagnostic needs 3–5 questions, has ${diag.length}`);
  let lastTier = 0;
  for (const id of diag) {
    const q = byId[id];
    if (!q || q.use !== "diag") fail(where, `diagnostic ${id} is not a use: "diag" question`);
    else {
      if (q.tier < lastTier) fail(where, `diagnostic ${id} is easier than the one before it`);
      lastTier = q.tier;
    }
  }
  if (new Set(diag.map((id) => byId[id] && byId[id].skill)).size !== diag.length) fail(where, "each diagnostic question should probe a different subskill");
  const final = course.final || [];
  if (!final.length) fail(where, "needs at least one integrative final question");
  for (const id of final) if (!byId[id] || byId[id].use !== "final") fail(where, `final ${id} is not a use: "final" question`);
  const used = course.questions.filter((q) => q.use);
  for (const q of used) if (!diag.includes(q.id) && !final.includes(q.id)) fail(where, `${q.id} is marked ${q.use} but never used`);
}

if (problems.length) {
  console.log(problems.join("\n"));
  console.log(`${problems.length} problem(s).`);
  process.exit(1);
}
console.log(`Content OK: ${courses.length} courses, ${courses.reduce((n, c) => n + c.skills.length, 0)} subskills, ${questionCount} questions, ${probeCount} probes.`);
