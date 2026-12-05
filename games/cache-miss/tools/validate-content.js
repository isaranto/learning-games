#!/usr/bin/env node
// Check the content of Cache Miss: lines, stations, challenges and bastion sessions.
// It loads the content files listed in index.html and fails with a list of problems.
// Usage: node tools/validate-content.js
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const context = { window: {}, console };
context.window = context;
vm.createContext(context);

const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const contentScripts = [...html.matchAll(/<script src="(js\/(?:(?:lines|bastion)\/[^"?]+|guide\.js))(?:\?v=[^"]*)?"><\/script>/g)].map((m) => m[1]);
for (const src of contentScripts) vm.runInContext(fs.readFileSync(path.join(root, src), "utf8"), context, { filename: src });

const lines = context.CM_LINES || [];
const dojo = context.CM_DOJO || [];
const problems = [];
const fail = (where, message) => problems.push(`${where}: ${message}`);
const SITES = ["eqiad", "codfw", "esams", "ulsfo", "eqsin", "drmrs", "magru"];
const SITE_NUMBERS = { eqiad: 1, codfw: 2, esams: 3, ulsfo: 4, eqsin: 5, drmrs: 6, magru: 7 };
const TYPES = ["signal", "route", "host", "review", "myth", "timeline", "actions"];
const ids = new Set();
// The engine draws at most 4 stations per line (3 stops and the terminus).
const MAX_STATIONS = 4;

function checkId(where, id) {
  if (!id || typeof id !== "string") return fail(where, "missing id");
  if (ids.has(id)) fail(where, `duplicate id ${id}`);
  ids.add(id);
}

