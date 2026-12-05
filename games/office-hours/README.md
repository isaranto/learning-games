# Office Hours

A Socratic tutor as a game. It teaches by asking, one question at a time,
until you can show you've mastered a topic. It doesn't award points for
showing up, and it doesn't hand out praise.

It applies the teaching method of Jane Street's
[socratic-tutor skill](https://github.com/janestreet/agent_skills/blob/master/socratic-tutor%2FSKILL.md),
without an LLM: every question, probe and explanation is written by hand, and
the tutor follows the skill's rules exactly.

## Play

Open `index.html`. No server, build or dependencies. Progress stays in
`localStorage` (`officehours.v1`). `?course=learning|attention|serving` opens
a course directly.

- **Teach me properly** starts a course. **Just a quick answer** opens the
  reference instead: a short answer for every idea, with search.
- Pick an answer (click, or 1–6), then say how sure you are: **S** sure,
  **F** fairly sure, **G** guessing. **0** is "I don't know". Number questions
  take typed answers.
- When the tutor pushes back, **Y** stands by your answer and **N** changes it.
- The command box (**/** focuses it) takes `show progress`, `harder`, `easier`, `just tell me`,
  `save state`, `resume from: OH1.…`, `help`, and `what is …`.
- Click a subskill on the skill map to work on it.

## Courses

| Course | Subskills |
|---|---|
| How Models Learn | gradients, learning rate, batches, over- and underfitting, leakage |
| Inside Attention | softmax, dot-product scores, queries/keys/values, causal masking, heads and cost |
| Serving LLMs | prefill and decode, KV cache, batching, quantization, speculative decoding |

3 courses, 15 subskills, 141 questions and 192 follow-up probes.

## How it applies the skill

| The skill says | The game does |
|---|---|
| Ask whether the learner wants a quick answer or real teaching | Two buttons on the home screen; "what is …" in the command box gets a quick answer at any time |
| Ask the target level, then run a 3–5 question diagnostic, easy to hard, without teaching | 5 diagnostic questions, no feedback until the end, then a placement on the map |
| 4–10 subskills, each rated 0–5, shown as an ASCII map after every change | 5 subskills per course; the map appears in the skill's own format on every level change, plus a live panel |
| One question at a time; never lecture first | Every turn is one question. A short intro appears only for genuinely new material |
| A wrong answer gets a narrower question, not the answer | Each wrong option has a probe aimed at its misconception |
| Explain directly only after 2–3 failed attempts, then re-test from another angle | After 3 misses: a short explanation, then a different question on the same idea, which counts as prompted |
| Play devil's advocate | Some answers get "are you sure?", right and wrong ones alike, so it's never a tell. Caving on a right answer counts against you |
| Ask "why?" | Right answers sometimes get a follow-up asking for the reason |
| Practical exercises | Compute questions with typed numeric answers and tolerances |
| Strict levels: 2+ independent checks, at least one unprompted; 5 needs an edge case and a teach-back | The tutor applies exactly this rule; the panel says what's still needed for the next level |
| Spaced reviews without warning; a failed review lowers the level | Reviews and delayed recall checks appear unannounced; a miss drops the level and returns the focus there |
| No flattery | "That's it." and "Not quite." |
| Final mixed assessment, then the final map and weakest areas | One question per subskill plus 2 integrative problems. Fail, and the missed subskills drop a level and you go back to the loop |
| Commands: progress, harder/easier, just tell me, save state, resume | All of them. `save state` gives a code (`OH1.…`) you can paste back later or on another device |

Additions of its own:

- **Confidence.** Every answer is rated sure / fairly sure / guessing. A right
  guess isn't counted as evidence. The panel tracks your calibration.
- **"I don't know"** is always an option and is treated as a miss, not a guess.
- **Even options.** The validator fails a question when the right answer is
  more than 20% longer than every wrong one, so length gives nothing away.

## Layout

```
index.html               the page
css/style.css            layout, chat, dock, skill-map panel, mobile drawer
js/courses/N-name.js     one course per file
js/tutor.js              the tutor: pure state and rules, no DOM (window.OH_TUTOR)
js/app.js                home, reference and session screens, input, rendering
tools/validate-content.js  checks every course
tools/smoke-test.js        plays every course to a passed final, then tests each rule
```

## Content schema

Each file in `js/courses/` pushes one object to `window.OH_COURSES`:

- `id`, `title`, `blurb`, `icon`, `accent`
- `skills`: 4–10 × `{ id, name, keywords, intro }`
- `diagnostic`: 3–5 question ids, easy to hard, on different subskills
- `final`: integrative question ids
- `questions`: `{ id, skill, tier: 1–4, kind, idea, q, explain, … }`
  - `kind`: `predict`, `why`, `flaw`, `apply`, `connect`, `compute`, `edge` or `teach`
  - multiple choice: `options` and `answer` (options are shuffled on screen)
  - `compute`: `input: { answer, tol, unit }`
  - `teach` (teach-back): `lines` to put in order plus a `fix` question
  - `probes`: `{ for: [wrong option indexes] | value: wrong number | neither (generic), q, options, answer, after, mis? }`
  - optional `why` follow-up, `note`, `source: { title, url }`, `use: "diag" | "final"`

Every subskill needs two questions at each of tiers 1–3, an `edge` and a
`teach` question, and at least 4 kinds. `tools/validate-content.js` checks
this and the rest.

## Credit

The teaching method is Jane Street's
[socratic-tutor skill](https://github.com/janestreet/agent_skills/blob/master/socratic-tutor%2FSKILL.md).
The game, its questions and its code are original to this repository.
