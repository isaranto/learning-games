# Gradient Travel

A puzzle game about training neural networks. Your traveller is a model's weights, crossing
a landscape of loss by gradient descent. You cannot steer: every step goes downhill. You
can only tune the optimizer, then press Train and watch whether the traveller gets home.

## Play

Open `index.html`. No server, build or dependencies. Progress stays in `localStorage`
(`gradienttravel.v1`).

- Set the knobs in the panel (sliders, the − and + buttons, or the arrow keys on a slider).
- **Train**: the button, Space or Enter. **S** skips the animation. **Esc** opens the levels.
- The map shows the training loss (green is low). The house marks the lowest validation
  loss, and the dashed rings are the star thresholds: stars come from the validation loss
  where the run ends (or of the best checkpoint, with early stopping).
- Each run ends with a diagnosis (diverged, zig-zagging, out of budget, stuck in a hollow,
  stuck on a plateau, bouncing, overfitting) and a hint that points at a knob.
- A star opens the next level. The field manual explains each knob, with sources.

## The journey

| # | Level | New knob | What it teaches |
|---|---|---|---|
| 1 | First Steps | Learning rate | Too small runs out of budget; too large diverges (η < 2/curvature). |
| 2 | The Ravine | Learning rate | Ill-conditioning: the steep direction caps the learning rate. |
| 3 | Rolling Stone | Momentum | Momentum adds up the consistent direction and cancels the zig-zag. |
| 4 | Settle Down | Schedule | With noisy gradients, decay the learning rate to settle. |
| 5 | Steep Start | Warmup | A steep start needs small first steps; warmup allows a big peak rate. |
| 6 | Lightning | Gradient clipping | Loss spikes from bad batches; clipping caps the step. |
| 7 | The Plateau | Optimizer (Adam) | Adam keeps walking where gradients vanish. |
| 8 | Fixed Budget | Batch size | For fixed compute: more, noisier steps vs fewer, cleaner ones. |
| 9 | Trapped | Batch size | Gradient noise escapes a shallow local minimum. |
| 10 | Mirage | Early stopping | Training loss falls while validation rises: keep the best checkpoint. |
| 11 | Pull of Home | Weight decay | Pulling the weights towards zero stops the drift into overfitting. |
| 12 | The Long Way Home | All of them | A steep start, a long ravine, noise, a storm and overfitting. |

## How the simulation works

The weights are a point (x, y). Each level's loss is a sum of simple terms (bowls, wells,
plateaus, cliffs, slopes); some exist only in the training loss, which is how overfitting
appears. Training is real: central-difference gradients, seeded Gaussian noise that scales
with 1/√batch, the number of steps is the budget divided by the batch size, and SGD with
momentum, Adam/AdamW, clipping by norm, linear warmup, step and cosine decay, L2 weight
decay and early stopping are implemented as in the papers. The same settings always give
the same run, so attempts compare fairly.

`tools/validate-content.js` solves every level by searching the knob values: the default
settings must earn no star, some settings must earn three, and three stars must be out of
reach without the level's new knob.

## Layout

```
js/content/levels.js     chapters and the 12 levels (schema at the top)
js/content/manual.js     the field manual, with sources
js/core.js               loss landscapes, optimizers and the diagnosis (no DOM)
js/engine.js             map and chart drawing, knob panel, menus and sound
tools/solve.js           searches a level's knobs; node tools/solve.js [level-id]
tools/validate-content.js  checks the content and solves every level
tools/smoke-test.js        checks the optimizers against theory; walks the engine with a stub DOM
```

`index.html?debug` exposes `window.GT_DEBUG` for manual testing.
