// Service worker for the installed app: the library and every game.
// It stores all game files when the app is installed, so the games work offline.
// Online it always fetches the newest file and refreshes the stored copy
// (network first); offline it serves the stored copy. Pages load scripts and
// styles as file?v=<hash> (tools/sw-files.js), so a release changes their URLs;
// offline, the stored copy is found whatever the ?v= (ignoreSearch).
// The FILES list is generated: run `node tools/sw-files.js` after adding or
// removing a file. tools/check-all.sh fails when the list is out of date.
"use strict";

// BEGIN GENERATED (tools/sw-files.js)
const VERSION = "mlgames-4b6681d051";
const FILES = [
  "./games.js",
  "./games/cache-miss/cover.webp",
  "./games/cache-miss/css/style.css",
  "./games/cache-miss/index.html",
  "./games/cache-miss/js/bastion/1-sick-frontend.js",
  "./games/cache-miss/js/bastion/2-job-storm.js",
  "./games/cache-miss/js/bastion/3-lagging-replica.js",
  "./games/cache-miss/js/bastion/4-calico.js",
  "./games/cache-miss/js/bastion/5-plugin-twice.js",
  "./games/cache-miss/js/bastion/6-silent-stream.js",
  "./games/cache-miss/js/bastion/7-toolforge-job.js",
  "./games/cache-miss/js/engine.js",
  "./games/cache-miss/js/fx.js",
  "./games/cache-miss/js/guide.js",
  "./games/cache-miss/js/lines/1-edge.js",
  "./games/cache-miss/js/lines/2-mediawiki.js",
  "./games/cache-miss/js/lines/3-storage.js",
  "./games/cache-miss/js/lines/4-kubernetes.js",
  "./games/cache-miss/js/lines/5-observability.js",
  "./games/cache-miss/js/lines/6-fleet.js",
  "./games/cache-miss/js/lines/7-data.js",
  "./games/cache-miss/js/lines/8-cloud.js",
  "./games/gradient-travel/cover.webp",
  "./games/gradient-travel/css/style.css",
  "./games/gradient-travel/index.html",
  "./games/gradient-travel/js/content/levels.js",
  "./games/gradient-travel/js/content/manual.js",
  "./games/gradient-travel/js/core.js",
  "./games/gradient-travel/js/engine.js",
  "./games/latent-space/cover.webp",
  "./games/latent-space/css/style.css",
  "./games/latent-space/index.html",
  "./games/latent-space/js/core.js",
  "./games/latent-space/js/engine.js",
  "./games/latent-space/js/fx.js",
  "./games/latent-space/js/words.js",
  "./games/loss-landscape/cover.webp",
  "./games/loss-landscape/css/immersive.css",
  "./games/loss-landscape/css/style.css",
  "./games/loss-landscape/index.html",
  "./games/loss-landscape/js/content/chapter1.js",
  "./games/loss-landscape/js/content/chapter2.js",
  "./games/loss-landscape/js/content/chapter3.js",
  "./games/loss-landscape/js/content/chapter4.js",
  "./games/loss-landscape/js/content/chapter5.js",
  "./games/loss-landscape/js/content/chapter6.js",
  "./games/loss-landscape/js/dojo/01-host-header.js",
  "./games/loss-landscape/js/dojo/02-crashloop.js",
  "./games/loss-landscape/js/dojo/03-vllm-kv-cache.js",
  "./games/loss-landscape/js/dojo/04-kafka-poison.js",
  "./games/loss-landscape/js/dojo/05-cpu-throttling.js",
  "./games/loss-landscape/js/dojo/06-rag-embeddings.js",
  "./games/loss-landscape/js/fx.js",
  "./games/loss-landscape/js/game.js",
  "./games/office-hours/css/style.css",
  "./games/office-hours/index.html",
  "./games/office-hours/js/ai.js",
  "./games/office-hours/js/app.js",
  "./games/office-hours/js/courses/1-learning.js",
  "./games/office-hours/js/courses/2-attention.js",
  "./games/office-hours/js/courses/3-serving.js",
  "./games/office-hours/js/tutor.js",
  "./games/peak-load/cover.webp",
  "./games/peak-load/css/style.css",
  "./games/peak-load/index.html",
  "./games/peak-load/js/content/manual.js",
  "./games/peak-load/js/content/shifts.js",
  "./games/peak-load/js/engine.js",
  "./games/peak-load/js/sim.js",
  "./games/token-rush/cover.webp",
  "./games/token-rush/css/style.css",
  "./games/token-rush/index.html",
  "./games/token-rush/js/audio.js",
  "./games/token-rush/js/engine.js",
  "./games/token-rush/js/stages/1-prompt.js",
  "./games/token-rush/js/stages/2-retrieval.js",
  "./games/token-rush/js/stages/3-agents.js",
  "./games/token-rush/js/stages/4-evals.js",
  "./games/token-rush/js/stages/5-guardrails.js",
  "./games/token-rush/js/stages/6-serving.js",
  "./index.html",
  "./library.css",
  "./library.js",
  "./manifest.webmanifest",
  "./shared/app/apple-touch-icon.png",
  "./shared/app/icon-192.png",
  "./shared/app/icon-512.png",
  "./shared/app/icon.svg",
  "./shared/brand.js",
  "./shared/brand/cloud-services.svg",
  "./shared/brand/commons.svg",
  "./shared/brand/mediawiki.svg",
  "./shared/brand/meta.svg",
  "./shared/brand/toolforge.svg",
  "./shared/brand/wikibooks.svg",
  "./shared/brand/wikidata.svg",
  "./shared/brand/wikimedia-foundation.svg",
  "./shared/brand/wikimedia.svg",
  "./shared/brand/wikipedia-wordmark.svg",
  "./shared/brand/wikipedia.svg",
  "./shared/brand/wikiquote.svg",
  "./shared/brand/wikisource.svg",
  "./shared/brand/wikispecies.svg",
  "./shared/brand/wikitech.svg",
  "./shared/brand/wikiversity.svg",
  "./shared/brand/wikivoyage.svg",
  "./shared/brand/wiktionary.svg",
  "./shared/codex-tokens.css",
  "./shared/fonts/OFL-bricolage-grotesque.txt",
  "./shared/fonts/OFL-jetbrains-mono.txt",
  "./shared/fonts/bricolage-grotesque.woff2",
  "./shared/fonts/jetbrains-mono.woff2",
  "./shared/icons.js",
  "./shared/pwa.js",
];
// END GENERATED

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(["./", ...FILES]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("mlgames-") && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(request, { ignoreSearch: true }).then((cached) => {
          if (cached) return cached;
          // A folder URL like games/cache-miss/ is stored as games/cache-miss/index.html.
          if (request.mode === "navigate") return caches.match(new URL("index.html", request.url).href);
          return undefined;
        })
      )
  );
});
