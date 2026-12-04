// Debug Dojo scenario: a liveness probe kills a model server before it finishes loading.
// The scenario is fictional. The tools and the workflow follow Wikitech.
(function () {
  "use strict";

  const WT = "https://wikitech.wikimedia.org/wiki/";
  const POD = "article-topic-predictor-00007-deployment-6c9f8b7d5-x2k4q";
  const POD_RE = "article-topic-predictor[\\w-]*";

  window.LL_DOJO = window.LL_DOJO || [];
  window.LL_DOJO.push({
    id: "dojo-crashloop",
    title: "Crash Loop at Startup",
    teaser: "A new model version never becomes ready.",
    icon: "container",
    track: "infra",
    difficulty: 3,
    unlockAfter: "ch1",
    host: "you@deploy",
    cwd: "/srv/deployment-charts/helmfile.d/ml-services/articletopic",
    budget: 100,
    brief:
      "You deployed a new `article-topic` model to **ml-serve-eqiad** (namespace `articletopic`). The new model is larger and takes about **90 s** to load. The new pods never become ready. Find out why, fix the chart values, deploy, and verify.",
    objectives: [
      { id: "status", text: "See the state of the pods" },
      { id: "reason", text: "Find why the container restarts" },
      { id: "fix", text: "Fix `values.yaml`" },
      { id: "deploy", text: "Deploy the fix with helmfile" },
      { id: "verify", text: "See all pods `Running` and ready" },
    ],
    help: [
      "kube_env NAMESPACE CLUSTER         set up kubectl for a namespace",
      "kubectl get pods | isvc            list resources",
      "kubectl describe pod NAME          details and events",
      "kubectl logs NAME [-c CONTAINER] [--previous]",
      "helmfile -e CLUSTER diff | sync    preview or apply the chart",
      "edit values.yaml                   change the chart values",
    ],
    vocabulary: ["kube_env", "kubectl", "get", "pods", "describe", "logs", "--previous", "kserve-container", "helmfile", "ml-serve-eqiad", "diff", "sync", "articletopic", "values.yaml", POD],
    files: {
      "values.yaml": [
        "docker:",
        "  registry: docker-registry.discovery.wmnet/wikimedia",
        "inference_services:",
        "  article-topic:",
        "    predictor:",
        "      image: machinelearning-liftwing-inference-services-topic",
        '      version: "2026-12-03-101512-publish"',
        "      config:",
        "        minReplicas: 2",
        "        maxReplicas: 4",
        "      container:",
        "        resources:",
        '          limits: { cpu: "4", memory: 6Gi }',
        '          requests: { cpu: "4", memory: 6Gi }',
        "        livenessProbe:",
        "          httpGet: { path: /v1/models/article-topic, port: 8080 }",
        "          initialDelaySeconds: 10",
        "          periodSeconds: 10",
        "          failureThreshold: 3",
        "",
      ].join("\n"),
    },
    fileRules: [
      {
        file: "values.yaml",
        // Accept a startup probe, or a liveness delay of at least 95 seconds.
        test: "(startupProbe:)|(initialDelaySeconds:\\s*(9[5-9]|[1-9]\\d{2,}))",
        set: { configFixed: true },
        unset: { configFixed: false, diffed: false },
        complete: "fix",
        note: "The probe now gives the model time to load.",
      },
    ],
    commands: [
      { match: "^kube_env articletopic ml-serve-eqiad$", set: { env: true }, output: [] },
      { match: "^kube_env", output: ["Usage: kube_env NAMESPACE CLUSTER   (this ticket: articletopic ml-serve-eqiad)"], error: true },
      {
        match: "^kubectl",
        when: { env: false },
        error: true,
        output: ["error: You must be logged in to the server (the server has asked for the client to provide credentials)", "# Run kube_env NAMESPACE CLUSTER first."],
      },
      {
        match: "^kubectl get (po|pod|pods)\\b",
        when: { deployed: false },
        complete: "status",
        output: [
          "NAME                                                       READY   STATUS             RESTARTS      AGE",
          `${POD}   2/3     CrashLoopBackOff   7 (41s ago)   14m`,
          "article-topic-predictor-00007-deployment-6c9f8b7d5-q8vnm   2/3     CrashLoopBackOff   7 (38s ago)   14m",
          "article-topic-predictor-00006-deployment-55d4c9f7b-2lzrc   3/3     Running            0             9d",
        ],
      },
      {
        match: "^kubectl get (po|pod|pods)\\b",
        when: { deployed: true },
        complete: "verify",
        output: [
          "NAME                                                       READY   STATUS    RESTARTS   AGE",
          "article-topic-predictor-00008-deployment-7f6d8c9b4-m3p7t   3/3     Running   0          3m",
          "article-topic-predictor-00008-deployment-7f6d8c9b4-v9kq2   3/3     Running   0          3m",
        ],
      },
      {
        match: "^kubectl get (isvc|inferenceservices?)\\b",
        output: [
          "NAME            URL                                                READY   PREV   LATEST   AGE",
        ].concat(["article-topic   http://article-topic.articletopic.wikimedia.org   True    100    0        9d"]),
      },
      {
        match: "^kubectl describe (po|pod|pods)\\b",
        when: { deployed: false },
        complete: "reason",
        output: [
          `Name:         ${POD}`,
          "Namespace:    articletopic",
          "Containers:",
          "  kserve-container:",
          "    State:          Waiting",
          "      Reason:       CrashLoopBackOff",
          "    Last State:     Terminated",
          "      Reason:       Error",
          "      Exit Code:    143",
          "    Liveness:       http-get http://:8080/v1/models/article-topic delay=10s timeout=1s period=10s #failure=3",
          "Events:",
          "  Type     Reason     Age                 From     Message",
          "  Warning  Unhealthy  2m (x21 over 14m)   kubelet  Liveness probe failed: Get \"http://10.67.18.42:8080/v1/models/article-topic\": dial tcp 10.67.18.42:8080: connect: connection refused",
          "  Normal   Killing    2m (x7 over 14m)    kubelet  Container kserve-container failed liveness probe, will be restarted",
          "  Warning  BackOff    41s (x30 over 12m)  kubelet  Back-off restarting failed container",
        ],
      },
      {
        match: "^kubectl logs .*(--previous|-p\\b)",
        complete: "reason",
        output: [
          "INFO  Copying model from /mnt/models/model.bin",
          "INFO  Loading model (2.9 GB) ...",
          "INFO  Still loading model ... 20s elapsed",
          "INFO  Still loading model ... 30s elapsed",
          "INFO  Received SIGTERM. Shutting down.",
        ],
        note: "The container got SIGTERM (exit 143) 30–40 s into a 90 s load.",
      },
      {
        match: "^kubectl logs",
        output: ["INFO  Copying model from /mnt/models/model.bin", "INFO  Loading model (2.9 GB) ...", "INFO  Still loading model ... 10s elapsed"],
      },
      {
        match: "^kubectl delete",
        cost: 10,
        error: true,
        note: "Only SREs can delete isvc pods. And a new pod would crash the same way.",
        output: [`Error from server (Forbidden): pods "${POD}" is forbidden: User "you" cannot delete resource "pods" in API group "" in the namespace "articletopic"`],
      },
      {
        match: "^kubectl (edit|patch|apply|scale)",
        cost: 10,
        error: true,
        note: "Do not change live objects by hand. The chart in deployment-charts is the source of truth.",
        output: ['Error from server (Forbidden): User "you" cannot patch resource "inferenceservices" in the namespace "articletopic"'],
      },
      {
        match: "^helmfile -e ml-serve-eqiad diff",
        when: { configFixed: true },
        set: { diffed: true },
        output: [
          "Comparing release=main, chart=wmf-stable/kserve-inference",
          "articletopic, article-topic, InferenceService (serving.kserve.io) has changed:",
          "          livenessProbe:",
          "-           initialDelaySeconds: 10",
          "+           initialDelaySeconds: 120",
          "# (your exact change may differ)",
        ],
      },
      { match: "^helmfile -e ml-serve-eqiad diff", output: ["Comparing release=main, chart=wmf-stable/kserve-inference", "No changes."] },
      {
        match: "^helmfile -e ml-serve-eqiad sync",
        when: { configFixed: true, diffed: true },
        set: { deployed: true },
        complete: "deploy",
        output: ["Upgrading release=main, chart=wmf-stable/kserve-inference", "Release \"main\" has been upgraded. Happy Helming!", "UPDATED RELEASES:", "NAME   CHART                            VERSION", "main   wmf-stable/kserve-inference      0.4.2"],
      },
      {
        match: "^helmfile -e ml-serve-eqiad sync",
        when: { configFixed: true },
        set: { deployed: true },
        complete: "deploy",
        cost: 5,
        note: "It worked, but always run `diff` before `sync`. Diff is read-only and shows exactly what will change.",
        output: ["Upgrading release=main, chart=wmf-stable/kserve-inference", "Release \"main\" has been upgraded. Happy Helming!"],
      },
      { match: "^helmfile -e ml-serve-eqiad sync", output: ["Upgrading release=main, chart=wmf-stable/kserve-inference", "No changes. The release stays as it is."] },
      { match: "^helmfile -e ml-serve-codfw", output: ["# The ticket is about ml-serve-eqiad. Fix and verify there first."] },
      { match: "^helmfile", output: ["Usage: helmfile -e CLUSTER diff|sync   (this ticket: ml-serve-eqiad)"], error: true },
    ],
    hints: [
      "Start with `kube_env articletopic ml-serve-eqiad`, then `kubectl get pods`.",
      "`kubectl describe pod` shows the events. Look at what the kubelet did to the container, and when.",
      "The liveness probe starts after 10 s and kills the container after 3 failures. Give it more time: add a `startupProbe`, or raise `initialDelaySeconds` above the load time. Then `helmfile -e ml-serve-eqiad diff` and `sync`.",
    ],
    solution: [
      "kube_env articletopic ml-serve-eqiad",
      "kubectl get pods",
      `kubectl describe pod ${POD}`,
      { edit: "values.yaml", replace: [["initialDelaySeconds: 10", "initialDelaySeconds: 120"]] },
      "helmfile -e ml-serve-eqiad diff",
      "helmfile -e ml-serve-eqiad sync",
      "kubectl get pods",
    ],
    explain:
      "Exit code 143 is SIGTERM: the kubelet stopped the container. The liveness probe started 10 s after start and failed 3 times, 10 s apart, so the container was killed after about 40 s, long before the 90 s load ended. The best fix is a **startupProbe** with enough `failureThreshold × periodSeconds` for the load. A larger `initialDelaySeconds` also works. Change the chart in deployment-charts, run `diff`, then `sync`. Do not edit live objects.",
    source: { title: "Kubernetes — Configure Liveness, Readiness and Startup Probes", url: "https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/" },
  });
})();
