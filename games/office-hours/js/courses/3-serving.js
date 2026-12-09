// Course 3: Serving LLMs. See README.md for the content schema.
// Options are shuffled when shown; `answer` is the index in the list as written.
(function () {
  "use strict";
  const arxiv = (id, title) => ({ title, url: "https://arxiv.org/abs/" + id });
  const LEVIATHAN = arxiv("2211.17192", "Leviathan et al., Fast Inference from Transformers via Speculative Decoding");

  window.OH_COURSES = window.OH_COURSES || [];
  window.OH_COURSES.push({
    id: "serving",
    title: "Serving LLMs",
    blurb: "Why generation is slow and how servers make it fast: prefill and decode, KV-cache arithmetic, batching, quantization and speculative decoding.",
    icon: "gpu",
    accent: "#d4793a",
    skills: [
      {
        id: "phases",
        name: "Prefill and decode",
        keywords: ["prefill", "decode", "ttft", "tpot", "latency", "memory-bound", "compute-bound", "bandwidth"],
        intro:
          "Generation has two phases. **Prefill** runs the whole prompt through the model in one parallel pass and produces the first token; it is compute-bound and sets the time to first token (TTFT). **Decode** then produces one token per step; each step reads all the weights to do very little math, so it is memory-bandwidth-bound and sets the time per output token (TPOT).",
      },
      {
        id: "kv",
        name: "KV-cache math",
        keywords: ["kv cache", "key value cache", "pagedattention", "prefix caching", "memory per token", "vllm"],
        intro:
          "To avoid recomputing the past, the server keeps every token's keys and values, in every layer. Per token that's `2 (K and V) × layers × KV heads × head dim × bytes per number`. Multiply by the number of tokens in flight to get the cache size.",
      },
      {
        id: "batching",
        name: "Batching",
        keywords: ["batching", "continuous batching", "throughput", "batch size", "static batching", "in-flight batching"],
        intro:
          "A decode step for one sequence leaves the GPU's compute mostly idle while it streams the weights from memory. Batching many sequences into the same step reuses each weight read for all of them: throughput rises a lot, each step gets a little slower. **Continuous batching** swaps finished sequences out and new ones in at every step.",
      },
      {
        id: "quant",
        name: "Quantization",
        keywords: ["quantization", "int8", "4-bit", "fp16", "bf16", "weights memory", "gptq", "awq"],
        intro:
          "Weight memory is `parameters × bytes per parameter`: 2 bytes in fp16/bf16, 1 in int8, ½ in 4-bit. Quantizing the weights shrinks memory and, because decode is bandwidth-bound, often speeds decode up, at some cost in quality that you have to measure.",
      },
      {
        id: "spec",
        name: "Speculative decoding",
        keywords: ["speculative decoding", "draft model", "acceptance rate", "verification", "lookahead"],
        intro:
          "A small **draft** model guesses the next few tokens cheaply. The big model checks all of them in one parallel pass and keeps the longest prefix it agrees with, plus one token of its own. With the standard acceptance rule, the output follows the big model's distribution exactly.",
      },
    ],
    diagnostic: ["s-d1", "s-d2", "s-d3", "s-d4", "s-d5"],
    final: ["s-f1", "s-f2"],
    questions: [
      // ------------------------------------------------------------ diagnostic (easy to hard)
      {
        id: "s-d1", use: "diag", skill: "phases", tier: 1, kind: "apply",
        q: "Users complain that replies take a long time to **start**, but stream quickly once they do. Which phase is slow?",
        options: ["Prefill", "Decode", "Detokenizing the output", "Neither"],
        answer: 0,
      },
      {
        id: "s-d2", use: "diag", skill: "quant", tier: 1, kind: "compute",
        q: "A 7-billion-parameter model in fp16 (2 bytes per parameter). About how many GB do the weights take?",
        input: { answer: 14, unit: "GB", tol: 0.05 },
      },
      {
        id: "s-d3", use: "diag", skill: "kv", tier: 1, kind: "predict",
        q: "Which one grows with the number of tokens in a conversation?",
        options: ["The KV cache", "The model weights", "Both", "Neither"],
        answer: 0,
      },
      {
        id: "s-d4", use: "diag", skill: "batching", tier: 2, kind: "predict",
        q: "Going from batch size 1 to 8 in decode on a big GPU, what usually happens?",
        options: [
          "Throughput rises close to 8×, and each step gets only a little slower",
          "Throughput stays the same and each step gets 8× slower",
          "Throughput and per-token latency both get about 8× worse",
          "Throughput falls, because the sequences compete for bandwidth",
        ],
        answer: 0,
      },
      {
        id: "s-d5", use: "diag", skill: "spec", tier: 2, kind: "predict",
        q: "With the standard acceptance rule, how does speculative decoding change the big model's output distribution?",
        options: [
          "Not at all: same distribution, fewer big-model passes",
          "Outputs follow the draft model instead",
          "Outputs become deterministic",
          "Quality drops in proportion to the draft's error rate",
        ],
        answer: 0,
      },

      // ------------------------------------------------------------ prefill and decode
      {
        id: "s-p1", skill: "phases", tier: 1, kind: "predict", idea: "sequential",
        q: "Request A: 2,000-token prompt, 50-token answer. Request B: 50-token prompt, 2,000-token answer. On the same idle server, which finishes first?",
        options: ["A: long prompt, short answer", "B: short prompt, long answer", "They take the same time"],
        answer: 0,
        probes: [
          {
            for: [1, 2],
            q: "Prefill handles all prompt tokens in one parallel pass. Decode needs one pass per output token. Which needs more sequential passes: 2,000 prompt tokens or 2,000 output tokens?",
            options: ["2,000 output tokens", "2,000 prompt tokens"],
            answer: 0,
            after: "Output tokens are sequential; prompt tokens are processed in parallel.",
            mis: "Thinks prompt tokens and output tokens cost the same time",
          },
        ],
        explain: "A's 2,000 prompt tokens go through in one parallel prefill pass, then 50 decode steps. B needs 2,000 sequential decode steps. Output tokens are far more expensive in time than input tokens.",
      },
      {
        id: "s-p2", skill: "phases", tier: 1, kind: "why", idea: "bandwidth",
        q: "Why is decode usually limited by memory bandwidth rather than compute?",
        options: [
          "Each step reads every weight from memory but does little math per weight, for one token",
          "Decode recomputes attention over the whole prompt each step, which fills memory",
          "Decode re-reads and re-tokenizes the whole prompt text at every step",
          "Sampling runs on the CPU, and copying the logits back each step is slow",
        ],
        answer: 0,
        probes: [
          {
            q: "In one decode step for one sequence, about how many multiply-adds does the GPU do per weight it reads?",
            options: ["About 1: there's one new token", "Thousands"],
            answer: 0,
            after: "Roughly one multiply-add per weight read. The math units wait for memory.",
            mis: "Thinks decode is compute-bound",
          },
        ],
        explain: "Generating one token means multiplying one vector through every weight matrix: about one multiply-add per weight, and every weight has to come from memory. GPUs can do hundreds of operations in the time it takes to load one byte, so the math sits idle while memory streams.",
      },
      {
        id: "s-p3", skill: "phases", tier: 2, kind: "apply", idea: "ttft",
        q: "Time to first token is 3 seconds for 32k-token prompts. Which fix targets the right phase?",
        options: [
          "Prefix caching for shared prompt parts, or more compute for prefill",
          "A lower max_tokens limit, so there's less to generate",
          "Speculative decoding, so the model produces its tokens faster overall",
          "A lower temperature, so sampling is quicker",
        ],
        answer: 0,
        probes: [
          {
            for: [1, 2],
            q: "TTFT is the time before the first output token. Which phase happens before it?",
            options: ["Prefill", "Decode"],
            answer: 0,
            after: "Tricks that act on output tokens only help after the first one.",
            mis: "Uses decode-side fixes for time to first token",
          },
          {
            for: [3],
            q: "Does temperature change how much computation a prompt needs?",
            options: ["No", "Yes"],
            answer: 0,
            after: "It only changes how the next token is sampled.",
          },
        ],
        explain: "Before the first token, the whole 32k-token prompt must be prefilled. Prefix caching reuses work for repeated prefixes (system prompts, documents); more or faster compute speeds up the rest. Decode-side tricks act too late.",
      },
      {
        id: "s-p4", skill: "phases", tier: 2, kind: "compute", idea: "latency",
        q: "Time to first token is 0.5 s and decode runs at 40 ms per output token. About how many **seconds** does a 300-token answer take, end to end?",
        input: { answer: 12.5, unit: "s", tol: 0.03 },
        probes: [
          {
            value: 12,
            q: "What happens before the first token appears?",
            options: ["Prefill: the 0.5 s of TTFT", "Nothing"],
            answer: 0,
            after: "Add the time to first token.",
          },
          {
            q: "300 tokens at 40 ms each: how many seconds of decode?",
            options: ["12", "1.2", "120"],
            answer: 0,
            after: "`300 × 0.04 = 12` s.",
          },
        ],
        explain: "About `0.5 + 300 × 0.04 = 12.5` s. (Strictly the first token arrives with the TTFT, so it's `0.5 + 299 × 0.04 ≈ 12.46` s.)",
      },
      {
        id: "s-p5", skill: "phases", tier: 3, kind: "predict", idea: "bandwidth",
        q: "You move to a GPU with the same compute but 1.6× the memory bandwidth. For a single user, what improves most?",
        options: ["Decode speed (time per output token)", "Prefill speed (time to first token) for long prompts", "Neither", "Both equally"],
        answer: 0,
        probes: [
          {
            for: [1, 3],
            q: "Is prefill on a long prompt limited by compute or by bandwidth?",
            options: ["Compute: many tokens share each weight read", "Bandwidth"],
            answer: 0,
            after: "Prefill is compute-bound, so the same compute gives about the same TTFT.",
            mis: "Thinks more bandwidth speeds up prefill the most",
          },
          {
            for: [2],
            q: "Which phase is waiting on memory most of the time?",
            options: ["Decode", "Prefill"],
            answer: 0,
            after: "Decode, so that's what more bandwidth helps.",
          },
        ],
        why: { q: "Why doesn't prefill gain as much?", options: ["Prefill reuses each weight read across thousands of tokens, so it's compute-bound", "Prefill reads the weights from an on-chip cache, so it never touches main memory", "Prefill is limited by the tokenizer, which runs on the CPU, not the GPU"], answer: 0 },
        explain: "Decode at batch 1 is bound by how fast weights stream from memory, so 1.6× the bandwidth gives close to 1.6× faster decode. Prefill reuses each weight read across thousands of prompt tokens and is limited by compute, which didn't change.",
      },
      {
        id: "s-p6", skill: "phases", tier: 3, kind: "connect", idea: "interference",
        q: "On a server that batches decode steps, why can one long prefill hurt other users' streaming?",
        options: [
          "Their decode steps wait behind a long prefill; chunked prefill interleaves the two",
          "A big prefill evicts their KV caches, which then have to be recomputed from scratch",
          "The new prompt gets mixed into their attention, so every one of their steps slows down",
          "It can't: prefill and decode run on separate parts of the GPU at the same time",
        ],
        answer: 0,
        probes: [
          {
            q: "If the GPU spends 800 ms on one prefill pass, can it run anyone's decode step during that time (without chunking)?",
            options: ["No", "Yes"],
            answer: 0,
            after: "So every streaming user sees an 800 ms pause.",
          },
        ],
        source: arxiv("2403.02310", "Agrawal et al., Taming Throughput-Latency Tradeoff in LLM Inference with Sarathi-Serve"),
        explain: "A GPU runs one forward pass at a time. A 30k-token prefill can take most of a second, and every decode step behind it waits. Chunked prefill splits the prompt into chunks that ride along with ongoing decode steps, so nobody stalls for long.",
      },
      {
        id: "s-p7", skill: "phases", tier: 4, kind: "edge", idea: "ttft",
        q: "The prompt has 8k tokens and the answer is a single token (a classification). Which metric is basically the whole latency, and which optimisation is useless here?",
        options: [
          "Time to first token; speculative decoding (there is nothing to speculate)",
          "Time per output token; prefix caching (the prompt runs once anyway)",
          "Time per output token; quantization (it only shrinks memory)",
          "Neither: with one output token, network time dominates",
        ],
        answer: 0,
        probes: [
          {
            for: [1, 2],
            q: "With a one-token answer, how many decode steps come after the first token?",
            options: ["None", "Many"],
            answer: 0,
            after: "All the latency is prefill.",
            mis: "Assumes every workload is dominated by decode",
          },
        ],
        explain: "A one-token answer is all prefill: latency is TTFT. Speculative decoding speeds up later tokens and there are none. Prefix caching (if the prompts share a prefix) or more prefill compute are what help.",
      },
      {
        id: "s-p8", skill: "phases", tier: 4, kind: "teach", idea: "ttft",
        q: "A teammate explains the two phases. Which sentence would you correct?",
        lines: [
          "Generation has a prefill phase and a decode phase.",
          "Prefill processes the whole prompt in parallel and is mostly compute-bound.",
          "Decode generates one token per step and is mostly memory-bandwidth-bound.",
          "So a longer prompt mainly increases the time per output token.",
        ],
        answer: 3,
        fix: {
          q: "What should sentence 4 say?",
          options: [
            "A longer prompt mostly raises time to first token; decode slows slightly with the bigger cache",
            "A longer prompt has no effect on latency, since the prompt is processed in parallel",
            "A longer prompt only affects decode, because prefill takes the same time at any length",
          ],
          answer: 0,
        },
        explain: "Prompt length mostly shows up in prefill, so in TTFT. It also makes each decode step read a larger KV cache, a smaller effect.",
      },

      // ------------------------------------------------------------ KV-cache math
      {
        id: "s-k1", skill: "kv", tier: 1, kind: "why", idea: "what",
        q: "Why cache keys and values, but not queries?",
        options: [
          "Future tokens need past keys and values; a past token's query is never used again",
          "Queries are larger than keys and values, so caching them costs too much",
          "The cache can rebuild queries from the keys, so storing them is redundant",
          "Keys and values are expensive to compute, while queries are almost free",
        ],
        answer: 0,
        probes: [
          {
            q: "When generating token 101, whose query is compared with the keys?",
            options: ["Only token 101's", "All 101 queries"],
            answer: 0,
            after: "Only the new token asks; past queries already did their job.",
            mis: "Thinks queries are cached too",
          },
        ],
        explain: "At each step only the new token computes attention: its query against every past key, weighting every past value. Past keys and values are needed again and again; past queries never are.",
      },
      {
        id: "s-k2", skill: "kv", tier: 1, kind: "predict", idea: "linear",
        q: "A conversation doubles in length. Its KV cache:",
        options: ["Doubles", "Stays the same", "Quadruples", "Halves"],
        answer: 0,
        probes: [
          {
            for: [2],
            q: "The cache stores a fixed amount per token. Twice the tokens means?",
            options: ["Twice the memory", "Four times the memory"],
            answer: 0,
            after: "Linear in tokens. It's attention's compute that grows with the square.",
            mis: "Confuses the linear KV cache with quadratic attention compute",
          },
          {
            q: "Does each token store the same number of key and value numbers?",
            options: ["Yes", "No"],
            answer: 0,
            after: "So the cache grows in proportion to the token count.",
          },
        ],
        explain: "Each token adds the same number of keys and values in every layer, so the cache grows linearly with length.",
      },
      {
        id: "s-k3", skill: "kv", tier: 2, kind: "compute", idea: "per-token",
        q: "Per-token KV size = `2 × layers × KV heads × head dim × bytes`. A model has 32 layers, 8 KV heads, head dim 128, fp16. How many **KiB** per token?",
        input: { answer: 128, unit: "KiB" },
        probes: [
          {
            value: 64,
            q: "What does the leading 2 stand for, and is fp16 one byte or two?",
            options: ["K and V; and fp16 is 2 bytes", "Two bytes; and fp16 is 1 byte"],
            answer: 0,
            after: "Both keys and values (×2), and 2 bytes per number (×2).",
            mis: "Forgets that both K and V are cached",
          },
          {
            value: 512,
            q: "Do you use the number of KV heads or of query heads?",
            options: ["KV heads: 8", "Query heads"],
            answer: 0,
            after: "With grouped-query attention there are fewer KV heads than query heads; only KV heads are cached.",
          },
          {
            q: "Step by step: `2 × 32 × 8 × 128 = 65,536` numbers. In fp16, how many bytes is that?",
            options: ["131,072", "65,536"],
            answer: 0,
            after: "2 bytes each: 131,072 bytes = 128 KiB.",
          },
        ],
        explain: "`2 × 32 × 8 × 128 = 65,536` numbers × 2 bytes = 131,072 bytes = 128 KiB per token.",
      },
      {
        id: "s-k4", skill: "kv", tier: 2, kind: "compute", idea: "total",
        q: "At 128 KiB per token, how many **GiB** of KV cache do 64 concurrent sequences of 4,096 tokens take?",
        input: { answer: 32, unit: "GiB" },
        probes: [
          {
            value: 0.5,
            q: "That's one sequence. How many are in flight?",
            options: ["64", "1"],
            answer: 0,
            after: "Multiply by 64.",
          },
          {
            q: "One sequence: `128 KiB × 4,096 tokens` = how many MiB?",
            options: ["512", "128", "4,096"],
            answer: 0,
            after: "512 MiB per sequence.",
          },
        ],
        note: "As much as the weights of a 16B model in fp16, just for the cache.",
        explain: "`128 KiB × 4,096 = 512 MiB` per sequence; `× 64 = 32 GiB`.",
      },
      {
        id: "s-k5", skill: "kv", tier: 3, kind: "apply", idea: "shrink",
        q: "Your server runs out of KV memory at 40 concurrent users. Which change fits more users **without touching the weights**?",
        options: [
          "Store the KV cache in 8-bit (or serve a model with fewer KV heads)",
          "Raise the GPU memory clock, so the cache is read back faster each step",
          "Lower the temperature so that replies come out shorter",
          "Use more query heads to spread the cache across them",
        ],
        answer: 0,
        probes: [
          {
            for: [3],
            q: "Are query heads stored in the cache?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Only keys and values are cached.",
          },
          {
            q: "Per-token KV size = `2 × layers × KV heads × head dim × bytes`. Which of these factors can you change at serving time without retraining?",
            options: ["The bytes per number", "The number of layers"],
            answer: 0,
            after: "Halve the bytes, double the users (roughly).",
          },
        ],
        explain: "Look at the formula: at serving time, the factor you can change is the bytes per number. An 8-bit (or FP8) KV cache roughly doubles capacity, usually with a small quality cost. Fewer KV heads (GQA) helps too, but that's a choice of model.",
      },
      {
        id: "s-k6", skill: "kv", tier: 3, kind: "connect", idea: "paging",
        q: "PagedAttention (vLLM) stores the KV cache in fixed-size blocks instead of one contiguous buffer per request. What problem does that solve?",
        options: [
          "Fragmentation: max-length buffers waste memory; blocks are allocated as tokens arrive",
          "It splits attention into blocks, so its cost becomes linear in the sequence length",
          "It recomputes keys and values page by page, so no KV cache needs to be kept at all",
          "It compresses each block of the cache, so every token takes fewer bytes in memory",
        ],
        answer: 0,
        probes: [
          {
            q: "If you reserve memory for the maximum length (say 8k tokens) up front, but most replies end after 300, what happens to the rest?",
            options: ["It sits reserved and unused", "It's freed immediately"],
            answer: 0,
            after: "Paging allocates memory only as tokens arrive.",
          },
        ],
        source: arxiv("2309.06180", "Kwon et al., Efficient Memory Management for LLM Serving with PagedAttention"),
        explain: "Contiguous per-request buffers must be sized for the worst case, and the gaps between them fragment memory. Fixed-size blocks, like pages in an OS, are allocated on demand and can be shared between requests (for common prefixes or parallel samples), so far more sequences fit.",
      },
      {
        id: "s-k7", skill: "kv", tier: 4, kind: "edge", idea: "prefix",
        q: "Two requests share the same 2,000-token system prompt. With prefix caching, what can they share and what must stay separate?",
        options: [
          "They share the KV blocks of the common prefix; each needs its own KV for the tokens after it",
          "They share everything, including the KV of their answers, until one of them ends",
          "Nothing: each request's KV depends on its own sampling, so none can be shared",
          "They share the prefix's queries, but each recomputes its own keys and values",
        ],
        answer: 0,
        probes: [
          {
            for: [1],
            q: "After the shared prefix, do the two conversations contain the same tokens?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Different tokens, different keys and values.",
          },
          {
            for: [2, 3],
            q: "Same model, same tokens at the same positions, after only the same earlier tokens: are the keys and values identical?",
            options: ["Yes", "No"],
            answer: 0,
            after: "Identical, so they can be computed once and reused.",
            mis: "Thinks KV entries are request-specific even for identical prefixes",
          },
        ],
        explain: "Thanks to the causal mask, a token's keys and values depend only on the tokens before it. Two requests with the same prefix have identical KV for it, so it's computed once and shared. Everything after the point where they diverge is private.",
      },
      {
        id: "s-k8", skill: "kv", tier: 4, kind: "teach", idea: "per-token",
        q: "A teammate explains the KV cache. Which sentence would you correct?",
        lines: [
          "During decode, each new token attends to all the previous tokens' keys and values.",
          "The KV cache stores those keys and values so they aren't recomputed.",
          "Its size grows linearly with the number of tokens in flight.",
          "Its size per token depends on the number of query heads.",
        ],
        answer: 3,
        fix: {
          q: "What should sentence 4 say?",
          options: [
            "It depends on the layers, the KV heads, the head dimension and the bytes per number",
            "It depends on the vocabulary size, because each token stores its logits",
            "It depends on the number of query heads, the vocabulary size and the batch size",
          ],
          answer: 0,
        },
        explain: "Only keys and values are stored, so query heads don't count. That's exactly why grouped-query attention, with fewer KV heads than query heads, shrinks the cache.",
      },

      // ------------------------------------------------------------ batching
      {
        id: "s-b1", skill: "batching", tier: 1, kind: "why", idea: "reuse",
        q: "Why does batching raise decode throughput so much?",
        options: [
          "Each weight read from memory serves every sequence in the batch, so cost per token falls",
          "Batching lets the server keep a smaller copy of the model for each request",
          "Sequences in a batch share some of their layer outputs, so fewer layers need to run",
          "A busy GPU runs at a higher clock speed than one that sits mostly idle",
        ],
        answer: 0,
        probes: [
          {
            q: "Decode is limited by memory reads. If 16 sequences share one read of the weights instead of 16 separate reads, what happens to the bytes read per token?",
            options: ["About 16× fewer", "The same"],
            answer: 0,
            after: "That's the whole win.",
          },
        ],
        explain: "At batch 1 the GPU reads every weight to produce one token. At batch 16, the same read produces 16 tokens, and the extra math fits in compute that was idle anyway.",
      },
      {
        id: "s-b2", skill: "batching", tier: 1, kind: "predict", idea: "static",
        q: "Static batching: 8 requests start together; 7 finish after 20 tokens, 1 needs 500. What does the GPU do in the meantime?",
        options: [
          "It runs nearly empty for 480 steps, with 7 slots idle until the long one finishes",
          "It refills the 7 free slots with waiting requests automatically at the next step",
          "It stops the long request after 20 tokens and returns what it has",
          "It runs the last request 8× faster, using every slot for it",
        ],
        answer: 0,
        probes: [
          {
            q: "In static batching, when can a new request join?",
            options: ["Only when the whole batch is finished", "At any step"],
            answer: 0,
            after: "So finished slots sit empty.",
          },
        ],
        explain: "A static batch lives and dies together: the 7 short requests finish, but their slots stay empty until the long one completes 480 steps later. Most of the GPU's batch capacity is wasted.",
      },
      {
        id: "s-b3", skill: "batching", tier: 2, kind: "apply", idea: "static",
        q: "Which scheduler change fixes that waste?",
        options: [
          "Continuous batching: admit new requests into freed slots at every step",
          "Bigger static batches, so more requests share each run",
          "A lower max_tokens for everyone, so no request runs long",
          "Grouping requests by prompt length, so batches are made of similar requests",
        ],
        answer: 0,
        probes: [
          {
            for: [1],
            q: "Would a bigger static batch still wait for its longest request?",
            options: ["Yes", "No"],
            answer: 0,
            after: "Bigger batches, same idling.",
            mis: "Thinks bigger static batches fix idle slots",
          },
          {
            for: [2],
            q: "Can you cut everyone's answers short without changing what users get?",
            options: ["No", "Yes"],
            answer: 0,
            after: "That changes the product, not the scheduler.",
          },
          {
            for: [3],
            q: "Does the scheduler know how many tokens each request will **generate** when it forms the batch?",
            options: ["No: output length only shows up when each request finishes", "Yes: it's set by the prompt length"],
            answer: 0,
            after: "Grouping by prompt length still leaves short and long answers in the same batch, so slots still sit idle.",
          },
        ],
        source: { title: "Yu et al., Orca: A Distributed Serving System for Transformer-Based Generative Models (OSDI 2022)", url: "https://www.usenix.org/conference/osdi22/presentation/yu" },
        explain: "Continuous batching schedules per step, not per batch: when a sequence finishes, a waiting request takes its slot at the next step. The GPU stays full whatever the mix of lengths.",
      },
      {
        id: "s-b4", skill: "batching", tier: 2, kind: "compute", idea: "throughput",
        q: "A decode step takes 20 ms at batch 1 and 25 ms at batch 32. What's the throughput at batch 32, in tokens per second?",
        input: { answer: 1280, unit: "tokens/s" },
        probes: [
          {
            value: 40,
            q: "How many tokens does one step produce at batch 32?",
            options: ["32: one per sequence", "1"],
            answer: 0,
            after: "Each sequence gets a token every step.",
            mis: "Counts one token per step regardless of batch size",
          },
          {
            q: "Tokens per step ÷ seconds per step: `32 ÷ 0.025` = ?",
            options: ["1,280", "40", "800"],
            answer: 0,
            after: "1,280 tokens per second.",
          },
        ],
        note: "Batch 1 gives 50 tokens/s, so batching bought about 25× the throughput for 25% more latency per token.",
        explain: "`32 tokens / 0.025 s = 1,280` tokens per second, against 50 at batch 1.",
      },
      {
        id: "s-b5", skill: "batching", tier: 3, kind: "predict", idea: "limits",
        q: "You keep increasing the batch size. Throughput rises, then flattens. What are the two usual ceilings?",
        options: [
          "The GPU becomes compute-bound, and the KV cache runs out of memory",
          "The tokenizer's speed on the CPU, and the network's bandwidth",
          "The softmax's numerical range, and the vocabulary size",
          "There's no real ceiling: throughput keeps growing with batch size",
        ],
        answer: 0,
        probes: [
          {
            for: [3],
            q: "Every extra sequence needs its own KV cache. Is GPU memory unlimited?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Memory caps the batch.",
          },
          {
            q: "Batching helps by using idle compute. What happens once the compute is no longer idle?",
            options: ["Each extra sequence costs real time, and throughput stops climbing", "Nothing changes"],
            answer: 0,
            after: "Then the step is compute-bound.",
          },
        ],
        explain: "Batching fills idle compute with useful work. Once compute is saturated, steps slow down in proportion and throughput flattens. Before that, you often run out of memory for the KV caches.",
      },
      {
        id: "s-b6", skill: "batching", tier: 3, kind: "connect", idea: "slo",
        q: "Your SLO is p99 time per output token ≤ 50 ms. Bigger batches raise throughput. How do you choose the batch size?",
        options: [
          "The largest batch whose step time still meets the SLO; past that, users pay in latency",
          "Always the largest batch that fits in memory, since throughput is what costs money",
          "Always batch 1, since any batching adds latency for every user",
          "Whatever batch size keeps GPU utilisation at 100% all the time",
        ],
        answer: 0,
        probes: [
          {
            for: [1],
            q: "Does a bigger batch make each step slower?",
            options: ["Yes, at least a little", "No"],
            answer: 0,
            after: "Throughput and per-user latency trade off.",
            mis: "Maximises throughput and ignores the latency SLO",
          },
          {
            for: [2],
            q: "At batch 1, how many tokens per second does the GPU deliver, compared with batch 32?",
            options: ["Far fewer", "About the same"],
            answer: 0,
            after: "Batch 1 is the most wasteful choice.",
          },
        ],
        explain: "Throughput keeps rising with batch size, but so does step time. The right batch is the largest one whose step time still meets the latency target. That's how you serve the most users per GPU within the promise you made them.",
      },
      {
        id: "s-b7", skill: "batching", tier: 4, kind: "edge", idea: "lora",
        q: "You batch 64 requests that each use a **different LoRA adapter** on the same base model. Why is this harder than batching 64 requests to one model?",
        options: [
          "Each sequence needs different adapter weights, so one weight read can't serve them all",
          "It can't be done: requests with different adapters must run in separate batches",
          "Adapters multiply the model's size, so 64 of them can't fit in memory together",
          "It's no harder: adapters are merged into the base weights before serving",
        ],
        answer: 0,
        probes: [
          {
            for: [1, 2],
            q: "The base weights are shared. Are the adapter matrices shared between tenants?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Only the small adapter part differs.",
            mis: "Thinks different adapters make batching impossible",
          },
          {
            q: "Batching pays off when sequences share the same weights. Which weights do these requests share?",
            options: ["The base model's", "None"],
            answer: 0,
            after: "So the base computation still batches; only the adapters need special handling.",
          },
        ],
        source: arxiv("2311.03285", "Sheng et al., S-LoRA: Serving Thousands of Concurrent LoRA Adapters"),
        explain: "The base model's weights are shared, so that part batches as usual. Each sequence also needs its own low-rank adapter. Systems like S-LoRA and Punica gather the right adapter per sequence with custom kernels, keeping most of the batching win.",
      },
      {
        id: "s-b8", skill: "batching", tier: 4, kind: "teach", idea: "limits",
        q: "A teammate explains batching. Which sentence would you correct?",
        lines: [
          "Batching runs several sequences through the same decode step.",
          "Each weight read is reused for every sequence, so tokens per second rise.",
          "A bigger batch makes each step a bit slower, so per-user latency rises.",
          "The batch size is limited only by compute, never by memory.",
        ],
        answer: 3,
        fix: {
          q: "What should sentence 4 say?",
          options: [
            "It's limited by compute and by memory, especially the KV cache each sequence needs",
            "It's limited only by how fast the tokenizer can feed in requests",
            "It has no hard limit; past a certain point the GPU simply queues up the extra work",
          ],
          answer: 0,
        },
        explain: "Every sequence in the batch holds its own KV cache. Memory often caps the batch before compute does.",
      },

      // ------------------------------------------------------------ quantization
      {
        id: "s-q1", skill: "quant", tier: 1, kind: "compute", idea: "memory",
        q: "A 13-billion-parameter model in int8 (1 byte per parameter). About how many **GB** of weights?",
        input: { answer: 13, unit: "GB", tol: 0.05 },
        probes: [
          {
            value: 26,
            q: "How many bytes is one int8 parameter?",
            options: ["1", "2"],
            answer: 0,
            after: "1 byte. fp16 is 2.",
          },
          {
            value: 6.5,
            q: "Is int8 one byte, or half a byte?",
            options: ["One byte", "Half a byte"],
            answer: 0,
            after: "4-bit is half a byte; int8 is a whole byte.",
          },
          {
            q: "Weight memory is `parameters × bytes per parameter`. What's `13 billion × 1 byte`?",
            options: ["13 GB", "26 GB", "1.3 GB"],
            answer: 0,
            after: "13 GB.",
          },
        ],
        explain: "`13 × 10⁹ parameters × 1 byte = 13 GB`.",
      },
      {
        id: "s-q2", skill: "quant", tier: 1, kind: "predict", idea: "memory",
        q: "You quantize the weights from 16-bit to 4-bit. What happens to weight memory?",
        options: ["About 4× smaller", "About 2× smaller", "About 16× smaller", "No change at all"],
        answer: 0,
        probes: [
          {
            q: "`16 bits / 4 bits` = ?",
            options: ["4", "2", "12"],
            answer: 0,
            after: "4× fewer bits per weight, plus a little extra for the scales.",
          },
        ],
        explain: "Each weight goes from 16 bits to 4, so about 4× smaller, minus a little for the per-group scales that come with it.",
      },
      {
        id: "s-q3", skill: "quant", tier: 2, kind: "why", idea: "speed",
        q: "Why does weight quantization often speed up decode, even when the kernel converts the weights back to 16-bit before the math?",
        options: [
          "Decode is bandwidth-bound: reading 4× fewer bytes matters more than the unpacking",
          "Quantization prunes near-zero weights, so there are fewer layers to run",
          "Integer arithmetic is about 4× faster than 16-bit floating-point math",
          "It doesn't: the unpacking costs exactly what the smaller reads save",
        ],
        answer: 0,
        probes: [
          {
            for: [2],
            q: "If the kernel converts weights to 16-bit before multiplying, is the math done in integers?",
            options: ["No", "Yes"],
            answer: 0,
            after: "The speedup comes from bytes moved, not from integer math.",
            mis: "Credits quantization's speedup to integer arithmetic",
          },
          {
            q: "What limits decode at small batch sizes: compute or memory bandwidth?",
            options: ["Memory bandwidth", "Compute"],
            answer: 0,
            after: "So fewer bytes per weight means faster steps.",
          },
        ],
        explain: "At small batches, decode waits on weights streaming from memory. 4-bit weights mean 4× fewer bytes to stream; unpacking them costs compute that was idle anyway. At large batches, where compute is the limit, the gain shrinks.",
      },
      {
        id: "s-q4", skill: "quant", tier: 2, kind: "compute", idea: "memory",
        q: "A 70B model in 4-bit. About how many **GB** of weights (ignore the scales)?",
        input: { answer: 35, unit: "GB", tol: 0.05 },
        probes: [
          {
            value: 70,
            q: "How many bytes is a 4-bit number?",
            options: ["Half a byte", "One byte"],
            answer: 0,
            after: "8 bits to a byte, so 4 bits is half.",
          },
          {
            value: 140,
            q: "That's the fp16 size. How many bits per weight in 4-bit?",
            options: ["4: a quarter of 16", "16"],
            answer: 0,
            after: "A quarter of the fp16 size.",
          },
          {
            q: "`70 billion × 0.5 bytes` = ?",
            options: ["35 GB", "70 GB", "17.5 GB"],
            answer: 0,
            after: "35 GB.",
          },
        ],
        explain: "`70 × 10⁹ × 0.5 bytes = 35 GB`, a quarter of the 140 GB fp16 size.",
      },
      {
        id: "s-q5", skill: "quant", tier: 3, kind: "apply", idea: "fit",
        q: "You have one 80 GB GPU. A 70B model needs 140 GB in fp16. Which plan serves it on that GPU and leaves real room for the KV cache?",
        options: [
          "4-bit weights (~35 GB), leaving ~40 GB for KV cache and activations",
          "8-bit weights (~70 GB), leaving about 10 GB for everything else",
          "fp16 weights, with a smaller batch to save memory",
          "None: no quantization level makes 70B fit on one GPU",
        ],
        answer: 0,
        probes: [
          {
            for: [1],
            q: "With 70 GB of weights on an 80 GB GPU, how many long conversations fit, if each needs about 1 GB of KV cache?",
            options: ["Fewer than 10, after activations", "Hundreds"],
            answer: 0,
            after: "It fits, but it can barely serve anyone.",
          },
          {
            for: [2, 3],
            q: "Does a smaller batch shrink the weights?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Weights are fixed: 140 GB won't fit in 80.",
          },
        ],
        explain: "fp16 doesn't fit at all. 8-bit fits but leaves almost nothing for KV cache, so it serves only a handful of users. 4-bit leaves around 40 GB for KV cache and activations, which is what makes it a serving plan rather than a demo.",
      },
      {
        id: "s-q6", skill: "quant", tier: 3, kind: "flaw", idea: "quality",
        q: "Claim: “We quantized to 4-bit and perplexity barely changed, so quality is the same for our use case.” What's the gap?",
        options: [
          "Perplexity on generic text can hide drops on specific tasks; test on your own tasks",
          "4-bit always makes perplexity about 4× worse, so “barely changed” means the test was broken",
          "Nothing: if perplexity is unchanged, then quantization didn't affect quality",
          "Perplexity measures how fast the model generates, not how well it answers",
        ],
        answer: 0,
        probes: [
          {
            for: [2],
            q: "Is information lost when you round each weight to one of 16 levels instead of 65,536?",
            options: ["Yes", "No"],
            answer: 0,
            after: "Something is lost. The question is where it shows up.",
            mis: "Assumes quantization is lossless",
          },
          {
            q: "Perplexity averages over many tokens of general text. Could a drop on a rare skill barely move that average?",
            options: ["Yes", "No"],
            answer: 0,
            after: "Averages hide tails.",
          },
        ],
        explain: "Perplexity is an average over generic text, dominated by easy tokens. Losses tend to concentrate in harder skills such as multi-step reasoning, code, long contexts and less common languages. Run the evaluation that matches your product.",
      },
      {
        id: "s-q7", skill: "quant", tier: 4, kind: "edge", idea: "outliers",
        q: "Weights quantize well to 4-bit, but naive 8-bit quantization of the **activations** of large LLMs often breaks. Why?",
        options: [
          "A few activation channels have huge outliers, so one scale for the whole tensor wastes its precision on them",
          "Most activations are exactly zero after the activation function, so 8 bits waste most of their range",
          "Activations are kept on the CPU, which has no fast 8-bit arithmetic",
          "Activations change every step, so their scales can't be computed in advance",
        ],
        answer: 0,
        probes: [
          {
            q: "One value in a tensor is 100× larger than the rest, and you pick one scale for 256 levels. How many levels are left for the ordinary values?",
            options: ["Very few: most of them collapse into a handful of levels", "All 256"],
            answer: 0,
            after: "Outliers crush the resolution of everything else.",
            mis: "Thinks a single scale per tensor is always fine",
          },
        ],
        source: arxiv("2208.07339", "Dettmers et al., LLM.int8()"),
        explain: "Past a few billion parameters, some activation channels carry values far larger than the rest. With one scale per tensor, those outliers set the range and the normal values get rounded to a few levels. Fixes keep outliers in higher precision (LLM.int8()) or move the difficulty into the weights (SmoothQuant).",
      },
      {
        id: "s-q8", skill: "quant", tier: 4, kind: "teach", idea: "memory",
        q: "A teammate explains quantization. Which sentence would you correct?",
        lines: [
          "Weight memory is the number of parameters times the bytes per parameter.",
          "fp16 uses 2 bytes, int8 uses 1 and 4-bit uses half a byte.",
          "Because decode is bandwidth-bound, fewer bytes per weight can speed it up.",
          "Quantizing the weights also shrinks the KV cache by the same factor.",
        ],
        answer: 3,
        fix: {
          q: "What should sentence 4 say?",
          options: [
            "The KV cache is separate: it only shrinks if you quantize the cache itself",
            "It shrinks the KV cache too, but only by 2×, not 4×",
            "It removes the need for a KV cache, since recomputing becomes cheap",
          ],
          answer: 0,
        },
        explain: "The KV cache holds activations computed at run time, stored in whatever precision the server chooses. Quantizing the weights doesn't change it; KV-cache quantization is a separate setting.",
      },

      // ------------------------------------------------------------ speculative decoding
      {
        id: "s-s1", skill: "spec", tier: 1, kind: "why", idea: "verify",
        q: "Why can the big model check `k` draft tokens in about the time it takes to generate one?",
        options: [
          "Checking k known tokens is one parallel pass, and decode is bandwidth-bound, so it's nearly free",
          "The big model skips its later layers for tokens the draft is confident about",
          "The draft model does most of the checking; the big model only confirms the last token",
          "It only checks the last draft token, because the earlier ones are implied by it",
        ],
        answer: 0,
        probes: [
          {
            q: "Once the draft tokens are known, does the big model need to process them one at a time, or can it take all `k` at once like a prompt?",
            options: ["All at once", "One at a time"],
            answer: 0,
            after: "Known tokens can be processed in parallel.",
          },
        ],
        source: LEVIATHAN,
        explain: "Generation is sequential only because each token depends on the last. Draft tokens are already known, so the big model scores all of them in one pass. At small batch sizes that pass costs about the same as a single decode step, since it's dominated by reading the weights.",
      },
      {
        id: "s-s2", skill: "spec", tier: 1, kind: "predict", idea: "rejection",
        q: "The draft proposes 4 tokens. The big model accepts the first 2 and rejects the 3rd. What happens?",
        options: [
          "Keep the 2, replace the 3rd with a token from the big model, discard the 4th",
          "Discard all 4 and fall back to a normal decode step",
          "Keep all 4: the big model's later tokens will correct the 3rd",
          "Keep the first 2, then let the draft propose a fresh 3rd and 4th token",
        ],
        answer: 0,
        probes: [
          {
            for: [2],
            q: "The 4th token was drafted assuming the 3rd. If the 3rd is rejected, can the 4th be trusted?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Everything after the first rejection goes.",
            mis: "Keeps draft tokens after a rejection",
          },
          {
            for: [1],
            q: "Were the first two tokens acceptable to the big model?",
            options: ["Yes", "No"],
            answer: 0,
            after: "Accepted tokens stay.",
          },
        ],
        source: LEVIATHAN,
        explain: "Acceptance runs left to right and stops at the first rejection. The accepted prefix stays; the rejected position gets a token sampled from the big model's corrected distribution; anything drafted after it is thrown away.",
      },
      {
        id: "s-s3", skill: "spec", tier: 2, kind: "apply", idea: "acceptance",
        q: "When does speculative decoding help **least**?",
        options: [
          "When the draft rarely agrees with the big model, so most of its work is wasted",
          "On predictable text like boilerplate code, where the big model is already fast",
          "When decode is bandwidth-bound, since the big model's passes are slow anyway",
          "When the draft is much smaller than the big model, so its guesses are cheap",
        ],
        answer: 0,
        probes: [
          {
            q: "If almost every draft token is rejected, how many tokens do you get per big-model pass?",
            options: ["About 1, the same as without it, plus the draft's cost", "Many"],
            answer: 0,
            after: "No acceptances, no gain, and you paid for the draft.",
          },
          {
            for: [1, 2, 3],
            q: "Speculation gains when the draft's guesses are accepted and the check is cheap. Which option makes guesses get rejected?",
            options: ["A draft that rarely agrees with the big model", "Predictable text"],
            answer: 0,
            after: "Low acceptance is the killer.",
            mis: "Doesn't connect the speedup to the acceptance rate",
          },
        ],
        explain: "The speedup comes from accepted tokens. With a poorly matched draft, most passes produce only the big model's own token, and you've also paid for drafting. It shines on predictable text with a well-aligned draft.",
      },
      {
        id: "s-s4", skill: "spec", tier: 2, kind: "compute", idea: "acceptance",
        q: "Each draft token is accepted with probability `0.8`, independently, but acceptance stops at the first rejection. The draft proposes `k = 3` tokens, and the big model always adds one token of its own. What's the expected number of tokens per big-model pass?",
        input: { answer: 2.952, tol: 0.01 },
        probes: [
          {
            value: 3.4,
            q: "Does the 2nd draft token count if the 1st was rejected?",
            options: ["No: acceptance stops at the first rejection", "Yes"],
            answer: 0,
            after: "So the 2nd counts with probability `0.8²`, the 3rd with `0.8³`.",
            mis: "Treats draft acceptances as independent of earlier rejections",
          },
          {
            value: 4,
            q: "Is every draft token always accepted?",
            options: ["No: each only with probability 0.8", "Yes"],
            answer: 0,
            after: "Four is the best case, not the expected value.",
          },
          {
            q: "The 2nd draft token only counts if the 1st was accepted too. What's the probability both are?",
            options: ["0.64", "0.8", "1.6"],
            answer: 0,
            after: "`0.8² = 0.64`. So the expectation is `1 + 0.8 + 0.64 + 0.512`.",
          },
        ],
        source: LEVIATHAN,
        explain: "`1 + 0.8 + 0.8² + 0.8³ = 1 + 0.8 + 0.64 + 0.512 = 2.952` tokens per pass: the bonus token, plus each draft token that survives all the ones before it.",
      },
      {
        id: "s-s5", skill: "spec", tier: 3, kind: "predict", idea: "load",
        q: "Under heavy load (large batches) the server becomes compute-bound. What happens to speculative decoding's benefit?",
        options: [
          "It shrinks or turns negative: checking extra tokens is no longer nearly free",
          "It grows, because a busy server has more tokens to speculate on at once",
          "It stays the same: speculation saves steps, whatever the load",
          "It reduces the load, since fewer big-model passes are needed",
        ],
        answer: 0,
        probes: [
          {
            for: [1, 2, 3],
            q: "Speculation spends spare compute to save sequential steps. Is there spare compute when the GPU is already compute-bound?",
            options: ["No", "Yes"],
            answer: 0,
            after: "Then every extra draft token costs real time, and rejected ones are pure waste.",
            mis: "Thinks speculative decoding always helps",
          },
        ],
        why: { q: "What makes speculation cheap at low load in the first place?", options: ["Checking k tokens costs about one bandwidth-bound step, using idle compute", "The draft model runs on the CPU, so it doesn't use any GPU time", "At low load the draft gets more context, so its guesses are more accurate"], answer: 0 },
        explain: "Speculation trades compute for fewer sequential steps. At small batches compute is idle, so the trade is great. At large batches compute is the bottleneck: verifying draft tokens, especially rejected ones, takes time from other users. Servers often turn it down or off under load.",
      },
      {
        id: "s-s6", skill: "spec", tier: 3, kind: "flaw", idea: "lossless",
        q: "Claim: “Speculative decoding trades quality for speed, like quantization.” What's wrong?",
        options: [
          "With the standard acceptance rule the output matches the big model's exactly",
          "Nothing: some draft tokens slip through, so quality drops a little",
          "It's wrong the other way: two models agreeing raises quality",
          "Quality is unchanged, but only when decoding is greedy; with sampling it drifts",
        ],
        answer: 0,
        probes: [
          {
            for: [1, 2],
            q: "Who has the final say on every token that gets emitted?",
            options: ["The big model, through the acceptance rule", "The draft"],
            answer: 0,
            after: "The rule corrects every token to the big model's distribution.",
            mis: "Thinks speculative decoding is lossy",
          },
          {
            q: "When a draft token is rejected, which distribution is the replacement sampled from?",
            options: ["A corrected version of the big model's", "The draft's"],
            answer: 0,
            after: "That correction is what makes it exact.",
          },
        ],
        source: LEVIATHAN,
        explain: "Draft tokens are accepted with probability `min(1, p_big/p_draft)`, and rejections are resampled from the leftover of the big model's distribution. The maths makes every emitted token follow exactly the big model's distribution. Only speed depends on the draft.",
      },
      {
        id: "s-s7", skill: "spec", tier: 4, kind: "edge", idea: "bonus",
        q: "Greedy decoding (temperature 0). The draft proposes “the cat sat”. The big model's top tokens at those three positions are “the”, “cat”, “on”. How many tokens does this pass emit, and which?",
        options: ["3: “the”, “cat”, then the big model's own “on”", "2: “the”, “cat”; “sat” is dropped and nothing replaces it", "4: “the”, “cat”, “on”, plus one more", "1: just “the”, then start over"],
        answer: 0,
        probes: [
          {
            for: [1, 3],
            q: "At the rejected position, the big model has already computed its own prediction. Does it throw that away?",
            options: ["No: it emits it", "Yes"],
            answer: 0,
            after: "The rejected slot is filled by the big model's token: accepted + 1.",
            mis: "Forgets the verifier's bonus token",
          },
          {
            for: [2],
            q: "Does the big model agree with “sat”?",
            options: ["No: it wants “on”", "Yes"],
            answer: 0,
            after: "So “sat” is rejected.",
          },
        ],
        explain: "With greedy decoding, acceptance is simply “does the big model's top token match?”. “the” and “cat” match; “sat” doesn't, so the big model's own “on” takes its place. 3 tokens for one big-model pass.",
      },
      {
        id: "s-s8", skill: "spec", tier: 4, kind: "teach", idea: "lossless",
        q: "A teammate explains speculative decoding. Which sentence would you correct?",
        lines: [
          "A small draft model proposes several tokens.",
          "The large model checks them all in one forward pass.",
          "Tokens are accepted up to the first one the large model rejects.",
          "The output quality ends up somewhere between the draft's and the large model's.",
        ],
        answer: 3,
        fix: {
          q: "What should sentence 4 say?",
          options: [
            "With the standard acceptance rule, the output follows the large model's distribution exactly",
            "The output mostly follows the draft model's distribution, since most of its tokens are accepted",
            "The output matches the large model's only when decoding is greedy",
          ],
          answer: 0,
        },
        explain: "Speculative decoding is lossless by construction: the draft only affects how fast you get the large model's output, not what it is.",
      },

      // ------------------------------------------------------------ final: integrative
      {
        id: "s-f1", use: "final", skills: ["phases", "kv", "batching"], tier: 4, kind: "connect",
        q: "Users report a slow first token on long documents but fine streaming. The server also turns away new users at about 50 concurrent conversations while GPU compute sits at 30%. Which plan addresses both?",
        options: [
          "Prefix caching or chunked prefill for the first token; a smaller or paged KV cache for users",
          "Speculative decoding for both: fewer big-model passes help the first token and free memory",
          "Raise the batch-size limit, since compute is idle, and leave prefill alone",
          "Switch to bigger static batches, so prefill and decode are grouped together",
        ],
        answer: 0,
        explain: "Slow first tokens are a prefill problem. Turning users away with idle compute means memory, almost always the KV cache, is the limit. Two different bottlenecks, two different fixes.",
      },
      {
        id: "s-f2", use: "final", skills: ["quant", "kv"], tier: 4, kind: "compute",
        q: "A 7B model in fp16 on a 24 GiB GPU: the weights take 14 GiB, and you reserve 2 GiB for activations. The KV cache costs 0.5 MiB per token. How many concurrent 2,048-token conversations fit?",
        input: { answer: 8, unit: "conversations" },
        explain: "`24 − 14 − 2 = 8 GiB` left for KV cache. One conversation is `0.5 MiB × 2,048 = 1 GiB`, so 8 fit.",
      },
    ],
  });
})();
