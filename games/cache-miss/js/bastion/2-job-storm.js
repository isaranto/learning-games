// Bastion session: slow down one job type that overloads the databases. See README.md for the schema.
(function () {
  "use strict";

  const VALUES = [
    "# changeprop-jobqueue: jobs with a dedicated consumer",
    "main_app:",
    "  jobqueue:",
    "    high_traffic_jobs_config:",
    "      categoryMembershipChange:",
    "        enabled: true",
    "        concurrency: 200",
    "      cdnPurge:",
    "        enabled: true",
    "        concurrency: 30",
    "      htmlCacheUpdate:",
    "        enabled: true",
    "        concurrency: 40",
    "",
  ].join("\n");

  const DASHBOARD = (calm) => [
    "External Storage (es) – connections and query rate, eqiad",
    calm ? "  es1035  connections:  210   queries/s:  1,900   OK" : "  es1035  connections: 4,870   queries/s: 31,200   CRITICAL",
    calm ? "  es1036  connections:  198   queries/s:  1,850   OK" : "  es1036  connections: 4,912   queries/s: 30,870   CRITICAL",
    "",
    "Job processing rate (changeprop-jobqueue), top 3",
    calm ? "  categoryMembershipChange      310/s" : "  categoryMembershipChange    6,420/s   << far above its usual 300/s",
    "  cdnPurge                      190/s",
    "  htmlCacheUpdate               120/s",
  ];

  const DIFF = [
    "Comparing release=main, chart=wmf-stable/changeprop",
    "changeprop-jobqueue, changeprop-jobqueue-main, ConfigMap (v1) has changed:",
    "-         concurrency: 200",
    "+         concurrency: 50",
    "",
    "Do you really want to apply? [y/N]: y",
    "UPDATED RELEASES:",
    "NAME   CHART                     VERSION",
    "main   wmf-stable/changeprop     0.13.2",
  ];

  window.CM_DOJO = window.CM_DOJO || [];
  window.CM_DOJO.push({
    id: "bastion-job-storm",
    line: "mediawiki",
    title: "Job Storm",
    teaser: "External Storage is drowning in queries. One job type is to blame.",
    difficulty: 3,
    host: "deploy1003.eqiad.wmnet",
    cwd: "/srv/deployment-charts/helmfile.d/services/changeprop-jobqueue",
    task: "T389498",
    recovery: "ExternalStorage connections in eqiad are OK",
    brief: "The External Storage databases in eqiad have thousands of connections. MediaWiki itself is fine, so the load comes from somewhere else. Find the job type behind it, lower its concurrency in changeprop-jobqueue, deploy, and check that the databases calm down.",
    objectives: [
      { id: "find", text: "Find which job type drives the load" },
      { id: "edit", text: "Lower that job's `concurrency` to 50 or less (or disable it) in `values.yaml`" },
      { id: "deploy", text: "Deploy changeprop-jobqueue in eqiad with helmfile" },
      { id: "verify", text: "Check the dashboard again" },
      { id: "log", text: "`!log` the change" },
    ],
    help: [
      "cat dashboard.txt                      what the graphs show",
      "cat values.yaml / edit values.yaml     the service's configuration",
      "helmfile -e eqiad -i diff              show what would change",
      "helmfile -e eqiad -i apply             deploy to eqiad",
      "kube_env changeprop-jobqueue eqiad; kubectl get pods",
    ],
    vocabulary: ["dashboard.txt", "values.yaml", "helmfile", "-e", "eqiad", "-i", "apply", "diff", "kube_env", "kubectl", "categoryMembershipChange"],
    files: { "values.yaml": VALUES, "dashboard.txt": DASHBOARD(false).join("\n") },
    fileRules: [
      {
        file: "values.yaml",
        test: "categoryMembershipChange:\\s*\\n\\s*(enabled: false|enabled: true\\s*\\n\\s*concurrency: ([0-9]|[1-4][0-9]|50)\\s*$)",
        set: { edited: true },
        unset: { edited: false },
        complete: "edit",
        note: "Saved. Nothing changes in production until you deploy.",
      },
    ],
    commands: [
      { match: "^cat dashboard\\.txt$", when: { deployed: false }, output: DASHBOARD(false), complete: "find" },
      { match: "^cat dashboard\\.txt$", when: { deployed: true }, output: DASHBOARD(true), complete: "verify" },
      { match: "^helmfile -e eqiad( -i)? diff", when: { edited: true }, output: DIFF.slice(0, 4) },
      { match: "^helmfile -e eqiad( -i)? diff", when: { edited: false }, output: ["Comparing release=main, chart=wmf-stable/changeprop", "(no changes)"] },
      { match: "^helmfile -e eqiad( -i)? (apply|sync)", when: { edited: true }, set: { deployed: true }, output: DIFF, complete: "deploy", chatter: [{ who: "jinxer-wm", text: "RESOLVED: ExternalStorageConnectionsHigh: es1035 and es1036 back to normal" }] },
      { match: "^helmfile -e eqiad( -i)? (apply|sync)", when: { edited: false }, output: ["Comparing release=main, chart=wmf-stable/changeprop", "No affected releases"], note: "Nothing to deploy yet: you have not changed values.yaml." },
      { match: "^helmfile -e codfw", output: ["Comparing release=main, chart=wmf-stable/changeprop", "No affected releases"], note: "The jobs run in the primary data center, eqiad. That is where the change matters." },
      { match: "^kube_env ", set: { kube: true }, output: [] },
      { match: "^kubectl .*get pods", when: { kube: true }, output: ["NAME                                    READY   STATUS    RESTARTS   AGE", "changeprop-jobqueue-main-7d9f6c5b9-2kq8x   2/2     Running   0          3d", "changeprop-jobqueue-main-7d9f6c5b9-8vbzm   2/2     Running   0          3d"] },
      { match: "^kubectl ", when: { kube: false }, output: ["The connection to the server localhost:8080 was refused - did you specify the right host or port?"], error: true, note: "Run `kube_env changeprop-jobqueue eqiad` first." },
      { match: "^kubectl .*delete pod", output: ["pod \"changeprop-jobqueue-main-7d9f6c5b9-2kq8x\" deleted"], cost: 10, note: "A restart does not change the job rate. The new pod reads the same configuration." },
      { match: "^scap ", output: ["# scap deploys MediaWiki. Changeprop is a Kubernetes service: use helmfile."], error: true },
      { match: "^helmfile", output: ["usage: helmfile -e eqiad -i (diff | apply)"], error: true },
    ],
    logRules: [{ match: "categoryMembershipChange|changeprop", when: { deployed: true }, complete: "log", note: "Logged." }],
    hints: [
      "`cat dashboard.txt`: one job type runs twenty times faster than usual.",
      "Edit `values.yaml` and set `concurrency` of `categoryMembershipChange` to 50 or less.",
      "Then `helmfile -e eqiad -i apply`, `cat dashboard.txt`, and `!log lowered categoryMembershipChange concurrency in changeprop-jobqueue - T389498`.",
    ],
    solution: [
      "cat dashboard.txt",
      { edit: "values.yaml", replace: [["concurrency: 200", "concurrency: 50"]] },
      "helmfile -e eqiad -i diff",
      "helmfile -e eqiad -i apply",
      "cat dashboard.txt",
      "!log lowered categoryMembershipChange concurrency in changeprop-jobqueue - T389498",
    ],
    explain: "Jobs with a dedicated consumer in `high_traffic_jobs_config` can be tuned one by one. During the 2025 External Storage incident, the responders reduced, then disabled, the concurrency of this job to protect the databases while they fixed the real cause.",
    source: { title: "Incidents/2025-03-12 ExternalStorage Database Cluster Overload", url: "https://wikitech.wikimedia.org/wiki/Incidents/2025-03-12_ExternalStorage_Database_Cluster_Overload" },
  });
})();
