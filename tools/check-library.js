#!/usr/bin/env node
// Check the library page: load games.js and library.js with a stub DOM.
// Render the page with and without saved progress, and fail on any exception.
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const storage = {};
const stub = () => ({
  innerHTML: "", dataset: {}, value: "", onclick: null, oninput: null,
  focus() {}, setSelectionRange() {}, addEventListener() {}, setAttribute() {}, removeAttribute() {},
  querySelector() { return stub(); }, querySelectorAll() { return []; },
});
const libraryRoot = stub();
const context = {
  console,
  document: { getElementById: () => libraryRoot, documentElement: stub() },
  localStorage: { getItem: (k) => (k in storage ? storage[k] : null), setItem: (k, v) => { storage[k] = String(v); } },
};
context.window = context;
vm.createContext(context);
for (const file of ["shared/icons.js", "games.js", "library.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
}
const games = context.LL_GAMES;
if (!games || !games.length) throw new Error("games.js lists no games");
for (const game of games) {
  if (!fs.existsSync(path.join(root, game.path))) throw new Error(`${game.id}: ${game.path} does not exist`);
  if (game.progress() !== null) throw new Error(`${game.id}: progress() must be null before the game starts`);
}
if (!libraryRoot.innerHTML.includes("Loss Landscape")) throw new Error("the library did not render the game card");

// Render again with some saved progress.
storage["losslandscape.v1"] = JSON.stringify({ version: 1, started: true, levels: { "ch1-boss": { stars: 2, bestXp: 120 }, "ch1-theory": { stars: 3, bestXp: 300 } }, dojo: { "dojo-crashloop": { stars: 3, bestXp: 120 } } });
vm.runInContext(fs.readFileSync(path.join(root, "library.js"), "utf8"), context, { filename: "library.js" });
const progress = games[0].progress();
if (!progress || progress.percent !== 7) throw new Error(`unexpected progress: ${JSON.stringify(progress)}`);
if (!libraryRoot.innerHTML.includes("Continue playing")) throw new Error("the continue banner did not render");
// Token Rush reads its own key.
const tokenRush = games.find((g) => g.id === "token-rush");
if (tokenRush) {
  storage["tokenrush.v1"] = JSON.stringify({ version: 1, started: true, stages: { prompt: { stars: 3, best: 9000 }, retrieval: { stars: 1, best: 4000 } }, codex: {} });
  const p = tokenRush.progress();
  if (!p || p.percent !== 22 || p.stats[2][0] !== "2/6") throw new Error(`unexpected Token Rush progress: ${JSON.stringify(p)}`);
}

// The second game reads its own key.
const cacheMiss = games.find((g) => g.id === "cache-miss");
if (cacheMiss) {
  storage["cachemiss.v1"] = JSON.stringify({ version: 1, started: true, stations: { "edge-dns": { tier: 3, best: 9000 }, "edge-boss": { tier: 2, best: 13000 } }, dojo: {} });
  const p = cacheMiss.progress();
  if (!p || p.percent !== 4 || p.stats[2][0] !== "1/8") throw new Error(`unexpected Cache Miss progress: ${JSON.stringify(p)}`);
}
const latent = games.find((g) => g.id === "latent-space");
if (latent) {
  if (latent.progress() !== null) throw new Error("Latent Space: progress() must be null before the game starts");
  storage["latentspace.v1"] = JSON.stringify({ version: 1, started: true, stats: { rounds: 2 }, learned: { TOKEN: 1, LOSS: 1, DRIFT: 1 }, mastered: { TOKEN: 1 } });
  const p = latent.progress();
  if (!p || p.percent !== 1 || p.stats[1][0] !== "3/240" || p.stats[0][0] !== "2") throw new Error(`unexpected Latent Space progress: ${JSON.stringify(p)}`);
}
// Every page is part of the installable app: it links the manifest and loads shared/pwa.js.
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.webmanifest"), "utf8"));
for (const page of ["index.html", ...games.map((g) => g.path)]) {
  const html = fs.readFileSync(path.join(root, page), "utf8");
  const up = page === "index.html" ? "" : "../../";
  if (!html.includes(`<link rel="manifest" href="${up}manifest.webmanifest"`)) throw new Error(`${page} does not link the app manifest`);
  if (!new RegExp(`<script src="${up}shared/pwa\\.js(\\?v=[0-9a-f]+)?"></script>`).test(html)) throw new Error(`${page} does not load shared/pwa.js`);
}
for (const icon of manifest.icons) if (!fs.existsSync(path.join(root, icon.src))) throw new Error(`manifest icon missing: ${icon.src}`);
for (const shortcut of manifest.shortcuts || []) if (!fs.existsSync(path.join(root, shortcut.url))) throw new Error(`manifest shortcut missing: ${shortcut.url}`);
console.log(`Library: ${games.length} game(s), progress example ${progress.percent}% (${progress.stats.map((s) => s.join(" ")).join(", ")})`);
console.log("OK");
