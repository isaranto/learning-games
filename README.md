# ML Learning Games

Browser games for ML engineers and Wikimedia engineers: ML theory, LLM
serving, MLOps, AI engineering, Wikimedia's Lift Wing platform, and
Wikimedia's production infrastructure.

Open `index.html` to see the game library. Each game also works on its own:
open `games/<id>/index.html`. You need no server, no build step and no
dependencies. The same files work on GitHub Pages or any static host.

Progress stays in the browser's `localStorage`. Nothing is sent anywhere.

## Install as an app

Served over HTTPS (GitHub Pages is), the whole library is one installable app
(a Progressive Web App) with every game in it. On Android, open the library or
any game in Chrome and tap **Install app**, or use the browser menu →
**Install app** / **Add to Home screen**. On iPhone, use Safari → Share →
**Add to Home Screen**. Long-press the app icon on Android for shortcuts to
each game.

The installed app stores every game, so it also works offline. Online it
always loads the newest files. Opening `index.html` as a local file still
works, without install or offline support.

## Games

| Game | Folder | What it covers |
|---|---|---|
| Loss Landscape | `games/loss-landscape/` | 6 chapters, 149 challenges, incident bosses, and a Debug Dojo with a simulated shell. See its README. |
| Cache Miss | `games/cache-miss/` | Wikimedia infrastructure as a metro map: 8 lines, 152 challenges, 8 real incidents as termini, and 7 bastion sessions with a simulated shell. See its README. |
| Latent Space | `games/latent-space/` | A team word game for 4–8 players: two labs, two Prompters, one-word clues, 240 concepts from ML, LLMs, agents and MLOps, and a lightning-round quiz after each board. See its README. |
| Token Rush | `games/token-rush/` | An on-call triage game about AI engineering: incident tickets show a symptom and an SLA, and you deploy the technique that fixes each one. 6 shifts, 24 failure modes, 36 stand-up questions, and a SEV-1 with three symptoms to end each shift. See its README. |
| Peak Load | `games/peak-load/` | A co-op game about serving LLMs, for 1–2 operators with one action button: 6 shifts (batching, prefix caching, KV memory, load shedding, model routing, continuous batching and GPU failures), an endless Overload mode, debriefs and 18 review questions. See its README. |
| Gradient Travel | `games/gradient-travel/` | A puzzle game about training dynamics: a traveller crosses a loss landscape by real gradient descent, and you tune the optimizer to get them home. 12 levels add one knob each (learning rate, momentum, schedules, warmup, clipping, Adam, batch size, early stopping, weight decay), every run gets a diagnosis, and a field manual explains each knob with sources. See its README. |

## Layout

```
index.html               game library page
manifest.webmanifest     app name, colors, icons and game shortcuts for installing
sw.js                    service worker: stores every game for offline play
library.js, library.css  library page code and styles
games.js                 the list of games on the library page
shared/
  codex-tokens.css       Codex design tokens (colors, fonts, light and dark mode)
  icons.js               original line icons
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
tools/
  check-all.sh           runs every check in the repository
  sw-files.js            updates the list of files in sw.js
  check-library.js       renders the library page with a stub DOM
  wikitech/build-db.py   builds data/wikitech.sqlite from a Wikitech dump (local only)
```

## Add a game

1. Create `games/<id>/` with its own `index.html`. Load the shared files with
   relative paths: `../../shared/codex-tokens.css` and `../../shared/icons.js`.
2. Add a link back to the library (`../../index.html`). So the game is part of
   the installed app, add to its `<head>`
   `<link rel="manifest" href="../../manifest.webmanifest" />` and load
   `../../shared/pwa.js` before the game's own scripts.
3. Use a unique `localStorage` key prefix, for example `<id>.`. All games on
   one host share one origin, so they share one `localStorage`.
4. Add an entry to `games.js`: title, path, tagline, description, tags,
   facts, and a `progress()` function that reads the game's saved state and
   returns `null` (not started) or `{ percent, stats }`.
5. Optionally add a cover drawing to `COVERS` in `library.js`, and a shortcut
   to `shortcuts` in `manifest.webmanifest`.
6. Run `node tools/sw-files.js` so the app stores the new files for offline
   play. `tools/check-all.sh` fails until you do.
7. Run `sh tools/check-all.sh`.

Share only stable code in `shared/` (tokens, icons). Do not share game
engines: copy an engine and let it change on its own, so that a change for
one game cannot break another.

## Checks

```
sh tools/check-all.sh
```

It syntax-checks every script, renders the library page, and runs each game's
own `tools/validate-content.js` and `tools/smoke-test.js` when they exist.

## License

- **Code** (engines, library page, tools, styles, icons): GNU General Public
  License v3.0 or later (`GPL-3.0-or-later`). See `LICENSE`. The Wikimedia
  ML team's `inference-services` repository also uses the GPL v3.
- **Game content** (questions, answers, explanations, story text, and Debug
  Dojo scenarios in `games/*/js/content/` and `games/*/js/dojo/`): Creative
  Commons Attribution-ShareAlike 4.0 International (`CC-BY-SA-4.0`). See
  `LICENSE-CONTENT`. Some content draws on public Wikitech, Meta-Wiki and
  mediawiki.org pages, which are under CC BY-SA licenses. Each challenge
  links to its source.

The Wikimedia names and logos are trademarks of the Wikimedia Foundation.
The games show the official logos from Wikimedia Commons. They are in
`shared/brand/`, which lists the source of each file. The logos are not
covered by the GPL or CC BY-SA licenses above. This is not an official
Wikimedia Foundation product.
