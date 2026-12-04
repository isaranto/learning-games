// Debug Dojo scenario: CFS throttling makes p99 latency bad while average CPU looks fine.
// The scenario is fictional. The tools and the workflow follow Wikitech.
(function () {
  "use strict";

  const NS = "article-scope";
  const POD = "article-scope-predictor-00004-deployment-7c5d9f8b6-h2xkp";
  const POD_B = "article-scope-predictor-00004-deployment-7c5d9f8b6-r8tqn";
  const NEW_POD = "article-scope-predictor-00005-deployment-6b8f4d7c9-k4wzs";
  const NEW_POD_B = "article-scope-predictor-00005-deployment-6b8f4d7c9-p7mxd";
  const POD_RE = "article-scope-predictor[\\w-]*";
  const EXEC = "^kubectl exec .*" + POD_RE + ".* -- ";
  const HOST_RE = "article-scope\\.article-scope\\.wikimedia\\.org";
  const IMAGE = "docker-registry.discovery.wmnet/wikimedia/machinelearning-liftwing-inference-services-article-scope:2026-11-27-143022-publish";

  const UPGRADED = [
    "Upgrading release=main, chart=wmf-stable/kserve-inference",
    'Release "main" has been upgraded. Happy Helming!',
    "UPDATED RELEASES:",
    "NAME   CHART                            VERSION",
    "main   wmf-stable/kserve-inference      0.4.2",
  ];

  // Build the output of "kubectl describe pod" for one state.
  function describe(pod, revision, limits, env) {
    return [
      `Name:             ${pod}`,
      `Namespace:        ${NS}`,
      "Node:             ml-serve1007.eqiad.wmnet/10.64.48.73",
      `Labels:           serving.knative.dev/revision=article-scope-predictor-${revision}`,
      "Status:           Running",
      "Containers:",
      "  kserve-container:",
      `    Image:          ${IMAGE}`,
      "    Port:           8080/TCP",
      "    State:          Running",
      "    Ready:          True",
      "    Restart Count:  0",
    ]
      .concat(limits ? ["    Limits:", "      cpu:     2", "      memory:  4Gi"] : ["    Limits:", "      memory:  4Gi"])
      .concat([
        "    Requests:",
        "      cpu:      2",
        "      memory:   4Gi",
        "    Readiness:  tcp-socket :8080 delay=0s timeout=1s period=10s #success=1 #failure=3",
        "    Environment:",
      ])
      .concat(env)
      .concat([
        "      MODEL_NAME:   article-scope",
        "      STORAGE_URI:  s3://wmf-ml-models/article-scope/20261120/",
        "      PORT:         8080",
        `      K_REVISION:   article-scope-predictor-${revision}`,
        "  queue-proxy:",
        "    Image:          docker-registry.discovery.wmnet/knative-serving-queue:1.7.2-2",
        "    State:          Running",
        "  istio-proxy:",
        "    Image:          docker-registry.discovery.wmnet/istio/proxyv2:1.15.7-2",
        "    State:          Running",
        "Events:            <none>",
      ]);
  }

  // Build the output of the PyTorch parallel_info() call.
  function parallelInfo(threads, ompEnv) {
    return [
      "ATen/Parallel:",
      `\tat::get_num_threads() : ${threads}`,
      "\tat::get_num_interop_threads() : 48",
      "OpenMP 201511 (a.k.a. OpenMP 4.5)",
      `\tomp_get_max_threads() : ${threads}`,
      "Intel(R) oneAPI Math Kernel Library Version 2024.2-Product Build 20240605 for Intel(R) 64 architecture applications",
      `\tmkl_get_max_threads() : ${threads}`,
      "std::thread::hardware_concurrency() : 48",
      "Environment variables:",
      `\tOMP_NUM_THREADS : ${ompEnv}`,
      "\tMKL_NUM_THREADS : [not set]",
      "ATen parallel backend: OpenMP",
    ];
  }

  window.LL_DOJO = window.LL_DOJO || [];
  window.LL_DOJO.push({
    id: "dojo-cpu-throttling",
    title: "Fast on Average, Slow at p99",
    teaser: "CPU use looks fine. Tail latency does not.",
    icon: "gauge",
    track: "infra",
    difficulty: 4,
    unlockAfter: "ch5",
    host: "you@deploy",
    cwd: "/srv/deployment-charts/helmfile.d/ml-services/article-scope",
    budget: 100,
    brief:
      "The CPU-only model `article-scope` runs on **ml-serve-eqiad** (namespace `article-scope`). Median latency is about 40 ms, but **p99 is over 500 ms** and a client team complains. The pods use about 1.3 of their 2 CPUs. Find the cause, fix the chart values, deploy, and show that p99 is down. A load script is at `~/bench.sh`.",
    objectives: [
      { id: "throttle", text: "Read the CFS throttling counters of the model container" },
      { id: "threads", text: "Find how many threads PyTorch runs" },
      { id: "fix", text: "Match the thread count to the CPU limit in `values.yaml`" },
      { id: "deploy", text: "Deploy the fix with helmfile" },
      { id: "verify", text: "Show that throttling and p99 latency are down" },
    ],
    help: [
      "kube_env NAMESPACE CLUSTER              set up kubectl for a namespace",
      "kubectl get pods | isvc | events",
      "kubectl top pod [--containers]          current CPU and memory",
      "kubectl describe pod NAME",
      "kubectl logs NAME [-c CONTAINER]",
      "kubectl exec NAME -c CONTAINER -- CMD   run a command in a container",
      "bash ~/bench.sh                         500 requests, prints p50/p90/p99",
      "curl ...                                one request to the internal endpoint",
      "helmfile -e CLUSTER diff | sync",
      "edit values.yaml",
    ],
    vocabulary: [
      "kube_env", "kubectl", "get", "pods", "top", "--containers", "describe", "logs", "exec", "kserve-container",
      "/sys/fs/cgroup/cpu.stat", "/sys/fs/cgroup/cpu.max", "python3", "nproc", "helmfile", "ml-serve-eqiad", "diff", "sync",
      "article-scope", "values.yaml", "~/bench.sh", "OMP_NUM_THREADS", POD,
    ],
    files: {
      "values.yaml": [
        "docker:",
        "  registry: docker-registry.discovery.wmnet/wikimedia",
        "inference_services:",
        "  article-scope:",
        "    predictor:",
        "      image: machinelearning-liftwing-inference-services-article-scope",
        '      version: "2026-11-27-143022-publish"',
        "      config:",
        "        minReplicas: 2",
        "        maxReplicas: 4",
        "      custom_env:",
        "        - name: MODEL_NAME",
        '          value: "article-scope"',
        "        - name: STORAGE_URI",
        '          value: "s3://wmf-ml-models/article-scope/20261120/"',
        "      container:",
        "        resources:",
        '          limits: { cpu: "2", memory: 4Gi }',
        '          requests: { cpu: "2", memory: 4Gi }',
        "",
      ].join("\n"),
    },
    fileRules: [
      {
        // Accept OMP_NUM_THREADS of 1 or 2, in block or flow style. Every save resets "diffed".
        file: "values.yaml",
        test: "OMP_NUM_THREADS[\"']?\\s*(\\n\\s*|,\\s*)value:\\s*[\"']?[12][\"']?\\s*(\\}|$)",
        set: { threadsFixed: true, diffed: false },
        unset: { threadsFixed: false, diffed: false },
        complete: "fix",
        note: "PyTorch will now start as many threads as the container has CPUs.",
      },
      {
        file: "values.yaml",
        test: "OMP_NUM_THREADS[\"']?\\s*(\\n\\s*|,\\s*)value:\\s*[\"']?([3-9]|[1-9]\\d+)[\"']?",
        note: "Careful: `OMP_NUM_THREADS` is still above the CPU limit of 2. The threads still use up the quota early in each period.",
      },
      {
        // Flag a removed CPU limit, or a CPU limit of 5 or more, in flow or block style.
        file: "values.yaml",
        test: "(?<![\\s\\S])(?![\\s\\S]*^\\s*limits:)|^\\s*limits:\\s*\\{(?![^}]*cpu:)[^}]*\\}|^\\s*limits:\\s*\\n(\\s+(?!cpu:)\\w+:[^\\n]*\\n)+\\s*requests:|^\\s*limits:\\s*(\\{[^}]*?cpu:|\\n\\s*cpu:)\\s*[\"']?(([5-9]|[1-9]\\d+)(\\.\\d+)?(?![\\d.m])|[5-9]\\d{3}m|[1-9]\\d{4,}m)",
        set: { noLimit: true },
        unset: { noLimit: false },
      },
      {
        file: "values.yaml",
        test: "^\\s*(minReplicas:\\s*([3-9]|\\d{2,})|maxReplicas:\\s*([5-9]|\\d{2,}))\\s*$",
        set: { replicasUp: true },
        unset: { replicasUp: false },
      },
    ],
    commands: [
      { match: "^kube_env article-scope ml-serve-eqiad$", set: { env: true }, output: [] },
      { match: "^kube_env", output: ["Usage: kube_env NAMESPACE CLUSTER   (this ticket: article-scope ml-serve-eqiad)"], error: true },
      {
        match: "^kubectl",
        when: { env: false },
        error: true,
        output: ["error: You must be logged in to the server (the server has asked for the client to provide credentials)", "# Run kube_env NAMESPACE CLUSTER first."],
      },
      {
        match: "^kubectl .*(-n|--namespace)[ =](?!article-scope\\b)\\S+",
        error: true,
        output: ['Error from server (Forbidden): pods is forbidden: User "you" cannot list resource "pods" in API group "" in that namespace', "# kube_env gave you credentials for article-scope only."],
      },
      {
        match: "^kubectl delete",
        cost: 10,
        error: true,
        note: "Only SREs can delete isvc pods. A new pod would throttle the same way.",
        output: [`Error from server (Forbidden): pods "${POD}" is forbidden: User "you" cannot delete resource "pods" in API group "" in the namespace "${NS}"`],
      },
      {
        match: "^kubectl (edit|patch|apply|scale|set|label|annotate|replace)\\b",
        cost: 10,
        error: true,
        note: "Do not change live objects by hand. The chart in deployment-charts is the source of truth.",
        output: [`Error from server (Forbidden): User "you" cannot patch resource "inferenceservices" in the namespace "${NS}"`],
      },
      {
        match: "^kubectl .*article-scope-predictor-00004",
        when: { rolled: true },
        error: true,
        output: [`Error from server (NotFound): pods "${POD}" not found`, "# The deploy replaced the pods. Run kubectl get pods for the new names."],
      },
      {
        match: "^kubectl get (po|pod|pods)\\b.*-o ?(yaml|json)",
        when: { rolled: false },
        output: [
          "    name: kserve-container",
          "    resources:",
          "      limits:",
          '        cpu: "2"',
          "        memory: 4Gi",
          "      requests:",
          '        cpu: "2"',
          "        memory: 4Gi",
          "# (output cut to the kserve-container resources)",
        ],
      },
      {
        match: "^kubectl get (po|pod|pods)\\b",
        when: { rolled: false },
        output: [
          "NAME                                                       READY   STATUS    RESTARTS   AGE",
          `${POD}   3/3     Running   0          11h`,
          `${POD_B}   3/3     Running   0          11h`,
        ],
      },
      {
        match: "^kubectl get (po|pod|pods)\\b",
        when: { rolled: true },
        output: [
          "NAME                                                       READY   STATUS    RESTARTS   AGE",
          `${NEW_POD}   3/3     Running   0          4m`,
          `${NEW_POD_B}   3/3     Running   0          4m`,
        ],
      },
      {
        match: "^kubectl get (isvc|inferenceservices?)\\b",
        output: [
          "NAME            URL                                                READY   PREV   LATEST   AGE",
          "article-scope   http://article-scope.article-scope.wikimedia.org   True           100      23d",
        ],
      },
      { match: "^kubectl get (ev|events?)\\b", output: [`No resources found in ${NS} namespace.`], note: "No events. The kernel throttles a container silently. Kubernetes does not report it." },
      {
        match: "^kubectl top (no|node|nodes)\\b",
        error: true,
        output: ['Error from server (Forbidden): nodes.metrics.k8s.io is forbidden: User "you" cannot list resource "nodes" in API group "metrics.k8s.io" at the cluster scope'],
      },
      {
        match: "^kubectl top (po|pod|pods)\\b.*--containers",
        when: { deployed: true },
        output: [
          "POD                                                        NAME               CPU(cores)   MEMORY(bytes)",
          `${NEW_POD}   istio-proxy        19m          60Mi`,
          `${NEW_POD}   kserve-container   902m         2044Mi`,
          `${NEW_POD}   queue-proxy        8m           23Mi`,
        ],
      },
      {
        match: "^kubectl top (po|pod|pods)\\b.*--containers",
        when: { limitless: true },
        output: [
          "POD                                                        NAME               CPU(cores)   MEMORY(bytes)",
          `${NEW_POD}   istio-proxy        22m          61Mi`,
          `${NEW_POD}   kserve-container   11384m       2097Mi`,
          `${NEW_POD}   queue-proxy        9m           23Mi`,
        ],
        note: "Without a limit, one pod now takes about 11 cores of a shared node.",
      },
      {
        match: "^kubectl top (po|pod|pods)\\b.*--containers",
        output: [
          "POD                                                        NAME               CPU(cores)   MEMORY(bytes)",
          `${POD}   istio-proxy        21m          61Mi`,
          `${POD}   kserve-container   1302m        2051Mi`,
          `${POD}   queue-proxy        9m           23Mi`,
        ],
      },
      {
        match: "^kubectl top (po|pod|pods)\\b",
        when: { deployed: true },
        output: ["NAME                                                       CPU(cores)   MEMORY(bytes)", `${NEW_POD}   929m         2127Mi`, `${NEW_POD_B}   911m         2119Mi`],
      },
      {
        match: "^kubectl top (po|pod|pods)\\b",
        when: { limitless: true },
        output: ["NAME                                                       CPU(cores)   MEMORY(bytes)", `${NEW_POD}   11415m       2181Mi`, `${NEW_POD_B}   10962m       2176Mi`],
        note: "Without a limit, each pod now takes about 11 cores of a shared node.",
      },
      {
        match: "^kubectl top (po|pod|pods)\\b",
        output: ["NAME                                                       CPU(cores)   MEMORY(bytes)", `${POD}   1342m        2183Mi`, `${POD_B}   1297m        2171Mi`],
        note: "About 1.3 of 2 cores. This is an average over tens of seconds. It cannot show stalls of a few milliseconds.",
      },
      { match: "^kubectl top", output: ["Usage: kubectl top pod [NAME] [--containers]"], error: true },
      {
        match: "^kubectl describe (po|pod|pods)\\b",
        when: { deployed: true, limitless: false },
        output: describe(NEW_POD, "00005", true, ["      OMP_NUM_THREADS:  2"]),
      },
      {
        match: "^kubectl describe (po|pod|pods)\\b",
        when: { deployed: true, limitless: true },
        output: describe(NEW_POD, "00005", false, ["      OMP_NUM_THREADS:  2"]),
      },
      { match: "^kubectl describe (po|pod|pods)\\b", when: { limitless: true }, output: describe(NEW_POD, "00005", false, []) },
      { match: "^kubectl describe (po|pod|pods)\\b", output: describe(POD, "00004", true, []) },
      {
        match: "^kubectl logs .*-c (queue-proxy|istio-proxy)",
        output: ['{"severity":"INFO","timestamp":"2026-12-04T08:12:31.402Z","logger":"queueproxy","message":"Profiling enabled: false"}', "# Sidecar logs. The model timings are in kserve-container."],
      },
      {
        match: "^kubectl logs",
        when: { rolled: false },
        output: [
          "2026-12-04 08:12:31.118 kserve.trace requestId: N.A., preprocess_ms: 2.91, explain_ms: 0, predict_ms: 33.07, postprocess_ms: 0.11",
          "2026-12-04 08:12:31.164 kserve.trace requestId: N.A., preprocess_ms: 3.02, explain_ms: 0, predict_ms: 34.88, postprocess_ms: 0.10",
          "2026-12-04 08:12:31.590 kserve.trace requestId: N.A., preprocess_ms: 2.87, explain_ms: 0, predict_ms: 412.36, postprocess_ms: 0.12",
          "2026-12-04 08:12:31.633 kserve.trace requestId: N.A., preprocess_ms: 2.95, explain_ms: 0, predict_ms: 35.41, postprocess_ms: 0.10",
          "2026-12-04 08:12:31.681 kserve.trace requestId: N.A., preprocess_ms: 96.12, explain_ms: 0, predict_ms: 33.92, postprocess_ms: 0.11",
          "2026-12-04 08:12:31.725 kserve.trace requestId: N.A., preprocess_ms: 3.11, explain_ms: 0, predict_ms: 36.20, postprocess_ms: 0.09",
          "2026-12-04 08:12:32.309 kserve.trace requestId: N.A., preprocess_ms: 2.80, explain_ms: 0, predict_ms: 557.73, postprocess_ms: 0.12",
          "2026-12-04 08:12:32.351 kserve.trace requestId: N.A., preprocess_ms: 2.99, explain_ms: 0, predict_ms: 34.15, postprocess_ms: 0.10",
        ],
        note: "Most calls take about 35 ms. A few take 400–560 ms, for the same model and similar inputs.",
      },
      {
        match: "^kubectl logs",
        when: { rolled: true },
        output: [
          "2026-12-04 10:31:07.220 kserve.trace requestId: N.A., preprocess_ms: 2.71, explain_ms: 0, predict_ms: 31.84, postprocess_ms: 0.10",
          "2026-12-04 10:31:07.262 kserve.trace requestId: N.A., preprocess_ms: 2.66, explain_ms: 0, predict_ms: 32.40, postprocess_ms: 0.09",
          "2026-12-04 10:31:07.305 kserve.trace requestId: N.A., preprocess_ms: 2.80, explain_ms: 0, predict_ms: 33.95, postprocess_ms: 0.10",
          "2026-12-04 10:31:07.349 kserve.trace requestId: N.A., preprocess_ms: 2.74, explain_ms: 0, predict_ms: 31.27, postprocess_ms: 0.11",
          "2026-12-04 10:31:07.390 kserve.trace requestId: N.A., preprocess_ms: 2.69, explain_ms: 0, predict_ms: 36.02, postprocess_ms: 0.10",
        ],
      },
      {
        match: EXEC + ".*/sys/fs/cgroup/cpu(,cpuacct|acct)?/",
        error: true,
        output: ["cat: /sys/fs/cgroup/cpu/cpu.stat: No such file or directory", "command terminated with exit code 1", "# This node uses cgroup v2. The files are directly under /sys/fs/cgroup/."],
      },
      {
        match: "^kubectl exec .*-c (queue-proxy|istio-proxy).* -- .*cpu\\.stat",
        output: ["usage_usec 912442051", "user_usec 601331870", "system_usec 311110181", "nr_periods 0", "nr_throttled 0", "throttled_usec 0", "nr_bursts 0", "burst_usec 0", "# That is a sidecar. Look at kserve-container."],
      },
      {
        match: EXEC + ".*/sys/fs/cgroup/cpu\\.stat",
        when: { deployed: true, limitless: false },
        complete: ["throttle", "verify"],
        output: ["usage_usec 307118420", "user_usec 291604117", "system_usec 15514303", "nr_periods 2493", "nr_throttled 7", "throttled_usec 38211", "nr_bursts 0", "burst_usec 0"],
        note: "7 of 2493 periods throttled (0.3%), for 38 ms in total.",
      },
      {
        match: EXEC + ".*/sys/fs/cgroup/cpu\\.stat",
        when: { deployed: true, limitless: true },
        complete: ["throttle", "verify"],
        output: ["usage_usec 311902266", "user_usec 296013420", "system_usec 15888846", "nr_periods 0", "nr_throttled 0", "throttled_usec 0", "nr_bursts 0", "burst_usec 0"],
        note: "No throttling. With no CPU quota there are no periods to count.",
      },
      {
        match: EXEC + ".*/sys/fs/cgroup/cpu\\.stat",
        when: { limitless: true },
        complete: "throttle",
        output: ["usage_usec 2735518204", "user_usec 2489371950", "system_usec 246146254", "nr_periods 0", "nr_throttled 0", "throttled_usec 0", "nr_bursts 0", "burst_usec 0"],
        note: "No quota, so no throttling. But in 4 minutes this pod used 2735 s of CPU time: about 11 cores.",
      },
      {
        match: EXEC + ".*/sys/fs/cgroup/cpu\\.stat",
        complete: "throttle",
        output: ["usage_usec 53608120411", "user_usec 50120944213", "system_usec 3487176198", "nr_periods 412377", "nr_throttled 371094", "throttled_usec 22265417702", "nr_bursts 0", "burst_usec 0"],
        note: "90% of the 100 ms periods ended with the container throttled. That is 22 265 s of stalls in 11 hours.",
      },
      {
        match: EXEC + ".*/sys/fs/cgroup/cpu\\.max",
        when: { limitless: true },
        output: ["max 100000"],
      },
      {
        match: EXEC + ".*/sys/fs/cgroup/cpu\\.max",
        output: ["200000 100000"],
        note: "Quota 200 000 µs per 100 000 µs period: 2 CPUs of time per period, shared by all threads.",
      },
      {
        match: EXEC + ".*python3? -c .*parallel_info",
        when: { deployed: true },
        complete: "threads",
        output: parallelInfo(2, "2"),
      },
      {
        match: EXEC + ".*python3? -c .*parallel_info",
        complete: "threads",
        output: parallelInfo(48, "[not set]"),
        note: "48 intra-op threads in a container with 2 CPUs of quota.",
      },
      {
        match: EXEC + ".*python3? -c .*get_num_threads",
        when: { deployed: true },
        complete: "threads",
        output: ["2"],
      },
      {
        match: EXEC + ".*python3? -c .*get_num_threads",
        complete: "threads",
        output: ["48"],
        note: "PyTorch starts one intra-op thread per core it sees on the host. The quota allows 2.",
      },
      { match: EXEC + ".*python3? -c .*(cpu_count|sched_getaffinity)", output: ["48"], note: "Python sees all host CPUs. The cgroup quota is not visible here." },
      { match: EXEC + "(\\S+ )*nproc$", output: ["48"], note: "`nproc` counts the CPUs the process may run on, not the CPU quota." },
      {
        match: EXEC + "(\\S+ )*(env|printenv)\\b",
        when: { deployed: true },
        output: ["PATH=/opt/lib/venv/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", "HOSTNAME=" + NEW_POD, "MODEL_NAME=article-scope", "STORAGE_URI=s3://wmf-ml-models/article-scope/20261120/", "OMP_NUM_THREADS=2", "PORT=8080", "K_REVISION=article-scope-predictor-00005"],
      },
      {
        match: EXEC + "(\\S+ )*(env|printenv)\\b",
        output: ["PATH=/opt/lib/venv/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin", "HOSTNAME=" + POD, "MODEL_NAME=article-scope", "STORAGE_URI=s3://wmf-ml-models/article-scope/20261120/", "PORT=8080", "K_REVISION=article-scope-predictor-00004"],
      },
      {
        match: EXEC + ".*/proc/1/status",
        when: { deployed: true },
        output: ["Name:\tpython3", "State:\tS (sleeping)", "Pid:\t1", "VmRSS:\t 2089412 kB", "Threads:\t11", "Cpus_allowed_list:\t0-47"],
      },
      {
        match: EXEC + ".*/proc/1/status",
        output: ["Name:\tpython3", "State:\tS (sleeping)", "Pid:\t1", "VmRSS:\t 2102284 kB", "Threads:\t57", "Cpus_allowed_list:\t0-47"],
        note: "57 OS threads in one process. Check how many of them PyTorch uses for compute.",
      },
      {
        match: EXEC + "(\\S+ )*(ps|top|htop)\\b",
        error: true,
        output: ['error: Internal error occurred: error executing command in container: failed to exec in container: executable file not found in $PATH', "# The image is slim. Read /proc, /sys/fs/cgroup, or ask Python."],
      },
      {
        match: "^kubectl exec .*" + POD_RE,
        error: true,
        output: ["# Not simulated. Try: cat /sys/fs/cgroup/cpu.stat, cat /sys/fs/cgroup/cpu.max, nproc, env, python3 -c '...'"],
      },
      { match: "^kubectl exec", error: true, output: ["Usage: kubectl exec POD -c kserve-container -- COMMAND [ARGS]   (run kubectl get pods for the pod names)"] },
      { match: "^kubectl", error: true, output: ["# Not simulated here. Try get, top, describe, logs or exec."] },
      {
        match: "^(cat|less|more) (~|/home/you)/bench\\.sh$",
        output: [
          "#!/bin/bash",
          "# Send 500 requests with 4 in parallel. Print latency percentiles.",
          "URL=https://inference.discovery.wmnet:30443/v1/models/article-scope:predict",
          "seq 500 | xargs -P 4 -I{} curl -s -o /dev/null -w '%{time_total}\\n' \"$URL\" \\",
          "  -X POST -d @$HOME/input.json -H 'Host: article-scope.article-scope.wikimedia.org' > /tmp/lat.txt",
          "sort -n /tmp/lat.txt | awk '{a[NR]=$1*1000} END {printf \"p50: %d  p90: %d  p99: %d  max: %d ms\\n\", a[int(NR*.5)], a[int(NR*.9)], a[int(NR*.99)], a[NR]}'",
        ],
      },
      {
        match: "^(bash |sh )?(~|/home/you)/bench\\.sh$",
        when: { deployed: true },
        complete: "verify",
        output: ["Sending 500 requests (4 in parallel) ...", "requests: 500  errors: 0", "p50: 36  p90: 44  p99: 61  max: 88 ms"],
        note: "p99 fell from 563 ms to 61 ms. The median barely changed: the fix removed the stalls, not compute time.",
      },
      {
        match: "^(bash |sh )?(~|/home/you)/bench\\.sh$",
        when: { limitless: true },
        output: ["Sending 500 requests (4 in parallel) ...", "requests: 500  errors: 0", "p50: 21  p90: 30  p99: 57  max: 79 ms"],
        note: "Fast, but each pod now takes about 11 cores from other models on the node. And this latency depends on how busy the node is.",
      },
      {
        match: "^(bash |sh )?(~|/home/you)/bench\\.sh$",
        output: ["Sending 500 requests (4 in parallel) ...", "requests: 500  errors: 0", "p50: 41  p90: 118  p99: 563  max: 742 ms"],
        note: "The median is fine. The tail is more than 10 times the median.",
      },
      { match: "^(bash |sh |\\./)bench\\.sh$", error: true, output: ["bash: bench.sh: No such file or directory", "# The script is in your home directory: ~/bench.sh"] },
      {
        match: "^curl .*inference\\.discovery\\.wmnet:30443/v1/models/article-scope:predict.*Host: ?" + HOST_RE,
        when: { rolled: false },
        output: [
          "HTTP/1.1 200 OK",
          "content-length: 58",
          "content-type: application/json",
          "date: Fri, 04 Dec 2026 08:14:02 GMT",
          "server: istio-envoy",
          "x-envoy-upstream-service-time: 39",
          "",
          '{"predictions": [{"label": "in_scope", "score": 0.9121}]}',
        ],
        note: "One request in 39 ms. A single call tells you little about p99. Use `~/bench.sh`.",
      },
      {
        match: "^curl .*inference\\.discovery\\.wmnet:30443/v1/models/article-scope:predict.*Host: ?" + HOST_RE,
        output: [
          "HTTP/1.1 200 OK",
          "content-length: 58",
          "content-type: application/json",
          "date: Fri, 04 Dec 2026 10:33:40 GMT",
          "server: istio-envoy",
          "x-envoy-upstream-service-time: 35",
          "",
          '{"predictions": [{"label": "in_scope", "score": 0.9121}]}',
        ],
      },
      {
        match: "^curl .*inference\\.(discovery|svc\\.eqiad)\\.wmnet",
        output: ["HTTP/1.1 404 Not Found", "date: Fri, 04 Dec 2026 08:14:09 GMT", "server: istio-envoy", "content-length: 0", "# The gateway routes on Host: <isvc>.<namespace>.wikimedia.org"],
      },
      { match: "^curl", error: true, output: ["curl: (6) Could not resolve host", "# Use the internal endpoint https://inference.discovery.wmnet:30443"] },
      {
        match: "^helmfile -e ml-serve-eqiad diff",
        when: { replicasUp: true },
        set: { diffed: true },
        output: [
          "Comparing release=main, chart=wmf-stable/kserve-inference",
          "article-scope, article-scope, InferenceService (serving.kserve.io) has changed:",
          "      predictor:",
          "-       minReplicas: 2",
          "+       minReplicas: 8",
          "# (your exact change may differ)",
        ],
      },
      {
        match: "^helmfile -e ml-serve-eqiad diff",
        when: { noLimit: true },
        set: { diffed: true },
        output: [
          "Comparing release=main, chart=wmf-stable/kserve-inference",
          "article-scope, article-scope, InferenceService (serving.kserve.io) has changed:",
          "          resources:",
          "            limits:",
          '-             cpu: "2"',
          "              memory: 4Gi",
          "# (your exact change may differ)",
        ],
      },
      {
        match: "^helmfile -e ml-serve-eqiad diff",
        when: { threadsFixed: true },
        set: { diffed: true },
        output: [
          "Comparing release=main, chart=wmf-stable/kserve-inference",
          "article-scope, article-scope, InferenceService (serving.kserve.io) has changed:",
          "          env:",
          "+           - name: OMP_NUM_THREADS",
          '+             value: "2"',
          "            - name: MODEL_NAME",
          '              value: "article-scope"',
        ],
      },
      { match: "^helmfile -e ml-serve-eqiad diff", output: ["Comparing release=main, chart=wmf-stable/kserve-inference", "No changes."] },
      {
        match: "^helmfile -e ml-serve-eqiad sync",
        when: { replicasUp: true, threadsFixed: false },
        cost: 10,
        note: "More pods do not fix p99. Each pod still runs 48 threads in a 2-CPU quota and throttles the same way. You also took cluster capacity from other models. Revert the replicas.",
        output: UPGRADED,
      },
      {
        match: "^helmfile -e ml-serve-eqiad sync",
        when: { noLimit: true, threadsFixed: false },
        set: { limitless: true, rolled: true },
        cost: 15,
        note: "This hides the stall but does not fix the cause. 48 threads can now take most of a shared node, and other models get slower. Latency now depends on the neighbours.",
        output: UPGRADED,
      },
      {
        match: "^helmfile -e ml-serve-eqiad sync",
        when: { threadsFixed: true, noLimit: true },
        set: { deployed: true, limitless: true, rolled: true },
        complete: "deploy",
        cost: 10,
        note: "The thread fix is right, but you did not need to drop the CPU limit. Without it the pod has no upper bound on a shared node. Put the limit back.",
        output: UPGRADED,
      },
      {
        match: "^helmfile -e ml-serve-eqiad sync",
        when: { threadsFixed: true, replicasUp: true },
        set: { deployed: true, limitless: false, rolled: true },
        complete: "deploy",
        cost: 5,
        note: "The thread fix is right. The extra replicas only use capacity. Revert them.",
        output: UPGRADED,
      },
      {
        match: "^helmfile -e ml-serve-eqiad sync",
        when: { threadsFixed: true, diffed: true },
        set: { deployed: true, limitless: false, rolled: true },
        complete: "deploy",
        output: UPGRADED,
      },
      {
        match: "^helmfile -e ml-serve-eqiad sync",
        when: { threadsFixed: true },
        set: { deployed: true, limitless: false, rolled: true },
        complete: "deploy",
        cost: 5,
        note: "It worked, but always run `diff` before `sync`. Diff is read-only and shows exactly what will change.",
        output: UPGRADED,
      },
      { match: "^helmfile -e ml-serve-eqiad sync", output: ["Upgrading release=main, chart=wmf-stable/kserve-inference", "No changes. The release stays as it is."] },
      { match: "^helmfile -e ml-serve-codfw", output: ["# The ticket is about ml-serve-eqiad. Fix and verify there first."] },
      { match: "^helmfile", output: ["Usage: helmfile -e CLUSTER diff|sync   (this ticket: ml-serve-eqiad)"], error: true },
      { match: "^ls (~|/home/you)/?$", output: ["bench.sh  input.json"] },
    ],
    hints: [
      "An average over 30 seconds hides stalls of a few milliseconds. Read the CFS counters of the model container: `kubectl exec POD -c kserve-container -- cat /sys/fs/cgroup/cpu.stat` (cgroup v2).",
      "Compare the CPU limit in `kubectl describe pod` with the number of compute threads: `kubectl exec POD -c kserve-container -- python3 -c 'import torch; print(torch.get_num_threads())'`.",
      "In values.yaml, add `- name: OMP_NUM_THREADS` with `value: \"2\"` under `custom_env`. Then `helmfile -e ml-serve-eqiad diff` and `sync`. Check `cpu.stat` on a new pod, or run `bash ~/bench.sh`.",
    ],
    solution: [
      "kube_env article-scope ml-serve-eqiad",
      "kubectl get pods",
      `kubectl exec ${POD} -c kserve-container -- cat /sys/fs/cgroup/cpu.stat`,
      `kubectl exec ${POD} -c kserve-container -- python3 -c 'import torch; print(torch.get_num_threads())'`,
      { edit: "values.yaml", replace: [["        - name: MODEL_NAME", '        - name: OMP_NUM_THREADS\n          value: "2"\n        - name: MODEL_NAME']] },
      "helmfile -e ml-serve-eqiad diff",
      "helmfile -e ml-serve-eqiad sync",
      "bash ~/bench.sh",
    ],
    explain:
      "`limits.cpu: 2` becomes a CFS quota of 200 ms of CPU time per 100 ms period. PyTorch starts one intra-op thread per core it **sees** (48 host cores), not per core it **may use**. A forward pass on 48 threads burns the whole quota in about 4 ms of wall time. Then the kernel stops every thread of the container until the next period starts. Requests that hit this wait up to about 100 ms, once or several times, so p99 explodes. The average CPU stays near 1.3 cores, so `kubectl top` looks fine, and Kubernetes reports no event. `nr_throttled / nr_periods` in `cpu.stat` shows it directly. Set `OMP_NUM_THREADS` (or call `torch.set_num_threads`) to the CPU limit, and the work fits the quota. Removing the limit hides the stall, but one pod can then take many cores of a shared node, and its latency depends on the neighbours. More replicas do not help: every pod throttles the same way.",
    source: { title: "PyTorch — CPU threading and TorchScript inference", url: "https://pytorch.org/docs/stable/notes/cpu_threading_torchscript_inference.html" },
  });
})();
