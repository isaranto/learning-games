# Peak Load

A co-op game about serving LLMs, for one or two operators on one screen. Requests flood
into a queue; you carry them to GPU trays and launch batches. Over a week of shifts you
learn why real inference servers batch, cache prompt prefixes, size batches by KV memory,
shed load, route between models, batch continuously and plan for failing GPUs.

## Play

Open `index.html`. No server, build or dependencies. Progress stays in `localStorage`
(`peakload.v1`).

One action button does everything; the bubble above your operator says what it will do:
grab at the queue (hold to grab several), drop at a tray, launch a batch with empty hands,
hold at a failed GPU to restart it, shed at the 429 bin.

- One operator: WASD or arrows, **Space** (or Enter, E, J). Esc pauses.
- Two operators: operator 1 **WASD + Space**, operator 2 **arrows + Enter**.
- Gamepads: stick + any face button. Touch screens get a stick and one button.

## The week

| Day | Shift | New concept |
|---|---|---|
| Mon | Soft Launch | Batching (one GPU, with a step-by-step coach) |
| Tue | Many Voices | Prefix caching and cache-aware routing |
| Wed | Fine Print | KV memory and out-of-memory crashes |
| Thu | Going Viral | Load shedding, VIP requests, a traffic spike |
| Fri | Right-Sizing | Model routing: a big and a small model, hard requests (◆) |
| Sat | Always On | Continuous batching with admission control, GPU faults |
| ∞ | Overload | Endless: traffic grows until you lose 10 users |

A star opens the next day; clearing Thursday opens Overload. Each shift ends with a
report (goodput, streak, cache hits, GPU busy, p95 latency), up to three lessons drawn
from how you played, and 3 review questions. The field manual explains each concept,
with sources.

## Rules

| | |
|---|---|
| Queue | 8 slots. A request that arrives at a full queue is rejected (503). |
| Carry | Up to 3 requests. |
| Tray | 4 slots per GPU. Static GPUs run the tray as one batch when you launch it; continuous GPUs take requests from it whenever a slot and memory are free. |
| Big GPU (70B) | 10 GB of KV memory. Decode 3 s + 0.15 s per request; prefill 0.8 s (chat) or 2.4 s (32k contract). |
| Small GPU (8B) | 6 GB. About twice as fast. Hard requests (◆) get wrong answers. |
| KV cache | Each GPU remembers its 2 latest prefixes; a hit (⚡) cuts prefill to a quarter. A crash empties it. |
| Memory | A chat needs 2 GB, a contract 5 GB. An over-full static batch crashes (CUDA OOM); its requests return to the queue. |
| Patience | 30 s (chat), 44 s (contract), 22 s (VIP). |
| Score | 20 per answer (35 for a contract), ×3 for a VIP, ×1–×3 streak multiplier (+0.5 per 8 on-time answers in a row). |
| Stars | Goodput: the share of all requests answered inside their deadline. Overload: time survived. |

## Layout

```
js/content/manual.js     request kinds (prefixes) and the field manual, with sources
js/content/shifts.js     the six shifts, Overload, and their review questions (schema at the top)
js/sim.js                the rules: floor, requests, GPUs, operators (no DOM)
js/engine.js             drawing, input, menus, debrief, sound and music
tools/validate-content.js  checks the content
tools/smoke-test.js        checks the rules; a bot plays every shift solo and co-op and must
                           earn a star without it being trivial; walks the menus
```

`index.html?debug` exposes `window.PL_DEBUG` for manual testing.
