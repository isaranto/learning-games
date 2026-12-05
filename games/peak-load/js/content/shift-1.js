// Shift 1: Launch Day. One shift that introduces batching, prefix caching, KV memory and load shedding.
// Content license: CC-BY-SA-4.0 (see LICENSE-CONTENT at the repository root).
//
// Schema (tools/validate-content.js checks it):
//   duration      seconds in the shift; arrivals stop `quiet` seconds before the end
//   gpus          number of GPUs (1 or 2)
//   soloRate      arrival-rate multiplier for one player
//   stars         goodput (share of requests served inside their deadline) for 1, 2 and 3 stars
//   phases[]      at (seconds), rate (requests per second, co-op), prefixes (ids from PL_PREFIXES),
//                 long (share of long-context requests), title, tip, incident (optional: true for a red banner)
//   review[]      questions after the shift: q, options, answer (index), explain, manual (PL_MANUAL id)
(function () {
  "use strict";

  window.PL_SHIFTS = window.PL_SHIFTS || [];
  window.PL_SHIFTS.push({
    id: "launch-day",
    name: "Launch Day",
    subtitle: "Batching, prefix caching, KV memory and a traffic spike",
    intro: "Your team's chat product goes live today. Two GPUs, one queue, and a lot of users. Keep the latency SLO.",
    duration: 180,
    quiet: 12,
    gpus: 2,
    soloRate: 0.62,
    stars: [0.5, 0.7, 0.85],
    phases: [
      {
        at: 0,
        rate: 0.32,
        prefixes: ["support"],
        long: 0,
        title: "Doors open",
        tip: "Grab requests from the queue and drop them on a GPU tray. Launch the batch when it is worth it: a batch of 4 takes barely longer than a batch of 1.",
        manual: "batching",
      },
      {
        at: 40,
        rate: 0.5,
        prefixes: ["support", "code", "docs"],
        long: 0,
        title: "New customers",
        tip: "Each colour is a different system prompt. A GPU caches its 2 latest prefixes; matching requests skip most of their prefill. Give each colour a home GPU.",
        manual: "prefix-cache",
      },
      {
        at: 90,
        rate: 0.55,
        prefixes: ["support", "code", "legal"],
        long: 0.3,
        title: "Long documents",
        tip: "Wide cards are 32k-token contracts: 5 GB of KV memory each, against 2 GB for a chat. A GPU has 10 GB. Over-fill it and it runs out of memory.",
        manual: "memory",
      },
      {
        at: 138,
        rate: 1.35,
        prefixes: ["support", "code", "docs", "legal"],
        long: 0.2,
        title: "Incident: traffic spike",
        tip: "The launch post went viral. You cannot serve everything. A quick 429 in the bin beats a timeout: shed what will not make it.",
        incident: true,
        manual: "shedding",
      },
      {
        at: 162,
        rate: 0.35,
        prefixes: ["support", "code"],
        long: 0,
        title: "Traffic settles",
        tip: "Drain the queue. Anything still waiting when the shift ends counts as a miss.",
      },
    ],
    review: [
      {
        q: "Why does a batch of 4 requests take only a little longer than a batch of 1?",
        options: [
          "Generating a token is bound by reading the weights from memory, and a batch reads them once for all requests",
          "The GPU skips the attention layers for batched requests",
          "Batched requests use a smaller model",
          "The server generates fewer tokens per request in a batch",
        ],
        answer: 0,
        explain: "Decoding is memory-bandwidth bound. One pass over the weights produces the next token for every request in the batch, so throughput grows almost linearly with batch size until compute or memory runs out.",
        manual: "batching",
      },
      {
        q: "Two GPUs serve a support bot and a code assistant, each with its own long system prompt. Which routing gives the most prefix-cache hits?",
        options: [
          "Send each kind of request to the same GPU every time",
          "Alternate GPUs for every request (round robin)",
          "Send each request to a random GPU",
          "Send every request to whichever GPU finished last",
        ],
        answer: 0,
        explain: "The KV cache of a prefix lives on one GPU. Cache-aware routing keeps each prefix on the GPU that already holds it; round robin makes both GPUs compute and store both prefixes.",
        manual: "prefix-cache",
      },
      {
        q: "A GPU serves 4 chat requests at once without trouble, but crashes with an out-of-memory error on a batch of 3. What is the most likely cause?",
        options: [
          "The batch of 3 had long-context requests, whose KV cache needs much more memory",
          "Batches of 3 are not supported by the GPU",
          "The model weights grew during the shift",
          "The prefix cache was cold",
        ],
        answer: 0,
        explain: "KV-cache memory grows with the number of tokens in the batch, not just the number of requests. A few 32k-token contracts can need more memory than many short chats.",
        manual: "memory",
      },
    ],
  });
})();
