#!/usr/bin/env node
// Check the Latent Space deck: packs, words and definitions.
// Usage: node tools/validate-content.js
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const context = { console };
context.window = context;
vm.createContext(context);
for (const src of ["js/words.js", "js/core.js"]) vm.runInContext(fs.readFileSync(path.join(root, src), "utf8"), context, { filename: src });

const packs = context.LS_PACKS || [];
const words = context.LS_WORDS || [];
const CORE = context.LS_CORE;
const problems = [];
const fail = (where, message) => problems.push(`${where}: ${message}`);

if (packs.length > 10) fail("packs", "a match code holds at most 10 packs");
const packIds = new Set();
for (const p of packs) {
  if (!p.id || !p.name || !p.short || !p.color || !p.blurb) fail(`pack ${p.id}`, "needs id, name, short, color and blurb");
  if (packIds.has(p.id)) fail(`pack ${p.id}`, "duplicate id");
  packIds.add(p.id);
}

const seen = new Set();
for (const entry of words) {
  const [word, pack, def] = entry;
  const where = `word ${word}`;
  if (entry.length !== 3) fail(where, "must be [WORD, pack, definition]");
  if (!/^[A-Z0-9][A-Z0-9 /-]*[A-Z0-9]$/.test(word)) fail(where, "use capital letters, digits, spaces, / or -");
  if (word.length > 14) fail(where, "longer than 14 characters: it will not fit on a card");
  if (seen.has(word)) fail(where, "duplicate word");
  seen.add(word);
  if (!packIds.has(pack)) fail(where, `unknown pack ${pack}`);
  if (typeof def !== "string" || def.length < 30) fail(where, "definition is missing or too short");
  if (def.length > 200) fail(where, `definition is ${def.length} characters; keep it under 200`);
  if (!/[.!?)"]$/.test(def)) fail(where, "definition should end with a full stop");
  // The lightning round hides the word in its definition; make sure it still reads.
  const masked = CORE.maskWord(def, word);
  if (masked.replace(/_____/g, "").trim().length < 20) fail(where, "definition is almost only the word itself");
}

// Two words where one starts with the other make clues ambiguous (TOKEN / TOKENIZER).
const list = [...seen];
for (const a of list) {
  for (const b of list) {
    if (a !== b && a.length >= 4 && b.startsWith(a)) fail(`word ${b}`, `starts with another word, ${a}`);
  }
}

for (const p of packs) {
  const count = words.filter((w) => w[1] === p.id).length;
  if (count < 25) fail(`pack ${p.id}`, `has ${count} words; each pack must fill a board on its own (25)`);
}

// The library card shows the deck size; keep it in step.
const gamesJs = fs.readFileSync(path.join(root, "..", "..", "games.js"), "utf8");
const block = gamesJs.slice(gamesJs.indexOf('id: "latent-space"'));
const totalMatch = block.match(/const total = (\d+);/);
if (!totalMatch || Number(totalMatch[1]) !== words.length) fail("games.js", `latent-space progress() total should be ${words.length}`);
if (!block.includes(`["${words.length}", "concepts"]`)) fail("games.js", `latent-space facts should say ${words.length} concepts`);

if (problems.length) {
  console.log(problems.join("\n"));
  console.log(`FAILED: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`${packs.length} packs, ${words.length} concepts. OK`);
