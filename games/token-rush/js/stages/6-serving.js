// Stage 6: serving in production. See README.md for the content schema.
(function () {
  "use strict";
  const arxiv = (id, title) => ({ title, url: "https://arxiv.org/abs/" + id });

  window.TR_STAGES = window.TR_STAGES || [];
  window.TR_STAGES.push({
    id: "serving",
    name: "Serving Spire",
    subtitle: "Latency, cost and reliability",
    intro: "It works on your laptop. Now make it fast, affordable and up at peak time, for everyone.",
    palette: { sky: ["#05060f", "#232a4d"], far: "#0d1126", mid: "#171d3d", accent: "#9dff8a", tile: "#141936", tileTop: "#9dff8a", glow: "#7ee0ff" },
    layout: ["start", "doublegap", "platforms", "rest", "climb", "spikes", "upper", "gauntlet", "bridge", "pillars", "steps", "arena"],
    techniques: [
      { id: "caching", name: "Prompt caching", glyph: "⟳", color: "#9dff8a", desc: "Reuse the processed form of a long, stable prompt prefix across requests." },
      { id: "streaming", name: "Streaming", glyph: "≋", color: "#7ee0ff", desc: "Send tokens to the user as they are generated." },
      { id: "routing", name: "Model routing", glyph: "⇄", color: "#ffe27a", desc: "Send simple requests to a smaller, cheaper model and hard ones to a larger model." },
      { id: "fallback", name: "Retry and fallback", glyph: "↺", color: "#ff8a65", desc: "Retry with exponential backoff and jitter, then fall back to another model or a graceful message." },
    ],
    enemies: [
      {
        id: "cost-spike",
        name: "Cost Spike",
        symptom: "Every request resends the same 30-page manual.",
        counter: "caching",
        note: "Put stable content (instructions, documents, tool definitions) first and variable content last, so the provider can cache the prefix. Cached input is cheaper and faster.",
      },
      {
        id: "blank-screen",
        name: "Blank Screen",
        symptom: "Users look at a spinner for 12 seconds before any text appears.",
        counter: "streaming",
        note: "Total time stays the same, but time to first token drops to under a second. People read while the rest is generated.",
      },
      {
        id: "overkill",
        name: "Overkill",
        symptom: "The largest model answers \"What are your opening hours?\"",
        counter: "routing",
        note: "Most traffic is easy. A router (rules or a small classifier) sends easy requests to a small model and saves the large one for hard cases. Check quality per route with evals.",
      },
      {
        id: "rate-storm",
        name: "Rate-Limit Storm",
        symptom: "At peak, 429 errors take the whole feature down.",
        counter: "fallback",
        note: "Retry with exponential backoff and jitter so clients do not retry in lockstep. Have a fallback model or a clear message ready, and watch your quotas.",
      },
    ],
    terminals: [
      {
        q: "What does time to first token (TTFT) measure?",
        options: ["The wait until the first token of the response arrives", "The time to train the first layer", "The time to tokenise the prompt", "The time between two requests"],
        answer: 0,
        explain: "TTFT is what users feel as responsiveness. Long prompts raise it; streaming shows progress as soon as it ends.",
      },
      {
        q: "What does the KV cache store during generation?",
        options: ["Attention keys and values of earlier tokens, so they are not recomputed", "The user's cookies", "The model's weights", "Old conversations"],
        answer: 0,
        explain: "Each new token attends to all earlier ones. Caching their keys and values makes each step cheaper, and costs GPU memory.",
      },
      {
        q: "Continuous batching in servers such as vLLM…",
        options: ["Adds and removes requests from the running batch at every step", "Waits until a batch is full", "Runs one request at a time", "Batches prompts across days"],
        answer: 0,
        explain: "Requests join and leave as they finish, so the GPU stays busy. PagedAttention manages KV-cache memory in pages to fit more requests.",
        source: arxiv("2309.06180", "Efficient Memory Management for LLM Serving with PagedAttention"),
      },
      {
        q: "Quantising a model to 8 or 4 bits mainly…",
        options: ["Reduces memory and often speeds it up, at some risk to quality", "Makes it more accurate", "Increases its context window", "Removes the need for evals"],
        answer: 0,
        explain: "Lower-precision weights fit on smaller or fewer GPUs. Measure quality on your own evals after quantising.",
        source: arxiv("2210.17323", "GPTQ: Accurate Post-Training Quantization for Generative Pre-trained Transformers"),
      },
      {
        q: "In speculative decoding…",
        options: ["A small draft model proposes tokens and the large model checks them in parallel", "The model guesses the user's next question", "Two users share one request", "The server skips the prompt"],
        answer: 0,
        explain: "When the draft is right, several tokens are accepted per large-model step. The output distribution stays the same.",
        source: arxiv("2211.17192", "Fast Inference from Transformers via Speculative Decoding"),
      },
      {
        q: "What should you record for an LLM feature in production?",
        options: ["Prompt version, model, latency, token counts, errors and user feedback", "Nothing: it's a black box", "Only the total monthly bill", "Only the final answers"],
        answer: 0,
        explain: "You cannot debug or improve what you did not record. Mind privacy: redact personal data in logs.",
      },
    ],
    boss: {
      name: "Latency Leviathan",
      intro: "Launch day. Traffic is ten times the forecast, and the beast is eating your budget and your patience.",
      phases: [
        { symptom: "Users give up before the first word appears.", counter: "streaming", taunt: "Please wait…" },
        { symptom: "Each request pays again for the same long system prompt and documents.", counter: "caching", taunt: "Again! From the top!" },
        { symptom: "The provider returns 429 at peak and the app shows errors.", counter: "fallback", taunt: "Too many requests!" },
      ],
      outro: "Fast, affordable and up: stream, cache, route, and plan for failure. Welcome to production.",
    },
  });
})();
