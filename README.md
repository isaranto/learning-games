<div align="center">

<a href="https://isaranto.github.io/learning-games/">
  <img src="docs/readme/banner.webp" alt="Inference Arcade: browser games about ML theory, LLM serving, MLOps, AI engineering and Wikimedia's infrastructure" width="100%" />
</a>

<br />

<a href="https://isaranto.github.io/learning-games/"><img src="https://img.shields.io/badge/▶_Play_now-in_your_browser-22d3ee?style=for-the-badge&labelColor=0b0f1c" alt="Play now" /></a>
<a href="#-install-as-an-app"><img src="https://img.shields.io/badge/PWA-works_offline-ffcc4d?style=for-the-badge&labelColor=0b0f1c" alt="Installable, works offline" /></a>
<a href="#-license"><img src="https://img.shields.io/badge/code-GPL--3.0-818cf8?style=for-the-badge&labelColor=0b0f1c" alt="GPL-3.0" /></a>
<a href="#-license"><img src="https://img.shields.io/badge/content-CC_BY--SA_4.0-f472b6?style=for-the-badge&labelColor=0b0f1c" alt="CC BY-SA 4.0" /></a>

<p>
  <b>Inference Arcade</b>: learn ML engineering by playing.<br />
  No account · no tracking · no build step · no dependencies
</p>

<p>
  <a href="#-the-games">Games</a> ·
  <a href="#-quick-start">Quick start</a> ·
  <a href="#-install-as-an-app">Install</a> ·
  <a href="#-add-a-game">Add a game</a> ·
  <a href="#-license">License</a>
</p>

</div>

<br />

<table>
  <tr>
    <td align="center"><h3>300+</h3><sub>challenges</sub></td>
    <td align="center"><h3>240</h3><sub>AI concepts in play</sub></td>
    <td align="center"><h3>13</h3><sub>simulated shell sessions</sub></td>
    <td align="center"><h3>0</h3><sub>bytes sent, except to the AI tutor</sub></td>
  </tr>
</table>

## 🎮 The games

<table>
<tr>
<td width="50%" valign="top">

### 🏔️ Loss Landscape
**From attention math to your first Lift Wing incident.**

An RPG map in 6 chapters with **149 challenges**. Bet on your confidence,
fight incident bosses, and fix broken services in the **Debug Dojo**, a
simulated shell.

`ML theory` `LLM serving` `MLOps` `Lift Wing` `Terminal`

</td>
<td width="50%">
<a href="games/loss-landscape/"><img src="docs/readme/loss-landscape.webp" alt="Loss Landscape" /></a>
</td>
</tr>

<tr>
<td width="50%">
<a href="games/cache-miss/"><img src="docs/readme/cache-miss.webp" alt="Cache Miss" /></a>
</td>
<td width="50%" valign="top">

### 🚇 Cache Miss
**Ride a Wikipedia request from DNS to the database.**

Wikimedia infrastructure drawn as a metro map: **8 lines, 152 challenges**,
and 8 real incidents as termini. Rebuild what happened, then debug it from
**7 bastion sessions**.

`Wikimedia SRE` `CDN` `MediaWiki` `Kubernetes` `Incidents`

</td>
</tr>

<tr>
<td width="50%" valign="top">

### 🌌 Latent Space
**A team word game of hidden AI concepts, for 4–8 players.**

Two rival labs, two Prompters, one-word clues and **240 concepts** from ML,
LLMs, agents and MLOps. Never wake the Rogue AI. Each board ends with a
lightning-round quiz. Made for team events.

`Team game` `Party` `LLMs` `Agents` `MLOps`

</td>
<td width="50%">
<a href="games/latent-space/"><img src="docs/readme/latent-space.webp" alt="Latent Space" /></a>
</td>
</tr>

<tr>
<td width="50%">
<a href="games/token-rush/"><img src="docs/readme/token-rush.webp" alt="Token Rush" /></a>
</td>
<td width="50%" valign="top">

### 📟 Token Rush
**An on-call shift for an AI product.**

The pager is going off. Each ticket shows a symptom and an SLA: work out the
failure mode and deploy the fix before the error budget runs out.
**6 shifts, 24 failure modes**, and a SEV-1 to end each shift.

