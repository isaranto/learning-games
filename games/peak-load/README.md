# Peak Load

A co-op game about serving LLMs, for one or two operators on one screen. Requests flood
into a queue; you carry them to GPU trays and launch batches. Fill batches (decoding is
memory-bound, so a batch of 4 costs little more than a batch of 1), give each system
prompt a home GPU so its prefix stays in the KV cache, keep long-context batches inside
GPU memory, and shed load with a quick 429 when a traffic spike hits.

## Play

Open `index.html`. No server, build or dependencies. Progress stays in `localStorage`
(`peakload.v1`).

- One operator: WASD or arrows move, Space/E/J grab or drop, F/K/Shift use (launch a
  batch, hold to restart a crashed GPU), Esc pause. Touch screens get a stick and buttons.
- Two operators: operator 1 uses WASD, F grab, G use. Operator 2 uses the arrows,
  `.` or Enter grab, `/` or Shift use. Gamepads work for both (A grab, X use).

## Rules

| | |
|---|---|
| Queue | 8 slots. A request that arrives at a full queue is rejected (503). |
| Carry | Up to 3 requests at once. |
| Tray | 4 slots per GPU: the next batch. Use the tray to launch it. |
| Time | Decode 3 s + 0.15 s per request. Prefill 0.8 s (chat) or 2.4 s (32k contract), a quarter of that on a prefix-cache hit. |
| KV cache | Each GPU remembers its 2 latest prefixes. A crash empties it. |
| Memory | 10 GB per GPU; a chat needs 2 GB, a contract 5 GB. Over 10 GB the GPU crashes (CUDA OOM); the batch returns to the queue as retries. |
| Patience | 30 s for a chat, 44 s for a contract. Waiting longer: timeout. Finished after it: late. |
| Stars | Goodput: the share of all requests answered inside their deadline. |

## Shifts

1. Launch Day (3 minutes): batching, then three prefixes, then long documents, then a
   traffic spike. A debrief explains what went well and wrong, then 3 review questions.

To add a shift, add `js/content/shift-N.js` (the schema is at the top of
`shift-1.js`), load it in `index.html`, and run the checks.

## Layout

```
js/content/manual.js     request kinds (prefixes) and the field manual, with sources
js/content/shift-1.js    Launch Day: phases, tips and review questions
js/sim.js                the rules: floor, requests, GPUs, operators (no DOM)
js/engine.js             drawing, input, menus, debrief, sound
tools/validate-content.js  checks the content
tools/smoke-test.js        a bot plays every shift solo and co-op and must earn a star;
                           it checks the OOM and cache rules and walks the menus
```

`index.html?debug` exposes `window.PL_DEBUG` for manual testing.
