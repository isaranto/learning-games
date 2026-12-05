// Stage 3: tools and agents. See README.md for the content schema.
(function () {
  "use strict";
  const arxiv = (id, title) => ({ title, url: "https://arxiv.org/abs/" + id });

  window.TR_STAGES = window.TR_STAGES || [];
  window.TR_STAGES.push({
    id: "agents",
    name: "Agent Foundry",
    subtitle: "Tool use and agent loops",
    intro: "Give a model tools and a loop, and it becomes an agent. It also becomes able to do the wrong thing, many times, very fast.",
    palette: { sky: ["#2b1208", "#7a3410"], far: "#3d1a0c", mid: "#5a2611", accent: "#ffb347", tile: "#3a1c10", tileTop: "#ffb347", glow: "#ff6b3d" },
    layout: ["start", "doublegap", "steps", "rest", "upper", "spikes", "climb", "gauntlet", "bridge", "arena"],
    techniques: [
      { id: "toolspec", name: "Clear tool specs", glyph: "⚙", color: "#ffb347", desc: "Name and describe each tool and parameter like docs for a new colleague. Avoid tools that overlap." },
      { id: "steplimit", name: "Step limit", glyph: "∎", color: "#7ee0ff", desc: "Cap the number of turns, tool calls and tokens, and define when the agent must stop." },
      { id: "errors", name: "Error feedback", glyph: "!", color: "#ff6b3d", desc: "Return tool errors to the model as results with a clear message, so it can retry or report." },
      { id: "approval", name: "Human approval", glyph: "✓", color: "#9dff8a", desc: "Ask a person to confirm before actions that are irreversible or reach the outside world." },
    ],
    enemies: [
      {
        id: "wrong-tool",
        name: "Wrong Tool",
        symptom: "The agent calls search_orders when it needed get_order.",
        counter: "toolspec",
        note: "The model chooses tools from their names and descriptions only. Write them like documentation: what the tool does, when to use it, and what each parameter means.",
        source: { title: "Building effective agents (Anthropic)", url: "https://www.anthropic.com/research/building-effective-agents" },
      },
      {
        id: "runaway-loop",
        name: "Runaway Loop",
        symptom: "The agent calls the same tool 40 times and burns the budget.",
        counter: "steplimit",
        note: "Loops need a way out. Limit steps, tool calls and spend, detect repeated calls, and end with a clear status when a limit is hit.",
      },
      {
        id: "silent-failure",
        name: "Silent Failure",
        symptom: "A tool times out, and the agent tells the user \"Done!\".",
        counter: "errors",
        note: "If the error never reaches the model, it cannot react. Return failures as tool results, with enough detail to retry, choose another path or tell the user.",
      },
      {
        id: "rogue-action",
        name: "Rogue Action",
        symptom: "A test run emailed every customer.",
        counter: "approval",
        note: "Keep a person in the loop for actions you cannot undo: sending, paying, deleting, publishing. Give the agent only the tools the task needs.",
      },
    ],
    terminals: [
      {
        q: "In tool use, who actually runs the tool?",
        options: ["Your application, which sends the result back to the model", "The model, on its own servers", "The user's browser, always", "Nobody: the model imagines the result"],
        answer: 0,
        explain: "The model asks for a call with arguments. Your code decides whether to run it, runs it, and returns the result.",
      },
      {
        q: "The ReAct pattern interleaves…",
        options: ["Reasoning steps with actions and their observations", "Two models that argue", "Retrieval with reranking", "Training with inference"],
        answer: 0,
        explain: "The model thinks, acts with a tool, reads the observation, and repeats until it can answer.",
        source: arxiv("2210.03629", "ReAct: Synergizing Reasoning and Acting in Language Models"),
      },
      {
        q: "When is a fixed workflow better than an autonomous agent?",
        options: ["When the steps are known and predictable", "Always", "Never", "Only for chatbots"],
        answer: 0,
        explain: "Workflows are cheaper, faster and easier to test. Use an agent when the path really depends on what happens along the way.",
        source: { title: "Building effective agents (Anthropic)", url: "https://www.anthropic.com/research/building-effective-agents" },
      },
      {
        q: "What is the Model Context Protocol (MCP)?",
        options: ["An open protocol that connects AI applications to tools and data through servers", "A model training method", "A GPU interconnect", "A prompt template format"],
        answer: 0,
        explain: "An MCP server exposes tools, resources and prompts once; any MCP client can use them.",
        source: { title: "Model Context Protocol", url: "https://modelcontextprotocol.io" },
      },
      {
        q: "A read-only reporting agent has a delete_table tool. What principle does that break?",
        options: ["Least privilege", "Few-shot prompting", "Caching", "Temperature control"],
        answer: 0,
        explain: "Give an agent only the tools and permissions the task needs. What it cannot call, it cannot misuse.",
      },
      {
        q: "When are parallel tool calls a good idea?",
        options: ["When the calls do not depend on each other", "When each call needs the previous result", "Only for write operations", "Never: they confuse the model"],
        answer: 0,
        explain: "Independent lookups can run at once and cut latency. Dependent steps must stay in order.",
      },
    ],
    boss: {
      name: "The Runaway",
      intro: "An operations agent with every tool and no brakes. Read its symptoms and bring it under control.",
      phases: [
        { symptom: "It has retried the same deployment 63 times this hour.", counter: "steplimit", taunt: "One more try…" },
        { symptom: "The database call failed, and its report says \"all green\".", counter: "errors", taunt: "Everything is fine." },
        { symptom: "It is about to delete the staging cluster to save cost.", counter: "approval", taunt: "Optimising!" },
      ],
      outro: "Good agents have clear tools, honest errors, hard limits and a human at the irreversible moments.",
    },
  });
})();