`AI engineering` `RAG` `Evals` `LLM security`

</td>
</tr>

<tr>
<td width="50%" valign="top">

### ⚡ Peak Load
**Run the LLM serving floor for a week. Solo or co-op.**

Requests flood in, GPUs wait. Batch them, keep caches warm, don't blow the
KV memory, shed load and route to the right model. **6 shifts** plus an
endless **Overload** mode, for 1–2 operators.

`LLM serving` `Batching` `KV cache` `Co-op`

</td>
<td width="50%">
<a href="games/peak-load/"><img src="docs/readme/peak-load.webp" alt="Peak Load" /></a>
</td>
</tr>

<tr>
<td width="50%">
<a href="games/gradient-travel/"><img src="docs/readme/gradient-travel.webp" alt="Gradient Travel" /></a>
</td>
<td width="50%" valign="top">

### 🧭 Gradient Travel
**A training run went wrong. Say why, pick the fix, watch it work.**

A traveller crosses a loss landscape by real gradient descent. In each case a
run diverges, stalls, jitters or overfits: read the clues, like the curvature
that caps the learning rate, name the cause, and pick the fix. Every option
really runs. **12 cases**, from the learning rate to a three-problem finale.

`Training` `Optimizers` `Learning rate` `Regularisation`

</td>
</tr>

<tr>
<td width="50%" valign="top">

### 💡 Office Hours
**A Socratic tutor that teaches by asking, until you've mastered it.**

