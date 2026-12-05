// Stage 2: retrieval-augmented generation. See README.md for the content schema.
(function () {
  "use strict";
  const arxiv = (id, title) => ({ title, url: "https://arxiv.org/abs/" + id });

  window.TR_STAGES = window.TR_STAGES || [];
  window.TR_STAGES.push({
    id: "retrieval",
    name: "Retrieval Ruins",
    subtitle: "RAG, embeddings and search",
    intro: "The model does not know your documents. Retrieval brings them in, if the search finds the right passage.",
    palette: { sky: ["#062a2e", "#0f5c5a"], far: "#0b3b3e", mid: "#11504f", accent: "#4dffd2", tile: "#123d3c", tileTop: "#4dffd2", glow: "#ffe27a" },
    layout: ["start", "platforms", "gap", "spikes", "rest", "bridge", "pillars", "gauntlet", "upper", "arena"],
    techniques: [
      { id: "grounding", name: "Grounding (RAG)", glyph: "R", color: "#4dffd2", desc: "Retrieve relevant documents and tell the model to answer from them, with citations." },
      { id: "chunking", name: "Smarter chunking", glyph: "C", color: "#ffe27a", desc: "Split documents along their structure, keep headings with each chunk, and overlap where facts span a boundary." },
      { id: "hybrid", name: "Hybrid search", glyph: "H", color: "#ff8a65", desc: "Combine keyword search (such as BM25) with embedding search, so exact terms still match." },
      { id: "rerank", name: "Reranker", glyph: "↕", color: "#b39dff", desc: "Fetch more candidates, then let a stronger model reorder them before you pick the top few." },
    ],
    enemies: [
      {
        id: "hallucination",
        name: "Hallucination",
        symptom: "Confident answers about your product's features that do not exist.",
        counter: "grounding",
        note: "Without your documents, the model fills gaps with plausible text. Retrieve the relevant passages, ask it to answer only from them, and to say so when they do not contain the answer.",
        source: arxiv("2005.11401", "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks"),
      },
      {
        id: "split-fact",
        name: "Split Fact",
        symptom: "Half of the answer is in one chunk, the other half in the next.",
        counter: "chunking",
        note: "Fixed-size chunks cut tables and steps in half. Chunk by sections, keep the title and heading with each chunk, and overlap a little.",
        source: { title: "Introducing Contextual Retrieval (Anthropic)", url: "https://www.anthropic.com/news/contextual-retrieval" },
      },
      {
        id: "exact-miss",
        name: "Exact-Match Miss",
        symptom: "A search for error code E-4012 returns pages about similar errors.",
        counter: "hybrid",
        note: "Embeddings capture meaning and blur rare exact strings: codes, names, version numbers. Keyword search catches those. Hybrid search merges both result lists.",
      },
      {
        id: "noisy-topk",
        name: "Noisy Top-k",
        symptom: "The right passage is retrieved at rank 14, but only the top 5 reach the model.",
        counter: "rerank",
        note: "Fast vector search is good at recall and rough at ordering. A cross-encoder reranker reads the query and each candidate together, and puts the best ones first.",
        source: arxiv("2004.12832", "ColBERT: Efficient and Effective Passage Search"),
      },
    ],
    terminals: [
      {
        q: "What does an embedding model produce?",
        options: ["A vector, so that texts with similar meaning are close together", "A summary of the text", "A list of keywords", "A prompt for another model"],
        answer: 0,
        explain: "Embeddings map text to vectors. Search finds the stored vectors nearest to the query's vector.",
        source: arxiv("1908.10084", "Sentence-BERT"),
      },
      {
        q: "Why not paste every document into a long-context prompt?",
        options: ["It costs more, it is slower, and models can miss facts in the middle", "Models refuse long prompts", "Long prompts are not allowed by any API", "Documents lose their formatting"],
        answer: 0,
        explain: "Long contexts help, but every token costs time and money, and recall drops for facts buried in the middle of a long input.",
        source: arxiv("2307.03172", "Lost in the Middle: How Language Models Use Long Contexts"),
      },
      {
        q: "Which metric checks retrieval on its own, before generation?",
        options: ["Recall@k: is the right passage in the top k?", "BLEU of the final answer", "Tokens per second", "The model's temperature"],
        answer: 0,
        explain: "If the right passage never reaches the model, no prompt can fix the answer. Measure retrieval and generation separately.",
      },
      {
        q: "What does a cross-encoder reranker do?",
        options: ["Scores each query and passage pair together", "Embeds every document again", "Translates the query", "Removes duplicate documents"],
        answer: 0,
        explain: "It reads query and passage jointly, which is more accurate and slower. That is why it runs on a short candidate list only.",
      },
      {
        q: "Prices changed yesterday, and the assistant still quotes old ones. Most likely cause?",
        options: ["The index was not refreshed with the updated documents", "The model is too small", "The temperature is too low", "The prompt is too short"],
        answer: 0,
        explain: "A RAG system is only as fresh as its index. Re-embed and re-index documents when they change.",
      },
      {
        q: "Why ask the model to cite the passages it used?",
        options: ["People and evals can check each claim against its source", "Citations make answers shorter", "It stops all hallucinations", "Search engines require it"],
        answer: 0,
        explain: "Citations make answers checkable. They do not guarantee correctness, but they make wrong answers easy to spot.",
      },
    ],
    boss: {
      name: "The Stale Oracle",
      intro: "A help-centre assistant that answers every question, from memory and from the wrong pages.",
      phases: [
        { symptom: "It describes a refund policy your company never had.", counter: "grounding", taunt: "I just know these things." },
        { symptom: "Searching for part number XR-220 returns XR-200 and XR-2200.", counter: "hybrid", taunt: "Close enough!" },
        { symptom: "The answer is in the documents, ranked 17th of 20.", counter: "rerank", taunt: "It's in there somewhere." },
      ],
      outro: "Good RAG is mostly good search: the right chunks, found by the right method, in the right order.",
    },
  });
})();
