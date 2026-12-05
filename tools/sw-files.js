#!/usr/bin/env node
// Write the list of files the service worker (sw.js) stores for offline play.
// It lists every file the site serves: the library, shared/ and games/,
// without docs, tools, READMEs and licenses. VERSION is a hash of the list, so
// installed apps fetch everything again when a file is added or removed.
// Usage: node tools/sw-files.js          update sw.js
//        node tools/sw-files.js --check  fail when sw.js is out of date
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = path.join(__dirname, "..");
const SKIP = /^(\.|docs\/|tools\/|data\/|node_modules\/|games\/[^/]+\/tools\/)|(^|\/)(README[^/]*|LICENSE[^/]*)$|^sw\.js$/;

function walk(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.name.startsWith(".")) return [];
    if (entry.isDirectory()) return SKIP.test(`${rel}/`) ? [] : walk(rel);
    return SKIP.test(rel) ? [] : [rel];
  });
}

const files = walk("").sort();
const version = `mlgames-${crypto.createHash("sha256").update(files.join("\n")).digest("hex").slice(0, 10)}`;
const block = `// BEGIN GENERATED (tools/sw-files.js)
const VERSION = "${version}";
const FILES = [
${files.map((f) => `  "./${f}",`).join("\n")}
];
// END GENERATED`;

const swPath = path.join(root, "sw.js");
const current = fs.readFileSync(swPath, "utf8");
const next = current.replace(/\/\/ BEGIN GENERATED[\s\S]*?\/\/ END GENERATED/, block);
if (process.argv.includes("--check")) {
  if (next !== current) {
    console.log("sw.js is out of date: run node tools/sw-files.js");
    process.exit(1);
  }
  console.log(`sw.js stores ${files.length} files. OK`);
} else {
  fs.writeFileSync(swPath, next);
  console.log(`sw.js now stores ${files.length} files (${version}).`);
}
