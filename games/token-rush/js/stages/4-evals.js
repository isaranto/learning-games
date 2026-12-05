// Stage 4: evaluation. See README.md for the content schema.
(function () {
  "use strict";
  const arxiv = (id, title) => ({ title, url: "https://arxiv.org/abs/" + id });

  window.TR_STAGES = window.TR_STAGES || [];
  window.TR_STAGES.push({
    id: "evals",
    name: "Eval Labs",
    subtitle: "Measuring quality",
    intro: "If you cannot measure it, every change is a guess. The lab is full of things that look like progress.",
    palette: { sky: ["#0a1a33", "#1d4f8c"], far: "#102848", mid: "#183a66", accent: "#7ee0ff", tile: "#132d52", tileTop: "#7ee0ff", glow: "#c3a6ff" },
    layout: ["start", "pillars", "bridge", "rest", "gauntlet", "climb", "spikes", "platforms", "doublegap", "arena"],
    techniques: [
      { id: "golden", name: "Golden set", glyph: "★", color: "#ffe27a", desc: "A fixed set of real cases with known good answers, drawn from real traffic." },
      { id: "judge", name: "LLM judge", glyph: "⚖", color: "#c3a6ff", desc: "A model grades answers against a written rubric. Check it against human labels." },
      { id: "regression", name: "Regression suite", glyph: "↻", color: "#7ee0ff", desc: "Run the evals on every prompt, model or code change, and block changes that make things worse." },
      { id: "slices", name: "Slice metrics", glyph: "▦", color: "#9dff8a", desc: "Break scores down by language, task, user group and input length." },
    ],
    enemies: [
      {
        id: "vibe-check",
        name: "Vibe Check",
        symptom: "The team ships after trying three prompts by hand.",
        counter: "golden",
        note: "A handful of hand tries cannot show how a change behaves across real inputs. Start with a few dozen real cases and expected answers, and grow the set from failures.",
      },
      {
        id: "silent-regression",
        name: "Silent Regression",
        symptom: "A prompt tweak fixes one bug and breaks five old cases.",
        counter: "regression",
        note: "LLM behaviour shifts in unexpected places. Run the whole suite on every change, like unit tests, and compare with the last release.",
      },
      {
        id: "average-mask",
        name: "Average Mask",
        symptom: "92% accuracy overall, and 40% on questions in Spanish.",
        counter: "slices",
        note: "Averages hide the groups that fail. Report metrics per slice and set a floor for each one, not only for the total.",
      },
      {
        id: "review-pile",
        name: "Review Pile",
        symptom: "Two thousand open-ended answers wait for hand grading every week.",
        counter: "judge",
        note: "A model with a clear rubric can grade at scale. Judges have biases: position, length, preference for their own style. Measure agreement with human labels first.",
        source: arxiv("2306.05685", "Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena"),
      },
    ],
    terminals: [
      {
        q: "Goodhart's law says…",
        options: ["When a measure becomes a target, it stops being a good measure", "Bigger models are always better", "Evals should never change", "Accuracy is the only metric that matters"],
        answer: 0,
        explain: "Optimise hard for one number and you get that number, not the quality it stood for. Use several metrics and read real outputs.",
      },
      {
        q: "Which bias is known in LLM judges?",
        options: ["Preferring longer answers", "Preferring answers in Latin", "Refusing to grade", "Grading only the first word"],
        answer: 0,
        explain: "Known judge biases include verbosity, position (which answer comes first) and self-preference. Swap positions and calibrate with human labels.",
        source: arxiv("2306.05685", "Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena"),
      },
      {
        q: "A model scores suspiciously well on a public benchmark. A likely cause?",
        options: ["The test items were in its training data", "The benchmark is too hard", "The temperature was 0", "The GPU was too fast"],
        answer: 0,
        explain: "That is contamination. Keep a private eval set built from your own traffic.",
      },
      {
        q: "How do you know an LLM judge can be trusted?",
        options: ["Compare its grades with human labels on a sample", "Ask the judge if it is accurate", "Use the largest model available", "Run it at high temperature"],
        answer: 0,
        explain: "Measure agreement with humans, fix the rubric where they disagree, and re-check when you change the judge.",
      },
      {
        q: "Exact-match scoring fits best when the expected answer is…",
        options: ["A short label or number", "A long essay", "A poem", "An open-ended plan"],
        answer: 0,
        explain: "Closed answers can be compared exactly. Open-ended answers need rubrics, judges or human review.",
      },
      {
        q: "Where should new eval cases come from?",
        options: ["Real failures and real user inputs", "Only from public benchmarks", "Only from the prompt author's imagination", "From the model itself, unreviewed"],
        answer: 0,
        explain: "Every production failure is a test case you did not have. Add it, with the expected behaviour.",
      },
    ],
    boss: {
      name: "Goodhart Golem",
      intro: "It grew strong on a single number. Every dashboard is green, and users are unhappy.",
      phases: [
        { symptom: "Release decisions are made by trying a few prompts in a notebook.", counter: "golden", taunt: "Looks good to me!" },
        { symptom: "Overall accuracy is up; accuracy for screen-reader users is down.", counter: "slices", taunt: "The average is fine." },
        { symptom: "Last month's fix broke again, and nobody noticed for two weeks.", counter: "regression", taunt: "It worked before…" },
      ],
      outro: "Real cases, honest slices, checked judges and a suite that runs on every change: that is how quality stays up.",
    },
  });
})();
