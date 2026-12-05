# Token Rush

A run-and-gun platformer about AI engineering, for one player or two in local co-op.
Enemies are failure modes (Hallucination, Runaway Loop, Prompt Injector…). Your weapons
are techniques (RAG, step limits, input isolation…). Only the technique that fixes a
failure mode can beat it.

## Play

Open `index.html`. No server, build or dependencies. Progress stays in `localStorage`
(`tokenrush.v1`, sound settings in `tokenrush.sound`).

- Solo: ←/→ or A/D move, Space jump, F/J/X fire, ↓ use a terminal, 1–4 or Q/E switch technique, Esc pause.
- Co-op: P1 uses A/D, W, F, S, 1–4. P2 uses the arrows, / or L, 7–0. Gamepads work for both.

## Stages

1. Prompt Plains: prompting and structured output
2. Retrieval Ruins: RAG, embeddings and search
3. Agent Foundry: tool use and agent loops
4. Eval Labs: measuring quality
5. Guardrail Gate: security and safety
6. Serving Spire: latency, cost and reliability

Each stage has 4 techniques and 4 failure modes, eval terminals with questions, and a
boss with three production symptoms, each needing a different fix. The first time you
meet a failure mode, a quiz asks which technique fixes it. The Codex records everything.

## Layout

```
js/levels.js           level segments (text grids) and the level builder
js/stages/N-name.js    one stage per file: techniques, enemies, terminals, boss, layout
js/engine.js           physics, enemies, boss, rendering, HUD and menus
js/audio.js            Web Audio effects and music
tools/validate-content.js  checks content, and that every level can be finished
tools/smoke-test.js        plays every stage headlessly, plus co-op and game over
```
