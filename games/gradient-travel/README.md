# Gradient Travel

A diagnosis game about training neural networks. Your traveller is a model's weights, crossing
a landscape of loss by gradient descent. In each case a training run goes wrong. Watch it, read
the clues, say what went wrong, and pick the change that gets the traveller home.

## Play

Open `index.html`. No server, build or dependencies. Progress stays in `localStorage`
(`gradienttravel.v1`).

- **The case file** lists the setup (optimizer, learning rate, momentum, batch size, and any
  other setting that is on) and clues measured on the map: a valley's curvature and the largest
  learning rate it allows (2 ÷ curvature for plain gradient descent, more with momentum), or
  how steep the ground is.
- **Run it** (the button, Space or Enter) and watch the broken run on the map and the loss chart.
- **What went wrong?** Pick a cause. A wrong pick says what that problem would have looked like.
- **What do you change?** Pick a fix. Every fix really runs, with the broken run drawn faintly
  beside it, so a wrong fix shows why it is wrong.
- **Stars:** three, minus one for each wrong pick, at least one. Some cases have several problems
  in a row: each right fix gets the run further, to the next one.
- Keys: **1**–**4** pick an answer, **S** skips the animation, **Esc** opens the levels.

## The cases

| # | Case | The problem | The fix it teaches |
|---|---|---|---|
| 1 | First Steps | Learning rate too small, then too big | Stay below 2 / curvature, but not far below. |
| 2 | The Ravine | Too slow along a gentle floor | The steepest direction caps the learning rate. |
| 3 | Rolling Stone | A ravine at the walls' limit | Momentum adds up the consistent direction. |
| 4 | Settle Down | Noisy gradients jitter at the bottom | Decay the learning rate (cosine). |
| 5 | Steep Start | The first step, on a steep face, diverges | Warmup. |
| 6 | Lightning | A corrupt batch's huge gradient | Gradient clipping. |
| 7 | The Plateau | Vanishing gradients on flat ground | Adam. |
| 8 | Fixed Budget | Big batches leave too few steps | Smaller batches for the same compute. |
| 9 | Trapped | A local minimum | Smaller batches: noise escapes it. |
| 10 | Mirage | Overfitting | Early stopping. |
| 11 | Pull of Home | Overfitting, no early stopping | Weight decay. |
| 12 | The Long Way Home | Steep start, then a strike, then overfitting | Warmup, clipping, early stopping. |

## How the simulation works

The weights are a point (x, y). Each level's loss is a sum of simple terms (bowls, wells,
plateaus, cliffs, slopes); some exist only in the training loss, which is how overfitting
appears. Training is real: central-difference gradients, seeded Gaussian noise that scales
with 1/√batch, the number of steps is the budget divided by the batch size, and SGD with
momentum, Adam/AdamW, clipping by norm, linear warmup, step and cosine decay, L2 weight
decay and early stopping are implemented as in the papers. The same settings always give
the same run, so attempts compare fairly.

`tools/validate-content.js` plays every case with this simulation: each broken run must fail the
way its cause says, each right fix must reach the goal (or, in a case that goes on, the next
problem), and each wrong fix must not. The clues are measured by the engine on the map, so
their numbers are always those of the landscape.

## Layout

```
js/content/levels.js     the causes, chapters and the 12 cases (schema at the top)
js/content/manual.js     the field manual, with sources
js/core.js               loss landscapes, optimizers, curvature and the diagnosis (no DOM)
js/engine.js             map and chart drawing, the case file, menus and sound
tools/solve.js           plays the cases and prints every run; node tools/solve.js [level-id]
tools/validate-content.js  checks the content and plays every case
tools/smoke-test.js        checks the optimizers against theory; plays every case in the engine with a stub DOM
```

`index.html?debug` exposes `window.GT_DEBUG` for manual testing.
