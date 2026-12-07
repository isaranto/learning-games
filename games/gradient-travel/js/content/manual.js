// Gradient Travel field manual: the training concepts the game teaches, with sources.
// Content license: CC-BY-SA-4.0 (see LICENSE-CONTENT at the repository root).
(function () {
  "use strict";

  window.GT_MANUAL = [
    {
      id: "learning-rate",
      title: "Learning rate",
      glyph: "↘",
      summary: "How far each step goes, in the direction the gradient says is downhill.",
      body: [
        "Gradient descent updates the weights with θ ← θ − η·∇L(θ). The gradient ∇L points uphill, so the step goes the other way; the learning rate η sets its length.",
        "Too small and training crawls: the budget runs out before the loss is low. Too large and each step overshoots the bottom of the valley; past a limit, the overshoot grows every step and training diverges (the loss becomes NaN).",
        "For a valley with curvature c, steps are stable when η < 2/c. In a real network, c is the largest eigenvalue of the loss's Hessian (its sharpness). It depends on the data, the architecture and the loss, and it changes during training, so nobody computes it up front. Practitioners find a good η with a sweep, or a learning-rate range test: raise η during a short run, and pick a value a little below where the loss blows up.",
      ],
      sources: [
        { title: "Goodfellow, Bengio, Courville: Deep Learning, ch. 8", url: "https://www.deeplearningbook.org/contents/optimization.html" },
        { title: "Smith, Cyclical Learning Rates (2015)", url: "https://arxiv.org/abs/1506.01186" },
      ],
    },
    {
      id: "conditioning",
      title: "Ill-conditioning",
      glyph: "⫽",
      summary: "When the loss is steep in some directions and flat in others.",
      body: [
        "Real loss surfaces curve much more in some directions than others. The ratio between the largest and smallest curvature is the condition number.",
        "The steepest direction limits the learning rate (η < 2/c_max). At that learning rate, progress along the flattest direction is slow: in a long, narrow ravine you zig-zag between the walls and creep along the floor.",
        "Momentum, adaptive optimizers such as Adam, normalisation layers and good initialisation all exist, in part, to cope with ill-conditioning.",
      ],
      sources: [
        { title: "Goodfellow, Bengio, Courville: Deep Learning, ch. 8.2", url: "https://www.deeplearningbook.org/contents/optimization.html" },
        { title: "Goh, Why Momentum Really Works (Distill, 2017)", url: "https://distill.pub/2017/momentum/" },
      ],
    },
    {
      id: "momentum",
      title: "Momentum",
      glyph: "◎",
      summary: "Keep a running sum of past gradients and step along it.",
      body: [
        "SGD with momentum keeps a velocity: v ← β·v + ∇L, then θ ← θ − η·v. Gradients that keep pointing the same way add up; gradients that flip sign cancel out.",
        "On a steady slope the step grows to 1/(1−β) times the plain step: 10× for β = 0.9. Across a ravine, the zig-zag cancels. So momentum speeds up the flat direction without destabilising the steep one.",
        "Too much momentum overshoots and swings around the minimum before settling. β = 0.9 is the usual default.",
      ],
      sources: [
        { title: "Goh, Why Momentum Really Works (Distill, 2017)", url: "https://distill.pub/2017/momentum/" },
        { title: "Sutskever et al., On the importance of initialization and momentum (2013)", url: "https://proceedings.mlr.press/v28/sutskever13.html" },
      ],
    },
    {
      id: "schedules",
      title: "Learning-rate schedules",
      glyph: "⌒",
      summary: "Large steps early, small steps late.",
      body: [
        "Mini-batch gradients are noisy. With a constant learning rate, the noise keeps the weights moving around the minimum: the loss stops falling at a level set by η times the noise.",
        "A schedule lowers η during training. Step decay divides it by 10 at fixed points. Cosine decay follows half a cosine from the peak to near zero. Early on, big steps cover distance; at the end, small steps let the weights settle.",
        "Most large models today train with linear warmup followed by cosine (or linear) decay.",
      ],
      sources: [
        { title: "Loshchilov & Hutter, SGDR: cosine annealing (2016)", url: "https://arxiv.org/abs/1608.03983" },
        { title: "Goodfellow, Bengio, Courville: Deep Learning, ch. 8.3", url: "https://www.deeplearningbook.org/contents/optimization.html" },
      ],
    },
    {
      id: "warmup",
      title: "Warmup",
      glyph: "⤴",
      summary: "Start with a tiny learning rate and ramp up to the peak.",
      body: [
        "At the start of training, the weights are random, gradients can be very large and the loss surface is sharp. A full-size learning rate there can throw the model into a bad region, or diverge outright.",
        "Warmup raises η linearly from near zero to its peak over the first few hundred or thousand steps. By the time η is large, the model is somewhere calmer.",
        "Warmup is what lets large-batch training and transformers use large peak learning rates. Adam needs it too: its estimate of the gradient's size is poor for the first steps.",
      ],
      sources: [
        { title: "Goyal et al., Accurate, Large Minibatch SGD (2017)", url: "https://arxiv.org/abs/1706.02677" },
        { title: "Liu et al., On the Variance of the Adaptive Learning Rate (2019)", url: "https://arxiv.org/abs/1908.03265" },
      ],
    },
    {
      id: "clipping",
      title: "Gradient clipping",
      glyph: "✂",
      summary: "Cap the size of the gradient, keep its direction.",
      body: [
        "Sometimes one step sees an enormous gradient: a cliff in the loss surface, a corrupt or unusual batch, a numerical blow-up. Multiplied by a normal learning rate, it throws the weights far away and can undo hours of training. The loss spikes, or becomes NaN.",
        "Clipping by norm rescales the gradient when its length exceeds a threshold: g ← g · min(1, c/‖g‖). The direction is unchanged; only the step size is capped.",
        "It is standard for RNNs and transformers (a threshold of 1.0 is common). Logging how often clipping fires is a cheap health check for a training run.",
      ],
      sources: [
        { title: "Pascanu, Mikolov, Bengio: On the difficulty of training RNNs (2013)", url: "https://arxiv.org/abs/1211.5063" },
        { title: "Goodfellow, Bengio, Courville: Deep Learning, ch. 10.11", url: "https://www.deeplearningbook.org/contents/rnn.html" },
      ],
    },
    {
      id: "adam",
      title: "Adam",
      glyph: "A",
      summary: "Momentum, plus a step size scaled per parameter by the recent gradient size.",
      body: [
        "Adam keeps two running averages per parameter: the gradient m (momentum, β₁ ≈ 0.9) and the squared gradient v (β₂ ≈ 0.999). The step is η·m/√v, with a correction for the first steps.",
        "Dividing by √v makes the step roughly η in size, whatever the gradient's scale. On a plateau where gradients are tiny, Adam keeps walking at full speed; in a steep direction it does not overshoot. It copes well with ill-conditioning and badly scaled parameters.",
        "AdamW applies weight decay directly to the weights instead of through the gradient. It is the default optimizer for transformers.",
      ],
      sources: [
        { title: "Kingma & Ba, Adam (2014)", url: "https://arxiv.org/abs/1412.6980" },
        { title: "Loshchilov & Hutter, Decoupled Weight Decay (AdamW) (2017)", url: "https://arxiv.org/abs/1711.05101" },
      ],
    },
    {
      id: "batch-noise",
      title: "Batch size and gradient noise",
      glyph: "⁘",
      summary: "Small batches: many noisy steps. Big batches: few clean ones.",
      body: [
        "Each step estimates the gradient from one mini-batch. The noise in that estimate shrinks with the square root of the batch size: 4× the batch, half the noise.",
        "For a fixed compute budget (a number of training examples), the batch size also sets how many steps you get. Huge batches waste compute: past the critical batch size, doubling the batch no longer halves the steps needed.",
        "Noise is not only a cost. It shakes the weights out of shallow minima and sharp valleys, and small-batch training tends to find flatter minima, which often generalise better. Decay the learning rate to settle at the end.",
      ],
      sources: [
        { title: "McCandlish et al., An Empirical Model of Large-Batch Training (2018)", url: "https://arxiv.org/abs/1812.06162" },
        { title: "Keskar et al., On Large-Batch Training: Sharp Minima (2016)", url: "https://arxiv.org/abs/1609.04836" },
      ],
    },
    {
      id: "plateaus",
      title: "Plateaus and saddle points",
      glyph: "▭",
      summary: "Places where the gradient is nearly zero, but you are not at the bottom.",
      body: [
        "In high dimensions, most points with a near-zero gradient are not minima but saddle points and wide plateaus. Training appears stuck: the loss curve goes flat for a long time, then suddenly drops again.",
        "Plain SGD moves at a speed proportional to the gradient, so it crawls across them. Momentum and adaptive methods (Adam) cross them much faster, and gradient noise helps escape saddles.",
      ],
      sources: [
        { title: "Dauphin et al., Identifying and attacking the saddle point problem (2014)", url: "https://arxiv.org/abs/1406.2572" },
        { title: "Goodfellow, Bengio, Courville: Deep Learning, ch. 8.2", url: "https://www.deeplearningbook.org/contents/optimization.html" },
      ],
    },
    {
      id: "overfitting",
      title: "Overfitting and early stopping",
      glyph: "⧖",
      summary: "Training loss is the means; validation loss is the goal.",
      body: [
        "The model trains on one set of examples, but has to work on new ones. Validation loss, on held-out data, measures that. Training too long fits the noise and quirks of the training set: training loss keeps falling while validation loss rises.",
        "Early stopping evaluates on the validation set during training and keeps the checkpoint with the best validation loss. It is the simplest regulariser, and almost free.",
        "In the game, the map shows the training loss. Its lowest point is not where the stars are.",
      ],
      sources: [
        { title: "Goodfellow, Bengio, Courville: Deep Learning, ch. 7.8", url: "https://www.deeplearningbook.org/contents/regularization.html" },
        { title: "Prechelt, Early Stopping — But When? (1998)", url: "https://link.springer.com/chapter/10.1007/3-540-49430-8_3" },
      ],
    },
    {
      id: "weight-decay",
      title: "Weight decay",
      glyph: "⌂",
      summary: "Pull the weights towards zero at every step.",
      body: [
        "Weight decay shrinks every weight a little each step: θ ← θ − η·λ·θ. For SGD that is the same as adding the L2 penalty λ/2·‖θ‖² to the loss.",
        "Fitting quirks of the training set usually needs large weights. The pull towards zero counters that: the model settles where the training loss is a little higher, and it generalises better.",
        "Too much decay underfits: the model cannot move far enough from zero to fit the real signal. With Adam, use decoupled weight decay (AdamW).",
      ],
      sources: [
        { title: "Krogh & Hertz, A Simple Weight Decay Can Improve Generalization (1991)", url: "https://proceedings.neurips.cc/paper/1991/hash/8eefcfdf5990e441f0fb6f3fad709e21-Abstract.html" },
        { title: "Loshchilov & Hutter, Decoupled Weight Decay (AdamW) (2017)", url: "https://arxiv.org/abs/1711.05101" },
      ],
    },
    {
      id: "recipe",
      title: "A training recipe",
      glyph: "☰",
      summary: "How the knobs fit together in a real run.",
      body: [
        "A typical modern recipe: AdamW, a learning-rate sweep for the peak, linear warmup over the first 1–5% of steps, cosine decay to about a tenth (or less) of the peak, gradient clipping at norm 1.0, and weight decay around 0.1.",
        "Watch both losses. A loss that explodes points at the learning rate, warmup or clipping. A loss that plateaus points at the optimizer or the learning rate. A gap between training and validation points at regularisation and early stopping.",
        "Read the symptom, name the cause, change one thing, and keep a log of runs. That is what this game trains.",
      ],
      sources: [
        { title: "Google Research, Deep Learning Tuning Playbook", url: "https://github.com/google-research/tuning_playbook" },
        { title: "Karpathy, A Recipe for Training Neural Networks (2019)", url: "https://karpathy.github.io/2019/04/25/recipe/" },
      ],
    },
  ];
})();
