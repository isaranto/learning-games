# Latent Space

A team word game for 4–8 players about AI engineering, LLMs and machine
learning. Two rival labs race to find their concepts on a board of 25 terms,
guided by one-word clues from their Prompter. It is made for team events:
the discussion is where people learn, and every board ends with a debrief and
a lightning-round quiz.

## Play

Open `index.html` on the screen everyone can see: a TV, a projector, or a
screen shared in a video call. You need no server, no build step and no
dependencies. State stays in `localStorage` (key prefix `latentspace.`).

1. **New match**: name the two labs, add players (optional; the Prompter
   role rotates each round), choose concept packs, rounds, a turn timer and
   the lightning round.
2. **Prompters** open the game on their own phone or laptop, choose
   **I'm a Prompter** and type the 6-character match code. Or use the
   copied link (`#prompter=CODE&round=N`). Their screen shows the secret key.
   Both screens build the same board from the code, so nothing is sent over
   the network. A check word (the top-left card) confirms they match.
   Playing on one screen? Use **Prompter view** while the Decoders look away.
3. On each turn the Prompter says one word and a number (`OPTIMIZE · 2`).
   The host types it in, the lab discusses, then taps a card to select it and
   taps again to reveal it.

| Card | What happens |
|---|---|
| ◆ / ● your lab's concept | Keep guessing, up to the number + 1 |
| ∅ padding token | Your turn ends |
| the other lab's concept | Your turn ends, and they are one closer |
| ☠ Rogue AI | Your lab loses the round at once |

The first lab to find all its concepts wins the round (3 points). The lab that
starts has 9 concepts, the other 8. After the board, the **lightning round**
shows definitions from that board: the lab that lost answers first, 1 point
each, and the other lab may steal a missed question.

## Install as an app

When the game is served over HTTPS (GitHub Pages is), it is a Progressive Web
App. On Android, open it in Chrome and tap **Install app** on the title
screen, or use the browser menu → **Add to Home screen** / **Install app**.
On iPhone, use Safari → Share → **Add to Home Screen**. The installed app
opens full screen and works offline, which is handy for Prompters at an
event with bad Wi-Fi. `sw.js` caches the game's files; after an update, the
new version appears the next time the app is opened. Opening `index.html` as
a local file still works, but without install or offline support.

## Learning layer

- Every card has a short definition. Tap a revealed card to read it; the
  sidebar shows the definitions of the latest reveals.
- The **debrief** after each round explains all 25 concepts, grouped by
  owner, with the best clue of the round.
- The Prompter's phone lists their lab's hidden concepts with definitions, so
  thinking up a clue is also studying.
- The **Concept Codex** collects every concept you have seen (discovered)
  and every one you named in a lightning round (mastered ★). Study mode shows
  the whole deck.

## Packs

| Pack | Concepts | Examples |
|---|---|---|
| ML Foundations | 40 | OVERFITTING, LASSO, RECALL, LEAKAGE |
| Deep Learning | 45 | BACKPROP, DROPOUT, RESIDUAL, DIFFUSION |
| LLMs | 42 | ATTENTION, TEMPERATURE, RLHF, LORA |
| Agents & RAG | 40 | TOOL, RERANKER, GUARDRAIL, COMPACTION |
| MLOps & Serving | 41 | KV CACHE, CANARY, DRIFT, QUANTIZATION |
| AI History & Lore | 32 | ELIZA, ALPHAGO, PAPERCLIP, BITTER |

Many words have a second meaning (TREE, FOREST, KERNEL, MASK, HEAD, RAG,
CANARY, SHADOW), which makes for better clues.

## Files

```
index.html
manifest.webmanifest   app name, colors and icons for installing
sw.js                  service worker: offline cache
icons/                 app icons: a knowledge globe drawn as a neural network, in
                       Wikimedia red, green and blue (icon.svg is the source of the PNGs)
css/style.css
js/words.js     the deck: [WORD, pack, definition]
js/core.js      match codes, board generation, rules, lightning questions (no DOM)
js/fx.js        synthesized sounds, background network, particles
js/engine.js    screens and match flow
tools/validate-content.js   checks the deck
tools/smoke-test.js         plays full matches with a stub DOM
```

## Add or change concepts

Add `[WORD, pack, definition]` lines to `js/words.js`, at the end of a pack.
Words are capitals, at most 14 characters, and must not start with another
word in the deck (TOKEN and TOKENIZER would clash). Keep definitions under
200 characters. Then update the concept count in `games.js` and run
`node tools/validate-content.js` (it checks both). A match code stores the
packs in play, so up to 10 packs fit.

Run all checks from the repository root with `sh tools/check-all.sh`.
