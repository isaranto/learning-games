// Gradient Travel cases. Content license: CC-BY-SA-4.0 (see LICENSE-CONTENT at the repository root).
//
// Each level is a case: a training run that goes wrong. The player watches it, says what went wrong,
// then picks the change that fixes it, and watches that run too. Every run, right or wrong, is a real
// simulation (js/core.js), and tools/validate-content.js checks that each one does what the text says.
//
// GT_CAUSES: what can go wrong. Each cause has
//   label    the answer, as the player reads it
//   looks    what a run with this problem looks like (shown when the player picks it wrongly)
//   shows    the diagnoses (GT_CORE) a run with this cause may get
//
// GT_LEVELS schema:
//   id, chapter (index into GT_CHAPTERS), name, intro, manual (GT_MANUAL id), lesson
//   start, budget, noise, seed, terrain[], spikes: the landscape and the data (see js/core.js)
//   goal         validation loss the run must reach
//   clues[]      facts on the case file: { text } or measurements the engine makes on the map:
//                { curv: [x, y], label }  the curvature there, and the largest stable learning rate
//                { slope: [x, y], label } the gradient's size there
//   rounds[]     one problem each; a fix carries over to the next round
//     config     settings changed at the start of this round (the first round's are the whole setup)
//     story      optional: what happens before this round
//     cause      the right answer (a GT_CAUSES id); causes[]: the choices, including it
//     explain    why: shown once the player names the cause
//     fixes[]    { set: {knob: value}, right: true|false, why }: right fixes reach the next round's
//                problem (or, in the last round, the goal); wrong ones do not
(function () {
  "use strict";

  window.GT_CAUSES = {
    "too-big": {
      label: "The learning rate is too big: every step overshoots the valley",
      looks: "Each step lands higher than the last, the path flies off the map, and the loss shoots up to NaN.",
      shows: ["diverged", "zigzag"],
    },
    "too-small": {
      label: "The learning rate is too small: the budget runs out on the way",
      looks: "A short, smooth path that stops partway down the slope, still heading downhill. The loss is still falling at the end.",
      shows: ["slow"],
    },
    ravine: {
      label: "A narrow ravine: the steep walls cap the step, so the gentle floor is crawled",
      looks: "The path hugs the bottom of a long ravine and runs out of steps before the end of it.",
      shows: ["slow", "zigzag"],
    },
    noise: {
      label: "Noisy gradients: it reaches the bottom but jitters around it",
      looks: "The path gets near the goal quickly, then scribbles around it. The loss curve is jagged and stops improving.",
      shows: ["bouncing", "zigzag", "diverged"],
    },
    "steep-start": {
      label: "A steep start: the first steps, on steep ground, were far too big",
      looks: "The run fails in its very first steps, on the steep ground at the start, though the valley itself is gentle.",
      shows: ["diverged"],
    },
    spike: {
      label: "A bad batch: one huge gradient threw it off course",
      looks: "Training goes well, then a single step (marked ⚡) is enormous and the run never recovers.",
      shows: ["diverged"],
    },
    plateau: {
      label: "Flat ground: the gradient is tiny, so every step is tiny",
      looks: "The traveller barely moves from the start, though the ground there is not a dip: the loss curve is flat from the first step.",
      shows: ["plateau", "slow"],
    },
    hollow: {
      label: "A local minimum: stuck in a small dip that is not the lowest point",
      looks: "The traveller settles quickly into a small dip and stays there, while the house is somewhere else.",
      shows: ["stuck", "slow"],
    },
    "few-steps": {
      label: "Too few steps: each huge batch ate the compute budget",
      looks: "A path of only a few long, clean steps that ends partway down.",
      shows: ["slow", "zigzag"],
    },
    overfit: {
      label: "Overfitting: it followed the training set past the best point",
      looks: "Training loss keeps falling while validation loss turns and rises. The path walks past the house.",
      shows: ["overfit"],
    },
  };

  window.GT_CHAPTERS = [
    { name: "The Foothills", blurb: "Learning rate and momentum." },
    { name: "The Long Road", blurb: "Schedules, warmup and clipping." },
    { name: "The Wilds", blurb: "Noise, traps and plateaus." },
    { name: "The Far Country", blurb: "Training loss is not the goal." },
  ];

  window.GT_LEVELS = [
    {
      id: "first-steps",
      chapter: 0,
      name: "First Steps",
      manual: "learning-rate",
      intro: "A simple bowl, and plain gradient descent. How big a step can you take? It depends on how sharply the valley curves. If the curvature is c, any learning rate above 2/c overshoots more than it gains, and training diverges.",
      start: [-1.25, -0.6],
      budget: 512 * 30,
      noise: 0,
      seed: 1,
      terrain: [{ t: "bowl", x: 0.85, y: 0.25, a: 1 }],
      goal: 0.03,
      clues: [{ curv: [0.85, 0.25], label: "The valley" }, { text: "Exact gradients: no noise." }],
      rounds: [
        {
          config: { optimizer: "sgd", lr: 0.005, momentum: 0, batch: 512 },
          story: "A teammate ran this with a learning rate of 0.005, to be safe.",
          cause: "too-small",
          causes: ["too-small", "too-big", "noise"],
          explain: "The path is smooth and still pointing downhill when the 30 steps run out. Each step was safe, but tiny.",
          fixes: [
            { set: { lr: 0.02 }, right: false, why: "Four times bigger is still far below the limit of 1: the budget runs out again." },
            { set: { lr: 0.5 }, right: true, why: "Half the limit (2 / 2 = 1): big steps that still shrink towards the bottom." },
            { set: { lr: 1.5 }, right: false, why: "Above 2 / 2 = 1: each step overshoots by more than it gains." },
          ],
        },
        {
          config: { lr: 1.5 },
          story: "Then someone else wanted it faster, and set the learning rate to 1.5.",
          cause: "too-big",
          causes: ["too-small", "too-big", "noise"],
          explain: "The first step jumps clean across the valley and lands higher than it started. 1.5 is above the limit of 2 / 2 = 1.",
          fixes: [
            { set: { lr: 1 }, right: false, why: "Exactly 2 / c: each step lands just as far from the bottom on the other side. It never settles, and here it swings off the map." },
            { set: { lr: 3 }, right: false, why: "Further above the limit: it diverges even faster." },
            { set: { lr: 0.7 }, right: true, why: "Below the limit of 1: it overshoots a little at first, but each bounce is smaller than the last." },
          ],
        },
      ],
      lesson: "The learning rate's limit comes from the curvature: 2/c for plain gradient descent. Real models do not tell you c, so engineers find the limit with a sweep or a range test, then use a value a bit below it.",
    },
    {
      id: "the-ravine",
      chapter: 0,
      name: "The Ravine",
      manual: "conditioning",
      intro: "A long, narrow ravine: steep across, gentle along. There are two curvatures now, and one learning rate for both.",
      start: [-1.3, -0.55],
      budget: 512 * 50,
      noise: 0,
      seed: 2,
      terrain: [{ t: "bowl", x: 0.9, y: 0.25, a: 0.22, b: 6, rot: 0.3 }],
      goal: 0.06,
      clues: [{ curv: [0.9, 0.25], label: "The ravine" }, { text: "Exact gradients: no noise." }],
      rounds: [
        {
          config: { optimizer: "sgd", lr: 0.01, momentum: 0, batch: 512 },
          cause: "too-small",
          causes: ["too-small", "too-big", "noise"],
          explain: "The traveller reaches the ravine floor, then crawls along it and runs out of steps. Along the floor, the curvature is only 0.44: a step of 0.01 barely moves.",
          fixes: [
            { set: { lr: 0.5 }, right: false, why: "Fine for the gentle floor (2 / 0.44 ≈ 4.5), but the walls curve at 12: above 2 / 12 ≈ 0.17 they throw you out." },
            { set: { lr: 0.15 }, right: true, why: "Just below the walls' limit of 2 / 12 ≈ 0.17: the biggest step the steep direction allows." },
            { set: { lr: 0.05 }, right: false, why: "Safe, but a third of what the walls allow: still too slow along the floor." },
          ],
        },
      ],
      lesson: "When curvature differs a lot between directions (an ill-conditioned problem), the steepest direction sets the learning rate for all of them, and the gentle ones crawl.",
    },
    {
      id: "momentum",
      chapter: 0,
      name: "Rolling Stone",
      manual: "momentum",
      intro: "An even longer ravine. The learning rate is already at the walls' limit, and it is still not enough.",
      start: [-1.35, -0.5],
      budget: 512 * 50,
      noise: 0,
      seed: 3,
      terrain: [{ t: "bowl", x: 1.0, y: 0.2, a: 0.06, b: 6, rot: 0.25 }],
      goal: 0.035,
      clues: [{ curv: [1.0, 0.2], label: "The ravine" }, { text: "Exact gradients: no noise." }],
      rounds: [
        {
          config: { optimizer: "sgd", lr: 0.15, momentum: 0, batch: 512 },
          cause: "ravine",
          causes: ["ravine", "too-big", "noise"],
          explain: "The learning rate is right at the walls' limit, so it cannot go up. But along the floor the curvature is 0.12, a hundred times gentler: there, each step is tiny.",
          fixes: [
            { set: { lr: 0.5 }, right: false, why: "Above the walls' limit of 2 / 12 ≈ 0.17: the walls throw you out." },
            { set: { momentum: 0.9 }, right: true, why: "Along the floor every step points the same way, so they add up to about 1 / (1 − 0.9) = 10 times bigger. Across, they flip sides and cancel." },
            { set: { momentum: 0.99 }, right: false, why: "Too much: the velocity builds up so much that it overshoots the walls and swings out of control." },
          ],
        },
      ],
      lesson: "Momentum accumulates the consistent direction and damps the oscillating one. With momentum β, steps along a steady slope grow up to 1/(1−β) times.",
    },
    {
      id: "settle-down",
      chapter: 1,
      name: "Settle Down",
      manual: "schedules",
      intro: "The ground is real data now: each step sees a mini-batch of 32 examples, so the gradient is noisy. The same bowl as before, but the steps wobble.",
      start: [-1.3, 0.7],
      budget: 32 * 50,
      noise: 2,
      seed: 4,
      terrain: [{ t: "bowl", x: 0.7, y: 0, a: 1 }],
      goal: 0.04,
      clues: [{ curv: [0.7, 0], label: "The valley" }, { text: "Noisy gradients: each step's error is as big as the slope a third of the way up." }],
      rounds: [
        {
          config: { optimizer: "sgd", lr: 0.05, momentum: 0, batch: 32 },
          cause: "noise",
          causes: ["noise", "too-big", "too-small"],
          explain: "It gets near the bottom fast, then the noise keeps kicking it around. The learning rate, 0.05, is far below the limit of 1, so it is not diverging: each step is the learning rate times a noisy gradient.",
          fixes: [
            { set: { lr: 0.01 }, right: false, why: "Smaller steps jitter less, but now it never gets to the bottom in 50 steps." },
            { set: { schedule: "cosine" }, right: true, why: "Big steps early to cover the distance, then the learning rate decays and the jitter with it." },
            { set: { lr: 0.2 }, right: false, why: "Bigger steps mean bigger kicks from the noise: it jitters even more." },
          ],
        },
      ],
      lesson: "Large steps early, small steps late: learning-rate decay lets noisy SGD settle into the minimum.",
    },
    {
      id: "steep-start",
      chapter: 1,
      name: "Steep Start",
      manual: "warmup",
      intro: "You start on a steep face above a long, gentle valley. The valley wants a big learning rate. The first steps, on the steep face, do not.",
      start: [-1.3, 0.75],
      budget: 512 * 50,
      noise: 0,
      seed: 5,
      terrain: [
        { t: "bowl", x: 1.0, y: -0.1, a: 0.03 },
        { t: "cliff", dir: Math.PI / 2, at: 0.65, h: 4, w: 0.08 },
      ],
      goal: 0.035,
      clues: [{ slope: [-1.3, 0.65], label: "The start face" }, { curv: [1.0, -0.1], label: "The valley" }, { text: "Exact gradients: no noise." }],
      rounds: [
        {
          config: { optimizer: "sgd", lr: 0.7, momentum: 0, batch: 512 },
          cause: "steep-start",
          causes: ["steep-start", "too-small", "noise"],
          explain: "It failed on the very first step. 0.7 is fine for the valley (its limit is over 30), but the start face is so steep that one step at 0.7 flings you off the map.",
          fixes: [
            { set: { lr: 0.02 }, right: false, why: "Small enough for the face, but the gentle valley then takes forever." },
            { set: { warmup: 0.1 }, right: true, why: "The learning rate ramps up from almost zero over the first 5 steps: tiny steps on the face, full speed in the valley." },
            { set: { lr: 3 }, right: false, why: "The valley would love it, but the first step is even more violent." },
          ],
        },
      ],
      lesson: "Early in training, gradients can be large and the loss surface sharp. Warmup ramps the learning rate up over the first steps, so a large peak learning rate is safe.",
    },
    {
      id: "lightning",
      chapter: 1,
      name: "Lightning",
      manual: "clipping",
      intro: "A storm over a gentle valley. A few batches are corrupt, and on those steps the gradient is a hundred times its usual size.",
      start: [-1.3, 0.3],
      budget: 512 * 50,
      noise: 0,
      seed: 6,
      terrain: [{ t: "bowl", x: 1.0, y: -0.2, a: 0.08 }],
      spikes: { size: 30, at: [0.16, 0.38, 0.6], dir: [2.2, -1.9, 0.9] },
      goal: 0.04,
      clues: [{ curv: [1.0, -0.2], label: "The valley" }, { text: "3 of the 50 batches are corrupt." }],
      rounds: [
        {
          config: { optimizer: "sgd", lr: 0.5, momentum: 0, batch: 512 },
          cause: "spike",
          causes: ["spike", "too-big", "steep-start"],
          explain: "Nine steps went well, then one step (⚡) was enormous. 0.5 is far below the valley's limit, and the start is gentle: a corrupt batch did it.",
          fixes: [
            { set: { lr: 0.01 }, right: false, why: "A small learning rate shrinks the strikes too, but also every normal step: it never arrives." },
            { set: { warmup: 0.1 }, right: false, why: "Warmup only protects the first few steps. The strikes come later." },
            { set: { clip: 1 }, right: true, why: "Clipping caps every gradient's length at 1, keeping its direction. Normal steps are untouched; the strikes become ordinary steps." },
          ],
        },
      ],
      lesson: "Gradient clipping caps the size of a step without changing its direction. Large training runs use it to survive loss spikes from bad batches and sharp cliffs in the loss.",
    },
    {
      id: "plateau",
      chapter: 2,
      name: "The Plateau",
      manual: "adam",
      intro: "Camp is on a vast, almost flat plateau. Somewhere in the middle there is a steep valley.",
      start: [-1.35, 0.7],
      budget: 512 * 60,
      noise: 0,
      seed: 8,
      terrain: [{ t: "mesa", x: 0.7, y: -0.1, h: 2, s: 0.75 }],
      goal: 0.04,
      clues: [{ slope: [-1.35, 0.7], label: "The camp" }, { curv: [0.7, -0.1], label: "The valley" }],
      rounds: [
        {
          config: { optimizer: "sgd", lr: 0.1, momentum: 0, batch: 512 },
          cause: "plateau",
          causes: ["plateau", "hollow", "noise"],
          explain: "The traveller hardly moved. The ground at camp is not a dip, it is almost level: the gradient there is tiny, and SGD's step is the learning rate times the gradient.",
          fixes: [
            { set: { lr: 3 }, right: false, why: "Thirty times a tiny gradient is still tiny. (And 3 is far above the valley's limit, if you ever got there.)" },
            { set: { momentum: 0.9 }, right: false, why: "Momentum multiplies the step by up to 10. Ten times almost nothing is still almost nothing." },
            { set: { optimizer: "adam", lr: 0.05 }, right: true, why: "Adam divides each step by the recent gradient size, so its steps are about the learning rate long, however flat the ground." },
          ],
        },
      ],
      lesson: "Adam scales each step by a running estimate of the gradient's size, per parameter. Flat regions and ill-conditioned ones matter much less.",
    },
    {
      id: "big-batch",
      chapter: 2,
      name: "Fixed Budget",
      manual: "batch-noise",
      intro: "You have compute for 4,096 training examples, however you split them. A big batch gives a clean gradient but few steps. A small batch gives many steps, each one noisy.",
      start: [-1.3, -0.65],
      budget: 4096,
      noise: 1.2,
      seed: 9,
      terrain: [{ t: "bowl", x: 0.8, y: 0.2, a: 0.5, b: 0.9, rot: 0.3 }],
      goal: 0.035,
      clues: [{ curv: [0.8, 0.2], label: "The valley" }, { text: "Compute for 4,096 examples: steps = 4,096 ÷ batch size." }],
      rounds: [
        {
          config: { optimizer: "sgd", lr: 0.1, momentum: 0, batch: 512 },
          cause: "few-steps",
          causes: ["few-steps", "noise", "too-big"],
          explain: "Batches of 512 leave only 8 steps. Each one is clean and well aimed, but there are too few of them.",
          fixes: [
            { set: { lr: 1 }, right: false, why: "Bigger steps instead of more of them? 1 is close to the limit of 2 / 1.8 ≈ 1.1, so the 8 steps bounce across the valley instead of settling." },
            { set: { batch: 32 }, right: true, why: "128 steps for the same compute. Each is noisier, but at this learning rate the noise averages out." },
            { set: { batch: 8 }, right: false, why: "512 steps, but batches of 8 are so noisy that the traveller wanders around instead of settling." },
          ],
        },
      ],
      lesson: "For a fixed compute budget, smaller batches mean more updates. Past a point (the critical batch size) bigger batches stop helping; below it, the noise does.",
    },
    {
      id: "trapped",
      chapter: 2,
      name: "Trapped",
      manual: "batch-noise",
      intro: "Camp is in a shallow hollow, and the real valley is beyond its rim.",
      start: [-0.25, -0.18],
      budget: 512 * 40,
      noise: 0.8,
      seed: 7,
      terrain: [
        { t: "mesa", x: 0.8, y: 0.2, h: 1.5, s: 0.75 },
        { t: "well", x: -0.3, y: -0.2, d: 0.5, w: 0.3 },
      ],
      goal: 0.05,
      clues: [{ slope: [-0.25, -0.18], label: "The camp" }, { text: "Batches of 512 have almost no noise. Noise grows as the batch shrinks: 4 times smaller, twice the noise." }],
      rounds: [
        {
          config: { optimizer: "sgd", lr: 0.1, momentum: 0, batch: 512 },
          cause: "hollow",
          causes: ["hollow", "plateau", "too-small"],
          explain: "Camp is the bottom of a small dip: the gradient there is zero, and higher ground lies all around. A clean gradient has no reason to leave.",
          fixes: [
            { set: { lr: 1 }, right: false, why: "The learning rate times a zero gradient is still zero, and once it does slip out, steps of 1 are too big." },
            { set: { momentum: 0.9 }, right: false, why: "Momentum needs a push to build on. At the bottom of the dip, there is none." },
            { set: { batch: 32 }, right: true, why: "Smaller batches add noise, which jostles the traveller over the rim. And they give 16 times as many steps for the same compute." },
          ],
        },
      ],
      lesson: "Gradient noise from small batches helps escape shallow minima and saddle points. The cost is noisier steps, so keep the learning rate modest (or decay it) to settle.",
    },
    {
      id: "overfit",
      chapter: 3,
      name: "Mirage",
      manual: "overfitting",
      intro: "The map shows the training loss. The goal is the validation loss, on data the model never trains on.",
      start: [-1.37, 0.79],
      budget: 512 * 150,
      noise: 0,
      seed: 10,
      terrain: [
        { t: "bowl", x: 0, y: 0, a: 1, b: 2.5, rot: -0.2 },
        { t: "slope", dir: -0.2, g: 2.4, only: "train" },
      ],
      goal: 0.035,
      clues: [{ text: "The house marks the lowest validation loss. The map's valleys are the training loss." }],
      rounds: [
        {
          config: { optimizer: "sgd", lr: 0.05, momentum: 0, batch: 512 },
          cause: "overfit",
          causes: ["overfit", "too-big", "too-small"],
          explain: "Look at the chart: validation loss fell, then rose while training loss kept falling. The deepest training valley only exists in the training set.",
          fixes: [
            { set: { lr: 0.005 }, right: false, why: "Slower, but it still walks the same way. It just stops partway, by luck, and not near the house." },
            { set: { early: true }, right: true, why: "Keep watching validation, and keep the checkpoint where it was lowest." },
            { set: { lr: 0.2 }, right: false, why: "Faster into the mirage: the same overfit run, sooner." },
          ],
        },
      ],
      lesson: "Validation loss tells you when to stop. Early stopping keeps the best checkpoint, before the model memorises the training set.",
    },
    {
      id: "weight-decay",
      chapter: 3,
      name: "Pull of Home",
      manual: "weight-decay",
      intro: "Another mirage. This time the training set pulls the weights away from zero, and small weights generalise better.",
      start: [0.65, 0.92],
      budget: 512 * 80,
      noise: 0,
      seed: 11,
      terrain: [
        { t: "bowl", x: 0, y: 0, a: 0.15, b: 2, rot: 0.3 },
        { t: "slope", dir: 0.3, g: 0.4, only: "train" },
      ],
      goal: 0.045,
      clues: [{ text: "Home, the lowest validation loss, is at the origin: weights near zero." }],
      rounds: [
        {
          config: { optimizer: "sgd", lr: 0.1, momentum: 0, batch: 512 },
          cause: "overfit",
          causes: ["overfit", "too-small", "hollow"],
          explain: "Training loss went down; validation went up. The training set's pull drags the weights out to where only the training loss is low.",
          fixes: [
            { set: { lr: 0.01 }, right: false, why: "Slower, but heading for the same mirage." },
            { set: { decay: 0.03 }, right: false, why: "A pull towards zero, but far weaker than the training set's pull the other way." },
            { set: { decay: 1 }, right: true, why: "A pull towards zero strong enough to balance the training set's pull: the weights settle near home." },
          ],
        },
      ],
      lesson: "Weight decay (L2 regularisation) penalises large weights. It trades a little training loss for a model that generalises.",
    },
    {
      id: "summit",
      chapter: 3,
      name: "The Long Way Home",
      manual: "recipe",
      intro: "A real run: a steep start, a long ravine, noisy data, a storm, and a training set that pulls you past home. Fix one problem at a time: each fix gets you further, to the next one.",
      start: [-1.35, 0.8],
      budget: 512 * 60,
      noise: 1.6,
      seed: 12,
      terrain: [
        { t: "bowl", x: 0.7, y: -0.35, a: 0.12, b: 4, rot: -0.35 },
        { t: "cliff", dir: Math.PI / 2, at: 0.7, h: 4, w: 0.08 },
        { t: "slope", dir: -0.35, g: 0.3, only: "train" },
      ],
      spikes: { size: 80, at: [0.2, 0.45, 0.7], dir: [2.6, -2.0, 0.4] },
      goal: 0.035,
      clues: [{ slope: [-1.35, 0.7], label: "The start face" }, { curv: [0.7, -0.35], label: "The ravine" }, { text: "Noisy batches, 3 of them corrupt. The training set pulls past home." }],
      rounds: [
        {
          config: { optimizer: "sgd", lr: 0.3, momentum: 0.5, batch: 512 },
          story: "Your starting recipe: SGD with momentum 0.5, a learning rate of 0.3, batches of 512.",
          cause: "steep-start",
          causes: ["steep-start", "spike", "overfit"],
          explain: "It failed on the very first step, on the steep face, before any corrupt batch arrived. With momentum 0.5 the ravine allows up to 0.375; the face allows far less.",
          fixes: [
            { set: { schedule: "cosine" }, right: false, why: "Cosine decay starts at the full learning rate and lowers it later: the first step is just as violent." },
            { set: { warmup: 0.1 }, right: true, why: "The learning rate ramps up over the first 6 steps, so the steep face gets small ones." },
            { set: { momentum: 0.9 }, right: false, why: "Momentum only builds up over several steps. The first one is the problem, and it is the same size." },
          ],
        },
        {
          story: "Past the face, into the ravine. Then the storm.",
          cause: "spike",
          causes: ["spike", "steep-start", "too-small"],
          explain: "The run was going well until the step marked ⚡: a corrupt batch with a gradient 80 long.",
          fixes: [
            { set: { warmup: 0.4 }, right: false, why: "A longer warmup only protects the early steps. The strike comes later, at full speed." },
            { set: { clip: 2 }, right: true, why: "Cap every gradient at length 2: normal steps are hardly touched, the strikes are defused." },
            { set: { lr: 0.1 }, right: false, why: "A third of the step, but the strike is 80 long: a third of that still throws you out." },
          ],
        },
        {
          story: "The storm passes harmlessly. The traveller settles. Look at the validation loss.",
          cause: "overfit",
          causes: ["overfit", "noise", "hollow"],
          explain: "Training loss kept falling while validation turned and rose: the traveller settled where the training set pulled it, past home.",
          fixes: [
            { set: { schedule: "cosine" }, right: false, why: "Decay helps it settle, but it settles in the mirage." },
            { set: { early: true }, right: true, why: "Keep the checkpoint where validation loss was lowest." },
            { set: { decay: 0.01 }, right: false, why: "A pull towards zero, far weaker than the training set's pull." },
          ],
        },
      ],
      lesson: "Real training runs combine all of it: a warmed-up, decayed learning rate, momentum or Adam, sensible batch sizes, clipping, regularisation and validation.",
    },
  ];
})();
