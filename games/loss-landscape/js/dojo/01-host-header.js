// Debug Dojo scenario: an internal Lift Wing call returns 404.
// See README.md for the scenario schema.
(function () {
  "use strict";

  const WT = "https://wikitech.wikimedia.org/wiki/";
  const GOOD_HOST = "enwiki-goodfaith\\.revscoring-editquality-goodfaith\\.wikimedia\\.org";

  const NOT_FOUND = [
    "HTTP/1.1 404 Not Found",
    "date: Fri, 04 Dec 2026 09:41:12 GMT",
    "server: istio-envoy",
    "content-length: 0",
  ];
  const OK = [
    "HTTP/1.1 200 OK",
    "content-length: 112",
    "content-type: application/json; charset=UTF-8",
    "date: Fri, 04 Dec 2026 09:47:30 GMT",
    "server: istio-envoy",
    "x-envoy-upstream-service-time: 287",
    "",
    '{"predictions": {"prediction": true, "probability": {"false": 0.0671, "true": 0.9329}}}',
  ];

  window.LL_DOJO = window.LL_DOJO || [];
  window.LL_DOJO.push({
    id: "dojo-host-header",
    title: "The Wrong Front Door",
    teaser: "An internal client gets `404` from a healthy model.",
    icon: "helm",
    track: "liftwing",
    difficulty: 2,
    unlockAfter: "ch1",
    host: "you@stat1008",
    cwd: "~",
    budget: 100,
    brief:
      "A researcher's script on a stat host scores revisions with `enwiki-goodfaith` on Lift Wing's **internal** endpoint. Every call returns `404`, but the model is healthy. Find out why, fix `client.sh`, and prove it works.",
    objectives: [
      { id: "reproduce", text: "Reproduce the error with `client.sh`" },
      { id: "namespace", text: "Find the Kubernetes namespace of `enwiki-goodfaith`" },
      { id: "fix", text: "Fix the request in `client.sh`" },
      { id: "verify", text: "Get a `200` with a prediction" },
    ],
    help: [
      "bash client.sh                     run the script",
      "curl ...                           call the endpoint yourself",
      "ls ~/deployment-charts/helmfile.d/ml-services",
      "grep -r PATTERN ~/deployment-charts/helmfile.d/ml-services",
      "edit client.sh                     change the script",
    ],
    vocabulary: ["bash", "curl", "client.sh", "input.json", "~/deployment-charts/helmfile.d/ml-services", "enwiki-goodfaith", "-H", "--http1.1"],
    files: {
      "client.sh": [
        "#!/bin/bash",
        "# Score one revision with enwiki-goodfaith on the internal Lift Wing endpoint.",
        'curl -s -i "https://inference.discovery.wmnet:30443/v1/models/enwiki-goodfaith:predict" \\',
        "  -X POST -d @input.json \\",
        '  -H "Host: enwiki-goodfaith.wikimedia.org" \\',
        '  -A "goodfaith-report (you@example.org)" --http1.1',
        "",
      ].join("\n"),
      "input.json": '{ "rev_id": 132421 }\n',
    },
    fileRules: [
      {
        file: "client.sh",
        test: "Host: " + GOOD_HOST,
        set: { fixed: true },
        unset: { fixed: false },
        complete: "fix",
        note: "The Host header now names the isvc and its namespace.",
      },
    ],
    commands: [
      { match: "^(bash |sh |\\./)client\\.sh$", when: { fixed: false }, output: NOT_FOUND, complete: "reproduce" },
      { match: "^(bash |sh |\\./)client\\.sh$", when: { fixed: true }, output: OK, complete: ["reproduce", "verify"] },
      { match: "^curl .*Host: ?" + GOOD_HOST, output: OK, complete: "namespace", note: "Direct call works. Now fix the script too." },
      { match: "^curl .*inference\\.(discovery|svc\\.eqiad)\\.wmnet", output: NOT_FOUND },
      { match: "^curl .*api\\.wikimedia\\.org", output: ["# That is the external API Gateway. This client runs inside production: use the internal endpoint."] },
      { match: "^curl", output: ["curl: (6) Could not resolve host"], error: true },
      {
        match: "^ls .*ml-services/?$",
        output: [
          "article-descriptions  llm  logo-detection  ores-legacy  outlink-topic-model  recommendation-api-ng",
          "revertrisk  revscoring-articlequality  revscoring-draftquality  revscoring-editquality-damaging",
          "revscoring-editquality-goodfaith  revscoring-editquality-reverted  revscoring-articletopic",
        ],
      },
      {
        match: "^grep -[a-zA-Z]*r[a-zA-Z]* .*goodfaith",
        output: [
          "helmfile.d/ml-services/revscoring-editquality-goodfaith/values.yaml:  - name: enwiki-goodfaith",
          "helmfile.d/ml-services/revscoring-editquality-goodfaith/values.yaml:  - name: eswiki-goodfaith",
          "helmfile.d/ml-services/revscoring-editquality-goodfaith/values.yaml:  - name: itwiki-goodfaith",
        ],
        complete: "namespace",
        note: "The folder under ml-services is the Kubernetes namespace.",
      },
      {
        match: "^cat .*revscoring-editquality-goodfaith/values\\.yaml",
        output: ["inference_services:", "  - name: enwiki-goodfaith", "    wiki: en", "  - name: eswiki-goodfaith", "    wiki: es"],
        complete: "namespace",
      },
      { match: "^kube_env", output: ["kube_env: command not found. Use a deployment server for kubectl. Here, read deployment-charts instead."], error: true },
      { match: "^kubectl", output: ["kubectl is not available on stat hosts. Read ~/deployment-charts to find the namespace."], error: true },
    ],
    hints: [
      "All Lift Wing models share one internal endpoint. The Istio gateway picks the model from the `Host` header.",
      "The Host header has the form `<isvc-name>.<namespace>.wikimedia.org`. The namespace is a folder under `helmfile.d/ml-services` in deployment-charts.",
      "Run `grep -r goodfaith ~/deployment-charts/helmfile.d/ml-services`, then `edit client.sh` and fix the Host line.",
    ],
    solution: [
      "bash client.sh",
      "grep -r goodfaith ~/deployment-charts/helmfile.d/ml-services",
      { edit: "client.sh", replace: [["Host: enwiki-goodfaith.wikimedia.org", "Host: enwiki-goodfaith.revscoring-editquality-goodfaith.wikimedia.org"]] },
      "bash client.sh",
    ],
    explain:
      "Lift Wing serves every model behind one internal endpoint, `inference.discovery.wmnet:30443`. Istio routes on the `Host` header, which must be `<isvc>.<namespace>.wikimedia.org`. The namespace equals the folder name under `helmfile.d/ml-services` in deployment-charts. A `404` with `server: istio-envoy` means the gateway found no route; the model was never reached.",
    source: { title: "Wikitech — Machine Learning/LiftWing/Deploy (Test your model)", url: WT + "Machine_Learning/LiftWing/Deploy" },
  });
})();
