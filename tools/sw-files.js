#!/usr/bin/env node
// Write the list of files the service worker (sw.js) stores for offline play.
// It lists every file the site serves: the library, shared/ and games/,
// without docs, tools, READMEs and licenses. VERSION is a hash of the list, so
// installed apps fetch everything again when a file is added or removed.
// It also stamps the local scripts and stylesheets in every page with
// ?v=<hash of the file>, so browsers cannot reuse an old copy after a release.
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
const check = process.argv.includes("--check");

// Stamp src="x.js" and rel="stylesheet" href="x.css" with ?v=<content hash>.
const STAMP = /(<script\b[^>]*?\bsrc="|<link\b[^>]*?\brel="stylesheet"[^>]*?\bhref=")([^"?#:]+\.(?:js|css))(?:\?v=[0-9a-f]*)?"/g;
const hashOf = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 8);
const stale = [];
for (const page of files.filter((f) => f.endsWith(".html"))) {
  const pagePath = path.join(root, page);
  const html = fs.readFileSync(pagePath, "utf8");
  const stamped = html.replace(STAMP, (all, head, url) => {
    const target = path.join(path.dirname(pagePath), url);
    if (!fs.existsSync(target)) throw new Error(`${page} links a missing file: ${url}`);
    return `${head}${url}?v=${hashOf(target)}"`;
  });
  if (stamped === html) continue;
  stale.push(page);
  if (!check) fs.writeFileSync(pagePath, stamped);
}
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
if (check) {
  if (next !== current || stale.length) {
    console.log(`${stale.length ? `Out-of-date ?v= stamps in ${stale.join(", ")}. ` : "sw.js is out of date. "}Run node tools/sw-files.js`);
    process.exit(1);
  }
  console.log(`sw.js stores ${files.length} files; every page's ?v= stamps are current. OK`);
} else {
  fs.writeFileSync(swPath, next);
  console.log(`sw.js now stores ${files.length} files (${version}). Stamped ${stale.length} page(s).`);
}
