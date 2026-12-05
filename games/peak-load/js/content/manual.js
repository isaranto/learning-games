// Peak Load field manual: the serving concepts the game teaches, with sources.
// Content license: CC-BY-SA-4.0 (see LICENSE-CONTENT at the repository root).
(function () {
  "use strict";

  // Request kinds. Each one shares a system prompt (its prefix); the colour and letter mark it on the floor.
  window.PL_PREFIXES = [
    { id: "support", letter: "S", name: "Support bot", color: "#4dd2ff" },
    { id: "code", letter: "C", name: "Code assistant", color: "#9dff8a" },
    { id: "docs", letter: "D", name: "Docs search (RAG)", color: "#ffb347" },
    { id: "legal", letter: "L", name: "Contract reviewer", color: "#ff7ad9" },
  ];

  window.PL_MANUAL = [
    {
      id: "batching",
      title: "Batching",
      glyph: "▦",
      summary: "Run many requests through the model at once.",
      body: [
        "Generating a token means reading every model weight from GPU memory. For one request, the GPU spends most of that time waiting on memory, not computing.",
        "A batch reads the weights once and computes the next token for every request in it. So a batch of 4 takes only a little longer than a batch of 1, and serves 4 times as many users.",
        "The cost is waiting: a request that sits on the tray while you fill the batch gets older. Fill the batch when the queue is busy; launch a small one when requests are about to time out.",
      ],
      sources: [
        { title: "Orca: iteration-level scheduling (OSDI 2022)", url: "https://www.usenix.org/conference/osdi22/presentation/yu" },
        { title: "Kwon et al., PagedAttention / vLLM (2023)", url: "https://arxiv.org/abs/2309.06180" },
      ],
    },
    {
      id: "prefix-cache",
      title: "KV cache and prefix caching",
      glyph: "⟳",
      summary: "Reuse the attention keys and values of a shared prompt prefix.",
      body: [
        "Before it can generate, the model processes the whole prompt (prefill) and stores each token's attention keys and values: the KV cache.",
        "Requests that start with the same system prompt share that prefix. A server with prefix caching keeps the KV cache of recent prefixes, so the next request with the same prefix skips most of its prefill.",
        "The cache lives on one GPU. If requests with the same prefix are spread over every GPU, each GPU keeps recomputing it and evicting other prefixes. Cache-aware routing sends each prefix to the GPU that already has it.",
        "In the game each GPU remembers its 2 most recent prefixes. A cache hit (⚡) cuts prefill to a quarter. A crash empties the cache.",
      ],
      sources: [
        { title: "Zheng et al., SGLang and RadixAttention (2023)", url: "https://arxiv.org/abs/2312.07104" },
        { title: "Kwon et al., PagedAttention / vLLM (2023)", url: "https://arxiv.org/abs/2309.06180" },
      ],
    },
    {
      id: "memory",
      title: "KV memory and out-of-memory crashes",
      glyph: "▮",
      summary: "The KV cache grows with context length and batch size.",
      body: [
        "Each token of every request in a batch needs its own keys and values in GPU memory. A 32k-token contract needs far more KV memory than a 500-token chat message.",
        "So the largest batch a GPU can hold depends on the context lengths in it, not just the number of requests. Long-context requests leave room for fewer neighbours.",
        "Over-fill the memory and the server fails with an out-of-memory error. The batch is lost and must be retried, the process restarts, and the cache starts cold.",
      ],
      sources: [{ title: "Kwon et al., PagedAttention / vLLM (2023)", url: "https://arxiv.org/abs/2309.06180" }],
    },
    {
      id: "shedding",
      title: "Load shedding",
      glyph: "⊘",
      summary: "Refuse some work quickly so that the rest finishes on time.",
      body: [
        "When traffic exceeds capacity, queues grow, and every request in them gets slower. Soon nothing finishes inside its deadline.",
        "Rejecting a request early (HTTP 429 or 503) is cheaper for everyone than a timeout: the client can back off or retry elsewhere, and the server spends its capacity on requests it can still finish in time.",
        "Shed the requests that cannot make it anyway, not the ones that matter most: in the game, never shed a VIP.",
      ],
      sources: [
        { title: "Google SRE book: Handling Overload", url: "https://sre.google/sre-book/handling-overload/" },
        { title: "Google SRE book: Addressing Cascading Failures", url: "https://sre.google/sre-book/addressing-cascading-failures/" },
      ],
    },
    {
      id: "routing",
      title: "Model routing",
      glyph: "⇄",
      summary: "Send easy requests to a small model and hard ones to a large one.",
      body: [
        "A small model is faster and cheaper per token, and most traffic is easy: greetings, lookups, short rewrites.",
        "Hard requests (multi-step reasoning, tricky code) need the large model. A small model answers them quickly and wrongly, which is worse than slowly and right.",
        "A router, often rules or a small classifier, sends each request to the cheapest model that can handle it. Evals per route check that the quality holds. In the game, hard requests carry a ◆.",
      ],
      sources: [
        { title: "Ong et al., RouteLLM (2024)", url: "https://arxiv.org/abs/2406.18665" },
        { title: "Chen et al., FrugalGPT (2023)", url: "https://arxiv.org/abs/2305.05176" },
      ],
    },
    {
      id: "continuous",
      title: "Continuous batching",
      glyph: "≋",
      summary: "Let requests join and leave a running batch at every step.",
      body: [
        "With static batching, a batch starts together and ends together: a short request waits for the longest one, and new requests wait for the whole batch to finish.",
        "Continuous (iteration-level) batching schedules at every generation step. A finished request leaves at once and a waiting one takes its place, so the GPU stays full and short requests are not stuck behind long ones.",
        "Servers such as vLLM also admit a request only when its KV blocks fit in memory, so a burst of long contexts waits in line instead of crashing the GPU.",
      ],
      sources: [
        { title: "Orca: iteration-level scheduling (OSDI 2022)", url: "https://www.usenix.org/conference/osdi22/presentation/yu" },
        { title: "Kwon et al., PagedAttention / vLLM (2023)", url: "https://arxiv.org/abs/2309.06180" },
      ],
    },
    {
      id: "faults",
      title: "Hardware faults and redundancy",
      glyph: "⚠",
      summary: "GPUs fail. Plan capacity so that losing one is survivable.",
      body: [
        "In a large fleet, GPU errors, driver hangs and lost nodes happen every day. A failed node takes its in-flight requests and its warm caches with it.",
        "Clients retry the lost requests, so a failure also adds load to the survivors at the worst moment. Retries need backoff and a budget, or they become a storm.",
        "Keep spare capacity (N+1), drain and restart failed nodes quickly, and shed load while you are short of capacity.",
      ],
      sources: [
        { title: "Google SRE book: Addressing Cascading Failures", url: "https://sre.google/sre-book/addressing-cascading-failures/" },
        { title: "Meta: Llama 3 training, interruptions (2024)", url: "https://arxiv.org/abs/2407.21783" },
      ],
    },
  ];
})();