function checkSource(where, source) {
  if (!source || !source.title || !source.url) return fail(where, "missing source");
  if (!/^https:\/\/wikitech\.wikimedia\.org\/wiki\//.test(source.url)) fail(where, `source is not a Wikitech page: ${source.url}`);
}

function checkText(where, text, name) {
  if (typeof text !== "string" || !text.trim()) fail(where, `missing ${name}`);
  else if ((text.match(/`/g) || []).length % 2) fail(where, `unbalanced backticks in ${name}`);
}

function checkChallenge(where, c, boss) {
  if (!TYPES.includes(c.type)) return fail(where, `unknown type ${c.type}`);
  if (!Number.isInteger(c.difficulty) || c.difficulty < 1 || c.difficulty > 5) fail(where, "difficulty must be 1 to 5");
  if (c.type !== "host" && c.type !== "myth") checkText(where, c.prompt, "prompt");
  checkText(where, c.explain, "explain");
  checkSource(where, c.source);
  if ((c.type === "timeline" || c.type === "actions") && !boss) fail(where, `${c.type} challenges belong to incident termini only`);
  if (c.type === "signal") {
    if (!Array.isArray(c.options) || c.options.length !== 4) fail(where, "a signal challenge needs 4 options");
    if (!Number.isInteger(c.answer) || c.answer < 0 || c.answer >= (c.options || []).length) fail(where, "answer out of range");
    if (new Set(c.options).size !== (c.options || []).length) fail(where, "duplicate options");
  }
  if (c.type === "route") {
    if (!Array.isArray(c.hops) || c.hops.length < 3) fail(where, "a route needs at least 3 hops");
    if (!Array.isArray(c.decoys) || !c.decoys.length) fail(where, "a route needs at least one decoy");
    if (new Set([...(c.hops || []), ...(c.decoys || [])]).size !== (c.hops || []).length + (c.decoys || []).length) fail(where, "duplicate stops");
  }
  if (c.type === "host") {
    if (!SITES.includes(c.site)) fail(where, `unknown site ${c.site}`);
    const match = /^[a-z][a-z0-9-]*?(\d)\d{3}\.([a-z]+)\.wmnet$|^[a-z][a-z0-9-]*?(\d)\d{3}\.wikimedia\.org$/.exec(c.hostname || "");
    if (!match) fail(where, `unexpected hostname ${c.hostname}`);
    else {
      const digit = Number(match[1] || match[3]);
      if (SITE_NUMBERS[c.site] !== digit) fail(where, `${c.hostname} does not belong to ${c.site}`);
      if (match[2] && match[2] !== c.site) fail(where, `${c.hostname} names another site than ${c.site}`);
    }
    if (!Array.isArray(c.roles) || c.roles.length !== 4) fail(where, "a host challenge needs 4 roles");
    if (!Number.isInteger(c.answer) || c.answer < 0 || c.answer > 3) fail(where, "answer out of range");
  }
  if (c.type === "review") {
    if (!Array.isArray(c.lines) || c.lines.length < 3) fail(where, "a review needs at least 3 lines");
    else if (c.lines.some((l) => ![" ", "+", "-"].includes(l[0]))) fail(where, "each review line starts with a space, + or -");
    if (c.answer !== "ok" && !(Number.isInteger(c.answer) && c.answer >= 0 && c.answer < (c.lines || []).length)) fail(where, "answer must be a line index or \"ok\"");
    if (!c.file) fail(where, "missing file");
  }
  if (c.type === "myth") {
    if (!Array.isArray(c.statements) || c.statements.length < 4) fail(where, "a myth challenge needs at least 4 statements");
    else {
      c.statements.forEach((s, i) => {
        if (typeof s.truth !== "boolean") fail(`${where} statement ${i + 1}`, "truth must be true or false");
        checkText(`${where} statement ${i + 1}`, s.text, "text");
        checkText(`${where} statement ${i + 1}`, s.why, "why");
      });
      const truths = c.statements.filter((s) => s.truth).length;
      if (!truths || truths === c.statements.length) fail(where, "mix runbook and myth statements");
    }
  }
  if (c.type === "timeline") {
    if (!Array.isArray(c.events) || c.events.length < 4) fail(where, "a timeline needs at least 4 events");
    else c.events.forEach((e, i) => (!e.time || !e.text) && fail(`${where} event ${i + 1}`, "needs time and text"));
  }
  if (c.type === "actions") {
    if (!Array.isArray(c.options) || c.options.length < 3) fail(where, "actions need at least 3 options");
    if (!Array.isArray(c.correct) || !c.correct.length || c.correct.length >= (c.options || []).length) fail(where, "correct must name some, not all, options");
    else if (c.correct.some((i) => !Number.isInteger(i) || i < 0 || i >= c.options.length)) fail(where, "correct index out of range");
  }
}

if (lines.length !== 8) fail("lines", `expected 8 lines, found ${lines.length}`);
let challengeCount = 0;
for (const line of lines) {
  const where = `line ${line.id}`;
  checkId(where, line.id);
  for (const key of ["name", "short", "theme", "color", "terminus"]) if (!line[key]) fail(where, `missing ${key}`);
  if (!/^#[0-9a-f]{6}$/i.test(line.color || "")) fail(where, "color must be #rrggbb");
  if (!Array.isArray(line.stations) || line.stations.length < 2 || line.stations.length > MAX_STATIONS) {
    fail(where, `needs 2 to ${MAX_STATIONS} stations`);
    continue;
  }
  const bosses = line.stations.filter((s) => s.boss);
  if (bosses.length !== 1) fail(where, "needs exactly one incident terminus");
  if (!line.stations[line.stations.length - 1].boss) fail(where, "the terminus must be the last station");
  for (const station of line.stations) {
    const sw = `${where} / ${station.id}`;
    checkId(sw, station.id);
    if (!station.name) fail(sw, "missing name");
    if (!station.boss && !station.host) fail(sw, "missing host");
    if (station.boss) {
      const inc = station.incident || {};
      for (const key of ["title", "date", "duration", "impact", "brief", "url"]) if (!inc[key]) fail(sw, `incident needs ${key}`);
      if (!/^https:\/\/wikitech\.wikimedia\.org\/wiki\/Incidents\//.test(inc.url || "")) fail(sw, "incident url must be a Wikitech incident report");
      if (!/^20(2[2-9]|[3-9]\d)-\d\d-\d\d$/.test(inc.date || "")) fail(sw, "incident must be from 2022 or later");
      if (!station.challenges.some((c) => c.type === "timeline")) fail(sw, "an incident terminus needs a timeline");
    }
    if (!Array.isArray(station.challenges) || station.challenges.length < 4) {
      fail(sw, "needs at least 4 challenges");
      continue;
    }
    station.challenges.forEach((c, i) => {
      challengeCount++;
      checkChallenge(`${sw} #${i + 1}`, c, station.boss);
    });
  }
}

const lineIds = new Set(lines.map((l) => l.id));
for (const scenario of dojo) {
  const where = `bastion ${scenario.id}`;
  checkId(where, scenario.id);
  if (!lineIds.has(scenario.line)) fail(where, `unknown line ${scenario.line}`);
  for (const key of ["title", "teaser", "host", "brief", "explain"]) if (!scenario[key]) fail(where, `missing ${key}`);
  checkSource(where, scenario.source);
  if (!Array.isArray(scenario.objectives) || !scenario.objectives.length) fail(where, "needs objectives");
  if (!Array.isArray(scenario.commands) || !scenario.commands.length) fail(where, "needs commands");
  if (!Array.isArray(scenario.solution) || !scenario.solution.length) fail(where, "needs a solution");
  if (!Array.isArray(scenario.hints) || !scenario.hints.length) fail(where, "needs hints");
  const objectiveIds = new Set((scenario.objectives || []).map((o) => o.id));
  const completes = new Set();
  const note = (ids) => [].concat(ids || []).forEach((id) => completes.add(id));
  for (const c of scenario.commands || []) {
    try {
      new RegExp(c.match);
    } catch (e) {
      fail(where, `bad regex ${c.match}`);
    }
    note(c.complete);
  }
  for (const r of scenario.fileRules || []) {
    if (!(r.file in (scenario.files || {}))) fail(where, `file rule for missing file ${r.file}`);
    note(r.complete);
  }
  for (const r of scenario.logRules || []) note(r.complete);
  for (const id of Object.values(scenario.onRead || {})) note(id);
  for (const id of completes) if (!objectiveIds.has(id)) fail(where, `completes unknown objective ${id}`);
  for (const id of objectiveIds) if (!completes.has(id)) fail(where, `objective ${id} can never be completed`);
}

// The field guide: reading for every line, station and session, and the glossary.
const guide = context.CM_GUIDE;
if (!guide) fail("guide", "js/guide.js is not loaded");
else {
  const checkReading = (where, items) => {
    if (!Array.isArray(items) || !items.length) return fail(where, "needs further reading");
    items.forEach((item, i) => {
      checkSource(`${where} reading ${i + 1}`, item);
      if (!item.why) fail(`${where} reading ${i + 1}`, "needs a why line");
    });
  };
  for (const line of lines) {
    checkReading(`guide line ${line.id}`, guide.lines[line.id]);
    for (const station of line.stations || []) checkReading(`guide station ${station.id}`, guide.stations[station.id]);
  }
  for (const scenario of dojo) checkReading(`guide bastion ${scenario.id}`, guide.bastion[scenario.id]);
  const stationIds = new Set(lines.flatMap((l) => (l.stations || []).map((s) => s.id)));
  for (const id of Object.keys(guide.stations)) if (!stationIds.has(id)) fail("guide", `reading for unknown station ${id}`);
  for (const id of Object.keys(guide.bastion)) if (!dojo.some((d) => d.id === id)) fail("guide", `reading for unknown session ${id}`);
  const words = new Set();
  for (const entry of guide.glossary || []) {
    const where = `glossary ${entry.term}`;
    if (!entry.def) fail(where, "needs a definition");
    checkSource(where, entry);
    for (const word of entry.match || []) {
      if (words.has(word)) fail(where, `"${word}" is matched by two entries`);
      words.add(word);
    }
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} problem(s).`);
  process.exit(1);
}
const stations = lines.reduce((n, l) => n + l.stations.length, 0);
console.log(`Content OK: ${lines.length} lines, ${stations} stations, ${challengeCount} challenges, ${dojo.length} bastion sessions, ${guide.glossary.length} glossary terms.`);
