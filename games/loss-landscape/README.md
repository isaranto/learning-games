# Loss Landscape

A browser game for ML engineers. It covers ML and LLM theory, LLM serving and
infrastructure, MLOps and data, and Wikimedia's Lift Wing platform.

## Play

Open `index.html` in a browser. You need no server, no build step and no
dependencies.

Progress stays in the browser's `localStorage`. The game sends no data
anywhere. The only external links are the "source" links in the explanations.

## Chapters

| # | Chapter | Tiers |
|---|---|---|
| 1 | Before the Incident | 2–4 |
| 2 | Scaling an LLM | 2–4 |
| 3 | Measure What Matters | 3–5 |
| 4 | Data in Motion | 3–5 |
| 5 | Production Hardening | 3–5 |
| 6 | The Frontier | 4–5 |

Each chapter has four regions (ML theory, MLOps and data, serving and infra,
Wikimedia/Lift Wing) and an incident boss. A chapter opens when you finish the
one before it.

## How it plays

- **World map** with four regions, one per track. Clear them in any order.
  When all four pass, the boss level opens.
- **Confidence bets**: before you answer, bet ×1, ×2 or ×3. A wrong answer
  costs 0, 1 or 4 times the base XP. So ×2 pays off only when you are right
  more than 50% of the time, and ×3 only above 75%. The profile charts your
  accuracy per bet against those break-even points.
- **Challenge formats**:
  - `mcq`: multiple choice (options are shuffled each time)
  - `estimate`: Fermi estimate, scored on a log scale with a tolerance factor
  - `bug`: click the buggy line in a code or config snippet
  - `order`: put the steps of a process in order
  - `incident`: a branching incident scenario with an error-budget health bar
- **Scoring**: base XP = 10 × difficulty. Correct streaks give a combo
  multiplier of up to ×1.5. A level gives 1–3 stars, and you need 50% to pass.
  Your total XP is the sum of your best run per level, so replays cannot farm
  XP.
- **Keyboard**: `1`–`4` answer, `W` change the bet, `Enter` continue.

## Project layout

```
index.html               page shell; loads the content packs, then the engine
css/style.css            game styles (Codex tokens are in ../../shared/codex-tokens.css)
js/game.js               engine: state, scoring, map, challenge renderers
js/fx.js                 ambient background, particle bursts, sounds
css/immersive.css        the immersive visual layer, loaded after style.css
../../shared/icons.js    original line icons, shared by all games
js/content/chapterN.js   one content pack per chapter
js/dojo/NN-name.js       one Debug Dojo scenario per file
tools/validate-content.js  checks the content packs (schema, answers, option lengths, incident paths)
tools/smoke-test.js        plays every level with a stub DOM; needs only Node.js
```

The visual style follows [Codex](https://doc.wikimedia.org/codex/), the
Wikimedia design system. The token values are copied into `shared/codex-tokens.css`, so
the game needs no package. It shows the Wikimedia logos from
`../../shared/brand/`; they are trademarks of the Wikimedia Foundation.

`css/immersive.css` and `js/fx.js` add the immersive layer: an animated
knowledge-graph background whose tint follows the current region, the title
hero, map landmarks, story dialogs, particle bursts and synthesized sounds
(Web Audio, no files; the speaker button in the header mutes them). All
motion stops under `prefers-reduced-motion`.

Content packs are plain JS files (not JSON), so the game works from `file://`
URLs, where browsers block `fetch`.

## Add content

Each pack pushes one chapter object onto `window.LL_CHAPTERS`. To add a
chapter, create `js/content/chapterN.js` and add a `<script>` tag for it in
`index.html` before `js/game.js`.

Chapters appear in the order of the `<script>` tags. Leave out `pos` on a
level: the engine places it by its region. The boss level `requires` the four
region levels. The last chapter has `teaser: null`.

Every challenge needs `type`, `difficulty` (1–5), `explain` and `source`
(`{ title, url }`). Text fields support `` `code` `` and `**bold**`.

```js
{ type: "mcq", prompt, options: [..4], answer: 0 }        // index into options
{ type: "estimate", prompt, unit, answer: 2.15, tolerance: 1.3 }
                       // full credit within ×tolerance, half within ×tolerance²
{ type: "bug", prompt, lang, lines: [...], answer: 3 }    // 0-based line index
{ type: "order", prompt, steps: [...] }                   // steps in the correct order
{ type: "incident", title, budget: 100, start: "alert",
  steps: { alert: { text, terminal: [...], choices: [
    { label, cost, next: "stepId" | "end", feedback } ] } } }
```

Guidelines for content:

- Start at difficulty 2. The audience is practicing engineers.
- Make all options a similar length. Players quickly learn that the longest
  option is the correct one.
- Every explanation says *why* the correct answer is correct and why the
  tempting wrong answer is wrong.
- WMF content comes from public sources only (Wikitech, mediawiki.org, public
  repositories), and it links to them.

Before you submit a change, run both checks:

```
node tools/validate-content.js
node tools/smoke-test.js
```

## Debug Dojo

The Debug Dojo is a set of terminal scenarios. The player types commands into a
simulated shell on a deployment host, reads the output, edits a config file,
deploys, and verifies. No command runs for real. A scenario unlocks when its
`unlockAfter` chapter is done.

Each scenario file pushes one object onto `window.LL_DOJO`, and `index.html`
loads it with a `<script>` tag. The main fields:

```js
{
  id, title, teaser, icon, track, difficulty, unlockAfter, host, cwd, budget: 100,
  brief,                       // the ticket text
  objectives: [{ id, text }],  // the scenario ends when all are done
  files: { "values.yaml": "..." },      // for cat, grep and edit
  fileRules: [{ file, test, not, set, unset, complete, note }],  // run on save
  commands: [{
    match: "^kubectl get (po|pods)\\b",  // regex on the normalized command
    when: { env: true },                // all flags must match (missing = false)
    output: ["line", "line"],           // or one string with newlines
    set: { flag: true }, complete: "objective-id",
    cost: 10, note: "why this hurt",    // burns error budget
    error: true,                        // print in red
  }],
  usage: { tool: "usage text" },        // reply for a known tool with no match
  help, vocabulary, hints, solution, explain, source,
}
```

The first command entry whose `match` and `when` both hold wins, so put
specific entries before general ones. Scenario commands are checked before the
built-ins (`help`, `ls`, `cat`, `grep`, `edit`, `history`, `hint`,
`objectives`). The engine handles `| grep`, `| head`, `| tail` and `| wc -l`.

`solution` lists commands and edits (`{ edit: FILE, replace: [[from, to]] }`).
`tools/smoke-test.js` plays every solution through the engine, so a scenario
that cannot be solved fails the test.

## License

Code: GPL-3.0-or-later (`../../LICENSE`). Content in `js/content/` and
`js/dojo/`: CC BY-SA 4.0 (`../../LICENSE-CONTENT`).
