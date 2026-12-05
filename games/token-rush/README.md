# Token Rush

An on-call triage game about AI engineering. Your AI product is live and the
pager is going off. Each incident ticket shows a symptom, the way a user or an
alert would report it, and an SLA timer. Work out which failure mode it is
(Hallucination, Runaway Loop, Prompt Injection…) and deploy the technique that
fixes it (RAG, step limits, input isolation…), before the error budget runs out.

## Play

Open `index.html`. No server, build or dependencies. Progress stays in `localStorage`
(`tokenrush.v1`, sound settings in `tokenrush.sound`).

- Select a ticket by clicking it (or ↑/↓), then click a technique (or press 1–4).
- Esc pauses, M toggles the music. Mouse, touch and keyboard all work.

## Shifts

1. Prompt Plains: prompting and structured output
2. Retrieval Ruins: RAG, embeddings and search
3. Agent Foundry: tool use and agent loops
4. Eval Labs: measuring quality
5. Guardrail Gate: security and safety
6. Serving Spire: latency, cost and reliability

A shift opens when the one before it is cleared.

## How a shift plays

- **Tickets** arrive in three waves, each faster with shorter SLAs. A ticket
  shows only the symptom. Each shift has four techniques, and each one fixes
  exactly one of its four failure modes.
- **A right fix** closes the ticket. Points depend on the SLA left and the combo.
  The incident log explains why the fix works.
- **A wrong fix** burns a quarter of the ticket's SLA and 5% of the error
  budget. After two wrong fixes the ticket shows a hint.
- **A missed SLA** costs 14% of the error budget; the log says what the fix was.
- **Stand-ups** after each wave ask one question about the shift's topic. A
  right answer restores 15% of the error budget.
- **The SEV-1** ends the shift: a pinned incident with three symptoms in a row,
  each needing a different fix, while normal tickets keep arriving.
- **Stars**: finish the shift; fix 80% of incidents on the first try; get 2 of
  3 stand-ups right.
- **The Runbook** records each failure mode once you have met it: symptom, fix,
  explanation and source.

## Layout

```
js/stages/N-name.js    one shift per file: techniques, failure modes, stand-up questions, SEV-1
js/engine.js           the shift (queue, timers, scoring), rendering and menus
js/audio.js            Web Audio effects and music
tools/validate-content.js  checks the content
tools/smoke-test.js        plays every shift headlessly with a stub DOM, plus game over and pause
```

## Content schema

Each file in `js/stages/` pushes one object to `window.TR_STAGES`:

- `id`, `name`, `subtitle`, `intro`, `palette: { sky: [two colours], accent }`
- `techniques`: 4 × `{ id, name, glyph, color, desc }`
- `enemies` (failure modes): 4 × `{ id, name, symptom, counter, note, source? }`.
  `counter` is a technique id; each technique counters exactly one failure mode,
  and symptoms must differ, because a ticket shows only the symptom.
- `terminals` (stand-up questions): at least 5 × `{ q, options: [4], answer, explain, source? }`
- `boss`: `{ name, intro, outro, phases: 3 × { symptom, counter, taunt } }`, with a
  different counter in each phase.
