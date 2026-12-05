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
for (const [, src] of html.matchAll(/<script src="(js\/content\/[^"]+)"><\/script>/g)) {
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
shifts.forEach((s, i) => {
  const where = `shift ${s.id || i}`;
  if (!s.id || shiftIds.has(s.id)) fail(where, "missing or duplicate id");
  shiftIds.add(s.id);
  ["name", "subtitle", "intro"].forEach((k) => s[k] || fail(where, `missing ${k}`));
  if (!(s.duration >= 60 && s.duration <= 600)) fail(where, "duration must be 60–600 s");
  if (!(s.quiet >= 0 && s.quiet < s.duration / 2)) fail(where, "quiet must be between 0 and half the duration");
  if (![1, 2].includes(s.gpus)) fail(where, "gpus must be 1 or 2");
  if (!(s.soloRate > 0 && s.soloRate <= 1)) fail(where, "soloRate must be in (0, 1]");
  if (!Array.isArray(s.stars) || s.stars.length !== 3 || !s.stars.every((x, k) => x > 0 && x < 1 && (k === 0 || x > s.stars[k - 1]))) fail(where, "stars must be 3 rising shares between 0 and 1");
  const phases = s.phases || [];
  if (!phases.length || phases[0].at !== 0) fail(where, "the first phase must start at 0");
  phases.forEach((p, k) => {
    const pw = `${where} phase ${k + 1}`;
    if (k && !(p.at > phases[k - 1].at)) fail(pw, "phases must be in time order");
    if (!(p.at < s.duration)) fail(pw, "starts after the shift ends");
    if (!(p.rate > 0 && p.rate <= 3)) fail(pw, "rate must be in (0, 3] requests per second");
    if (!(p.long >= 0 && p.long <= 1)) fail(pw, "long must be a share between 0 and 1");
    if (!Array.isArray(p.prefixes) || !p.prefixes.length) fail(pw, "needs prefixes");
    (p.prefixes || []).forEach((id) => prefixIds.has(id) || fail(pw, `unknown prefix ${id}`));
    if (!p.title || !p.tip) fail(pw, "needs a title and a tip");
    if (p.manual && !manualIds.has(p.manual)) fail(pw, `unknown manual entry ${p.manual}`);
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

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`${problems.length} problem(s).`);
  process.exit(1);
}
console.log(`Content OK: ${prefixes.length} prefixes, ${manual.length} manual entries, ${shifts.length} shift(s), ${shifts.reduce((n, s) => n + s.review.length, 0)} review questions.`);
