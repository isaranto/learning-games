# Office Hours

A Socratic tutor as a game. It teaches by asking, one question at a time,
until you can show you've mastered a topic. It doesn't award points for
showing up, and it doesn't hand out praise.

You answer in your own words and an AI tutor talks back: it grades each
answer, and when you're wrong it asks a narrower question instead of telling
you. The method is Jane Street's
[socratic-tutor skill](https://github.com/janestreet/agent_skills/blob/master/socratic-tutor%2FSKILL.md).
The rules (levels, evidence, reviews) are plain code. The model only grades
and writes replies, against hand-written answers. With the AI tutor off, the
same course runs offline as multiple choice.

## Play

Open `index.html`. No server, build or dependencies. Progress stays in
`localStorage` (`officehours.v1`). `?course=learning|attention|serving` opens
a course directly.

- A course opens with a 5-question diagnostic, then suggests where to start.
- Type your answer and press **Enter**. **Show choices** turns the question into
  multiple choice; **I don't know** (**0**) is always fine. Tick **I'm guessing**
  (**G**) when you are: a right guess isn't counted.
- When the tutor pushes back, **Y** stands by your answer and **N** changes it.
- The box at the bottom (**/**) is for asking the tutor anything, and for
  commands: `progress`, `harder`, `easier`, `just tell me`, `save`, `resume from: OH1.…`, `help`.
- The skill map is on the right (the **Map** button on a phone). Click a
  subskill to work on it.

## The AI tutor

On by default; the switch is on the home screen and in each session (**AI on**).

- **Answers in your own words.** Every multiple-choice question is asked open.
  The model grades the answer against the right one: `right`, `close` or
  `wrong`. Wrong or close gets one narrower question back, written for what
  you actually said and drawing on the hand-written probes. You reply, and it
  judges whether you've now reached the answer. A close reply to a follow-up
  is progress, not another miss. After 3 misses (or 5 replies) the tutor gives
  the direct explanation and re-tests from another angle, as before.
- **"Why?"** A right answer that came without a reason sometimes gets "why?",
  answered in a sentence. An answer that already gave the reason doesn't.
- **Teach-backs.** After you find the wrong sentence, you write the correction.
- **Misconceptions.** The grader names the hand-written misconception an
  answer shows, so the end-of-course summary lists them.
- **Questions.** Anything typed in the bottom box that isn't a command goes to
  the tutor. It answers in a few sentences, refuses during the diagnostic and
  the final, and won't give away the open question.

The model is **Qwen3.8 27B** (`llm-qwen38-27b`) on Wikimedia's
[LiftWing LLM API](https://wikitech.wikimedia.org/wiki/Machine_Learning/LiftWing/Large_Language_Models):
public, no key or account, called straight from the browser with a JSON schema
for each reply. Replies take 1–2 seconds.

The rules stay in `js/tutor.js`: the model's verdict feeds the same evidence
rules as a picked answer. A typed right answer counts the same as a picked one;
one reached after a follow-up counts as assisted.

Limits and failures: LiftWing allows anonymous clients 100 requests an hour.
The page counts its own and stops at 95. When it's out, offline, slow (45 s)
or failing, the question falls back to choices and the tutor says why.

Privacy: with the AI tutor on, the question, its answer key and hints, and
what you typed are sent to LiftWing, which says it doesn't log or keep them.
Nothing else is sent. With it off, nothing leaves the browser.
`localStorage` keys: `officehours.ai` (the switch), `officehours.ai.calls`
(request times in the last hour).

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
| Ask whether the learner wants a quick answer or real teaching | Ask the tutor anything at any time for a direct answer; **Quick answers** on the home screen lists every subskill |
| Ask the target level, then run a 3–5 question diagnostic, easy to hard, without teaching | The target is 4/5 (independent); 5/5 is offered after the final. 5 diagnostic questions, no feedback until the end, then a placement on the map |
| 4–10 subskills, each rated 0–5, shown as an ASCII map after every change | 5 subskills per course, in a live map panel. The chat announces each level change and shows the ASCII map at placement, at the end and on `progress` |
| One question at a time; never lecture first | Every turn is one question. A short intro appears only for genuinely new material |
| A wrong answer gets a narrower question, not the answer | The AI tutor writes one for what you said; offline, each wrong option has a hand-written probe aimed at its misconception |
| Explain directly only after 2–3 failed attempts, then re-test from another angle | After 3 misses: a short explanation, then a different question on the same idea, which counts as prompted |
| Play devil's advocate | Some answers get "are you sure?", right and wrong ones alike, so it's never a tell. Caving on a right answer counts against you |
| Ask "why?" | Right answers without a reason sometimes get "why?", answered in your own words |
| Practical exercises | Compute questions with typed numeric answers and tolerances |
| Strict levels: 2+ independent checks, at least one unprompted; 5 needs an edge case and a teach-back | The tutor applies exactly this rule; the panel says what's still needed for the next level |
| Spaced reviews without warning; a failed review lowers the level | Reviews and delayed recall checks appear unannounced; a miss drops the level and returns the focus there |
| No flattery | "That's it." and "Not quite." |
| Final mixed assessment, then the final map and weakest areas | One question per subskill plus 2 integrative problems. Fail, and the missed subskills drop a level and you go back to the loop |
| Commands: progress, harder/easier, just tell me, save state, resume | All of them. `save` gives a code (`OH1.…`) you can paste back later or on another device |

Additions of its own:

- **Guesses.** Tick "I'm guessing" and a right answer isn't counted as
  evidence. The summary shows how your guesses went.
- **"I don't know"** is always an option and is treated as a miss, not a guess.
- **Even options.** The validator fails a question when the right answer is
  more than 20% longer than every wrong one, so length gives nothing away.

## Layout

```
index.html               the page
css/style.css            layout, chat, dock, skill-map panel, mobile drawer
js/courses/N-name.js     one course per file
js/tutor.js              the tutor: pure state and rules, no DOM (window.OH_TUTOR)
js/ai.js                 the AI tutor: LiftWing requests, prompts, request budget (window.OH_AI)
js/app.js                home, reference and session screens, input, rendering
tools/validate-content.js  checks every course
tools/smoke-test.js        plays every course to a passed final, then tests each rule,
                           and the AI tutor against a stub (never the network)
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
