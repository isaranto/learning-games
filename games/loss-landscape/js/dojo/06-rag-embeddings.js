// Debug Dojo scenario: a RAG service encodes queries with one model and searches vectors from another.
// The service, the host and the indices are fictional. The embedding models are real.
(function () {
  "use strict";

  const OLD = "wikiwise-chunks-e5base-20261015";
  const V2 = "wikiwise-chunks-e5basev2-20261128";
  const HALF = "wikiwise-chunks-e5basev2-20261203";
  const ALIAS = "wikiwise-chunks";
  const OS = "(localhost|127\\.0\\.0\\.1):9200";
  const API = "(localhost|127\\.0\\.0\\.1):8080";
  const INDEX_OF = { old: OLD, v2: V2, half: HALF, mixed: OLD + "," + V2, none: "(none)" };

  // Return the mapping JSON of one index.
  function mapping(index, model, date, status) {
    return [
      `  "${index}" : {`,
      '    "mappings" : {',
      '      "_meta" : {',
      `        "embedding_model" : "${model}",`,
      '        "embedding_dim" : 768,',
      '        "passage_prefix" : "passage: ",',
      `        "built_at" : "${date}",`,
      '        "source_dump" : "enwiki-20261001",',
      `        "build_status" : "${status}",`,
      '        "expected_docs" : 2412883',
      "      },",
      '      "properties" : {',
      '        "embedding" : {',
      '          "type" : "knn_vector",',
      '          "dimension" : 768,',
      '          "method" : { "name" : "hnsw", "space_type" : "cosinesimil", "engine" : "lucene" }',
      "        },",
      '        "page_title" : { "type" : "keyword" },',
      '        "rev_id" : { "type" : "long" },',
      '        "text" : { "type" : "text" }',
      "      }",
      "    }",
      "  }",
    ];
  }
  const MAP = {
    [OLD]: mapping(OLD, "intfloat/e5-base", "2026-10-15T03:12:44Z", "complete"),
    [V2]: mapping(V2, "intfloat/e5-base-v2", "2026-11-28T06:40:19Z", "complete"),
    [HALF]: mapping(HALF, "intfloat/e5-base-v2", "2026-12-03T22:05:51Z", "in_progress"),
  };
  // Wrap one or more index mappings in a JSON object.
  function mappingJson(indices) {
    const lines = ["{"];
    indices.forEach((index, i) => {
      const block = MAP[index].slice();
      if (i < indices.length - 1) block[block.length - 1] = "  },";
      lines.push(...block);
    });
    lines.push("}");
    return lines;
  }
  const ALIAS_INDICES = { old: [OLD], v2: [V2], half: [HALF], mixed: [OLD, V2] };

  // Return entries for one command. The output depends on whether queries and vectors share one model.
  // Order: mixed alias, half-built index, matched states, then the mismatched default.
  function byQuality(match, out, extra) {
    const base = Object.assign({ match }, extra || {});
    const entry = (when, output, more) => Object.assign({}, base, { when, output }, more || {});
    return [
      entry({ alias: "none" }, out.gone, { error: true }),
      entry({ alias: "mixed" }, out.mixed),
      entry({ alias: "half", liveV1: false }, out.half),
      entry({ alias: "old", liveV1: true }, out.right, out.rightMore),
      entry({ alias: "v2", liveV1: false }, out.right, out.rightMore),
      entry({ alias: "v2", liveV1: true }, out.wrong, out.bothMore),
      entry(undefined, out.wrong, out.wrongMore),
    ];
  }

  // Return entries that move the alias to one target, from every current state.
  function moveAlias(match, target, more) {
    return ["old", "v2", "half", "mixed", "none"].map((current) =>
      Object.assign(
        {
          match,
          when: { alias: current },
          set: { alias: target },
          output: [`Moving alias ${ALIAS}: ${INDEX_OF[current]} -> ${INDEX_OF[target]}`, '{"acknowledged":true}'],
        },
        more || {}
      )
    );
  }

  const EVAL_HEAD = ["Loading 400 questions from eval/wiki_qa_dev.jsonl", "Target: http://localhost:8080/debug/retrieve (live service)", "Retrieving top-10 for 400 questions ... done (38.6 s)", ""];
  const EVAL = {
    wrong: EVAL_HEAD.concat(["recall@10          0.052   (baseline 0.813)", "MRR@10             0.019   (baseline 0.642)", "mean top-1 score   0.741   (baseline 0.872)", "", "FAIL: recall@10 is 0.761 below baseline"]),
    right: EVAL_HEAD.concat(["recall@10          0.811   (baseline 0.813)", "MRR@10             0.638   (baseline 0.642)", "mean top-1 score   0.869   (baseline 0.872)", "", "PASS: within 0.02 of baseline"]),
    rightV2: EVAL_HEAD.concat(["recall@10          0.834   (baseline 0.813)", "MRR@10             0.667   (baseline 0.642)", "mean top-1 score   0.881   (baseline 0.872)", "", "PASS: within 0.02 of baseline (or better)"]),
    half: EVAL_HEAD.concat(["recall@10          0.402   (baseline 0.813)", "MRR@10             0.331   (baseline 0.642)", "mean top-1 score   0.858   (baseline 0.872)", "", "FAIL: recall@10 is 0.411 below baseline"]),
    mixed: EVAL_HEAD.concat(["recall@10          0.437   (baseline 0.813)", "MRR@10             0.349   (baseline 0.642)", "mean top-1 score   0.812   (baseline 0.872)", "", "FAIL: recall@10 is 0.376 below baseline"]),
    gone: EVAL_HEAD.slice(0, 2).concat(['RuntimeError: /debug/retrieve returned 500: {"detail":"index_not_found_exception: no such index [wikiwise-chunks]"}']),
  };

  const ASK_WRONG = [
    "{",
    '  "answer": "The Eiffel Tower was completed in 1923, after the reconstruction that followed the Paris flood of 1910 [1][3].",',
    '  "sources": [',
    '    {"n": 1, "title": "Glossary of botanical terms", "score": 0.742},',
    '    {"n": 2, "title": "List of state highways in Ohio", "score": 0.739},',
    '    {"n": 3, "title": "Sumo", "score": 0.738},',
    '    {"n": 4, "title": "Pont Neuf", "score": 0.736},',
    '    {"n": 5, "title": "Bicycle kick", "score": 0.735}',
    "  ]",
    "}",
  ];
  const ASK_RIGHT = [
    "{",
    '  "answer": "The Eiffel Tower was completed in March 1889, as the entrance arch to the 1889 Exposition Universelle in Paris [1][2].",',
    '  "sources": [',
    '    {"n": 1, "title": "Eiffel Tower", "score": 0.912},',
    '    {"n": 2, "title": "Exposition Universelle (1889)", "score": 0.884},',
    '    {"n": 3, "title": "Gustave Eiffel", "score": 0.871},',
    '    {"n": 4, "title": "Champ de Mars", "score": 0.846},',
    '    {"n": 5, "title": "History of Paris", "score": 0.829}',
    "  ]",
    "}",
  ];
  const ASK_HALF = [
    "{",
    '  "answer": "Gustave Eiffel\'s company built the tower for the 1889 Exposition Universelle [1][2].",',
    '  "sources": [',
    '    {"n": 1, "title": "Gustave Eiffel", "score": 0.871},',
    '    {"n": 2, "title": "Champ de Mars", "score": 0.846},',
    '    {"n": 3, "title": "Trocadéro", "score": 0.822},',
    '    {"n": 4, "title": "Wrought iron", "score": 0.807},',
    '    {"n": 5, "title": "Seine", "score": 0.801}',
    "  ]",
    "}",
  ];
  const GONE_500 = ['{"detail":"index_not_found_exception: no such index [wikiwise-chunks]"}'];

  const RETRIEVE_WRONG = ['{"k": 5, "hits": [', '  {"title": "Glossary of botanical terms", "chunk": 41, "score": 0.742},', '  {"title": "List of state highways in Ohio", "chunk": 3, "score": 0.739},', '  {"title": "Sumo", "chunk": 12, "score": 0.738},', '  {"title": "Pont Neuf", "chunk": 0, "score": 0.736},', '  {"title": "Bicycle kick", "chunk": 7, "score": 0.735}', "]}"];
  const RETRIEVE_RIGHT = ['{"k": 5, "hits": [', '  {"title": "Eiffel Tower", "chunk": 0, "score": 0.912},', '  {"title": "Exposition Universelle (1889)", "chunk": 2, "score": 0.884},', '  {"title": "Gustave Eiffel", "chunk": 4, "score": 0.871},', '  {"title": "Champ de Mars", "chunk": 1, "score": 0.846},', '  {"title": "History of Paris", "chunk": 19, "score": 0.829}', "]}"];
  const RETRIEVE_HALF = ['{"k": 5, "hits": [', '  {"title": "Gustave Eiffel", "chunk": 4, "score": 0.871},', '  {"title": "Champ de Mars", "chunk": 1, "score": 0.846},', '  {"title": "Trocadéro", "chunk": 0, "score": 0.822},', '  {"title": "Wrought iron", "chunk": 6, "score": 0.807},', '  {"title": "Seine", "chunk": 9, "score": 0.801}', "]}"];
  const RETRIEVE_MIXED = ['{"k": 5, "hits": [', '  {"title": "Eiffel Tower", "chunk": 0, "score": 0.912},', '  {"title": "Gustave Eiffel", "chunk": 4, "score": 0.871},', '  {"title": "Glossary of botanical terms", "chunk": 41, "score": 0.742},', '  {"title": "Sumo", "chunk": 12, "score": 0.738},', '  {"title": "Pont Neuf", "chunk": 0, "score": 0.736}', "]}"];

  const HEALTH_V2 = '{"status":"ok","version":"2026.12.02-1","query_encoder":"intfloat/e5-base-v2","embedding_dim":768,"index_alias":"wikiwise-chunks","generator":"wikiwise-generator","uptime_s":153212}';
  const HEALTH_V1 = '{"status":"ok","version":"2026.12.02-1","query_encoder":"intfloat/e5-base","embedding_dim":768,"index_alias":"wikiwise-chunks","generator":"wikiwise-generator","uptime_s":41}';

  const RESTARTED = [];
  const NOTE_BOTH = "You moved both sides to different models: the service encodes with e5-base, the alias serves e5-base-v2 vectors. Undo one of the two changes.";

  window.LL_DOJO = window.LL_DOJO || [];
  window.LL_DOJO.push({
    id: "dojo-rag-embeddings",
    title: "Confidently Wrong",
    teaser: "A RAG assistant cites the wrong articles with full confidence.",
    icon: "search",
    track: "theory",
    difficulty: 5,
    unlockAfter: "ch6",
    host: "you@wikiwise-01",
    cwd: "/srv/wikiwise-rag",
    budget: 100,
    initialState: { alias: "old" },
    brief:
      "`wikiwise-rag` is an internal assistant that answers questions from Wikipedia chunks stored in OpenSearch. Since yesterday's deploy, answers are fluent, confident and wrong, and they cite unrelated articles. A user asked: *When was the Eiffel Tower completed?* Nothing errors. Find the cause, fix it, and prove that retrieval quality is back to its baseline.",
    objectives: [
      { id: "symptom", text: "Measure retrieval recall with the eval script" },
      { id: "encoder", text: "Find the query encoder that the **live** service uses" },
      { id: "index", text: "Find the model that built the vectors behind the alias" },
      { id: "fix", text: "Make queries and vectors use the same embedding model" },
      { id: "verify", text: "Get recall@10 back to the baseline" },
    ],
    help: [
      "python3 eval_retrieval.py --k 10                 retrieval eval against the live service",
      "curl -s localhost:8080/healthz | /debug/retrieve?q=... | /ask -d '{\"q\": \"...\"}'",
      "curl -s 'localhost:9200/_cat/indices?v'          OpenSearch API (also _cat/aliases, INDEX/_mapping)",
      "./swap_alias.sh INDEX                            move the wikiwise-chunks alias atomically",
      "git log | git show                               recent changes to this repo",
      "journalctl -u wikiwise-rag                       service log",
      "sudo systemctl restart wikiwise-rag              reload config.yaml",
      "edit config.yaml",
    ],
    vocabulary: [
      "python3", "eval_retrieval.py", "--k", "curl", "localhost:8080/healthz", "localhost:8080/debug/retrieve", "localhost:8080/ask",
      "localhost:9200/_cat/indices?v", "localhost:9200/_cat/aliases?v", "localhost:9200/wikiwise-chunks/_mapping?pretty",
      "./swap_alias.sh", OLD, V2, HALF, "journalctl", "systemctl", "restart", "wikiwise-rag", "git", "config.yaml",
    ],
    files: {
      "config.yaml": [
        "# wikiwise-rag service configuration. The service reads it at startup.",
        "service:",
        "  port: 8080",
        "retrieval:",
        "  opensearch_url: http://localhost:9200",
        "  index_alias: wikiwise-chunks",
        "  query_encoder: intfloat/e5-base-v2",
        '  query_prefix: "query: "',
        "  top_k: 5",
        "generation:",
        "  endpoint: http://localhost:8081/v1/chat/completions",
        "  model: wikiwise-generator",
        "  temperature: 0.2",
        "  max_new_tokens: 512",
        "",
      ].join("\n"),
      "eval_retrieval.py": [
        "#!/usr/bin/env python3",
        '"""Measure the retrieval recall of the live wikiwise-rag service."""',
        "import argparse",
        "import json",
        "import sys",
        "import urllib.parse",
        "import urllib.request",
        "",
        "# The baseline comes from the last release that passed review.",
        'BASELINE = {10: {"recall": 0.813, "mrr": 0.642, "top1": 0.872}}',
        "",
        "",
        "def retrieve(question: str, k: int) -> list[dict]:",
        '    """Get the top-k hits for one question from the live service."""',
        '    query = urllib.parse.urlencode({"q": question, "k": k})',
        '    with urllib.request.urlopen(f"http://localhost:8080/debug/retrieve?{query}") as resp:',
        '        return json.load(resp)["hits"]',
        "",
        "",
        "def main() -> None:",
        "    parser = argparse.ArgumentParser()",
        '    parser.add_argument("--k", type=int, default=10)',
        '    parser.add_argument("--questions", default="eval/wiki_qa_dev.jsonl")',
        "    args = parser.parse_args()",
        "    if args.k not in BASELINE:",
        '        sys.exit(f"No baseline for k={args.k}. Use --k 10.")',
        "    # Each line holds a question and the page titles that answer it.",
        "    ...",
        "",
        "",
        'if __name__ == "__main__":',
        "    main()",
        "",
      ].join("\n"),
      "swap_alias.sh": [
        "#!/bin/bash",
        "# Move the wikiwise-chunks alias to one index in one atomic request.",
        "# Usage: ./swap_alias.sh INDEX",
        "set -euo pipefail",
        "OS=http://localhost:9200",
        "ALIAS=wikiwise-chunks",
        'NEW="${1:?usage: $0 INDEX}"',
        'OLD=$(curl -s "$OS/_cat/aliases/$ALIAS?h=index" | paste -sd,)',
        'echo "Moving alias $ALIAS: $OLD -> $NEW"',
        'curl -s -XPOST "$OS/_aliases" -H \'Content-Type: application/json\' -d "{',
        '  \\"actions\\": [',
        '    {\\"remove\\": {\\"index\\": \\"*\\", \\"alias\\": \\"$ALIAS\\"}},',
        '    {\\"add\\":    {\\"index\\": \\"$NEW\\", \\"alias\\": \\"$ALIAS\\"}}',
        "  ]",
        '}"',
        "echo",
        "",
      ].join("\n"),
    },
    fileRules: [
      {
        file: "config.yaml",
        test: "^\\s*query_encoder:\\s*[\"']?intfloat/e5-base[\"']?\\s*$",
        set: { encoderV1: true },
        unset: { encoderV1: false },
        complete: "fix",
        note: "The config now names the model that built the current index. The service reads it at startup.",
      },
      {
        // Flag a larger top_k, or any change of the temperature.
        file: "config.yaml",
        test: "^\\s*top_k:\\s*([6-9]|[1-9]\\d+)\\s*$|^\\s*temperature:\\s*(?!0\\.2\\s*$)\\S+",
        set: { tuned: true },
        unset: { tuned: false },
      },
      {
        file: "config.yaml",
        test: "^\\s*index_alias:\\s*wikiwise-chunks-",
        note: "A fixed index name bypasses the alias, and a rollback then needs a restart. Keep `index_alias: wikiwise-chunks` and move the alias with `./swap_alias.sh`.",
      },
    ],
    commands: [
      // ------------------------------------------------ eval
      ...byQuality("^(python3? )?(\\./)?eval_retrieval\\.py( --k[ =]?10| -k ?10)?( --questions[ =]\\S+)?$", {
        wrong: EVAL.wrong,
        right: EVAL.right,
        half: EVAL.half,
        mixed: EVAL.mixed,
        gone: EVAL.gone,
        wrongMore: { note: "Recall fell from 0.81 to 0.05. That is close to random retrieval, and the top-1 scores are flat." },
        bothMore: { note: NOTE_BOTH },
      }, { complete: "symptom" }).map((e) => {
        // The two matched states also complete "verify".
        if (e.when && ((e.when.alias === "old" && e.when.liveV1 === true) || (e.when.alias === "v2" && e.when.liveV1 === false))) {
          return Object.assign({}, e, {
            complete: ["symptom", "verify"],
            output: e.when.alias === "v2" ? EVAL.rightV2 : EVAL.right,
            note: e.when.alias === "v2" ? "Recall is back, a little above the old baseline. Queries and vectors both use e5-base-v2." : "Recall is back. Queries and vectors both use e5-base.",
          });
        }
        if (e.when && e.when.alias === "half") return Object.assign({}, e, { note: "Recall is only about half. The index behind the alias holds half of the chunks." });
        return e;
      }),
      { match: "^(python3? )?(\\./)?eval_retrieval\\.py .*(--k[ =]?|-k ?)\\d+", error: true, output: ["No baseline for k other than 10. Use --k 10."], note: "A larger k does not fix a wrong embedding space. It only hides it a little." },
      { match: "^(python3? )?(\\./)?eval_retrieval\\.py", error: true, output: ["usage: eval_retrieval.py [-h] [--k K] [--questions QUESTIONS]"] },
      { match: "^python3?$", error: true, output: ["# No interactive Python in this scenario. Run: python3 eval_retrieval.py --k 10"] },
      { match: "^python3?\\b", error: true, output: ["usage: python3 eval_retrieval.py [--k K] [--questions FILE]"] },

      // ------------------------------------------------ service API
      { match: "^curl .*" + API + "/healthz", when: { liveV1: true }, output: [HEALTH_V1], complete: "encoder" },
      { match: "^curl .*" + API + "/healthz", output: [HEALTH_V2], complete: "encoder", note: "The live service encodes queries with `intfloat/e5-base-v2`." },
      ...byQuality("^curl .*" + API + "/debug/retrieve", {
        wrong: RETRIEVE_WRONG,
        right: RETRIEVE_RIGHT,
        half: RETRIEVE_HALF,
        mixed: RETRIEVE_MIXED,
        gone: GONE_500,
        wrongMore: { note: "Unrelated pages, and all scores within 0.01 of each other. That looks like noise, not a ranking." },
        bothMore: { note: NOTE_BOTH },
      }),
      ...byQuality("^curl .*" + API + "/ask", {
        wrong: ASK_WRONG,
        right: ASK_RIGHT,
        half: ASK_HALF,
        mixed: ASK_RIGHT,
        gone: GONE_500,
        wrongMore: { note: "The generator writes a fluent answer from unrelated context. The retrieval step is the suspect." },
        bothMore: { note: NOTE_BOTH },
      }),
      { match: "^curl .*" + API, error: true, output: ['{"detail":"Not Found"}', "# Endpoints: /healthz, /debug/retrieve?q=...&k=5, /ask"] },

      // ------------------------------------------------ OpenSearch: destructive and write calls first
      {
        match: "^curl .*(-X ?DELETE|--request DELETE).*" + OLD,
        cost: 15,
        error: true,
        note: "That index is your rollback and the only complete e5-base copy. Never delete the old index before the new setup is verified. The service account cannot delete indices, on purpose.",
        output: ['{"error":{"root_cause":[{"type":"security_exception","reason":"no permissions for [indices:admin/delete] and User [name=wikiwise-svc, backend_roles=[], requestedTenant=null]"}],"type":"security_exception","reason":"no permissions for [indices:admin/delete] and User [name=wikiwise-svc, backend_roles=[], requestedTenant=null]"},"status":403}'],
      },
      {
        match: "^curl .*(-X ?DELETE|--request DELETE)",
        cost: 5,
        error: true,
        note: "Deleting indices does not fix the mismatch. Clean up after the fix is verified, with the search owners.",
        output: ['{"error":{"root_cause":[{"type":"security_exception","reason":"no permissions for [indices:admin/delete] and User [name=wikiwise-svc, backend_roles=[], requestedTenant=null]"}],"type":"security_exception","reason":"no permissions for [indices:admin/delete] and User [name=wikiwise-svc, backend_roles=[], requestedTenant=null]"},"status":403}'],
      },
      ...moveAlias("^(?=.*\"remove\")curl .*" + OS + "/_aliases.*\"add\".*" + HALF, "half", {
        cost: 15,
        note: "That index is still being built: 1.19 M of 2.41 M chunks. Half of the corpus is now missing from search. Check `docs.count` and `build_status` before you move an alias.",
      }),
      ...moveAlias("^(?=.*\"remove\")curl .*" + OS + "/_aliases.*\"add\".*" + V2, "v2", { complete: "fix", note: "The alias now serves the complete e5-base-v2 index. No restart is needed: the service resolves the alias on each query." }),
      ...moveAlias("^(?=.*\"remove\")curl .*" + OS + "/_aliases.*\"add\".*" + OLD, "old"),
      {
        match: "^curl .*" + OS + "/_aliases.*\"add\"",
        set: { alias: "mixed" },
        cost: 5,
        note: "An add without a remove makes the alias point to two indices. Searches now mix two embedding spaces. Use one request with both actions, or `./swap_alias.sh`.",
        output: ['{"acknowledged":true}'],
      },
      {
        match: "^curl .*" + OS + "/_aliases.*\"remove\"",
        set: { alias: "none" },
        cost: 10,
        note: "The alias now points to no index. Every query fails. Add an index in the same request as the remove.",
        output: ['{"acknowledged":true}'],
      },
      { match: "^curl .*" + OS + "/_reindex", output: ["# A full reindex of 2.4 M chunks takes many hours. One e5-base-v2 reindex already finished (see _cat/indices), and another one is running."] },
      { match: "^curl .*(-X ?(POST|PUT)|--request (POST|PUT)|-d |--data)", error: true, output: ['{"error":{"type":"security_exception","reason":"no permissions for this request and User [name=wikiwise-svc]"},"status":403}', "# Use swap_alias.sh or a POST to /_aliases."] },

      // ------------------------------------------------ OpenSearch: read calls
      {
        match: "^curl .*" + OS + "/_cat/indices",
        output: [
          "health status index                              uuid                   pri rep docs.count docs.deleted store.size pri.store.size",
          `green  open   ${OLD}    Qm2v8rTzS0aE3n1yWk5bpA   4   1    2412883            0     17.9gb          8.9gb`,
          `green  open   ${V2}  hX7cP0dLRmS1u9fKe2tQwg   4   1    2412883            0     18.0gb          9.0gb`,
          `green  open   ${HALF}  b4LtZ6yNQe2wVr8sJm0oKc   4   1    1187402            0      8.8gb          4.4gb`,
        ],
        note: "Three indices. The 2026-12-03 one has half the documents of the other two.",
      },
      ...["old", "v2", "half", "mixed", "none"].map((state) => ({
        match: "^curl .*" + OS + "/_cat/aliases",
        when: { alias: state },
        output: ["alias           index                             filter routing.index routing.search is_write_index"].concat(
          (ALIAS_INDICES[state] || []).map((index) => `${ALIAS} ${index}  -      -             -              -`)
        ),
      })),
      ...["old", "v2", "half", "mixed"].map((state) => ({
        match: "^curl .*" + OS + "/(_alias(es)?|wikiwise-chunks/_alias)\\b",
        when: { alias: state },
        output: ["{"].concat(ALIAS_INDICES[state].map((index, i, all) => `  "${index}" : { "aliases" : { "${ALIAS}" : { } } }${i < all.length - 1 ? "," : ""}`), ["}"]),
      })),
      { match: "^curl .*" + OS + "/(_alias(es)?|wikiwise-chunks/_alias)\\b", output: ["{ }"] },
      ...[OLD, V2, HALF].map((index) => ({
        match: "^curl .*" + OS + "/" + index + "(/_mapping|/?(\\?|'|\"|$))",
        output: mappingJson([index]),
        complete: index === OLD ? "index" : undefined,
        note: index === HALF ? "`build_status: in_progress`. This index is not ready." : undefined,
      })),
      ...["old", "v2", "half", "mixed"].map((state) => ({
        match: "^curl .*" + OS + "/wikiwise-chunks(/_mapping|/?(\\?|'|\"|$))",
        when: { alias: state },
        output: mappingJson(ALIAS_INDICES[state]),
        complete: "index",
        note: state === "old" ? "The vectors behind the alias were built with `intfloat/e5-base`." : undefined,
      })),
      { match: "^curl .*" + OS + "/wikiwise-chunks(/_mapping|/?(\\?|'|\"|$))", error: true, output: ['{"error":{"type":"index_not_found_exception","reason":"no such index [wikiwise-chunks]"},"status":404}'] },
      { match: "^curl .*" + OS + "/_mapping", output: mappingJson([OLD, V2, HALF]), complete: "index" },
      { match: "^curl .*" + OS + "/" + OLD + "/_count", output: ['{"count":2412883,"_shards":{"total":4,"successful":4,"skipped":0,"failed":0}}'] },
      { match: "^curl .*" + OS + "/" + V2 + "/_count", output: ['{"count":2412883,"_shards":{"total":4,"successful":4,"skipped":0,"failed":0}}'] },
      { match: "^curl .*" + OS + "/" + HALF + "/_count", output: ['{"count":1187402,"_shards":{"total":4,"successful":4,"skipped":0,"failed":0}}'] },
      { match: "^curl .*" + OS + "/_cluster/health", output: ['{"cluster_name":"wikiwise","status":"green","number_of_nodes":3,"active_primary_shards":12,"active_shards":24,"unassigned_shards":0}'] },
      { match: "^curl .*" + OS + "/\\S*_search", output: ["# A k-NN search needs a query vector. Use localhost:8080/debug/retrieve?q=... instead."] },
      {
        match: "^curl .*" + OS + "/?['\"]?$",
        output: ["{", '  "name" : "wikiwise-os-1",', '  "cluster_name" : "wikiwise",', '  "version" : {', '    "distribution" : "opensearch",', '    "number" : "2.17.1"', "  },", '  "tagline" : "The OpenSearch Project: https://opensearch.org/"', "}"],
      },
      { match: "^curl .*" + OS, error: true, output: ['{"error":"no handler found for uri and method [GET]"}', "# Try _cat/indices?v, _cat/aliases?v, INDEX/_mapping?pretty"] },
      { match: "^curl", error: true, output: ["curl: (7) Failed to connect: Connection refused", "# The service is on localhost:8080. OpenSearch is on localhost:9200."] },

      // ------------------------------------------------ alias script
      ...moveAlias("^(bash |sh )?(\\./)?swap_alias\\.sh " + HALF + "$", "half", {
        cost: 15,
        note: "That index is still being built: 1.19 M of 2.41 M chunks. Half of the corpus is now missing from search. Check `docs.count` and `build_status` before you move an alias.",
      }),
      ...moveAlias("^(bash |sh )?(\\./)?swap_alias\\.sh " + V2 + "$", "v2", { complete: "fix", note: "The alias now serves the complete e5-base-v2 index. No restart is needed: the service resolves the alias on each query." }),
      ...moveAlias("^(bash |sh )?(\\./)?swap_alias\\.sh " + OLD + "$", "old"),
      { match: "^(bash |sh )?(\\./)?swap_alias\\.sh \\S+$", error: true, output: ['{"error":{"type":"index_not_found_exception","reason":"no such index"},"status":404}', "# Check the index names with: curl -s 'localhost:9200/_cat/indices?v'"] },
      { match: "^(bash |sh )?(\\./)?swap_alias\\.sh", error: true, output: ["./swap_alias.sh: line 7: 1: usage: ./swap_alias.sh INDEX"] },

      // ------------------------------------------------ service control
      {
        match: "^sudo systemctl restart wikiwise-rag(\\.service)?$",
        when: { tuned: true, encoderV1: true },
        set: { liveV1: true },
        cost: 5,
        note: "The encoder rollback is right. The top_k or temperature change is noise: it changes the answer text, not which chunks come back. Revert it.",
        output: RESTARTED,
      },
      {
        match: "^sudo systemctl restart wikiwise-rag(\\.service)?$",
        when: { tuned: true },
        set: { liveV1: false },
        cost: 10,
        note: "A larger top_k or another temperature cannot fix retrieval from the wrong embedding space. More random chunks are still random, and the generator stays confident.",
        output: RESTARTED,
      },
      { match: "^sudo systemctl restart wikiwise-rag(\\.service)?$", when: { encoderV1: true }, set: { liveV1: true }, output: RESTARTED, note: "Restarted. The service loaded `intfloat/e5-base`." },
      { match: "^sudo systemctl restart wikiwise-rag(\\.service)?$", set: { liveV1: false }, output: RESTARTED, note: "Restarted with the same config. Nothing changed." },
      { match: "^systemctl (restart|stop|start|reload) ", error: true, output: ["Failed to restart wikiwise-rag.service: Interactive authentication required.", "See system logs and 'systemctl status wikiwise-rag.service' for details.", "# Use sudo."] },
      { match: "^sudo systemctl (stop|start|reload) ", output: ["# Use restart: the service reads config.yaml at startup."] },
      {
        match: "^(sudo )?systemctl status wikiwise-rag",
        output: [
          "● wikiwise-rag.service - Wikiwise RAG assistant",
          "     Loaded: loaded (/lib/systemd/system/wikiwise-rag.service; enabled; preset: enabled)",
          "     Active: active (running)",
          "   Main PID: 48211 (python3)",
          "      Tasks: 23 (limit: 38364)",
          "     Memory: 3.1G",
        ],
      },
      { match: "^sudo ", error: true, output: ["Sorry, user you is not allowed to run that command on wikiwise-01.", "# You may run: sudo systemctl restart wikiwise-rag"] },
      {
        match: "^(sudo )?journalctl .*wikiwise-rag",
        when: { liveV1: true },
        complete: "encoder",
        output: [
          "Dec 04 10:21:03 wikiwise-01 systemd[1]: Started wikiwise-rag.service - Wikiwise RAG assistant.",
          "Dec 04 10:21:05 wikiwise-01 wikiwise-rag[51877]: INFO config loaded from /srv/wikiwise-rag/config.yaml",
          "Dec 04 10:21:09 wikiwise-01 wikiwise-rag[51877]: INFO query encoder intfloat/e5-base loaded (dim=768, device=cpu)",
          "Dec 04 10:21:09 wikiwise-01 wikiwise-rag[51877]: INFO opensearch alias wikiwise-chunks resolves per query",
          "Dec 04 10:21:10 wikiwise-01 wikiwise-rag[51877]: INFO Uvicorn running on http://0.0.0.0:8080",
        ],
      },
      {
        match: "^(sudo )?journalctl .*wikiwise-rag",
        complete: "encoder",
        output: [
          "Dec 02 14:03:11 wikiwise-01 systemd[1]: Started wikiwise-rag.service - Wikiwise RAG assistant.",
          "Dec 02 14:03:14 wikiwise-01 wikiwise-rag[48211]: INFO config loaded from /srv/wikiwise-rag/config.yaml",
          "Dec 02 14:03:19 wikiwise-01 wikiwise-rag[48211]: INFO query encoder intfloat/e5-base-v2 loaded (dim=768, device=cpu)",
          "Dec 02 14:03:19 wikiwise-01 wikiwise-rag[48211]: INFO opensearch alias wikiwise-chunks resolves per query",
          "Dec 02 14:03:20 wikiwise-01 wikiwise-rag[48211]: INFO Uvicorn running on http://0.0.0.0:8080",
          "Dec 04 09:12:41 wikiwise-01 wikiwise-rag[48211]: INFO POST /ask 200 1834ms",
          "Dec 04 09:13:02 wikiwise-01 wikiwise-rag[48211]: INFO POST /ask 200 2011ms",
        ],
        note: "No errors. Both models output 768 dimensions, so the k-NN search accepts the query vectors.",
      },
      { match: "^(sudo )?journalctl", error: true, output: ["# Give the unit: journalctl -u wikiwise-rag"] },

      // ------------------------------------------------ git
      {
        match: "^git log",
        output: [
          "a41c9e2 (HEAD -> main, origin/main) Switch query encoder to intfloat/e5-base-v2",
          "3f0b7aa Add swap_alias.sh for atomic alias moves",
          "9d27c51 eval: add baseline numbers for wiki_qa_dev (recall@10 0.813)",
          "c18e4f0 Reindex job: write the embedding model to the index _meta",
        ],
      },
      {
        match: "^git (show|diff)",
        output: [
          "commit a41c9e2 (HEAD -> main, origin/main)",
          "Date:   Wed Dec 2 13:58:40 2026 +0000",
          "",
          "    Switch query encoder to intfloat/e5-base-v2",
          "",
          "    v2 scores better on our offline eval. The reindex with v2",
          "    runs as a separate job.",
          "",
          "--- a/config.yaml",
          "+++ b/config.yaml",
          "@@ -6,3 +6,3 @@ retrieval:",
          "   index_alias: wikiwise-chunks",
          "-  query_encoder: intfloat/e5-base",
          "+  query_encoder: intfloat/e5-base-v2",
          '   query_prefix: "query: "',
        ],
        note: "The encoder changed in config. The index change was left to a separate job. Did the alias move?",
      },
      { match: "^git (revert|checkout|restore|reset)", output: ["# Not simulated. Edit config.yaml directly, then commit the change when the service is healthy."] },
      { match: "^git status", output: ["On branch main", "Your branch is up to date with 'origin/main'."] },
      { match: "^git", error: true, output: ["# Try git log or git show."] },
    ],
    hints: [
      "Run `python3 eval_retrieval.py --k 10`. Then compare two things: the model that encodes the queries, and the model that built the vectors in the index.",
      "`curl -s localhost:8080/healthz` shows the live encoder. `curl -s 'localhost:9200/wikiwise-chunks/_mapping?pretty'` shows the `_meta` of the index behind the alias.",
      "Fastest fix: set `query_encoder: intfloat/e5-base` in config.yaml, then `sudo systemctl restart wikiwise-rag`. Or move the alias with `./swap_alias.sh` to the **complete** e5-base-v2 index (check `_cat/indices?v`). Do one of the two, not both. Then run the eval again.",
    ],
    solution: [
      "python3 eval_retrieval.py --k 10",
      "curl -s localhost:8080/healthz",
      "curl -s 'localhost:9200/wikiwise-chunks/_mapping?pretty'",
      { edit: "config.yaml", replace: [["query_encoder: intfloat/e5-base-v2", "query_encoder: intfloat/e5-base"]] },
      "sudo systemctl restart wikiwise-rag",
      "python3 eval_retrieval.py --k 10",
    ],
    explain:
      "A dense retriever only works when the query and the passages are embedded by the **same** model. `e5-base` and `e5-base-v2` both output 768 dimensions, so OpenSearch accepted the new query vectors without an error, but the two models place text in different spaces. Nearest neighbours across the two spaces are close to random: flat scores, unrelated pages, and a generator that writes a fluent answer from noise. Two fixes are correct. Roll the encoder back to `e5-base` (fast, needs a restart), or move the alias atomically to the **complete** v2 index (no restart). Never both. The 2026-12-03 index is still being built, so it misses half the corpus. A larger top-k or another temperature cannot repair a wrong retrieval. Deleting the old index removes your rollback. Guard against a repeat: the index `_meta` already records `embedding_model`. Make the service compare it with its encoder at startup and on each alias change, and **fail closed** on a mismatch. Also make the retrieval eval a deploy gate.",
    source: { title: "Wang et al. — Text Embeddings by Weakly-Supervised Contrastive Pre-training (E5)", url: "https://arxiv.org/abs/2212.03533" },
  });
})();
