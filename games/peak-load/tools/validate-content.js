#!/usr/bin/env node
// Check Peak Load content: prefixes, the field manual and every shift (phases, stars and review questions).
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
for (const [, src] of html.matchAll(/<script src="(js\/content\/[^"?]+)(?:\?v=[^"]*)?"><\/script>/g)) {
  vm.runInContext(fs.readFileSync(path.join(root, src), "utf8"), context, { filename: src });
}

const problems = [];
const fail = (where, message) => problems.push(`${where}: ${message}`);
const prefixes = context.PL_PREFIXES || [];
const manual = context.PL_MANUAL || [];
const shifts = context.PL_SHIFTS || [];
const prefixIds = new Set();
const letters = new Set();
const colour = /^#[0-9a-f]{6}$/i;

if (prefixes.length < 2) fail("prefixes", "need at least 2");
prefixes.forEach((p, i) => {
  const where = `prefix ${p.id || i}`;
  if (!p.id || prefixIds.has(p.id)) fail(where, "missing or duplicate id");
  prefixIds.add(p.id);
  if (!p.letter || p.letter.length !== 1 || letters.has(p.letter)) fail(where, "needs a unique one-letter mark (colour alone is not enough)");
  letters.add(p.letter);
  if (!p.name) fail(where, "missing name");
  if (!colour.test(p.color || "")) fail(where, "color must be #rrggbb");
});

const manualIds = new Set();
manual.forEach((m, i) => {
  const where = `manual ${m.id || i}`;
  if (!m.id || manualIds.has(m.id)) fail(where, "missing or duplicate id");
  manualIds.add(m.id);
  ["title", "glyph", "summary"].forEach((k) => m[k] || fail(where, `missing ${k}`));
  if (!Array.isArray(m.body) || m.body.length < 2) fail(where, "body needs at least 2 paragraphs");
  if (!Array.isArray(m.sources) || !m.sources.length) fail(where, "needs at least one source");
  (m.sources || []).forEach((s) => {
    if (!s.title || !/^https:\/\//.test(s.url || "")) fail(where, `bad source ${JSON.stringify(s)}`);
  });
});

if (!shifts.length) fail("shifts", "no shifts");
const shiftIds = new Set();
const checkMix = (where, p) => {
  if (!(p.long >= 0 && p.long <= 1)) fail(where, "long must be a share between 0 and 1");
  ["hard", "vip"].forEach((k) => p[k] == null || (p[k] >= 0 && p[k] <= 1) || fail(where, `${k} must be a share between 0 and 1`));
  if (!Array.isArray(p.prefixes) || !p.prefixes.length) fail(where, "needs prefixes");
  (p.prefixes || []).forEach((id) => prefixIds.has(id) || fail(where, `unknown prefix ${id}`));
};
shifts.forEach((s, i) => {
  const where = `shift ${s.id || i}`;
  if (!s.id || shiftIds.has(s.id)) fail(where, "missing or duplicate id");
  shiftIds.add(s.id);
  ["name", "day", "subtitle", "intro"].forEach((k) => s[k] || fail(where, `missing ${k}`));
  if (!Array.isArray(s.news) || !s.news.length) fail(where, "news must list what is new");
  if (!Array.isArray(s.gpus) || s.gpus.length < 1 || s.gpus.length > 2) fail(where, "gpus must list 1 or 2 GPUs");
  (s.gpus || []).forEach((g) => ["big", "small"].includes(g.kind) || fail(where, `unknown GPU kind ${g.kind}`));
  const hasBig = (s.gpus || []).some((g) => g.kind === "big");
  if (!hasBig) fail(where, "needs a big GPU, or hard requests could never be answered");
  if (!(s.soloRate > 0 && s.soloRate <= 1)) fail(where, "soloRate must be in (0, 1]");
  if (!Array.isArray(s.stars) || s.stars.length !== 3 || !s.stars.every((x, k) => k === 0 || x > s.stars[k - 1])) fail(where, "stars must be 3 rising values");
  if (s.endless) {
    if (!(s.lives > 0)) fail(where, "endless needs lives");
    const r = s.ramp || {};
    if (!(r.start > 0 && r.step > 0 && r.every > 0 && r.faultEvery > 0)) fail(where, "ramp needs start, step, every and faultEvery");
    checkMix(`${where} ramp`, r);
    return;
  }
  if (!s.stars.every((x) => x > 0 && x < 1)) fail(where, "stars must be shares between 0 and 1");
  if (!(s.duration >= 60 && s.duration <= 600)) fail(where, "duration must be 60–600 s");
  if (!(s.quiet >= 0 && s.quiet < s.duration / 2)) fail(where, "quiet must be between 0 and half the duration");
  const phases = s.phases || [];
  if (!phases.length || phases[0].at !== 0) fail(where, "the first phase must start at 0");
  phases.forEach((p, k) => {
    const pw = `${where} phase ${k + 1}`;
    if (k && !(p.at > phases[k - 1].at)) fail(pw, "phases must be in time order");
    if (!(p.at < s.duration)) fail(pw, "starts after the shift ends");
    if (!(p.rate > 0 && p.rate <= 3)) fail(pw, "rate must be in (0, 3] requests per second");
    checkMix(pw, p);
    if (p.hard && !(s.gpus || []).some((g) => g.kind === "small")) fail(pw, "hard requests only matter with a small GPU");
    if (!p.title || !p.tip) fail(pw, "needs a title and a tip");
    if (p.manual && !manualIds.has(p.manual)) fail(pw, `unknown manual entry ${p.manual}`);
    if (p.fault != null && !(s.gpus || [])[p.fault]) fail(pw, `fault names GPU ${p.fault}, which does not exist`);
  });
  const review = s.review || [];
  if (review.length < 2) fail(where, "needs at least 2 review questions");
  review.forEach((q, k) => {
    const qw = `${where} review ${k + 1}`;
    if (!q.q || !q.explain) fail(qw, "needs q and explain");
    if (!Array.isArray(q.options) || q.options.length < 2 || new Set(q.options).size !== q.options.length) fail(qw, "needs 2+ distinct options");
    if (!(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < (q.options || []).length)) fail(qw, "answer index out of range");
    if (q.manual && !manualIds.has(q.manual)) fail(qw, `unknown manual entry ${q.manual}`);
  });
});
// Every manual entry is introduced by some shift.
manual.forEach((m) => shifts.some((s) => (s.phases || []).some((p) => p.manual === m.id)) || fail(`manual ${m.id}`, "no shift introduces it"));

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`${problems.length} problem(s).`);
  process.exit(1);
}
console.log(`Content OK: ${prefixes.length} prefixes, ${manual.length} manual entries, ${shifts.filter((s) => !s.endless).length} shifts + ${shifts.filter((s) => s.endless).length} endless, ${shifts.reduce((n, s) => n + s.review.length, 0)} review questions.`);
