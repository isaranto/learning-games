// Stage 1: prompting. See README.md for the content schema.
(function () {
  "use strict";
  const arxiv = (id, title) => ({ title, url: "https://arxiv.org/abs/" + id });

  window.TR_STAGES = window.TR_STAGES || [];
  window.TR_STAGES.push({
    id: "prompt",
    name: "Prompt Plains",
    subtitle: "Prompting and structured output",
    intro: "Every AI feature starts with a prompt. Out here, vague prompts turn into monsters. Pick the right technique for each one.",
    palette: { sky: ["#1b1446", "#5b3a8c"], far: "#2a1f5e", mid: "#3d2b78", accent: "#ffcc4d", tile: "#2c2350", tileTop: "#ffcc4d", glow: "#ff9de2" },
    layout: ["start", "gap", "rest", "platforms", "spikes", "pillars", "gauntlet", "steps", "arena"],
    techniques: [
      { id: "system", name: "System prompt", glyph: "S", color: "#ffcc4d", desc: "Set the role, the audience, the rules and what a good answer looks like, before the conversation starts." },
      { id: "fewshot", name: "Few-shot examples", glyph: "E", color: "#7ee0ff", desc: "Show two or three worked examples of input and the output you want." },
      { id: "schema", name: "Structured output", glyph: "{}", color: "#9dff8a", desc: "Ask for a JSON schema (or a tool call) and validate the result before you use it." },
      { id: "temperature", name: "Low temperature", glyph: "T", color: "#ff9de2", desc: "Reduce sampling randomness for tasks that have one right answer." },
    ],
    enemies: [
      {
        id: "vague-ask",
        name: "Vague Ask",
        symptom: "Answers wander off topic and change tone from one reply to the next.",
        counter: "system",
        note: "The model cannot follow rules it never saw. A system prompt that states the role, the audience, the constraints and what success looks like keeps every turn on track.",
      },
      {
        id: "format-drift",
        name: "Format Drift",
        symptom: "The JSON parser fails on one answer in twenty.",
        counter: "schema",
        note: "Prose instructions like \"reply in JSON\" work most of the time. Structured output or a tool definition with a schema makes the shape part of the contract. Still validate, and retry or fail cleanly when it does not parse.",
      },
      {
        id: "style-mismatch",
        name: "Style Mismatch",
        symptom: "The content is right, but it is never in the house style.",
        counter: "fewshot",
        note: "Examples teach format and tone faster than adjectives. Use a few varied examples, or the model copies the surface of one of them.",
        source: arxiv("2005.14165", "Language Models are Few-Shot Learners"),
      },
      {
        id: "dice-roller",
        name: "Dice Roller",
        symptom: "The same ticket gets a different category every time you classify it.",
        counter: "temperature",
        note: "Sampling randomness helps brainstorming, not labelling. Lower the temperature for extraction and classification. Outputs can still vary a little between runs, so test with a set of cases, not one.",
      },
    ],
    terminals: [
      {
        q: "Where do instructions that apply to every turn of a chat belong?",
        options: ["In the system prompt", "Only in the latest user message", "In the model's name", "In a comment in your code"],
        answer: 0,
        explain: "The system prompt is sent with every request and sets the frame for the whole conversation.",
      },
      {
        q: "You ask a model to analyse a 40-page document. Where should the question go?",
        options: ["After the document, at the end of the prompt", "Before the document only", "In a separate request with no document", "Nowhere: the model will guess"],
        answer: 0,
        explain: "With long inputs, put the document first and the question and instructions after it. The model reads the material with the task fresh in view.",
      },
      {
        q: "Asking the model to reason step by step before it answers helps most with…",
        options: ["Multi-step maths and logic", "Spelling a name", "Lowering latency", "Reducing token cost"],
        answer: 0,
        explain: "Chain-of-thought prompting gives the model room to work through intermediate steps. It costs more tokens and time, so use it where reasoning matters.",
        source: arxiv("2201.11903", "Chain-of-Thought Prompting Elicits Reasoning in Large Language Models"),
      },
      {
        q: "Your prompt says \"Don't use markdown\" and the model still does. What usually works better?",
        options: ["Say what to do: \"Write plain prose paragraphs\"", "Repeat \"don't\" five times", "Use capital letters only", "Raise the temperature"],
        answer: 0,
        explain: "Positive instructions describe the target. A prompt written in the style you want also pulls the output towards that style.",
      },
      {
        q: "All your few-shot examples start with \"Great question!\". What is the risk?",
        options: ["The model copies the opener in every answer", "The model refuses to answer", "The examples are ignored", "Nothing: examples only teach format"],
        answer: 0,
        explain: "Models pick up surface patterns from examples. Keep examples varied, so that only the pattern you mean is common to all of them.",
      },
      {
        q: "What does a temperature of 0 do?",
        options: ["Favours the most likely token at each step", "Makes the model smarter", "Turns off safety training", "Makes answers shorter"],
        answer: 0,
        explain: "Temperature scales how random sampling is. Near 0 the model almost always takes the most likely next token.",
      },
    ],
    boss: {
      name: "The Rambler",
      intro: "A support bot that answers everything, in every format, differently every time. Diagnose each symptom and switch technique.",
      phases: [
        { symptom: "The billing system cannot parse the refund decisions it sends.", counter: "schema", taunt: "Here is your JSON… mostly." },
        { symptom: "The same refund request is approved, then denied, then approved.", counter: "temperature", taunt: "Feeling lucky?" },
        { symptom: "Replies are correct but never match the support team's tone.", counter: "fewshot", taunt: "I have my own style." },
      ],
      outro: "Clear instructions, examples, a schema and steady sampling: the four basics of a reliable prompt.",
    },
  });
})();
