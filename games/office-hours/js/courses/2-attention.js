// Course 2: Inside Attention. See README.md for the content schema.
// Options are shuffled when shown; `answer` is the index in the list as written.
(function () {
  "use strict";
  const arxiv = (id, title) => ({ title, url: "https://arxiv.org/abs/" + id });
  const VASWANI = arxiv("1706.03762", "Vaswani et al., Attention Is All You Need");

  window.OH_COURSES = window.OH_COURSES || [];
  window.OH_COURSES.push({
    id: "attention",
    title: "Inside Attention",
    blurb: "The Transformer's core, small enough to compute by hand: softmax, dot-product scores, queries, keys and values, the causal mask, and what it all costs.",
    icon: "attention",
    accent: "#13a07a",
    skills: [
      {
        id: "softmax",
        name: "Softmax",
        keywords: ["softmax", "temperature", "probabilities", "logits", "normalise"],
        intro:
          "Softmax turns a list of scores into probabilities: exponentiate each score, then divide by the sum of the exponentials. Bigger scores get exponentially more weight; the outputs are positive and add up to 1.",
      },
      {
        id: "dot",
        name: "Dot-product scores",
        keywords: ["dot product", "similarity", "scaling", "sqrt", "√d", "scaled dot-product", "cosine"],
        intro:
          "Attention scores a query against each key with a dot product, `q·k = Σ qᵢkᵢ`: large when the vectors point the same way (and when they are long). Transformers divide it by `√d`, where `d` is the vector size, before the softmax.",
      },
      {
        id: "qkv",
        name: "Queries, keys, values",
        keywords: ["query", "key", "value", "qkv", "self-attention", "cross-attention", "weighted average"],
        intro:
          "Each token makes three vectors from its embedding with learned projections: a **query** (what am I looking for?), a **key** (what do I offer to be found by?) and a **value** (what do I pass on?). A token's output is the average of all values, weighted by the softmax of its query's scores against every key.",
      },
      {
        id: "mask",
        name: "Causal masking",
        keywords: ["mask", "causal", "decoder", "autoregressive", "padding", "generation", "next token"],
        intro:
          "A decoder predicts the next token, so position `t` must not see the tokens after it. The causal mask sets the scores for future positions to `−∞` before the softmax, which makes their weights exactly 0.",
      },
      {
        id: "cost",
        name: "Heads and cost",
        keywords: ["multi-head", "heads", "quadratic", "n²", "flashattention", "gqa", "context length", "sliding window"],
        intro:
          "Multi-head attention splits the model width into `h` heads of size `d/h`, runs attention in each, and concatenates the results, so each head can track a different relation. Scoring every token against every other takes time and memory proportional to `n²` for a sequence of `n` tokens.",
      },
    ],
    diagnostic: ["a-d1", "a-d2", "a-d3", "a-d4", "a-d5"],
    final: ["a-f1", "a-f2"],
    questions: [
      // ------------------------------------------------------------ diagnostic (easy to hard)
      {
        id: "a-d1", use: "diag", skill: "softmax", tier: 1, kind: "predict",
        q: "What does softmax give for the scores `[2, 2, 2]`?",
        options: ["[⅓, ⅓, ⅓]", "[1, 1, 1]", "[0, 0, 1]", "[2, 2, 2]"],
        answer: 0,
      },
      {
        id: "a-d2", use: "diag", skill: "dot", tier: 1, kind: "compute",
        q: "`q = [1, 2]`, `k = [3, 4]`. What is `q·k`?",
        input: { answer: 11 },
      },
      {
        id: "a-d3", use: "diag", skill: "qkv", tier: 2, kind: "predict",
        q: "In self-attention, what is a token's output made of?",
        options: ["A weighted average of all tokens' value vectors", "The value of the highest-scoring key, copied as is", "The sum of all queries", "The token's own embedding, unchanged"],
        answer: 0,
      },
      {
        id: "a-d4", use: "diag", skill: "mask", tier: 2, kind: "why",
        q: "When training a decoder-only language model, why do you need a causal mask?",
        options: [
          "Without it, position t could read token t+1, the very token it must predict",
          "To save memory by skipping half of the attention scores",
          "To make attention faster, since masked scores aren't computed",
          "To ignore the padding tokens that fill out the end of shorter sequences",
        ],
        answer: 0,
      },
      {
        id: "a-d5", use: "diag", skill: "cost", tier: 2, kind: "predict",
        q: "You double the context from 4k to 8k tokens. Roughly how does the size of the attention score matrix change?",
        options: ["4× larger", "2× larger", "Unchanged", "8× larger"],
        answer: 0,
      },

      // ------------------------------------------------------------ softmax
      {
        id: "a-s1", skill: "softmax", tier: 1, kind: "predict", idea: "basics",
        q: "Softmax of `[1, 2, 3]`: which position gets the largest probability, and do the outputs add up to 1?",
        options: ["Position 3; yes", "Position 1; yes", "Position 3; no, they add up to 6", "All three are equal"],
        answer: 0,
        probes: [
          {
            for: [1, 3],
            q: "Softmax uses `e^score`. Is `e³` bigger or smaller than `e¹`?",
            options: ["Bigger", "Smaller"],
            answer: 0,
            after: "A higher score gives a larger weight.",
          },
          {
            for: [2],
            q: "Softmax divides each `e^score` by the sum of all of them. What do the results add up to?",
            options: ["1", "The sum of the scores"],
            answer: 0,
            after: "Dividing by the total always makes them add up to 1.",
            mis: "Forgets that softmax outputs sum to 1",
          },
        ],
        explain: "Softmax is `e^sᵢ / Σⱼ e^sⱼ`. The largest score gets the largest share (≈0.67 here), and dividing by the total makes the outputs sum to 1.",
      },
      {
        id: "a-s2", skill: "softmax", tier: 1, kind: "why", idea: "basics",
        q: "Why exponentiate the scores before normalising, instead of dividing each score by their sum?",
        options: [
          "Scores can be negative; exponentials are always positive and sharpen differences",
          "Exponentials are faster on GPUs than dividing by a sum",
          "So the outputs can add up to more than 1 whenever the model is confident",
          "To push all the outputs toward equal values, so no token dominates",
        ],
        answer: 0,
        probes: [
          {
            q: "Scores `[3, −1]`. Dividing by their sum (2) gives `[1.5, −0.5]`. Is that a probability distribution?",
            options: ["No: one is negative and one is above 1", "Yes"],
            answer: 0,
            after: "Plain normalisation breaks as soon as a score is negative.",
          },
        ],
        explain: "Scores are arbitrary real numbers. Exponentials are always positive, so after dividing by their sum you get a valid distribution, and the exponential turns gaps between scores into ratios.",
      },
      {
        id: "a-s3", skill: "softmax", tier: 2, kind: "predict", idea: "shift",
        q: "`softmax([1, 2, 3]) ≈ [0.09, 0.24, 0.67]`. What is `softmax([101, 102, 103])`?",
        options: ["The same: ≈ [0.09, 0.24, 0.67]", "Almost exactly [⅓, ⅓, ⅓]", "[0, 0, 1]", "Undefined, because it overflows"],
        answer: 0,
        probes: [
          {
            for: [1, 2],
            q: "`e^(x+100) = e^x · e^100`. When every score gets +100, what happens to the factor `e^100` in the numerator and the denominator?",
            options: ["It cancels", "It doubles the output"],
            answer: 0,
            after: "Softmax doesn't change when you add the same constant to every score.",
            mis: "Thinks softmax depends on the absolute size of the scores",
          },
          {
            for: [3],
            q: "Real implementations subtract the largest score before exponentiating. Would that change the answer?",
            options: ["No: shifting every score by the same amount changes nothing", "Yes"],
            answer: 0,
            after: "That trick is safe precisely because of shift invariance, and it prevents overflow.",
          },
        ],
        note: "Implementations subtract the max score before exponentiating, exactly because of this, to avoid overflow.",
        why: { q: "Why?", options: ["Adding c multiplies every e^s by e^c, in the numerator and the denominator, so it cancels", "Softmax first rescales the scores into the range 0–1, so their size never matters", "Scores above 100 get clipped to the same value, so only their order survives"], answer: 0 },
        explain: "Adding a constant `c` to every score multiplies every `e^s` by `e^c`, top and bottom, so it cancels. Only the differences between scores matter.",
      },
      {
        id: "a-s4", skill: "softmax", tier: 2, kind: "compute", idea: "basics",
        q: "Two scores: `[0, ln 3]` (`ln 3 ≈ 1.0986`). What probability does softmax give the **second** one? (A number between 0 and 1.)",
        input: { answer: 0.75, tol: 0.01 },
        probes: [
          {
            value: 0.25,
            q: "Which score is larger, and should it get the larger or the smaller probability?",
            options: ["The second; the larger", "The first; the larger"],
            answer: 0,
            after: "The larger score gets the larger share.",
          },
          {
            q: "`e^0 = 1` and `e^(ln 3) = 3`. What fraction of the total `1 + 3` is 3?",
            options: ["3/4", "1/3", "3"],
            answer: 0,
            after: "`3 / (1 + 3)`.",
          },
        ],
        explain: "`e^0 = 1`, `e^(ln 3) = 3`, so the second gets `3 / (1 + 3) = 0.75`.",
      },
      {
        id: "a-s5", skill: "softmax", tier: 3, kind: "predict", idea: "temperature",
        q: "Sampling divides the logits by a temperature `T` before the softmax. Logits `[2, 1, 0]`. As `T → 0`, what does the distribution approach?",
        options: ["All the mass on the first token (argmax)", "Uniform: every token equally likely", "All the mass on the last token (lowest logit)", "Unchanged: temperature only adds noise"],
        answer: 0,
        probes: [
          {
            for: [1],
            q: "With `T = 0.1`, the scaled logits are `[20, 10, 0]`. Are the gaps between them larger or smaller than before?",
            options: ["Larger", "Smaller"],
            answer: 0,
            after: "Dividing by a small `T` stretches the gaps, so the top logit dominates.",
            mis: "Mixes up low and high temperature",
          },
          {
            q: "Softmax depends only on the differences between scores. What does dividing by `T` do to those differences?",
            options: ["Scales them by 1/T", "Nothing"],
            answer: 0,
            after: "Small `T` means huge differences, so one token takes almost everything.",
          },
        ],
        explain: "Dividing by `T` multiplies every gap by `1/T`. As `T → 0` the gaps explode and the top logit takes all the mass: greedy decoding. As `T` grows, the gaps shrink toward uniform.",
      },
      {
        id: "a-s6", skill: "softmax", tier: 3, kind: "compute", idea: "temperature",
        q: "Which temperature `T` makes the logits `[4, 2]` give exactly the same probabilities as `[2, 1]` at `T = 1`?",
        input: { answer: 2, tol: 0.001 },
        probes: [
          {
            value: 0.5,
            q: "The logits are **divided** by `T`. What do you divide `[4, 2]` by to get `[2, 1]`?",
            options: ["2", "0.5"],
            answer: 0,
            after: "`[4, 2] / 2 = [2, 1]`.",
            mis: "Multiplies by the temperature instead of dividing",
          },
          {
            q: "Softmax depends on the gap between the logits. The gap in `[4, 2]` is 2; in `[2, 1]` it's 1. By what must the logits be divided?",
            options: ["2", "4", "1"],
            answer: 0,
            after: "Halving the gap needs `T = 2`.",
          },
        ],
        explain: "Temperature divides the logits: `[4, 2] / T = [2, 1]` when `T = 2`. (Any `[x + c, y + c]` would work too, since only the gap matters.)",
      },
      {
        id: "a-s7", skill: "softmax", tier: 4, kind: "edge", idea: "saturation",
        q: "A query's attention scores are `[50, 10, 9, 8]`, so the softmax is ≈ `[1, 0, 0, 0]`. What's the problem for **training**?",
        options: [
          "The softmax is saturated: its gradients are almost zero, so those scores barely learn",
          "e^50 overflows in float16, so the attention weights turn into NaN during training",
          "None: confident one-hot attention is exactly what training aims for",
          "Large scores get clipped, so the model ends up attending uniformly",
        ],
        answer: 0,
        probes: [
          {
            for: [1],
            q: "Do frameworks compute softmax naively as `e^50 / Σ`, or after subtracting the largest score?",
            options: ["After subtracting the largest score, so e^50 never appears", "Naively"],
            answer: 0,
            after: "Stable softmax prevents overflow. The real issue is saturation.",
          },
          {
            q: "The top output is already ≈ 1. If the score 10 changes slightly, how much does any output change?",
            options: ["Almost not at all", "A lot"],
            answer: 0,
            after: "A saturated softmax has tiny gradients.",
            mis: "Thinks very confident attention is always good for training",
          },
        ],
        explain: "Once one score dominates, small changes to any score barely move the outputs, so the gradient through the softmax is close to zero and the scores stop learning. That's one reason attention divides scores by `√d`.",
      },
      {
        id: "a-s8", skill: "softmax", tier: 4, kind: "teach", idea: "shift",
        q: "A teammate explains softmax. Which sentence would you correct?",
        lines: [
          "Softmax turns a list of scores into probabilities.",
          "It exponentiates each score and divides by the sum of the exponentials.",
          "Adding the same constant to every score changes the output.",
          "A lower temperature makes the distribution sharper.",
        ],
        answer: 2,
        fix: {
          q: "What should sentence 3 say?",
          options: [
            "Adding one constant to every score changes nothing: only differences matter",
            "Adding a large enough constant makes every output close to uniform",
            "Adding a negative constant reverses the order of the probabilities",
          ],
          answer: 0,
        },
        explain: "A shared constant multiplies every `e^s` by the same factor, which cancels in the division. Scaling the scores (temperature) does change the output; shifting them doesn't.",
      },

      // ------------------------------------------------------------ dot-product scores
      {
        id: "a-t1", skill: "dot", tier: 1, kind: "compute", idea: "compute",
        q: "`q = [1, 2, 0]`, `k = [3, 1, 5]`. What is `q·k`?",
        input: { answer: 5 },
        probes: [
          {
            value: 10,
            q: "The third entries are 0 and 5. What is their product?",
            options: ["0", "5"],
            answer: 0,
            after: "`0 × 5 = 0`, so the third pair adds nothing.",
          },
          {
            q: "A dot product multiplies matching entries and adds them up: `1·3 + 2·1 + 0·5` = ?",
            options: ["5", "9", "10"],
            answer: 0,
            after: "`3 + 2 + 0 = 5`.",
          },
        ],
        explain: "Multiply matching entries and add: `1·3 + 2·1 + 0·5 = 5`.",
      },
      {
        id: "a-t2", skill: "dot", tier: 1, kind: "predict", idea: "direction",
        q: "`q = [1, 1]`. Which key scores highest: `k₁ = [1, 1]`, `k₂ = [−1, −1]` or `k₃ = [1, −1]`?",
        options: ["k₁", "k₂", "k₃"],
        answer: 0,
        probes: [
          {
            q: "Compute `q·k₃ = 1·1 + 1·(−1)`.",
            options: ["0", "2"],
            answer: 0,
            after: "`k₃` is perpendicular to `q`: score 0. `k₁` scores 2, `k₂` −2.",
          },
        ],
        explain: "`q·k₁ = 2`, `q·k₃ = 0`, `q·k₂ = −2`. The dot product is highest when the vectors point the same way, zero when they are perpendicular, and negative when they are opposite.",
      },
      {
        id: "a-t3", skill: "dot", tier: 2, kind: "why", idea: "scaling",
        q: "Why do Transformers divide `q·k` by `√d`?",
        options: [
          "q·k's variance grows with d; scaling keeps scores where the softmax isn't saturated",
          "Dividing by a constant lets the GPU store the scores in lower precision, which is cheaper",
          "To normalise the scores so they add up to 1 before they reach the softmax",
          "Wider heads need smaller learning rates, and this scales their gradients down to match",
        ],
        answer: 0,
        probes: [
          {
            for: [2],
            q: "Which step of attention already makes the weights add up to 1?",
            options: ["The softmax", "The division by √d"],
            answer: 0,
            after: "Softmax normalises; `√d` only rescales.",
            mis: "Confuses the √d scaling with normalisation",
          },
          {
            q: "If `q` and `k` have independent entries with variance 1, `q·k` is a sum of `d` products. How does the variance of a sum of `d` independent terms grow?",
            options: ["Linearly with d", "It stays 1"],
            answer: 0,
            after: "Variance `d`, standard deviation `√d`. Dividing by `√d` brings it back to about 1.",
          },
        ],
        source: VASWANI,
        explain: "For random vectors, `q·k` has a standard deviation of about `√d`. With `d = 128`, scores spread over tens of units and the softmax saturates, killing its gradients. Dividing by `√d` keeps them around 1.",
      },
      {
        id: "a-t4", skill: "dot", tier: 2, kind: "compute", idea: "scaling",
        q: "Head dimension `d = 64`, and `q·k = 24`. What is the scaled score `q·k / √d`?",
        input: { answer: 3, tol: 0.001 },
        probes: [
          {
            value: 0.375,
            q: "Is `√64` equal to 64 or to 8?",
            options: ["8", "64"],
            answer: 0,
            after: "`√64 = 8`.",
            mis: "Divides by d instead of √d",
          },
          {
            q: "What is `√64`?",
            options: ["8", "32", "64"],
            answer: 0,
            after: "8, so the score is `24 / 8`.",
          },
        ],
        explain: "`√64 = 8`, so the scaled score is `24 / 8 = 3`.",
      },
      {
        id: "a-t5", skill: "dot", tier: 3, kind: "apply", idea: "length",
        q: "`q = [1, 0]`, `k₁ = [10, 0]`, `k₂ = [1, 0]`. Which key gets more attention, and what does that tell you about dot-product scores?",
        options: [
          "k₁: dot products grow with length, so a long key dominates even in the same direction",
          "k₂: it's the same length as q, so it's the better match",
          "Equal: they point in the same direction, and the score only measures the angle",
          "k₁, but only slightly: length cancels out in the softmax",
        ],
        answer: 0,
        probes: [
          {
            for: [1, 2],
            q: "`q·k = |q| |k| cos θ`. Both keys point the same way as `q` (`cos θ = 1`). Which has the larger `|k|`?",
            options: ["k₁", "k₂"],
            answer: 0,
            after: "The dot product depends on length as well as angle.",
            mis: "Treats the dot product like cosine similarity",
          },
          {
            q: "Compute the scores: `q·k₁` and `q·k₂`.",
            options: ["10 and 1", "1 and 1"],
            answer: 0,
            after: "10 against 1.",
          },
        ],
        explain: "`q·k₁ = 10`, `q·k₂ = 1`. Same direction, but the dot product scales with length, so the longer key wins. The model can use vector length to make a key more or less prominent.",
      },
      {
        id: "a-t6", skill: "dot", tier: 3, kind: "connect", idea: "length",
        q: "Cosine similarity is `q·k / (|q| |k|)`. How does attention's scaled dot product differ?",
        options: [
          "It keeps lengths, so the model can sharpen or flatten attention by scaling q or k",
          "It ignores direction and compares only the lengths of q and k",
          "After the √d division it's always between −1 and 1, just like cosine",
          "No practical difference: the √d division already normalises the vectors' lengths",
        ],
        answer: 0,
        probes: [
          {
            for: [2, 3],
            q: "Is `q·k / √d` bounded between −1 and 1?",
            options: ["No", "Yes"],
            answer: 0,
            after: "It's not bounded: the lengths of `q` and `k` matter.",
            mis: "Treats the dot product like cosine similarity",
          },
          {
            q: "If a model doubles the length of a query, what happens to all its scores?",
            options: ["They double", "They stay the same"],
            answer: 0,
            after: "So length acts like a learnable sharpness.",
          },
        ],
        explain: "Cosine similarity throws away length. The scaled dot product keeps it, and since longer vectors give larger score gaps, the model can learn how peaked each query's attention should be.",
      },
      {
        id: "a-t7", skill: "dot", tier: 4, kind: "edge", idea: "scale-vs-shift",
        q: "You multiply every query vector by 2 (`q → 2q`). What happens to the attention weights?",
        options: [
          "They get sharper: doubling every score works like halving the temperature",
          "Nothing: softmax only cares about the order of the scores",
          "They flatten toward uniform, because larger scores saturate",
          "Every weight doubles, and they're renormalised in the next layer",
        ],
        answer: 0,
        probes: [
          {
            for: [1],
            q: "Softmax doesn't change when you **add** a constant. Is multiplying every score by 2 the same as adding a constant?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Scaling stretches the gaps; only shifting is harmless.",
            mis: "Confuses shift invariance with scale invariance",
          },
          {
            for: [3],
            q: "Can softmax outputs add up to more than 1?",
            options: ["No", "Yes"],
            answer: 0,
            after: "They always add up to 1.",
          },
          {
            q: "Scores `[1, 0]` become `[2, 0]`. Is the top weight larger or smaller after the change?",
            options: ["Larger: about 0.73 → 0.88", "Smaller"],
            answer: 0,
            after: "Doubling the gaps sharpens the distribution.",
          },
        ],
        explain: "`(2q)·k = 2(q·k)`, so every score doubles and every gap between scores doubles. That's exactly softmax with temperature ½: sharper weights. Softmax ignores shifts, not scaling.",
      },
      {
        id: "a-t8", skill: "dot", tier: 4, kind: "teach", idea: "scaling",
        q: "A teammate explains attention scores. Which sentence would you correct?",
        lines: [
          "Attention compares a query with each key using a dot product.",
          "The dot product is large when the two vectors point in similar directions.",
          "Scores are divided by √d because otherwise they grow with the dimension and saturate the softmax.",
          "Dividing by √d is what makes the attention weights add up to one.",
        ],
        answer: 3,
        fix: {
          q: "What should sentence 4 say?",
          options: [
            "Dividing by √d only rescales; the softmax is what makes the weights add up to one",
            "Dividing by √d keeps all the scores positive, so the softmax is stable",
            "Dividing by √d already normalises the scores; the softmax only sharpens them",
          ],
          answer: 0,
        },
        explain: "Two different jobs: `√d` controls the spread of the scores, the softmax turns them into weights that add up to 1.",
      },

      // ------------------------------------------------------------ queries, keys, values
      {
        id: "a-q1", skill: "qkv", tier: 1, kind: "why", idea: "roles",
        q: "What is the value vector for?",
        options: [
          "It's what a token contributes to the outputs of the tokens that attend to it",
          "It's compared with the queries to decide which tokens attend to which",
          "It carries the token's position, so attention knows the word order",
          "It's the token's score for being chosen as the next token",
        ],
        answer: 0,
        probes: [
          {
            for: [1],
            q: "Which two vectors are compared to compute the attention weights?",
            options: ["Query and key", "Value and key"],
            answer: 0,
            after: "Q and K decide the weights; V is what gets mixed.",
            mis: "Thinks values decide the attention weights",
          },
          {
            q: "After the weights are computed, what gets averaged with them?",
            options: ["The value vectors", "The queries"],
            answer: 0,
            after: "The values.",
          },
        ],
        explain: "Queries and keys only decide **how much** each token is attended to. The values are **what** gets passed along: the output is the weighted average of the values.",
      },
      {
        id: "a-q2", skill: "qkv", tier: 1, kind: "compute", idea: "average",
        q: "A token's weights over three tokens are `[0.5, 0.5, 0]`. Their values (1-dimensional) are `2`, `4` and `9`. What is the output?",
        input: { answer: 3, tol: 0.001 },
        probes: [
          {
            value: 15,
            q: "The third value has weight 0. How much of it ends up in the output?",
            options: ["None", "All of it"],
            answer: 0,
            after: "Zero weight, zero contribution.",
          },
          {
            value: 6,
            q: "Do the weights get multiplied with the values, or are the values just added up?",
            options: ["Multiplied: 0.5·2 + 0.5·4 + 0·9", "Just added up"],
            answer: 0,
            after: "Each value is scaled by its weight first.",
          },
          {
            q: "Compute `0.5·2 + 0.5·4 + 0·9`.",
            options: ["3", "6", "15"],
            answer: 0,
            after: "`1 + 2 + 0 = 3`.",
          },
        ],
        explain: "The output is `Σ wᵢ vᵢ = 0.5·2 + 0.5·4 + 0·9 = 3`.",
      },
      {
        id: "a-q3", skill: "qkv", tier: 2, kind: "compute", idea: "average",
        q: "One query, two keys. Its softmax weights come out as `[0.8, 0.2]`. The values (1-dimensional) are `v₁ = 10`, `v₂ = 0`. What is the output?",
        input: { answer: 8, tol: 0.001 },
        probes: [
          {
            value: 10,
            q: "Does attention pick the single best value, or average the values by weight?",
            options: ["Average them by weight", "Pick the best one"],
            answer: 0,
            after: "Soft attention averages: `0.8·10 + 0.2·0`.",
            mis: "Thinks attention picks a single value",
          },
          {
            value: 2,
            q: "Which value gets the weight 0.8?",
            options: ["v₁ = 10", "v₂ = 0"],
            answer: 0,
            after: "The first key has the higher weight.",
          },
          {
            q: "Compute `0.8 × 10 + 0.2 × 0`.",
            options: ["8", "10", "2"],
            answer: 0,
            after: "8.",
          },
        ],
        explain: "The output is the weighted average: `0.8 × 10 + 0.2 × 0 = 8`.",
      },
      {
        id: "a-q4", skill: "qkv", tier: 2, kind: "why", idea: "projections",
        q: "Why are Q, K and V made by three **separate** learned projections of the embedding, instead of using the embedding itself for all three?",
        options: [
          "So what a token looks for, how it can be found, and what it passes on can all differ",
          "Three smaller projections run faster on GPUs than one big one",
          "Three projections need fewer parameters than the full embedding does",
          "The embedding is the wrong size for a dot product, so it must be projected",
        ],
        answer: 0,
        probes: [
          {
            for: [1, 2, 3],
            q: "If `q = k = x` for every token, then a token scores itself with `x·x = |x|²`. What would most tokens attend to most?",
            options: ["Often themselves", "Never themselves"],
            answer: 0,
            after: "Separate projections let a token look for something other than itself.",
          },
          {
            q: "A pronoun looks for the noun it refers to. Should the pronoun's “looking for” vector equal its own “here I am” vector?",
            options: ["No: what it seeks differs from what it is", "Yes"],
            answer: 0,
            after: "That's the case for separate query and key projections.",
          },
        ],
        explain: "One embedding can't play three roles well. A pronoun's query should seek nouns; its key should advertise a pronoun; its value should carry whatever helps the tokens that attend to it. Three projections let each role be learned separately.",
      },
      {
        id: "a-q5", skill: "qkv", tier: 3, kind: "predict", idea: "uniform",
        q: "A token's query is orthogonal to every key, so all its scores are 0. What is its attention output?",
        options: ["The plain average of all values", "Zero: nothing matched", "Its own value, unchanged", "Undefined: division by zero"],
        answer: 0,
        probes: [
          {
            for: [1, 3],
            q: "What is `softmax([0, 0, 0, 0])`?",
            options: ["[¼, ¼, ¼, ¼]", "[0, 0, 0, 0]"],
            answer: 0,
            after: "Equal scores give equal weights, not zero weights.",
            mis: "Thinks zero scores give zero weights",
          },
          {
            q: "Do the attention weights always add up to 1?",
            options: ["Yes", "No"],
            answer: 0,
            after: "So they can't all be 0.",
          },
        ],
        why: { q: "Why can't the output be zero?", options: ["The weights always add up to 1, so the output is always an average of the values", "Zero outputs are filtered out by the layer norm after attention", "Because an orthogonal query still overlaps a little with each of the values"], answer: 0 },
        explain: "All-zero scores give a uniform softmax, `1/n` each, so the output is the plain average of all values. Attention can't output “nothing”; that's one reason models learn “attention sink” tokens to park unused attention.",
      },
      {
        id: "a-q6", skill: "qkv", tier: 3, kind: "connect", idea: "cross",
        q: "In an encoder–decoder translator, how does cross-attention differ from self-attention?",
        options: [
          "Queries come from the decoder; keys and values from the encoder",
          "Cross-attention uses only queries and keys, with no values",
          "It replaces the softmax with a hard alignment between words",
          "Nothing: “cross” only means it runs across layers",
        ],
        answer: 0,
        probes: [
          {
            q: "When translating, the decoder needs to look things up in the source sentence. Which side holds that information?",
            options: ["The encoder's output", "The decoder's own tokens"],
            answer: 0,
            after: "So the keys and values come from the encoder.",
          },
        ],
        source: VASWANI,
        explain: "Self-attention takes Q, K and V from the same sequence. In cross-attention, each decoder position asks a question (query) of the source sentence, whose encoder outputs provide the keys and values.",
      },
      {
        id: "a-q7", skill: "qkv", tier: 4, kind: "edge", idea: "order",
        q: "You shuffle the order of the input tokens of a self-attention layer that has **no positional information**. What happens to its outputs?",
        options: [
          "They're shuffled the same way, but otherwise identical: attention alone doesn't see order",
          "They change completely, because each token now has different neighbours around it",
          "They come out in the original order, because attention sorts by position",
          "The layer fails, because attention needs positional input to run",
        ],
        answer: 0,
        probes: [
          {
            for: [1, 2, 3],
            q: "Does the formula `softmax(QKᵀ/√d)V` use token positions anywhere?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Without positional encodings, order is invisible to attention.",
            mis: "Thinks attention knows token order by itself",
          },
        ],
        note: "That's why Transformers add positional information: learned embeddings, sinusoids or rotary embeddings (RoPE).",
        explain: "Each output is a weighted sum over a **set** of keys and values; nothing in the formula says which came first. Permute the inputs and the outputs are permuted the same way. “Dog bites man” and “man bites dog” would look alike, which is why positions are added.",
      },
      {
        id: "a-q8", skill: "qkv", tier: 4, kind: "teach", idea: "average",
        q: "A teammate explains attention. Which sentence would you correct?",
        lines: [
          "Each token produces a query, a key and a value with learned projections.",
          "A token's query is compared with every key to score how relevant each token is.",
          "The scores go through a softmax to give weights.",
          "The output is the value of the token with the highest weight.",
        ],
        answer: 3,
        fix: {
          q: "What should sentence 4 say?",
          options: ["The output is the weighted average of all the value vectors", "The output is the key of the top-weighted token, rescaled", "The output is the weighted sum of the keys"],
          answer: 0,
        },
        explain: "Standard attention is soft: every value contributes, in proportion to its weight. Picking only the top one would be “hard” attention, which isn't differentiable.",
      },

      // ------------------------------------------------------------ causal masking
      {
        id: "a-m1", skill: "mask", tier: 1, kind: "predict", idea: "who",
        q: "In a causal (decoder) model, which positions can token 3 of 5 attend to?",
        options: ["1, 2 and 3", "All of 1 to 5", "Only 4 and 5", "Only 3 itself"],
        answer: 0,
        probes: [
          {
            for: [1, 2],
            q: "When the model generates the token after position 3, do tokens 4 and 5 exist yet?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Training has to match: no peeking at the future.",
            mis: "Lets positions attend to the future",
          },
          {
            for: [3],
            q: "Is the earlier context useful when predicting the next word?",
            options: ["Yes", "No"],
            answer: 0,
            after: "Past positions, and the token itself, are allowed.",
          },
        ],
        explain: "Token 3 can attend to itself and everything before it (1, 2, 3), never to later positions.",
      },
      {
        id: "a-m2", skill: "mask", tier: 1, kind: "why", idea: "minus-inf",
        q: "Why are masked scores set to `−∞` rather than to 0?",
        options: [
          "e^−∞ = 0, so the weight is exactly 0; a score of 0 would still get weight",
          "−∞ lets the kernel skip computing those scores entirely, which is faster",
          "A row of zero scores would make the softmax divide by zero",
          "They're equivalent: a score of 0 already means “no match”",
        ],
        answer: 0,
        probes: [
          {
            for: [3, 2, 1],
            q: "What is `softmax([0, 0])`?",
            options: ["[½, ½]", "[1, 0]", "[0, 0]"],
            answer: 0,
            after: "A score of zero still gets a share of the attention.",
            mis: "Thinks a zero score means zero attention",
          },
        ],
        explain: "The softmax weight is `e^s / Σ e^s`. A score of 0 gives `e^0 = 1`: a real share. Only `−∞` (in practice a very large negative number) gives `e^s = 0` and removes the position.",
      },
      {
        id: "a-m3", skill: "mask", tier: 2, kind: "compute", idea: "pairs",
        q: "Causal attention over a sequence of `n = 6` tokens. How many (query, key) pairs are allowed, counting each token with itself?",
        input: { answer: 21 },
        probes: [
          {
            value: 36,
            q: "That counts every pair. Can token 1 attend to token 6?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Only pairs where the key comes at or before the query.",
          },
          {
            value: 15,
            q: "Can a token attend to itself?",
            options: ["Yes", "No"],
            answer: 0,
            after: "The diagonal counts too.",
          },
          {
            q: "Token 1 sees 1 position, token 2 sees 2, … token 6 sees 6. What's `1 + 2 + … + 6`?",
            options: ["21", "15", "36"],
            answer: 0,
            after: "`n(n + 1)/2 = 21`.",
          },
        ],
        explain: "Token `i` sees `i` positions, so the total is `1 + 2 + … + 6 = 6·7/2 = 21`, a bit over half of the 36 pairs.",
      },
      {
        id: "a-m4", skill: "mask", tier: 2, kind: "apply", idea: "parallel",
        q: "During training, how many next-token predictions does **one** forward pass over a 1,000-token sequence give you?",
        options: ["About 1,000: with the mask, every position predicts its next token", "One: the prediction at the last position", "About 500: the mask hides half of the pairs", "It depends on the batch size and the number of heads, not on the length"],
        answer: 0,
        probes: [
          {
            for: [1, 2, 3],
            q: "With the causal mask, can tokens after position 10 affect position 10's output?",
            options: ["No", "Yes"],
            answer: 0,
            after: "So each position's output is an honest prediction of its next token, and they're all computed together.",
            mis: "Thinks training generates one token per forward pass",
          },
        ],
        explain: "Because position `t` only sees tokens up to `t`, its output is a fair prediction of token `t+1`. One pass yields a prediction (and a loss term) at every position: about 1,000 training signals in parallel. That's “teacher forcing”.",
      },
      {
        id: "a-m5", skill: "mask", tier: 3, kind: "predict", idea: "sequential",
        q: "At inference, a model generates 100 new tokens after a prompt. Without speculative tricks, how many forward passes does that take?",
        options: ["About 100: one per new token, because each depends on the one before", "1: the whole answer comes out in a single pass, as in training", "100² = 10,000: every new token re-reads every other one", "It depends only on the prompt length, not the answer length"],
        answer: 0,
        probes: [
          {
            for: [1, 3],
            q: "Can the model know token 51 before it has chosen token 50?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Generation is sequential: one step per token.",
            mis: "Thinks generation is as parallel as training",
          },
          {
            for: [2],
            q: "In training, all target tokens are known in advance. At inference, are they?",
            options: ["No: they're being chosen", "Yes"],
            answer: 0,
            after: "That's why training is parallel and generation isn't.",
          },
        ],
        explain: "Each new token is chosen from the output of a pass that includes the previous token, so generation is one pass per token. Training is parallel only because all the targets are already known.",
      },
      {
        id: "a-m6", skill: "mask", tier: 3, kind: "connect", idea: "kv-cache",
        q: "Why does the causal mask make a KV cache possible?",
        options: [
          "Earlier tokens never see later ones, so their keys and values never change",
          "The mask zeroes half the scores, so only half the keys need storing",
          "Masked positions share one key, so the cache stores a single copy",
          "It doesn't: caching works the same way with or without the mask",
        ],
        answer: 0,
        probes: [
          {
            q: "When token 101 is added, does the key of token 5 (in every layer) change?",
            options: ["No: token 5 only ever sees tokens 1 to 5", "Yes"],
            answer: 0,
            after: "The past is frozen, so caching it is safe.",
          },
        ],
        explain: "With a causal mask, a token's hidden states, and so its keys and values in every layer, depend only on earlier tokens. Appending new tokens never changes them, so you compute them once and cache them. In a bidirectional model every new token would change every old one.",
      },
      {
        id: "a-m7", skill: "mask", tier: 4, kind: "edge", idea: "padding",
        q: "For batched generation you **left-pad** a short prompt: `PAD PAD The cat`. You apply only the causal mask, no padding mask. What goes wrong?",
        options: [
          "The real tokens attend to the PAD positions before them; you need a padding mask too",
          "Nothing: the causal mask already hides the PAD tokens from the real ones",
          "The real tokens can now see future tokens, because padding shifts positions",
          "The batch can't run: every sequence needs the same number of real tokens",
        ],
        answer: 0,
        probes: [
          {
            for: [1, 2],
            q: "The causal mask hides positions **after** a token. Are the PAD tokens before or after “The cat”?",
            options: ["Before", "After"],
            answer: 0,
            after: "The causal mask doesn't hide earlier positions.",
            mis: "Thinks the causal mask also hides padding",
          },
        ],
        explain: "The causal mask only removes the future. Left padding puts PAD tokens in the past, where every real token can attend to them. Combine the causal mask with a padding (attention) mask, and make sure positions count from the first real token.",
      },
      {
        id: "a-m8", skill: "mask", tier: 4, kind: "teach", idea: "parallel",
        q: "A teammate explains causal masking. Which sentence would you correct?",
        lines: [
          "A decoder model must not use future tokens when predicting the next one.",
          "The causal mask sets the scores of future positions to −∞ before the softmax.",
          "Because of the mask, training needs one forward pass per token of the sequence.",
          "At inference the model still generates one token at a time.",
        ],
        answer: 2,
        fix: {
          q: "What should sentence 3 say?",
          options: [
            "Because of the mask, one forward pass trains every position's next-token prediction at once",
            "Because of the mask, training skips the forward pass and uses the targets directly",
            "Because of the mask, training needs two passes per token: one to mask, one to predict",
          ],
          answer: 0,
        },
        explain: "The mask is what makes training parallel: each position can only see its past, so every position's prediction is valid at once.",
      },

      // ------------------------------------------------------------ heads and cost
      {
        id: "a-c1", skill: "cost", tier: 1, kind: "why", idea: "heads",
        q: "Why use several attention heads instead of one big one?",
        options: [
          "Each head can attend to a different relation at the same time, such as syntax in one and coreference in another",
          "More heads use less memory than one head of the same total width, because each is smaller",
          "The softmax is unstable over wide vectors, so it needs several narrow heads to work",
          "A single head can only attend to one other token at a time, so you need several heads to see more",
        ],
        answer: 0,
        probes: [
          {
            for: [1],
            q: "With `d_model = 512` and 8 heads, each head works on 64 dimensions. Is the total width larger than one 512-wide head?",
            options: ["No: the same 512 in total", "Yes: 8× larger"],
            answer: 0,
            after: "The width is split, not multiplied.",
            mis: "Thinks more heads means more total width",
          },
          {
            q: "One softmax gives one distribution per query. Can a single distribution focus sharply on two different tokens for two different reasons?",
            options: ["Not well: it averages them", "Yes, easily"],
            answer: 0,
            after: "Several heads give several distributions per token.",
          },
        ],
        source: VASWANI,
        explain: "One head gives each token one attention distribution, which has to average every relation it cares about. Splitting the same width into several heads gives several independent distributions, so different heads can track different relations.",
      },
      {
        id: "a-c2", skill: "cost", tier: 1, kind: "compute", idea: "heads",
        q: "`d_model = 768` with 12 heads. What is the dimension of each head?",
        input: { answer: 64 },
        probes: [
          {
            value: 9216,
            q: "Is the model width split across the heads, or copied to each?",
            options: ["Split", "Copied"],
            answer: 0,
            after: "Split evenly: 768 / 12.",
            mis: "Thinks more heads means more total width",
          },
          {
            q: "The width is split evenly across the heads: `768 / 12` = ?",
            options: ["64", "9,216", "128"],
            answer: 0,
            after: "64.",
          },
        ],
        explain: "Heads split the model width evenly: `768 / 12 = 64` dimensions each.",
      },
      {
        id: "a-c3", skill: "cost", tier: 2, kind: "compute", idea: "quadratic",
        q: "Sequence length 2,048, 16 heads, scores stored in fp16 (2 bytes each). How many **MiB** does the full score matrix take for one layer, all heads, one sequence?",
        input: { answer: 128, unit: "MiB" },
        probes: [
          {
            value: 8,
            q: "That's one head. How many heads are there?",
            options: ["16", "1"],
            answer: 0,
            after: "Multiply by the number of heads.",
          },
          {
            value: 64,
            q: "How many bytes is one fp16 number?",
            options: ["2", "1"],
            answer: 0,
            after: "fp16 is 2 bytes.",
          },
          {
            q: "Start with one head: how many entries does a 2,048 × 2,048 matrix have?",
            options: ["4,194,304", "4,096", "2,048"],
            answer: 0,
            after: "`2048² ≈ 4.2 million`.",
          },
        ],
        note: "FlashAttention avoids storing this matrix at all.",
        explain: "`2048² = 4,194,304` scores per head, × 16 heads × 2 bytes = 134,217,728 bytes = 128 MiB, for one layer of one sequence.",
      },
      {
        id: "a-c4", skill: "cost", tier: 2, kind: "predict", idea: "quadratic",
        q: "Context grows from 8k to 32k tokens. How much more compute do the attention **scores** need, and how much more do the feed-forward layers need?",
        options: ["Scores: 16×; feed-forward: 4×", "Both 4×", "Both 16×", "Scores: 4×; feed-forward: 16×"],
        answer: 0,
        probes: [
          {
            for: [1],
            q: "Every token is scored against every other. If `n` is 4× larger, how many more pairs are there?",
            options: ["16×", "4×"],
            answer: 0,
            after: "Pairs grow as `n²`.",
            mis: "Thinks attention cost grows linearly with length",
          },
          {
            for: [2, 3],
            q: "A feed-forward layer processes each token on its own. If there are 4× more tokens, how much more work is that?",
            options: ["4×", "16×"],
            answer: 0,
            after: "Per-token work grows linearly.",
          },
        ],
        explain: "The score matrix is `n × n`: 4× the length gives 16× the pairs. The feed-forward layers do the same work for each token, so they grow 4×. At long contexts attention dominates.",
      },
      {
        id: "a-c5", skill: "cost", tier: 3, kind: "apply", idea: "flash",
        q: "You need a 128k-token context, but attention memory is the bottleneck in training. Which option attacks that `n²` memory **without changing what attention computes**?",
        options: [
          "FlashAttention-style tiling: a blockwise softmax that never stores the n×n matrix",
          "Use more, smaller heads, so each head's score matrix is smaller",
          "Store the scores in float32, so the softmax doesn't overflow at long lengths",
          "Use a larger batch, spreading the memory over more sequences",
        ],
        answer: 0,
        probes: [
          {
            for: [1],
            q: "Does splitting into more heads reduce the total number of (query, key) pairs?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Each head still scores all `n²` pairs.",
            mis: "Thinks more heads reduce attention cost",
          },
          {
            q: "To compute a softmax row by row, do you need the whole matrix in memory at once?",
            options: ["No: a running max and sum, one block at a time, are enough", "Yes"],
            answer: 0,
            after: "That's the trick behind FlashAttention.",
          },
        ],
        source: arxiv("2205.14135", "Dao et al., FlashAttention"),
        explain: "FlashAttention computes exact attention in tiles that fit in fast on-chip memory, keeping a running max and sum for each softmax row. Memory becomes linear in `n`; the compute is still quadratic, but much less time is spent moving data.",
      },
      {
        id: "a-c6", skill: "cost", tier: 3, kind: "connect", idea: "gqa",
        q: "Grouped-query attention (GQA) shares each key/value head among several query heads. What does it mainly save?",
        options: [
          "KV-cache memory and bandwidth during generation, with little loss in quality",
          "Compute in the feed-forward layers, which dominate at short context",
          "Query heads, by merging several of them into one",
          "Embedding memory, by sharing one table between heads",
        ],
        answer: 0,
        probes: [
          {
            q: "During generation, which tensors are cached for every past token: the queries, or the keys and values?",
            options: ["The keys and values", "The queries"],
            answer: 0,
            after: "Fewer K/V heads means a smaller cache.",
          },
        ],
        source: arxiv("2305.13245", "Ainslie et al., GQA"),
        explain: "Generation keeps keys and values for every past token, per layer and per KV head. With 8 KV heads serving 32 query heads, the cache is 4× smaller, and so is the memory read at every decode step.",
      },
      {
        id: "a-c7", skill: "cost", tier: 4, kind: "edge", idea: "window",
        q: "With sliding-window attention, each token attends only to the previous 4,096 tokens. The model has 32 layers. Can a token 50,000 positions back still influence the current token?",
        options: [
          "Yes: each layer reaches one window further back, so about layers × window",
          "No: anything beyond one window is invisible to every layer of the model",
          "Only if the earlier text is still in the same batch",
          "Only with enough heads to cover all 50,000 positions",
        ],
        answer: 0,
        probes: [
          {
            for: [1],
            q: "In layer 2, token `t` sees token `t − 4,096`, whose layer-1 output already mixed in tokens back to `t − 8,192`. How far back does information reach after 2 layers?",
            options: ["About 8,192 tokens", "4,096 tokens"],
            answer: 0,
            after: "The receptive field grows with depth, like stacked convolutions.",
            mis: "Thinks sliding-window attention has a hard limit of one window",
          },
        ],
        source: arxiv("2310.06825", "Jiang et al., Mistral 7B"),
        explain: "Each layer extends the reach by one window: after `L` layers, information can flow about `L × w` = 131k tokens. In practice it degrades along the way, but it isn't a hard wall.",
      },
      {
        id: "a-c8", skill: "cost", tier: 4, kind: "teach", idea: "quadratic",
        q: "A teammate explains multi-head attention. Which sentence would you correct?",
        lines: [
          "Multi-head attention splits the model width into several smaller heads.",
          "Each head computes attention on its own, and the results are concatenated.",
          "The cost of the attention scores grows with the square of the sequence length.",
          "Using more heads at the same model width reduces that quadratic cost.",
        ],
        answer: 3,
        fix: {
          q: "What should sentence 4 say?",
          options: [
            "More heads don't change the n² pairs: each head scores every pair",
            "More heads make the cost cubic in the sequence length",
            "More heads remove the n² term, so the cost becomes linear in the length",
          ],
          answer: 0,
        },
        explain: "The number of pairs is set by the sequence length, not the head count. More heads at the same width split the same work into smaller pieces.",
      },

      // ------------------------------------------------------------ final: integrative
      {
        id: "a-f1", use: "final", skills: ["dot", "softmax"], tier: 4, kind: "connect",
        q: "Someone removes the `1/√d` scaling from a model with head dimension 256. At initialisation, most attention rows look like `[0.97, 0.01, 0.01, 0.01]`. Which chain of reasoning explains it?",
        options: [
          "Scores spread to about √256 = 16, so the softmax saturates and its gradients vanish",
          "Without scaling, the scores come out tiny, so attention starts nearly uniform",
          "Removing the scaling breaks the causal mask, which now lets future tokens through",
          "It only affects speed: the weights are the same up to a constant factor",
        ],
        answer: 0,
        explain: "Random `q·k` has a standard deviation of about `√d = 16`. Gaps that large push the softmax to near one-hot, where its gradients are close to zero.",
      },
      {
        id: "a-f2", use: "final", skills: ["mask", "softmax", "qkv"], tier: 4, kind: "compute",
        q: "A decoder token at position 3 has scaled scores `[ln 3, 0, 0, 5]` for keys at positions 1 to 4. After the causal mask and the softmax, what weight goes to position 1?",
        input: { answer: 0.6, tol: 0.01 },
        explain: "Position 4 is in the future, so its score becomes `−∞`. The softmax over `[ln 3, 0, 0]` gives `3 / (3 + 1 + 1) = 0.6`.",
      },
    ],
  });
})();