A diagnostic places you on a skill map, then the tutor asks one question at a
time. Wrong answers get narrower questions, right ones get "why?" and
pushback, and levels only rise on evidence. **3 courses, 15 subskills**, and a
final exam, after the method of Jane Street's
[socratic-tutor skill](https://github.com/janestreet/agent_skills/blob/master/socratic-tutor%2FSKILL.md).
You answer in your own words; an AI tutor (Qwen3.8 on Wikimedia's
LiftWing) grades it and asks back. It also runs offline as multiple choice.

`Tutor` `ML theory` `Transformers` `LLM serving`

</td>
<td width="50%">
<a href="games/office-hours/"><img src="docs/readme/office-hours.webp" alt="Office Hours" /></a>
</td>
</tr>
</table>

Each game has its own README with chapters, controls and content notes:
[Loss Landscape](games/loss-landscape/README.md) ·
[Cache Miss](games/cache-miss/README.md) ·
[Latent Space](games/latent-space/README.md) ·
[Token Rush](games/token-rush/README.md) ·
[Peak Load](games/peak-load/README.md) ·
[Gradient Travel](games/gradient-travel/README.md) ·
[Office Hours](games/office-hours/README.md)

## 🚀 Quick start

**Play online:** **[isaranto.github.io/learning-games](https://isaranto.github.io/learning-games/)**

**Play locally:**

```sh
git clone https://github.com/isaranto/learning-games.git
open learning-games/index.html        # or just double-click it
```

That's it. You need no server, no build step and no dependencies. Each game
also works on its own: open `games/<id>/index.html`. The same files work on
GitHub Pages or any static host.

Progress stays in your browser's `localStorage`. Nothing is sent anywhere.

<div align="center">
  <img src="docs/readme/library.webp" alt="The game library page" width="85%" />
  <br /><sub>The library: filter by topic, search, and see your progress in every game.</sub>
</div>

## 📱 Install as an app

Served over HTTPS (GitHub Pages is), the whole library is one installable
app (a Progressive Web App) with every game in it.

| Platform | How |
|---|---|
| **Android** | Open the library or any game in Chrome and tap **Install app**, or use the menu → **Install app** / **Add to Home screen**. Long-press the icon for shortcuts to each game. |
| **iPhone / iPad** | Safari → Share → **Add to Home Screen**. |
| **Desktop** | Chrome or Edge → the install icon in the address bar. |

The installed app stores every game, so it **works offline**. Online it
always loads the newest files. Opening `index.html` as a local file still
works, without install or offline support.

## 🗂️ Layout

```
index.html               game library page
manifest.webmanifest     app name, colors, icons and game shortcuts for installing
sw.js                    service worker: stores every game for offline play
library.js, library.css  library page code and styles
games.js                 the list of games on the library page
shared/
  codex-tokens.css       Codex design tokens (colors, fonts, light and dark mode)
  icons.js               original line icons
  fonts/                 Bricolage Grotesque and JetBrains Mono (SIL OFL, licenses next to the files)
  pwa.js                 registers sw.js and powers the "Install app" buttons
  app/                   app icons (icon.svg is the source of the PNGs)
  brand.js               helper for the Wikimedia logos in brand/
  brand/                 Wikimedia logos from Commons (trademarks; see its README)
games/
  loss-landscape/        one folder per game, self-contained
  cache-miss/
  latent-space/
  token-rush/
  peak-load/
  gradient-travel/
  office-hours/
  …                      more on the way
tools/
  check-all.sh           runs every check in the repository
  sw-files.js            updates sw.js's file list and the pages' ?v= stamps
  check-library.js       renders the library page with a stub DOM
  wikitech/build-db.py   builds data/wikitech.sqlite from a Wikitech dump (local only)
docs/readme/             images for this README
```

## 🧩 Add a game

<details>
<summary><b>Step-by-step guide</b></summary>

<br />

1. Create `games/<id>/` with its own `index.html`. Load the shared files with
   relative paths: `../../shared/codex-tokens.css` and `../../shared/icons.js`.
2. Add a link back to the library (`../../index.html`). So the game is part of
   the installed app, add to its `<head>`
   `<link rel="manifest" href="../../manifest.webmanifest" />` and load
   `../../shared/pwa.js` before the game's own scripts.
3. Use a unique `localStorage` key prefix, for example `<id>.`. All games on
   one host share one origin, so they share one `localStorage`.
4. Add an entry to `games.js`: title, path, tagline, description, tags,
   facts, an `image` for the library card (a 16:10 screenshot, for example
   `games/<id>/cover.webp` at 960×600), and a `progress()` function that reads the game's saved state and
   returns `null` (not started) or `{ percent, stats }`.
5. Optionally add a shortcut to `shortcuts` in `manifest.webmanifest`.
   A game with no `image` gets a drawn cover from `COVERS` in `library.js`.
6. Run `node tools/sw-files.js` so the app stores the new files for offline
   play. Run it again after every change to a script or stylesheet: it stamps
   the links in each page with `?v=<hash>`, so browsers load the new version
   instead of a cached one. `tools/check-all.sh` fails until you do.
7. Run `sh tools/check-all.sh`.

> [!TIP]
> Share only stable code in `shared/` (tokens, icons). Do not share game
> engines: copy an engine and let it change on its own, so that a change for
> one game cannot break another.

</details>

## ✅ Checks

```sh
sh tools/check-all.sh
```

It syntax-checks every script, renders the library page, and runs each game's
own `tools/validate-content.js` and `tools/smoke-test.js` when they exist.

## 📜 License

| What | License |
|---|---|
| **Code**: engines, library page, tools, styles, icons | [GPL-3.0-or-later](LICENSE) (the Wikimedia ML team's `inference-services` repository also uses the GPL v3) |
| **Game content**: questions, answers, explanations, story text, and Debug Dojo scenarios in `games/*/js/content/`, `games/*/js/dojo/` and `games/office-hours/js/courses/` | [CC BY-SA 4.0](LICENSE-CONTENT) |

The fonts in `shared/fonts/` are under the SIL Open Font License 1.1 (see the
OFL files next to them).

Some content draws on public Wikitech, Meta-Wiki and mediawiki.org pages,
which are under CC BY-SA licenses. Each challenge links to its source.

The Wikimedia names and logos are trademarks of the Wikimedia Foundation.
The games show the official logos from Wikimedia Commons. They are in
`shared/brand/`, which lists the source of each file. The logos are not
covered by the GPL or CC BY-SA licenses above. This is not an official
Wikimedia Foundation product.

<div align="center">
<br />
<sub>Made for ML engineers who learn better by breaking things on purpose.</sub>
</div>
