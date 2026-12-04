// Debug Dojo scenario: vLLM does not start because one max-length sequence does not fit in the KV cache.
// The scenario is fictional. The numbers are consistent: 64 layers, 8 KV heads, head dim 128, bf16.
// That gives 256 KiB of KV cache for each token.
(function () {
  "use strict";

  const OLD_POD = "llm-demo-32b-predictor-00003-deployment-5f7c9b6d84-hq2zn";
  const POD = "llm-demo-32b-predictor-00004-deployment-7b9c5d8f6-k2x9p";
  const NEW_POD = "llm-demo-32b-predictor-00005-deployment-84d6f7c9b5-t7wmr";
  const HOST_RE = "llm-demo-32b\\.llm\\.wikimedia\\.org";
  const ENDPOINT_RE = "inference\\.svc\\.eqiad\\.wmnet:30443";

  // Values that the fix accepts. See the comment at fileRules.
  const UTIL = "^\\s*-\\s*[\"']?--gpu-memory-utilization[= ]\"?";
  const LEN = "^\\s*-\\s*[\"']?--max-model-len[= ]\"?";
  const UTIL_OK = UTIL + "0?\\.(?:8[5-9]\\d*|9[0-4]\\d*|950*)(?!\\d)";
  const UTIL_HIGH = UTIL + "0?\\.(?:8[7-9]\\d*|9[0-4]\\d*|950*)(?!\\d)";
  const UTIL_GREEDY = UTIL + "(?:0?\\.9[6-9]\\d*|0?\\.95\\d*[1-9]|1(?:\\.0*)?)(?!\\d)";
  // 40012 to 59344 tokens: the test request fits, and the KV cache holds it at 0.85.
  const LEN_FITS = LEN + "(?:4001[2-9]|400[2-9]\\d|40[1-9]\\d{2}|4[1-9]\\d{3}|5[0-8]\\d{3}|59[0-2]\\d{2}|593[0-3]\\d|5934[0-4])(?!\\d)";
  // 40012 to 65536 tokens: this fits only with gpu-memory-utilization 0.87 or more.
  const LEN_64K = LEN + "(?:4001[2-9]|400[2-9]\\d|40[1-9]\\d{2}|4[1-9]\\d{3}|5\\d{4}|6[0-4]\\d{3}|65[0-4]\\d{2}|655[0-2]\\d|6553[0-6])(?!\\d)";
  // 1024 to 40011 tokens: vLLM starts, but the 40k test request is too long.
  const LEN_SHORT = LEN + "(?:[1-9]\\d{3}|[1-3]\\d{4}|4000\\d|4001[01])(?!\\d)";
  const has = (re) => "(?=[\\s\\S]*" + re + ")";

  const KV_ERROR =
    "The model's max seq len (65536) is larger than the maximum number of tokens that can be stored in KV cache (59344). Try increasing `gpu_memory_utilization` or decreasing `max_model_len` when initializing the engine.";

  const CRASH_LOG = [
    "INFO 12-04 08:14:02 [__init__.py:239] Automatically detected platform rocm.",
    "INFO 12-04 08:14:05 [api_server.py:1043] vLLM API server version 0.8.5",
    "INFO 12-04 08:14:12 [config.py:1770] Chunked prefill is enabled with max_num_batched_tokens=8192.",
    "INFO 12-04 08:14:14 [llm_engine.py:240] Initializing a V0 LLM engine (v0.8.5) with config: model='/mnt/models', served_model_name=llm-demo-32b, dtype=torch.bfloat16, max_seq_len=65536, tensor_parallel_size=1, enable_prefix_caching=False",
    "INFO 12-04 08:14:20 [rocm.py:180] Using ROCmFlashAttention backend.",
    "INFO 12-04 08:16:51 [model_runner.py:1146] Model loading took 61.0310 GiB and 151.32 seconds",
    "INFO 12-04 08:17:09 [worker.py:287] Memory profiling takes 17.84 seconds",
    "INFO 12-04 08:17:09 [worker.py:287] the current vLLM instance can use total_gpu_memory (95.98GiB) x gpu_memory_utilization (0.85) = 81.58GiB",
    "INFO 12-04 08:17:09 [worker.py:287] model weights take 61.03GiB; non_torch_memory takes 1.26GiB; PyTorch activation peak memory takes 4.80GiB; the rest of the memory reserved for KV Cache is 14.49GiB.",
    "INFO 12-04 08:17:09 [executor_base.py:112] # rocm blocks: 3709, # CPU blocks: 1024",
    "INFO 12-04 08:17:09 [executor_base.py:117] Maximum concurrency for 65536 tokens per request: 0.91x",
    "ERROR 12-04 08:17:09 [engine.py:448] " + KV_ERROR,
    "Traceback (most recent call last):",
    '  File "/usr/local/lib/python3.12/dist-packages/vllm/engine/multiprocessing/engine.py", line 436, in run_mp_engine',
    "    engine = MQLLMEngine.from_vllm_config(",
    '  File "/usr/local/lib/python3.12/dist-packages/vllm/engine/llm_engine.py", line 287, in __init__',
    "    self._initialize_kv_caches()",
    '  File "/usr/local/lib/python3.12/dist-packages/vllm/engine/llm_engine.py", line 449, in _initialize_kv_caches',
    "    self.model_executor.initialize_cache(num_gpu_blocks, num_cpu_blocks)",
    '  File "/usr/local/lib/python3.12/dist-packages/vllm/worker/worker.py", line 335, in initialize_cache',
    "    raise_if_cache_size_invalid(",
    '  File "/usr/local/lib/python3.12/dist-packages/vllm/worker/worker.py", line 568, in raise_if_cache_size_invalid',
    "    raise ValueError(",
    "ValueError: " + KV_ERROR,
  ];

  const OOM_LOG = [
    "INFO 12-04 10:02:44 [model_runner.py:1456] Capturing cudagraphs for decoding. This may lead to unexpected consequences if the model is not static.",
    "ERROR 12-04 10:02:58 [engine.py:448] HIP out of memory. Tried to allocate 1.02 GiB. GPU 0 has a total capacity of 95.98 GiB of which 712.00 MiB is free.",
    "Traceback (most recent call last):",
    '  File "/usr/local/lib/python3.12/dist-packages/vllm/worker/model_runner.py", line 1528, in capture_model',
    "    graph_runner.capture(**capture_inputs)",
    "torch.OutOfMemoryError: HIP out of memory. Tried to allocate 1.02 GiB. GPU 0 has a total capacity of 95.98 GiB of which 712.00 MiB is free. Of the allocated memory 92.41 GiB is allocated by PyTorch, and 1.37 GiB is reserved by PyTorch but unallocated.",
  ];

  const HEALTHY_LOG = [
    "INFO 12-04 10:21:30 [model_runner.py:1146] Model loading took 61.0310 GiB and 149.87 seconds",
    "INFO 12-04 10:21:48 [worker.py:287] Memory profiling takes 17.61 seconds",
    "INFO 12-04 10:21:48 [executor_base.py:112] # rocm blocks: ..., # CPU blocks: 1024   (the numbers depend on your values)",
    "INFO 12-04 10:22:15 [model_runner.py:1598] Graph capturing finished in 27 secs, took 0.88 GiB",
    "INFO 12-04 10:22:16 [api_server.py:1090] Starting vLLM API server on http://0.0.0.0:8080",
    "INFO:     Started server process [1]",
    "INFO:     Waiting for application startup.",
    "INFO:     Application startup complete.",
    'INFO:     127.0.0.6:41022 - "GET /health HTTP/1.1" 200 OK',
  ];

  const PODS_BROKEN = [
    "NAME                                                       READY   STATUS             RESTARTS       AGE",
    `${OLD_POD}   3/3     Running            0              6d4h`,
    `${POD}    2/3     CrashLoopBackOff   9 (2m11s ago)  58m`,
  ];
  const PODS_BAD_DEPLOY = [
    "NAME                                                       READY   STATUS             RESTARTS      AGE",
    `${OLD_POD}   3/3     Running            0             6d5h`,
    `${NEW_POD}   2/3     CrashLoopBackOff   2 (40s ago)   9m`,
  ];
  const PODS_OK = [
    "NAME                                                       READY   STATUS    RESTARTS   AGE",
    `${NEW_POD}   3/3     Running   0          6m`,
  ];

  const LONG_OK = [
    "HTTP/1.1 200 OK",
    "content-type: application/json",
    "date: Fri, 04 Dec 2026 10:31:05 GMT",
    "server: istio-envoy",
    "x-envoy-upstream-service-time: 21873",
    "",
    '{"id":"chatcmpl-4f1d0c2b9e7a4b0e8a1f3c6d2e9b7a10","object":"chat.completion","created":1796380265,"model":"llm-demo-32b","choices":[{"index":0,"message":{"role":"assistant","content":"- The article covers the history of the city from 1850 to 1990.\\n- ..."},"finish_reason":"stop"}],"usage":{"prompt_tokens":39812,"total_tokens":39999,"completion_tokens":187}}',
  ];
  const LONG_TOO_LONG = [
    "HTTP/1.1 400 Bad Request",
    "content-type: application/json",
    "date: Fri, 04 Dec 2026 09:58:40 GMT",
    "server: istio-envoy",
    "",
    '{"object":"error","message":"This model\'s maximum context length is 32768 tokens. However, you requested 40012 tokens (39812 in the messages, 200 in the completion). Please reduce the length of the messages or completion.","type":"BadRequestError","param":null,"code":400}',
  ];
  const SHORT_OK = [
    "HTTP/1.1 200 OK",
    "content-type: application/json",
    "server: istio-envoy",
    "x-envoy-upstream-service-time: 412",
    "",
    '{"id":"chatcmpl-9a2e4c1f7b3d4e6f8a0b2c4d6e8f0a1b","object":"chat.completion","model":"llm-demo-32b","choices":[{"index":0,"message":{"role":"assistant","content":"Hello! How can I help you today?"},"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"total_tokens":22,"completion_tokens":10}}',
  ];

  window.LL_DOJO = window.LL_DOJO || [];
  window.LL_DOJO.push({
    id: "dojo-vllm-kv-cache",
    title: "The Context That Didn't Fit",
    teaser: "A longer context window and an LLM that never starts.",
    icon: "gpu",
    track: "infra",
    difficulty: 4,
    unlockAfter: "ch2",
    host: "you@deploy",
    cwd: "/srv/deployment-charts/helmfile.d/ml-services/llm",
    budget: 100,
    brief:
      "`llm-demo-32b` runs vLLM on one **96 GB** MI300X partition in **ml-serve-eqiad**, namespace `llm`. A team needs prompts of up to **40,000 tokens**, so a colleague raised `--max-model-len` from 32768 to 65536 and deployed. An hour later, long requests still fail. The team's test request is `~/summarize-40k.json` (39,812 prompt tokens, `max_tokens` 200). Find the problem, fix `values.yaml`, deploy, and make the test request succeed.",
    objectives: [
      { id: "status", text: "Find out which revision serves traffic" },
      { id: "reason", text: "Find the vLLM startup error" },
      { id: "fix", text: "Fix `values.yaml` so a 40k-token request fits in the KV cache" },
      { id: "deploy", text: "Deploy the fix with helmfile" },
      { id: "verify", text: "Get a `200` for `~/summarize-40k.json`" },
    ],
    help: [
      "kube_env NAMESPACE CLUSTER         set up kubectl for a namespace",
      "kubectl get pods | isvc | events   list resources",
      "kubectl describe pod NAME          details and events",
      "kubectl logs NAME -c main [--previous]",
      "git log -p values.yaml             see the last change",
      "helmfile -e CLUSTER diff | sync    preview or apply the chart",
      "edit values.yaml                   change the chart values",
      "curl ...                           call the internal endpoint",
    ],
    vocabulary: [
      "kube_env", "kubectl", "get", "pods", "isvc", "events", "describe", "logs", "--previous", "main", "helmfile", "ml-serve-eqiad",
      "diff", "sync", "llm", "values.yaml", "curl", "~/summarize-40k.json", "@/home/you/summarize-40k.json",
      "https://inference.svc.eqiad.wmnet:30443/openai/v1/chat/completions", "llm-demo-32b.llm.wikimedia.org", POD, OLD_POD,
    ],
    files: {
      "values.yaml": [
        "docker:",
        "  registry: docker-registry.discovery.wmnet/wikimedia",
        "inference_services:",
        "  llm-demo-32b:",
        "    predictor:",
        "      image: machinelearning-liftwing-inference-services-vllm-rocm",
        '      version: "2026-11-20-093411-publish"',
        "      config:",
        "        minReplicas: 1",
        "        maxReplicas: 1",
        "      container:",
        "        name: main",
        "        args:",
        '          - "--model=/mnt/models"',
        '          - "--served-model-name=llm-demo-32b"',
        '          - "--dtype=bfloat16"',
        "          # The summary use case needs long prompts.",
        '          - "--max-model-len=65536"',
        '          - "--gpu-memory-utilization=0.85"',
        '          - "--max-num-seqs=32"',
        '          - "--enable-chunked-prefill"',
        '          - "--max-num-batched-tokens=8192"',
        "        resources:",
        "          limits:",
        '            cpu: "12"',
        "            memory: 96Gi",
        '            amd.com/gpu: "1"',
        "          requests:",
        '            cpu: "12"',
        "            memory: 96Gi",
        '            amd.com/gpu: "1"',
        "",
      ].join("\n"),
    },
    // The fix rule accepts two families of values.
    // A: gpu-memory-utilization 0.85 to 0.95, and max-model-len 40012 to 59344.
    // B: gpu-memory-utilization 0.87 to 0.95, and max-model-len 40012 to 65536.
    // A value above 0.95 leaves no headroom, so the rule rejects it.
    fileRules: [
      { file: "values.yaml", test: "[\\s\\S]", set: { edited: true, diffed: false } },
      {
        file: "values.yaml",
        test: "^" + has(UTIL_OK) + "(?:" + has(LEN_FITS) + "|" + has(UTIL_HIGH) + has(LEN_64K) + ")",
        not: UTIL_GREEDY,
        set: { configFixed: true },
        unset: { configFixed: false },
        complete: "fix",
        note: "One 40k-token sequence now fits in the KV cache, with room to spare.",
      },
      {
        file: "values.yaml",
        test: "^" + has(UTIL_OK) + has(LEN_SHORT),
        not: UTIL_GREEDY,
        set: { tooShort: true },
        unset: { tooShort: false },
        note: "vLLM will start with this, but the limit is below the 40,012 tokens that the test request needs.",
      },
      { file: "values.yaml", test: UTIL_GREEDY, set: { greedy: true }, unset: { greedy: false } },
    ],
    commands: [
      // ---- environment
      { match: "^kube_env llm ml-serve-eqiad$", set: { env: true, codfw: false }, output: [] },
      { match: "^kube_env llm ml-serve-codfw$", set: { env: true, codfw: true }, output: [] },
      { match: "^kube_env experimental ", output: ["# The broken service runs in namespace llm. Use experimental to test new configs before production."] },
      { match: "^kube_env", output: ["Usage: kube_env NAMESPACE CLUSTER   (this ticket: llm ml-serve-eqiad)"], error: true },
      {
        match: "^kubectl",
        when: { env: false },
        error: true,
        output: ["error: You must be logged in to the server (the server has asked for the client to provide credentials)", "# Run kube_env NAMESPACE CLUSTER first."],
      },
      {
        match: "^kubectl",
        when: { codfw: true },
        output: ["No resources found in llm namespace."],
        note: "LLMs on Lift Wing run only in ml-serve-eqiad.",
      },
      { match: "^kubectl .*(-n|--namespace)[ =](?!llm\\b)", output: ["No resources found."], note: "The service runs in namespace `llm`." },

      // ---- pods and the isvc
      { match: "^kubectl get (po|pod|pods)\\b", when: { deployed: true }, output: PODS_OK, complete: "status" },
      { match: "^kubectl get (po|pod|pods)\\b", when: { shortLive: true }, output: PODS_OK, complete: "status" },
      { match: "^kubectl get (po|pod|pods)\\b", when: { badDeploy: true }, output: PODS_BAD_DEPLOY, complete: "status" },
      {
        match: "^kubectl get (po|pod|pods)\\b",
        output: PODS_BROKEN,
        complete: "status",
        note: "Revision 00003 (the old 32k config) still serves all traffic. Revision 00004 never became ready.",
      },
      {
        match: "^kubectl get (isvc|inferenceservices?)\\b",
        when: { deployed: true },
        output: [
          "NAME           URL                                       READY   PREV   LATEST   PREVROLLEDOUTREVISION   LATESTREADYREVISION            AGE",
          "llm-demo-32b   http://llm-demo-32b.llm.wikimedia.org     True           100                              llm-demo-32b-predictor-00005   41d",
        ],
      },
      {
        match: "^kubectl get (isvc|inferenceservices?)\\b",
        output: [
          "NAME           URL                                       READY   PREV   LATEST   PREVROLLEDOUTREVISION   LATESTREADYREVISION            AGE",
          "llm-demo-32b   http://llm-demo-32b.llm.wikimedia.org     False          100                              llm-demo-32b-predictor-00003   41d",
        ],
        complete: "status",
      },
      {
        match: "^kubectl get events\\b",
        output: [
          "LAST SEEN   TYPE      REASON    OBJECT                                                         MESSAGE",
          `2m11s       Normal    Pulled    pod/${POD}   Container image "docker-registry.discovery.wmnet/wikimedia/machinelearning-liftwing-inference-services-vllm-rocm:2026-11-20-093411-publish" already present on machine`,
          `2m11s       Normal    Started   pod/${POD}   Started container main`,
          `14s         Warning   BackOff   pod/${POD}   Back-off restarting failed container main in pod ${POD}_llm`,
        ],
      },
      {
        match: "^kubectl describe (po|pod|pods) .*00003",
        output: [`Name:         ${OLD_POD}`, "Namespace:    llm", "Containers:", "  main:", "    State:          Running", "    Ready:          True", "    Restart Count:  0", "    Args:", "      --max-model-len=32768", "      --gpu-memory-utilization=0.85"],
        note: "This is the old revision. It runs with max-model-len 32768.",
      },
      {
        match: "^kubectl describe (po|pod|pods)\\b",
        when: { deployed: false, shortLive: false, badDeploy: false },
        complete: "reason",
        output: [
          `Name:         ${POD}`,
          "Namespace:    llm",
          "Containers:",
          "  main:",
          "    State:          Waiting",
          "      Reason:       CrashLoopBackOff",
          "    Last State:     Terminated",
          "      Reason:       Error",
          "      Message:      ...",
          "ValueError: " + KV_ERROR,
          "      Exit Code:    1",
          "      Started:      Fri, 04 Dec 2026 08:14:01 +0000",
          "      Finished:     Fri, 04 Dec 2026 08:17:11 +0000",
          "    Restart Count:  9",
          "    Limits:",
          "      amd.com/gpu:  1",
          "      cpu:          12",
          "      memory:       96Gi",
          "Events:",
          "  Type     Reason   Age                 From     Message",
          "  Warning  BackOff  14s (x187 over 55m)  kubelet  Back-off restarting failed container main in pod " + POD + "_llm",
        ],
        note: "Exit code 1: vLLM itself failed, the kubelet did not kill it. The full log has the memory numbers.",
      },
      {
        match: "^kubectl describe (po|pod|pods)\\b",
        output: [`Name:         ${NEW_POD}`, "Namespace:    llm", "Containers:", "  main:", "    State:          Running", "    Ready:          True", "    Restart Count:  0"],
      },
      { match: "^kubectl describe (isvc|inferenceservices?)\\b", when: { deployed: false }, output: ["Status:", "  Conditions:", "    Message:  Revision \"llm-demo-32b-predictor-00004\" failed with message: Container failed with: ValueError: The model's max seq len (65536) is larger than the maximum number of tokens that can be stored in KV cache (59344). ...", "    Reason:   RevisionFailed", "    Status:   False", "    Type:     PredictorReady"], complete: "reason" },

      // ---- logs
      { match: "^kubectl logs .*00003", output: ["INFO:     Application startup complete.", 'INFO:     10.67.24.19:0 - "POST /openai/v1/chat/completions HTTP/1.1" 400 Bad Request', 'INFO:     10.67.24.19:0 - "POST /openai/v1/chat/completions HTTP/1.1" 200 OK'], note: "This is the old revision. Look at the one that crashes." },
      { match: "^kubectl logs .*(-c[ =]?|--container[ =])(queue-proxy|istio-proxy)", output: ['{"severity":"INFO","message":"Starting queue-proxy"}', "# Nothing useful here. vLLM runs in the container main."] },
      { match: "^kubectl logs .*(-c[ =]?|--container[ =])storage-initializer", output: ["INFO:root:Copying contents of s3://wmf-ml-models/llm/demo-32b-instruct/ to local", "INFO:root:Successfully copied s3://wmf-ml-models/llm/demo-32b-instruct/ to /mnt/models"] },
      {
        match: "^kubectl logs .*(--previous|-p\\b)",
        when: { deployed: true },
        error: true,
        output: [`Error from server (BadRequest): previous terminated container "main" in pod "${NEW_POD}" not found`],
      },
      {
        match: "^kubectl logs .*(--previous|-p\\b)",
        when: { shortLive: true },
        error: true,
        output: [`Error from server (BadRequest): previous terminated container "main" in pod "${NEW_POD}" not found`],
      },
      { match: "^kubectl logs .*(--previous|-p\\b)", when: { badDeploy: true, greedyLive: true }, output: OOM_LOG, complete: "reason" },
      {
        match: "^kubectl logs (?!.*(-c\\b|--container))(?=.*(--previous|-p\\b))",
        output: ['Defaulted container "main" out of: main, queue-proxy, istio-proxy, storage-initializer (init)'].concat(CRASH_LOG),
        complete: "reason",
      },
      { match: "^kubectl logs .*(--previous|-p\\b)", output: CRASH_LOG, complete: "reason" },
      { match: "^kubectl logs", when: { deployed: true }, output: HEALTHY_LOG },
      { match: "^kubectl logs", when: { shortLive: true }, output: HEALTHY_LOG },
      {
        match: "^kubectl logs",
        output: CRASH_LOG.slice(0, 5),
        note: "This is the current attempt, still loading weights. Add `--previous` to read the run that crashed.",
      },

      // ---- costly moves on live objects
      {
        match: "^kubectl delete",
        cost: 10,
        error: true,
        note: "Only SREs can delete pods here. A new pod would read the same args and fail the same way.",
        output: [`Error from server (Forbidden): pods "${POD}" is forbidden: User "you" cannot delete resource "pods" in API group "" in the namespace "llm"`],
      },
      {
        match: "^kubectl (edit|patch|apply|scale|set)",
        cost: 10,
        error: true,
        note: "Do not change live objects by hand. The chart in deployment-charts is the source of truth.",
        output: ['Error from server (Forbidden): User "you" cannot patch resource "inferenceservices" in API group "serving.kserve.io" in the namespace "llm"'],
      },
      { match: "^kubectl exec", error: true, output: [`Error from server (Forbidden): pods "${POD}" is forbidden: User "you" cannot create resource "pods/exec" in API group "" in the namespace "llm"`] },
      { match: "^kubectl", output: ["# Try: kubectl get pods, kubectl describe pod NAME, kubectl logs NAME -c main --previous"], error: true },
      { match: "^(rocm-smi|amd-smi|nvidia-smi)", error: true, output: ["bash: command not found on the deployment server.", "# The GPU is on the ml-serve host, not here. The vLLM log reports the memory split."] },

      // ---- history of the change
      {
        match: "^git (log|show)",
        output: [
          "commit 3e9a1c47d2b8f05e6a7c9d1b2f4e8a6c0d3b5f71",
          "Author: A. Colleague <colleague@wikimedia.org>",
          "Date:   Fri Dec 4 08:02:19 2026 +0000",
          "",
          "    ml-services: raise llm-demo-32b context to 64k",
          "",
          "diff --git a/helmfile.d/ml-services/llm/values.yaml b/helmfile.d/ml-services/llm/values.yaml",
          "-          - \"--max-model-len=32768\"",
          "+          # The summary use case needs long prompts.",
          "+          - \"--max-model-len=65536\"",
        ],
        note: "Only max-model-len changed. The memory budget stayed at 0.85.",
      },
      { match: "^git", output: ["On branch master", "Your branch is up to date with 'origin/master'."] },

      // ---- the test request file
      {
        match: "^(ls|ls -[a-z]+) (~|/home/you)/?$",
        output: ["summarize-40k.json"],
      },
      {
        match: "^(cat|head|less|jq)\\b.*summarize-40k\\.json",
        output: [
          '{"model": "llm-demo-32b", "max_tokens": 200, "messages": [{"role": "system", "content": "Summarize the article in five bullet points."}, {"role": "user", "content": "== History ==\\nThe first settlement on the site dates from ...',
          "# The file is 161 KB: one article of about 39,800 tokens. The output stops here.",
        ],
      },

      // ---- deploy
      {
        match: "^helmfile -e ml-serve-eqiad diff",
        when: { edited: true, configFixed: true },
        set: { diffed: true },
        output: [
          "Comparing release=main, chart=wmf-stable/kserve-inference",
          "llm, llm-demo-32b, InferenceService (serving.kserve.io) has changed:",
          "            args:",
          "-             - --max-model-len=65536",
          "+             - --max-model-len=49152",
          "# (your exact change may differ)",
        ],
      },
      {
        match: "^helmfile -e ml-serve-eqiad diff",
        when: { edited: true },
        set: { diffed: true },
        output: ["Comparing release=main, chart=wmf-stable/kserve-inference", "llm, llm-demo-32b, InferenceService (serving.kserve.io) has changed:", "# (your edit to values.yaml)"],
      },
      { match: "^helmfile -e ml-serve-eqiad diff", output: ["Comparing release=main, chart=wmf-stable/kserve-inference", "No changes."] },
      {
        match: "^helmfile -e ml-serve-eqiad (sync|apply)",
        when: { configFixed: true, diffed: true },
        set: { deployed: true, shortLive: false, badDeploy: false, greedyLive: false },
        complete: "deploy",
        output: ["Upgrading release=main, chart=wmf-stable/kserve-inference", 'Release "main" has been upgraded. Happy Helming!', "UPDATED RELEASES:", "NAME   CHART                            VERSION", "main   wmf-stable/kserve-inference      0.4.2"],
      },
      {
        match: "^helmfile -e ml-serve-eqiad (sync|apply)",
        when: { configFixed: true },
        set: { deployed: true, shortLive: false, badDeploy: false, greedyLive: false },
        complete: "deploy",
        cost: 5,
        note: "It worked, but always run `diff` before `sync`. Diff is read-only and shows exactly what will change.",
        output: ["Upgrading release=main, chart=wmf-stable/kserve-inference", 'Release "main" has been upgraded. Happy Helming!'],
      },
      {
        match: "^helmfile -e ml-serve-eqiad (sync|apply)",
        when: { greedy: true },
        set: { badDeploy: true, greedyLive: true, deployed: false, shortLive: false },
        cost: 15,
        note: "Above 0.95 there is no headroom left for graph capture and the runtime. The new revision now fails with `HIP out of memory`. Keep `gpu-memory-utilization` at 0.95 or below.",
        output: ["Upgrading release=main, chart=wmf-stable/kserve-inference", 'Release "main" has been upgraded. Happy Helming!'],
      },
      {
        match: "^helmfile -e ml-serve-eqiad (sync|apply)",
        when: { tooShort: true },
        set: { shortLive: true, deployed: false, badDeploy: false, greedyLive: false },
        output: ["Upgrading release=main, chart=wmf-stable/kserve-inference", 'Release "main" has been upgraded. Happy Helming!'],
      },
      {
        match: "^helmfile -e ml-serve-eqiad (sync|apply)",
        when: { edited: true },
        set: { badDeploy: true, greedyLive: false, deployed: false, shortLive: false },
        cost: 15,
        note: "That config still does not fit in the KV cache. You rolled out another revision that crashes. Do the math before you deploy.",
        output: ["Upgrading release=main, chart=wmf-stable/kserve-inference", 'Release "main" has been upgraded. Happy Helming!'],
      },
      {
        match: "^helmfile -e ml-serve-eqiad (sync|apply)",
        cost: 5,
        note: "Never sync blind. `diff` would have shown that there is nothing to deploy: the broken config is already live.",
        output: ["Upgrading release=main, chart=wmf-stable/kserve-inference", "No changes. The release stays as it is."],
      },
      { match: "^helmfile -e ml-serve-codfw", output: ["# LLMs on Lift Wing run only in ml-serve-eqiad."] },
      { match: "^helmfile", output: ["Usage: helmfile -e CLUSTER diff|sync   (this ticket: ml-serve-eqiad)"], error: true },

      // ---- requests
      { match: "^curl (?!.*" + ENDPOINT_RE + ")(?=.*inference\\.discovery\\.wmnet)", output: ["HTTP/1.1 404 Not Found", "server: istio-envoy", "content-length: 0"], note: "LLMs use the internal endpoint `inference.svc.eqiad.wmnet:30443`." },
      { match: "^curl (?=.*" + ENDPOINT_RE + ")(?!.*Host: ?" + HOST_RE + ")", output: ["HTTP/1.1 404 Not Found", "date: Fri, 04 Dec 2026 09:41:12 GMT", "server: istio-envoy", "content-length: 0"], note: "The gateway found no route. The Host header must be `llm-demo-32b.llm.wikimedia.org`." },
      { match: "^curl (?=.*" + ENDPOINT_RE + ")(?!.*/openai/v1/)", output: ["HTTP/1.1 404 Not Found", "content-type: application/json", "server: istio-envoy", "", '{"detail":"Not Found"}'] },
      { match: "^curl (?=.*summarize-40k\\.json)", when: { deployed: true }, output: LONG_OK, complete: "verify" },
      { match: "^curl (?=.*summarize-40k\\.json)", when: { shortLive: true }, output: LONG_TOO_LONG, note: "The new revision runs, but its context limit is still below the 40,012 tokens of this request." },
      { match: "^curl (?=.*summarize-40k\\.json)", output: LONG_TOO_LONG, note: "The old revision 00003 (32k) answered. Traffic stays there while the new revision fails." },
      { match: "^curl (?=.*" + ENDPOINT_RE + ")", when: { deployed: true }, output: SHORT_OK, note: "Short prompts work. The ticket is about the 40k-token request: send `-d @/home/you/summarize-40k.json`." },
      { match: "^curl (?=.*" + ENDPOINT_RE + ")", output: SHORT_OK, note: "This short request works, but the old revision 00003 answered it. Send the 40k test request." },
      { match: "^curl .*api\\.wikimedia\\.org", output: ["# That is the external API Gateway. Test from inside production on the internal endpoint."] },
      { match: "^curl", output: ["curl: (6) Could not resolve host"], error: true },
    ],
    hints: [
      "Run `kube_env llm ml-serve-eqiad`, then `kubectl get pods`. Two revisions exist. Which one is ready?",
      "Read the crashed run: `kubectl logs POD -c main --previous`. Compare the KV cache capacity with `max_seq_len`.",
      "The KV cache holds 59,344 tokens. The request needs 40,012. Set `--max-model-len` between those, for example 49152. Then `helmfile -e ml-serve-eqiad diff`, `sync`, and send the test request again.",
    ],
    solution: [
      "kube_env llm ml-serve-eqiad",
      "kubectl get pods",
      `kubectl logs ${POD} -c main --previous`,
      { edit: "values.yaml", replace: [['"--max-model-len=65536"', '"--max-model-len=49152"']] },
      "helmfile -e ml-serve-eqiad diff",
      "helmfile -e ml-serve-eqiad sync",
      "kubectl get pods",
      'curl -s -i https://inference.svc.eqiad.wmnet:30443/openai/v1/chat/completions -H "Host: llm-demo-32b.llm.wikimedia.org" -H "Content-Type: application/json" -d @/home/you/summarize-40k.json',
    ],
    explain:
      "vLLM reserves `gpu_memory_utilization × total` GPU memory, loads the weights, profiles activations, and gives the rest to the KV cache. Here that is 81.58 − 61.03 − 1.26 − 4.80 = **14.49 GiB**. This model needs 2 × 64 layers × 8 KV heads × 128 × 2 bytes = **256 KiB per token**, so the cache holds 59,344 tokens. At startup vLLM checks that **one** sequence of `max_model_len` fits, and 65,536 does not. Two fixes work: set `--max-model-len` between 40,012 and 59,344, or raise `--gpu-memory-utilization` to 0.87 or more. A value above 0.95 leaves no room for graph capture and the runtime, so the pod fails with out-of-memory. Even at 0.87, the cache holds only one 64k sequence, so concurrent long requests queue or get preempted. A limit that fits the real need, such as 49152, is the better trade. Deleting or editing pods does not help: a new pod reads the same args. Meanwhile, Knative keeps traffic on the last ready revision, so the old 32k config still answers. Test a new config in the `experimental` namespace before production.",
    source: { title: "vLLM documentation (engine arguments: max_model_len, gpu_memory_utilization)", url: "https://docs.vllm.ai/en/latest/" },
  });
})();
