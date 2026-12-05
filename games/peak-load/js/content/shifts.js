// Peak Load campaign: six shifts, each adding one serving concept, and the endless Overload mode.
// Content license: CC-BY-SA-4.0 (see LICENSE-CONTENT at the repository root).
//
// Schema (tools/validate-content.js checks it):
//   id, name, day, subtitle, intro, news[]  what the briefing shows; news lists what is new in this shift
//   gpus[]        { kind: "big" | "small", continuous: true | false } — one or two GPUs
//   duration      seconds; arrivals stop `quiet` seconds before the end
//   soloRate      arrival-rate multiplier for one operator
//   stars         goodput (share of requests answered inside their deadline) for 1, 2 and 3 stars
//   coach         true: step-by-step hints for first-time players
//   phases[]      at (s), rate (requests/s in co-op), prefixes (ids from PL_PREFIXES), long, hard, vip (shares 0–1),
//                 title, tip, incident (red banner), manual (PL_MANUAL id), fault (index of a GPU that fails)
//   review[]      q, options, answer (index), explain, manual
// The endless mode has `endless: true`, a `ramp` instead of phases, `lives`, and stars in seconds survived.
(function () {
  "use strict";

  const all = ["support", "code", "docs", "legal"];
  const BIG = { kind: "big", continuous: false };
  const SMALL = { kind: "small", continuous: false };
  const BIG_CB = { kind: "big", continuous: true };

  window.PL_SHIFTS = [
    {
      id: "soft-launch",
      name: "Soft Launch",
      day: "Mon",
      subtitle: "Batching",
      intro: "Your team's support bot opens to a few hundred beta users. One GPU, one queue. Learn the floor.",
      news: ["Carry requests from the queue to the GPU tray, then launch the batch.", "A batch of 4 takes barely longer than a batch of 1."],
      gpus: [BIG],
      duration: 100,
      quiet: 10,
      soloRate: 0.85,
      stars: [0.6, 0.8, 0.92],
      coach: true,
      phases: [
        { at: 0, rate: 0.31, prefixes: ["support"], long: 0, title: "Doors open", tip: "Grab requests on the left, drop them on the tray, and launch.", manual: "batching" },
        { at: 35, rate: 0.53, prefixes: ["support"], long: 0, title: "Word gets out", tip: "More users. Fill the tray before you launch: 4 requests cost about the same GPU time as 1." },
        { at: 70, rate: 0.69, prefixes: ["support"], long: 0, title: "Beta is full", tip: "Watch the patience rings. Launch a smaller batch when the oldest request is about to give up." },
      ],
      review: [
        {
          q: "Why does a batch of 4 requests take only a little longer than a batch of 1?",
          options: ["Generating a token is bound by reading the weights from memory, and a batch reads them once for all requests", "The GPU skips attention for batched requests", "Batched requests use a smaller model", "Batched requests get shorter answers"],
          answer: 0,
          explain: "Decoding is memory-bandwidth bound. One pass over the weights produces the next token for every request in the batch, so throughput grows almost linearly with batch size until compute or memory runs out.",
          manual: "batching",
        },
        {
          q: "The queue is nearly empty and one request on the tray has 3 seconds of patience left. What should you do?",
          options: ["Launch now, even with a small batch", "Wait until the tray is full", "Shed it", "Restart the GPU"],
          answer: 0,
          explain: "Batching trades latency for throughput. When nothing else is waiting, a full batch gains nothing and the old request times out. Real schedulers cap how long a request may wait for a batch.",
          manual: "batching",
        },
        {
          q: "What does the GPU do during prefill?",
          options: ["Processes the whole prompt and stores its attention keys and values", "Downloads the model weights", "Generates the answer token by token", "Checks the answer for safety"],
          answer: 0,
          explain: "Prefill runs the prompt through the model in one pass and fills the KV cache. Decode then generates the answer one token at a time, reusing that cache.",
          manual: "prefix-cache",
        },
      ],
    },
    {
      id: "many-voices",
      name: "Many Voices",
      day: "Tue",
      subtitle: "Prefix caching",
      intro: "Three more products move onto your cluster: a code assistant, docs search, and contract review. Each has its own long system prompt.",
      news: ["Two GPUs. Each colour is a different system prompt.", "A GPU caches its 2 latest prefixes: matching requests (⚡) skip most of their prefill. Give each colour a home GPU."],
      gpus: [BIG, BIG],
      duration: 140,
      quiet: 12,
      soloRate: 0.52,
      stars: [0.55, 0.75, 0.88],
      phases: [
        { at: 0, rate: 0.7, prefixes: ["support", "code"], long: 0, title: "Two products", tip: "Send each colour to the same GPU every time. Its prefix stays warm in that GPU's KV cache.", manual: "prefix-cache" },
        { at: 40, rate: 1.02, prefixes: ["support", "code", "docs"], long: 0, title: "Docs search joins", tip: "Three prefixes, two cache slots per GPU. Keep the split stable: one GPU for S and D, the other for C." },
        { at: 90, rate: 1.3, prefixes: all, long: 0, title: "Contract review joins", tip: "Four prefixes fit exactly: two per GPU. Mixing them on both GPUs keeps evicting them." },
      ],
      review: [
        {
          q: "Two GPUs serve a support bot and a code assistant, each with its own long system prompt. Which routing gives the most prefix-cache hits?",
          options: ["Send each kind of request to the same GPU every time", "Alternate GPUs for every request (round robin)", "Send each request to a random GPU", "Send every request to whichever GPU finished last"],
          answer: 0,
          explain: "The KV cache of a prefix lives on one GPU. Cache-aware routing keeps each prefix on the GPU that already holds it; round robin makes both GPUs compute and store both prefixes.",
          manual: "prefix-cache",
        },
        {
          q: "What does a prefix-cache hit save?",
          options: ["Most of the prefill work for the shared part of the prompt", "All of the decode work", "The cost of loading model weights", "Network latency to the user"],
          answer: 0,
          explain: "The shared prefix's keys and values are already in memory, so only the new part of the prompt needs prefill. Decoding the answer still costs the same.",
          manual: "prefix-cache",
        },
        {
          q: "A GPU can cache 2 prefixes. Requests with 3 different prefixes arrive at it in turn: A, B, C, A, B, C… What happens?",
          options: ["Every request misses: each new prefix evicts the one that is needed next", "Every request hits after the first round", "Only A hits", "The GPU runs out of memory"],
          answer: 0,
          explain: "With least-recently-used eviction and a cycle longer than the cache, each prefix is evicted just before it is needed again. Routing fewer prefixes to each GPU fixes it.",
          manual: "prefix-cache",
        },
      ],
    },
    {
      id: "fine-print",
      name: "Fine Print",
      day: "Wed",
      subtitle: "KV memory",
      intro: "Legal uploads whole contracts. 32k tokens each. Your GPUs have only so much memory for the KV cache.",
      news: ["Wide, striped cards are 32k-token contracts: 5 GB of KV memory. A chat needs 2 GB. A GPU has 10 GB.", "Over-fill a batch and the GPU crashes (out of memory). Hold the action button at its tray to restart it."],
      gpus: [BIG, BIG],
      duration: 150,
      quiet: 12,
      soloRate: 0.6,
      stars: [0.55, 0.74, 0.87],
      phases: [
        { at: 0, rate: 0.61, prefixes: ["support", "legal"], long: 0.35, title: "Contracts arrive", tip: "Watch the gauge beside each tray. Two contracts fit (10 GB); a contract and three chats (11 GB) do not.", manual: "memory" },
        { at: 50, rate: 0.75, prefixes: ["support", "code", "legal"], long: 0.35, title: "Quarter end", tip: "Size batches by memory, not by count. A crash loses the batch, the restart takes time, and the cache goes cold." },
        { at: 100, rate: 0.9, prefixes: all, long: 0.3, title: "Everyone at once", tip: "Long requests also have longer prefill: a batch full of contracts takes longer to finish." },
      ],
      review: [
        {
          q: "A GPU serves 4 chat requests at once without trouble, but crashes with an out-of-memory error on a batch of 3. What is the most likely cause?",
          options: ["The batch of 3 had long-context requests, whose KV cache needs much more memory", "Batches of 3 are not supported", "The model weights grew", "The prefix cache was cold"],
          answer: 0,
          explain: "KV-cache memory grows with the number of tokens in the batch, not just the number of requests. A few 32k-token contracts can need more memory than many short chats.",
          manual: "memory",
        },
        {
          q: "What does an out-of-memory crash cost, beyond the failed batch?",
          options: ["Restart time and a cold cache, while clients retry the lost requests", "Nothing: the batch resumes where it stopped", "Only the model weights must be reloaded from disk next week", "The queue is emptied"],
          answer: 0,
          explain: "In-flight work is lost, the server process needs time to come back, its prefix cache starts empty, and the retries add load just when capacity is down.",
          manual: "memory",
        },
        {
          q: "How does KV-cache memory per request scale?",
          options: ["Roughly linearly with the number of tokens in the context", "It is the same for every request", "With the square of the batch size", "With the number of GPUs"],
          answer: 0,
          explain: "Every token keeps a key and a value vector per layer and attention head, so memory grows with context length. That is why long contexts limit batch size.",
          manual: "memory",
        },
      ],
    },
    {
      id: "going-viral",
      name: "Going Viral",
      day: "Thu",
      subtitle: "Load shedding",
      intro: "Launch day. Marketing has a big announcement at noon. Some of your users are VIP enterprise customers.",
      news: ["Gold cards are VIP requests: 3× the points, but impatient.", "When you cannot serve everything, a fast 429 in the bin beats a timeout. Never shed a VIP."],
      gpus: [BIG, BIG],
      duration: 160,
      quiet: 12,
      soloRate: 0.58,
      stars: [0.5, 0.68, 0.82],
      phases: [
        { at: 0, rate: 0.7, prefixes: all, long: 0.15, vip: 0.08, title: "Morning", tip: "Gold cards are VIPs: worth 3× and impatient. Serve them first.", manual: "shedding" },
        { at: 50, rate: 0.87, prefixes: all, long: 0.15, vip: 0.1, title: "The announcement", tip: "Traffic is climbing. Keep batches full and caches warm." },
        { at: 85, rate: 1.96, prefixes: all, long: 0.15, vip: 0.1, title: "Incident: traffic spike", tip: "You cannot serve everything. Shed requests that will not make it: a 429 costs 2 points, a timeout 10 and your streak.", incident: true },
        { at: 112, rate: 0.98, prefixes: all, long: 0.2, vip: 0.1, title: "Aftershocks", tip: "Drain the queue oldest-first, but VIPs before everyone." },
        { at: 140, rate: 0.56, prefixes: all, long: 0.1, vip: 0.05, title: "Traffic settles", tip: "Anything still waiting when the shift ends counts as a miss." },
      ],
      review: [
        {
          q: "Traffic is twice your capacity. What keeps the most requests inside their deadline?",
          options: ["Reject some requests early so the rest are served on time", "Accept everything and let the queue grow", "Retry every failed request immediately", "Restart the GPUs"],
          answer: 0,
          explain: "Past capacity, a growing queue makes every request late. Shedding early keeps latency low for the requests you accept; the rejected clients can back off and retry.",
          manual: "shedding",
        },
        {
          q: "Which requests should you shed first?",
          options: ["Low-priority ones that will miss their deadline anyway", "The oldest VIP requests", "Requests whose prefix is cached", "Random ones"],
          answer: 0,
          explain: "Shed work that has the least value and the least chance of success. Priority classes (criticality) let servers drop batch or free-tier traffic before paying customers.",
          manual: "shedding",
        },
        {
          q: "Why is a quick 429 better for the client than a timeout?",
          options: ["The client learns at once and can back off or try elsewhere, instead of waiting for nothing", "429s are cached", "Timeouts cost the server nothing", "A 429 contains the answer"],
          answer: 0,
          explain: "A timeout wastes the client's time and the server's resources on a request that will not complete. A fast rejection is cheap and actionable.",
          manual: "shedding",
        },
      ],
    },
    {
      id: "right-sizing",
      name: "Right-Sizing",
      day: "Fri",
      subtitle: "Model routing",
      intro: "Finance noticed the GPU bill. GPU 2 now runs a small, fast model. It is great at easy requests and bad at hard ones.",
      news: ["GPU 2 runs a small model: faster, but only 6 GB of KV memory.", "Requests marked ◆ are hard. The small model answers them wrongly: send them to the big model."],
      gpus: [BIG, SMALL],
      duration: 150,
      quiet: 12,
      soloRate: 0.6,
      stars: [0.55, 0.72, 0.86],
      phases: [
        { at: 0, rate: 0.72, prefixes: ["support", "code"], long: 0, hard: 0.35, title: "Two models", tip: "Easy requests to the small, fast GPU 2. Hard ones (◆) to the big GPU 1.", manual: "routing" },
        { at: 50, rate: 0.96, prefixes: ["support", "code", "docs"], long: 0.1, hard: 0.3, title: "Busy afternoon", tip: "The small GPU has only 6 GB: one contract, or three chats. Long contracts are better on the big GPU." },
        { at: 100, rate: 1.19, prefixes: all, long: 0.12, hard: 0.3, vip: 0.05, title: "Friday rush", tip: "Use both. The small model finishes batches in about half the time." },
      ],
      review: [
        {
          q: "Why route easy requests to a small model?",
          options: ["It is faster and cheaper, and good enough for them", "Small models are always more accurate", "Big models cannot answer easy requests", "It improves the prefix-cache hit rate"],
          answer: 0,
          explain: "Most traffic is easy. A smaller model serves it with lower latency and cost, saving the large model's capacity for requests that need it.",
          manual: "routing",
        },
        {
          q: "What goes wrong if the router sends hard requests to the small model?",
          options: ["They get fast but wrong answers", "They are rejected with a 429", "The small model crashes", "Nothing: quality is the same"],
          answer: 0,
          explain: "Speed does not help if the answer is wrong. Routers are checked with evals per route, so a cheap route does not quietly lower quality.",
          manual: "routing",
        },
        {
          q: "How do you know a router is making good choices?",
          options: ["Measure answer quality per route with evals, along with latency and cost", "Check that both models are busy", "Count the requests per route", "Ask the small model"],
          answer: 0,
          explain: "Routing trades quality for cost. Only quality measured per route shows whether the trade is acceptable.",
          manual: "routing",
        },
      ],
    },
    {
      id: "always-on",
      name: "Always On",
      day: "Sat",
      subtitle: "Continuous batching and failures",
      intro: "The platform team upgraded the server: continuous batching. Then the hardware started to fail.",
      news: ["Continuous batching: no more launching. Drop requests on a tray and they join the running batch as soon as a slot and memory are free.", "GPUs will fail. Hold the action button at a failed GPU's tray to restart it."],
      gpus: [BIG_CB, BIG_CB],
      duration: 180,
      quiet: 12,
      soloRate: 0.55,
      stars: [0.55, 0.72, 0.85],
      phases: [
        { at: 0, rate: 1.05, prefixes: all, long: 0.2, vip: 0.05, title: "The upgrade", tip: "Trays now feed the GPU by themselves. Each request leaves as soon as it is done, and the server only admits what fits in memory.", manual: "continuous" },
        { at: 55, rate: 1.19, prefixes: all, long: 0.2, vip: 0.06, title: "Incident: GPU 1 fell off the bus", tip: "A hardware fault took GPU 1 down with its batch and cache. Restart it, and route everything to GPU 2 meanwhile.", incident: true, fault: 0, manual: "faults" },
        { at: 95, rate: 1.33, prefixes: all, long: 0.2, vip: 0.08, title: "Peak hour", tip: "Keep both trays stocked. A tray that runs empty is a GPU doing nothing." },
        { at: 130, rate: 1.61, prefixes: all, long: 0.2, vip: 0.08, title: "Incident: GPU 2 hangs", tip: "Down to one GPU at the worst moment. Restart fast, shed what cannot make it.", incident: true, fault: 1 },
        { at: 158, rate: 0.84, prefixes: all, long: 0.15, vip: 0.05, title: "Recovery", tip: "Drain the queue." },
      ],
      review: [
        {
          q: "What does continuous batching change compared with static batching?",
          options: ["Requests join and leave the running batch at every step, so the GPU stays full", "Batches always contain exactly 4 requests", "Requests skip the prefill phase", "Every request gets its own GPU"],
          answer: 0,
          explain: "Iteration-level scheduling removes the wait for a whole batch to finish. Finished requests leave and queued ones take their place immediately.",
          manual: "continuous",
        },
        {
          q: "Why do short requests benefit most from continuous batching?",
          options: ["They no longer wait for the longest request in their batch", "They get a larger share of memory", "They skip decode", "They are always cache hits"],
          answer: 0,
          explain: "In a static batch, everyone finishes when the slowest finishes. With continuous batching, a short request returns as soon as its own tokens are done.",
          manual: "continuous",
        },
        {
          q: "A GPU fails during peak traffic and clients retry its lost requests at once. What is the risk?",
          options: ["A retry storm that overloads the remaining GPUs", "The retries always hit the cache", "Nothing: retries are free", "The failed GPU restarts faster"],
          answer: 0,
          explain: "Lost capacity plus extra retry load can push the survivors over the edge too. Backoff with jitter, retry budgets, spare capacity and load shedding prevent a cascade.",
          manual: "faults",
        },
      ],
    },
    {
      id: "overload",
      name: "Overload",
      day: "∞",
      subtitle: "Endless: how long can you hold?",
      intro: "No schedule, no mercy. Traffic keeps growing until you lose ten users. Everything you have learnt, at once.",
      news: ["Traffic grows every 20 seconds. Faults strike at random.", "Each timeout, rejection or wrong answer costs a life. You have 10."],
      endless: true,
      gpus: [BIG, SMALL],
      lives: 10,
      ramp: { start: 0.65, step: 0.08, every: 20, prefixes: all, long: 0.18, hard: 0.3, vip: 0.07, faultEvery: 75 },
      soloRate: 0.6,
      stars: [90, 150, 240],
      duration: 3600,
      quiet: 0,
      phases: [{ at: 0, rate: 0.65, prefixes: all, long: 0.18, hard: 0.3, vip: 0.07, title: "Overload", tip: "Hold the line." }],
      review: [],
    },
  ];
})();
