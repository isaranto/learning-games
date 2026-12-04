// Debug Dojo scenario: one event crashes a Kafka consumer again and again, and lag grows on one partition.
// The scenario is fictional. The Kafka tools and their output follow Apache Kafka.
(function () {
  "use strict";

  const BROKER = "kafka-main1006.eqiad.wmnet:9092";
  const TOPIC = "eqiad.mediawiki.page_change.v1";
  const TOPIC_RE = "eqiad\\.mediawiki\\.page_change\\.v1";
  const GROUP = "page-change-scorer";
  const DLQ = "eqiad.page-change-scorer.dead-letter";
  const STUCK = "48213907";
  const PODS = ["page-change-scorer-main-6d9f7c8b54-4kq2w", "page-change-scorer-main-6d9f7c8b54-9xv7m", "page-change-scorer-main-6d9f7c8b54-rt5hn"];
  const POD_RE = "page-change-scorer[\\w-]*";
  const CG = "^kafka-consumer-groups(\\.sh)? ";
  const HEAD = "GROUP              TOPIC                          PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG    CONSUMER-ID                                       HOST            CLIENT-ID";

  // One row of the consumer group table.
  const row = (p, cur, end, consumer, host) =>
    [GROUP.padEnd(18), TOPIC.padEnd(30), String(p).padEnd(10), String(cur).padEnd(15), String(end).padEnd(15), String(end - cur).padEnd(6), (consumer || "-").padEnd(49), (host || "-").padEnd(15), consumer ? GROUP : "-"].join(" ");
  const C1 = "rdkafka-1b7e2c4a-5f3d-4e8a-9c21-7a0d6e4b9f13";
  const C2 = "rdkafka-8f2c9d41-0a6b-4c37-b5e8-2d91f7c3a6e0";
  const C3 = "rdkafka-c04a7e19-3b8d-4f62-a1d5-96e2b0c8f475";

  const STUCK_1 = [
    HEAD,
    row(0, 48190288, 48190301, C1, "/10.67.21.14"),
    row(1, 48201775, 48201790, C1, "/10.67.21.14"),
    row(2, 48197340, 48197352, C2, "/10.67.23.88"),
    row(3, 48213907, 48261544, null, null),
    row(4, 48188913, 48188931, C3, "/10.67.25.41"),
    row(5, 48205166, 48205180, C3, "/10.67.25.41"),
  ];
  const STUCK_2 = [
    HEAD,
    row(0, 48190644, 48190650, C1, "/10.67.21.14"),
    row(1, 48202140, 48202151, C1, "/10.67.21.14"),
    row(2, 48197702, 48197709, C2, "/10.67.23.88"),
    row(3, 48213907, 48262911, C2, "/10.67.23.88"),
    row(4, 48189270, 48189283, C3, "/10.67.25.41"),
    row(5, 48205530, 48205541, C3, "/10.67.25.41"),
  ];
  const DRAINING = [
    HEAD,
    row(0, 48194410, 48194418, C1, "/10.67.21.14"),
    row(1, 48205905, 48205913, C1, "/10.67.21.14"),
    row(2, 48201466, 48201471, C2, "/10.67.23.88"),
    row(3, 48249320, 48266702, C2, "/10.67.23.88"),
    row(4, 48193036, 48193049, C3, "/10.67.25.41"),
    row(5, 48209294, 48209301, C3, "/10.67.25.41"),
  ];
  const DRAINED = [
    HEAD,
    row(0, 48195112, 48195117, C1, "/10.67.21.14"),
    row(1, 48206610, 48206618, C1, "/10.67.21.14"),
    row(2, 48202170, 48202174, C2, "/10.67.23.88"),
    row(3, 48267391, 48267402, C2, "/10.67.23.88"),
    row(4, 48193741, 48193746, C3, "/10.67.25.41"),
    row(5, 48209998, 48210006, C3, "/10.67.25.41"),
  ];
  const SKIPPED = [
    HEAD,
    row(0, 48191002, 48191009, C1, "/10.67.21.14"),
    row(1, 48202498, 48202504, C1, "/10.67.21.14"),
    row(2, 48198060, 48198066, C2, "/10.67.23.88"),
    row(3, 48263390, 48263398, C2, "/10.67.23.88"),
    row(4, 48189628, 48189640, C3, "/10.67.25.41"),
    row(5, 48205888, 48205893, C3, "/10.67.25.41"),
  ];

  const POISON =
    '{"$schema":"/mediawiki/page/change/1.1.0","meta":{"stream":"mediawiki.page_change.v1","domain":"en.wikipedia.org","dt":"2026-12-04T06:31:07Z","id":"3f6a9c2e-1b7d-4e05-a8c4-5d2f9e7b1a60"},"dt":"2026-12-04T06:31:06Z","wiki_id":"enwiki","page_change_kind":"visibility_change","page":{"page_id":7123456,"page_title":"Example_article","namespace_id":0,"is_redirect":false},"revision":{"rev_id":1260012345,"rev_parent_id":1260011020,"rev_dt":"2026-12-03T22:14:51Z","is_content_visible":false,"is_editor_visible":true,"is_comment_visible":true}}';
  const NORMAL =
    '{"$schema":"/mediawiki/page/change/1.1.0","meta":{"stream":"mediawiki.page_change.v1","domain":"de.wikipedia.org","dt":"2026-12-04T06:31:05Z"},"wiki_id":"dewiki","page_change_kind":"edit","page":{"page_id":10342,"page_title":"Beispiel","namespace_id":0},"revision":{"rev_id":250118803,"is_content_visible":true,"content_slots":{"main":{"slot_role":"main","content_model":"wikitext","content_size":18342}}}}';

  const CRASH_LOG = [
    "2026-12-04T09:12:40Z INFO  scorer.consumer: joined group page-change-scorer, generation 2214",
    `2026-12-04T09:12:40Z INFO  scorer.consumer: assigned partitions: ${TOPIC} [2, 3]`,
    `2026-12-04T09:12:40Z INFO  scorer.consumer: partition 3: resume at committed offset ${STUCK}`,
    `2026-12-04T09:12:41Z ERROR scorer.consumer: event failed: topic=${TOPIC} partition=3 offset=${STUCK} page_change_kind=visibility_change`,
    "Traceback (most recent call last):",
    '  File "/srv/app/scorer/consumer.py", line 74, in run',
    "    score = handle(event)",
    '  File "/srv/app/scorer/handler.py", line 19, in handle',
    '    size = event["revision"]["content_slots"]["main"]["content_size"]',
    "KeyError: 'content_slots'",
    "2026-12-04T09:12:41Z ERROR scorer.consumer: on_event_error=fail: exit without commit",
  ];
  const HEALTHY_LOG = [
    `2026-12-04T10:20:03Z INFO  scorer.consumer: assigned partitions: ${TOPIC} [2, 3]`,
    `2026-12-04T10:20:03Z INFO  scorer.consumer: partition 3: resume at committed offset ${STUCK}`,
    `2026-12-04T10:20:04Z WARN  scorer.consumer: event failed: partition=3 offset=${STUCK} KeyError: 'content_slots'`,
    `2026-12-04T10:20:04Z WARN  scorer.consumer: on_event_error=dead_letter: sent to ${DLQ}`,
    "2026-12-04T10:20:34Z INFO  scorer.consumer: partition 3: committed offset 48229113 (1,000 events/s)",
  ];

  const PODS_CRASHING = [
    "NAME                                        READY   STATUS             RESTARTS        AGE",
    `${PODS[0]}   1/1     Running            14 (6m ago)     3d`,
    `${PODS[1]}   0/1     CrashLoopBackOff   17 (52s ago)    3d`,
    `${PODS[2]}   1/1     Running            15 (3m10s ago)  3d`,
  ];
  const PODS_OK = [
    "NAME                                        READY   STATUS    RESTARTS   AGE",
    "page-change-scorer-main-7c4b8d9f62-2hn6p    1/1     Running   0          4m",
    "page-change-scorer-main-7c4b8d9f62-k8z3x    1/1     Running   0          4m",
    "page-change-scorer-main-7c4b8d9f62-w5q1d    1/1     Running   0          3m",
  ];
  const PODS_BAD = [
    "NAME                                        READY   STATUS             RESTARTS      AGE",
    "page-change-scorer-main-7c4b8d9f62-2hn6p    0/1     CrashLoopBackOff   3 (30s ago)   2m",
    "page-change-scorer-main-7c4b8d9f62-k8z3x    0/1     CrashLoopBackOff   3 (25s ago)   2m",
    `${PODS[2]}   1/1     Running            15 (5m ago)   3d`,
  ];

  const SYNC_OK = ["Upgrading release=main, chart=wmf-stable/python-webapp", 'Release "main" has been upgraded. Happy Helming!', "UPDATED RELEASES:", "NAME   CHART                      VERSION", "main   wmf-stable/python-webapp   1.3.7"];

  window.LL_DOJO = window.LL_DOJO || [];
  window.LL_DOJO.push({
    id: "dojo-kafka-poison",
    title: "The Message That Wouldn't Die",
    teaser: "Consumer lag grows on one partition, and only one.",
    icon: "stream",
    track: "data",
    difficulty: 4,
    unlockAfter: "ch4",
    host: "you@deploy",
    cwd: "/srv/deployment-charts/helmfile.d/services/page-change-scorer",
    budget: 100,
    brief:
      "`page-change-scorer` reads `eqiad.mediawiki.page_change.v1` (consumer group `page-change-scorer`) and scores each change. It runs on the **eqiad** Kubernetes cluster. Since 06:31 UTC, the consumer lag alert fires and keeps rising. The broker is `kafka-main1006.eqiad.wmnet:9092`. Find where the lag builds up and why, fix the consumer config, deploy, and see the lag drain. Do not lose events.",
    objectives: [
      { id: "lag", text: "Find where the lag builds up" },
      { id: "cause", text: "Find why the consumer cannot pass that offset" },
      { id: "fix", text: "Make the consumer stop blocking on one bad event" },
      { id: "deploy", text: "Deploy the fix with helmfile" },
      { id: "verify", text: "See the lag on the stuck partition drain" },
    ],
    help: [
      "kube_env NAMESPACE CLUSTER         set up kubectl (this ticket: page-change-scorer eqiad)",
      "kubectl get pods | logs NAME [--previous]",
      "kafka-consumer-groups.sh --bootstrap-server B --describe --group G",
      "kafka-topics.sh --bootstrap-server B --list | --describe --topic T",
      "kcat -C -b B -t TOPIC -p PARTITION -o OFFSET -c 1 -e",
      "helmfile -e CLUSTER diff | sync    preview or apply the chart",
      "edit values.yaml                   change the consumer config",
    ],
    vocabulary: [
      "kube_env", "kubectl", "get", "pods", "logs", "--previous", "describe", "kafka-consumer-groups.sh", "kafka-topics.sh", "kcat",
      "--bootstrap-server", BROKER, "--describe", "--group", GROUP, "--list", "--topic", TOPIC, DLQ, "helmfile", "eqiad", "diff", "sync",
      "values.yaml", "handler.py", "page-change-scorer", ...PODS,
    ],
    files: {
      "values.yaml": [
        "main_app:",
        "  image: repos/data-engineering/page-change-scorer",
        '  version: "2026-11-27-143012-production"',
        "  replicas: 3",
        "  requests: { cpu: 1, memory: 2Gi }",
        "  limits: { cpu: 2, memory: 3Gi }",
        "config:",
        "  public:",
        "    kafka:",
        `      bootstrap_servers: ${BROKER}`,
        `      group_id: ${GROUP}`,
        "      topics:",
        `        - ${TOPIC}`,
        "      enable_auto_commit: false",
        "      auto_offset_reset: earliest",
        "      max_poll_records: 100",
        "    scorer:",
        "      output_topic: eqiad.page-change-scorer.scores",
        "      # This value sets what the consumer does when one event fails: fail, skip or dead_letter.",
        "      on_event_error: fail",
        "      # The dead_letter mode sends each failed event to this topic, with the error in the headers.",
        '      dead_letter_topic: ""',
        "",
      ].join("\n"),
      "handler.py": [
        '"""Score one page_change event.',
        "",
        "This file is a copy of scorer/handler.py at the deployed version.",
        "A change here needs a new image from CI.",
        '"""',
        "from scorer.model import predict",
        "",
        "",
        "def handle(event: dict) -> dict:",
        '    """Return a score for the new revision of a page."""',
        '    page = event["page"]',
        '    revision = event["revision"]',
        "    features = {",
        '        "namespace": page["namespace_id"],',
        '        "kind": event["page_change_kind"],',
        "    }",
        "    # Use the size of the main slot as a feature.",
        "    # The code expects content_slots in every event.",
        '    size = event["revision"]["content_slots"]["main"]["content_size"]',
        '    features["size"] = size',
        '    return {"rev_id": revision["rev_id"], "score": predict(features)}',
        "",
      ].join("\n"),
    },
    fileRules: [
      { file: "values.yaml", test: "[\\s\\S]", set: { edited: true, diffed: false } },
      {
        file: "values.yaml",
        test:
          "^(?=[\\s\\S]*^\\s*on_event_error:\\s*[\"']?dead_letter[\"']?\\s*(#.*)?$)(?=[\\s\\S]*^\\s*dead_letter_topic:\\s*[\"']?eqiad\\.page-change-scorer\\.dead-letter[\"']?\\s*(#.*)?$)",
        set: { dlq: true },
        unset: { dlq: false },
        complete: "fix",
        note: "Failed events now go to the dead-letter topic. The consumer commits and moves on.",
      },
      {
        file: "values.yaml",
        test: "^\\s*on_event_error:\\s*[\"']?skip[\"']?\\s*(#.*)?$",
        set: { skip: true },
        unset: { skip: false },
        complete: "fix",
        note: "This unblocks the partition. But `skip` drops each failed event without a record.",
      },
      {
        file: "values.yaml",
        test: "^\\s*on_event_error:\\s*[\"']?dead_letter",
        not: "^\\s*dead_letter_topic:\\s*[\"']?eqiad\\.page-change-scorer\\.dead-letter[\"']?\\s*(#.*)?$",
        set: { badTopic: true },
        unset: { badTopic: false },
      },
      { file: "handler.py", test: "[\\s\\S]", set: { codeEdited: true } },
    ],
    commands: [
      // ---- environment
      { match: "^kube_env page-change-scorer eqiad$", set: { env: true }, output: [] },
      { match: "^kube_env", output: ["Usage: kube_env NAMESPACE CLUSTER   (this ticket: page-change-scorer eqiad)"], error: true },
      {
        match: "^kubectl",
        when: { env: false },
        error: true,
        output: ["error: You must be logged in to the server (the server has asked for the client to provide credentials)", "# Run kube_env NAMESPACE CLUSTER first."],
      },

      // ---- consumer group: costly resets first, then describe
      {
        match: CG + "(?=.*--reset-offsets)(?=.*--to-latest)(?=.*--execute)",
        set: { offsetsMoved: true },
        cost: 30,
        note: "Data loss. `--to-latest` jumps over every unread event in every partition, about 49,000 on partition 3 alone. Nobody scores them now. Moving offsets hides lag. It does not fix the consumer.",
        output: [
          "GROUP              TOPIC                          PARTITION  NEW-OFFSET",
          `${GROUP.padEnd(18)} ${TOPIC.padEnd(30)} 0          48190652`,
          `${GROUP.padEnd(18)} ${TOPIC.padEnd(30)} 1          48202155`,
          `${GROUP.padEnd(18)} ${TOPIC.padEnd(30)} 2          48197712`,
          `${GROUP.padEnd(18)} ${TOPIC.padEnd(30)} 3          48263010`,
          `${GROUP.padEnd(18)} ${TOPIC.padEnd(30)} 4          48189286`,
          `${GROUP.padEnd(18)} ${TOPIC.padEnd(30)} 5          48205544`,
        ],
      },
      {
        match: CG + "(?=.*--reset-offsets)(?=.*--execute)",
        set: { offsetsMoved: true },
        cost: 10,
        note: "Moving offsets by hand while consumers run is a race. It skips the event once and leaves no record of it. The next event like it blocks the partition again.",
        output: ["GROUP              TOPIC                          PARTITION  NEW-OFFSET", `${GROUP.padEnd(18)} ${TOPIC.padEnd(30)} 3          48213908`],
      },
      {
        match: CG + "(?=.*--reset-offsets)",
        output: [
          "WARN: No action will be performed as the --execute option is missing. In a future major release, the default behavior of this command will be to prompt the user before executing the reset rather than doing a dry run. You should add the --dry-run option explicitly if you are scripting this command and want to keep the current default behavior without prompting.",
          "",
          "GROUP              TOPIC                          PARTITION  NEW-OFFSET",
          `${GROUP.padEnd(18)} ${TOPIC.padEnd(30)} 3          48263010`,
        ],
        note: "Dry run only. Think about which events this would skip.",
      },
      { match: CG + "(?!.*--bootstrap-server)", error: true, output: ['Missing required argument "[bootstrap-server]"'] },
      { match: CG + ".*--list", output: ["page-change-scorer", "page-change-scorer-staging", "mw-page-change-enrich", "cirrussearch-updater"] },
      { match: CG + "(?=.*--describe)(?!.*--group[ =]page-change-scorer\\b)(?=.*--group[ =])", error: true, output: ["Error: Consumer group does not exist.", "# Check the name with --list. This ticket: page-change-scorer"] },
      { match: CG + "(?=.*--describe)(?!.*--group)", error: true, output: ["Option [describe] takes one of these options: [all-groups], [group]"] },
      { match: CG + ".*--describe", when: { deployed: true, drained: true }, output: DRAINED, complete: "verify", note: "Partition 3 is back to near-zero lag." },
      { match: CG + ".*--describe", when: { deployed: true }, set: { drained: true }, output: DRAINING, complete: "verify", note: "Partition 3 moves again. The lag falls fast." },
      { match: CG + ".*--describe", when: { offsetsMoved: true }, output: SKIPPED, complete: "lag", note: "Lag is low because offsets moved, not because the bug is fixed. The next event like this one blocks the partition again." },
      { match: CG + ".*--describe", when: { described: true }, output: STUCK_2, complete: "lag", note: "Partition 3: CURRENT-OFFSET has not moved, LOG-END-OFFSET has. The other partitions are fine." },
      { match: CG + ".*--describe", set: { described: true }, output: STUCK_1, complete: "lag" },
      { match: "^kafka-consumer-groups", error: true, output: ["Usage: kafka-consumer-groups.sh --bootstrap-server B --describe --group G"] },

      // ---- topics
      {
        match: "^kafka-topics(\\.sh)? .*--delete",
        cost: 25,
        error: true,
        note: "Never delete a shared production topic. Other teams consume it, and the poison event is only one of millions of good events.",
        output: [`Error while executing topic command : Topic authorization failed.`, `[2026-12-04 09:31:22,104] ERROR org.apache.kafka.common.errors.TopicAuthorizationException: Not authorized to access topics: [${TOPIC}]`],
      },
      {
        match: "^kafka-topics(\\.sh)? .*(--alter|--partitions)",
        cost: 10,
        error: true,
        note: "More partitions do not help. The bad event stays at its offset in partition 3, and new partitions change the key-to-partition mapping for every producer.",
        output: [`Error while executing topic command : Topic authorization failed.`],
      },
      { match: "^kafka-topics(\\.sh)? (?!.*--bootstrap-server)", error: true, output: ['Missing required argument "[bootstrap-server]"'] },
      { match: "^kafka-topics(\\.sh)? .*--list", output: [`codfw.mediawiki.page_change.v1`, DLQ, "eqiad.page-change-scorer.scores", TOPIC, "eqiad.mediawiki.page_content_change.v1"] },
      {
        match: "^kafka-topics(\\.sh)? .*--describe",
        output: [
          `Topic: ${TOPIC}	TopicId: q2Rw7xYtS3uLk9vB0aJ4hQ	PartitionCount: 6	ReplicationFactor: 3	Configs: retention.ms=604800000`,
          `	Topic: ${TOPIC}	Partition: 0	Leader: 1006	Replicas: 1006,1007,1008	Isr: 1006,1007,1008`,
          `	Topic: ${TOPIC}	Partition: 1	Leader: 1007	Replicas: 1007,1008,1009	Isr: 1007,1008,1009`,
          `	Topic: ${TOPIC}	Partition: 2	Leader: 1008	Replicas: 1008,1009,1006	Isr: 1008,1009,1006`,
          `	Topic: ${TOPIC}	Partition: 3	Leader: 1009	Replicas: 1009,1006,1007	Isr: 1009,1006,1007`,
          `	Topic: ${TOPIC}	Partition: 4	Leader: 1006	Replicas: 1006,1008,1009	Isr: 1006,1008,1009`,
          `	Topic: ${TOPIC}	Partition: 5	Leader: 1007	Replicas: 1007,1009,1006	Isr: 1007,1009,1006`,
        ],
        note: "The brokers and replicas look healthy. The problem is in the consumer.",
      },
      { match: "^kafka-topics", error: true, output: ["Usage: kafka-topics.sh --bootstrap-server B --list | --describe --topic T"] },

      // ---- read single events
      { match: "^(kcat|kafkacat) (?=.*-t ?" + DLQ.replace(/\./g, "\\.") + ")", when: { dlq: true, deployed: true }, output: [POISON, "% Reached end of topic " + DLQ + " [0] at offset 1"] },
      { match: "^(kcat|kafkacat) (?=.*-t ?" + DLQ.replace(/\./g, "\\.") + ")", output: ["% Reached end of topic " + DLQ + " [0] at offset 0"] },
      { match: "^(kcat|kafkacat) (?=.*-t ?" + TOPIC_RE + ")(?=.*-p ?3\\b)(?=.*-o ?" + STUCK + "\\b)", output: [POISON], complete: "cause", note: "`visibility_change` with `is_content_visible: false`. The event has no `content_slots`, and it is still valid for the schema." },
      { match: "^(kcat|kafkacat) (?=.*-t ?" + TOPIC_RE + ")", output: [NORMAL], note: "A normal event. Read the one at the stuck offset of the stuck partition." },
      { match: "^(kcat|kafkacat)", error: true, output: ["% ERROR: Topic not found or no access. Usage: kcat -C -b BROKER -t TOPIC -p PARTITION -o OFFSET -c 1 -e"] },
      { match: "^kafka-console-consumer(\\.sh)? (?=.*--partition 3\\b)(?=.*--offset " + STUCK + "\\b)", output: [POISON, "Processed a total of 1 messages"], complete: "cause" },
      { match: "^kafka-console-consumer", output: [NORMAL, "Processed a total of 1 messages"], note: "Add `--partition 3 --offset " + STUCK + " --max-messages 1` to read the stuck event." },

      // ---- pods and logs
      { match: "^kubectl get (po|pod|pods)\\b", when: { deployed: true }, output: PODS_OK },
      { match: "^kubectl get (po|pod|pods)\\b", when: { badDeploy: true }, output: PODS_BAD },
      { match: "^kubectl get (po|pod|pods)\\b", output: PODS_CRASHING, note: "All three pods restart, in turn. Each one crashes when it gets partition 3." },
      {
        match: "^kubectl describe (po|pod|pods)\\b",
        when: { deployed: false },
        output: [`Name:         ${PODS[1]}`, "Namespace:    page-change-scorer", "Containers:", "  page-change-scorer-main:", "    State:          Waiting", "      Reason:       CrashLoopBackOff", "    Last State:     Terminated", "      Reason:       Error", "      Exit Code:    1", "    Restart Count:  17", "Events:", "  Warning  BackOff  52s (x61 over 2h)  kubelet  Back-off restarting failed container page-change-scorer-main"],
        note: "Exit code 1: the app exits by itself. Read its log.",
      },
      { match: "^kubectl describe (po|pod|pods)\\b", output: ["Name:         page-change-scorer-main-7c4b8d9f62-2hn6p", "    State:          Running", "    Restart Count:  0"] },
      { match: "^kubectl logs .*(--previous|-p\\b)", when: { badDeploy: true }, output: ["2026-12-04T10:05:12Z ERROR scorer.consumer: cannot start: on_event_error=dead_letter needs an existing dead_letter_topic"] },
      { match: "^kubectl logs .*(--previous|-p\\b)", when: { deployed: true }, error: true, output: ['Error from server (BadRequest): previous terminated container "page-change-scorer-main" in pod "page-change-scorer-main-7c4b8d9f62-2hn6p" not found'] },
      { match: "^kubectl logs .*(--previous|-p\\b)", output: CRASH_LOG, complete: "cause" },
      { match: "^kubectl logs", when: { deployed: true }, output: HEALTHY_LOG },
      { match: "^kubectl logs", output: CRASH_LOG.slice(0, 3), note: "This run has not reached the bad event yet. Add `--previous` to read the run that crashed, or wait." },
      {
        match: "^kubectl (rollout restart|delete)",
        cost: 5,
        note: "A restart re-reads the same committed offset and crashes on the same event. It also triggers a rebalance that pauses every partition.",
        output: ["deployment.apps/page-change-scorer-main restarted"],
      },
      { match: "^kubectl (edit|patch|apply|scale|set)", cost: 10, error: true, note: "Do not change live objects by hand. The chart is the source of truth.", output: ['Error from server (Forbidden): User "you" cannot patch resource "deployments" in API group "apps" in the namespace "page-change-scorer"'] },
      { match: "^kubectl", error: true, output: ["# Try: kubectl get pods, kubectl logs POD --previous"] },

      // ---- deploy
      {
        match: "^helmfile -e eqiad diff",
        when: { edited: true },
        set: { diffed: true },
        output: [
          "Comparing release=main, chart=wmf-stable/python-webapp",
          "page-change-scorer, page-change-scorer-main-config, ConfigMap (v1) has changed:",
          "-     on_event_error: fail",
          "+     on_event_error: dead_letter",
          '-     dead_letter_topic: ""',
          `+     dead_letter_topic: ${DLQ}`,
          "# (your exact change may differ)",
        ],
      },
      { match: "^helmfile -e eqiad diff", when: { codeEdited: true }, output: ["Comparing release=main, chart=wmf-stable/python-webapp", "No changes."], note: "Your edit to `handler.py` is not in the chart. Code changes need a new image from CI. The consumer already has a config switch for this case." },
      { match: "^helmfile -e eqiad diff", output: ["Comparing release=main, chart=wmf-stable/python-webapp", "No changes."] },
      { match: "^helmfile -e eqiad (sync|apply)", when: { dlq: true, diffed: true }, set: { deployed: true, badDeploy: false }, complete: "deploy", output: SYNC_OK },
      { match: "^helmfile -e eqiad (sync|apply)", when: { dlq: true }, set: { deployed: true, badDeploy: false }, complete: "deploy", cost: 5, note: "It worked, but always run `diff` before `sync`.", output: SYNC_OK },
      {
        match: "^helmfile -e eqiad (sync|apply)",
        when: { skip: true },
        set: { deployed: true, badDeploy: false },
        complete: "deploy",
        cost: 10,
        note: "Lag drains, but `skip` threw the bad event away with no record. The ticket said: do not lose events. A dead-letter topic keeps them for replay.",
        output: SYNC_OK,
      },
      {
        match: "^helmfile -e eqiad (sync|apply)",
        when: { badTopic: true },
        set: { badDeploy: true },
        cost: 10,
        note: "The new pods do not start: `dead_letter` needs an existing topic. Check `kafka-topics.sh --list`.",
        output: SYNC_OK,
      },
      {
        match: "^helmfile -e eqiad (sync|apply)",
        cost: 5,
        note: "This deploy changes nothing about how the consumer handles a failed event. The pods restart and crash on the same offset.",
        output: ["Upgrading release=main, chart=wmf-stable/python-webapp", "No changes. The release stays as it is."],
      },
      { match: "^helmfile -e (staging|codfw)", output: ["# The stuck consumer group runs in eqiad. Fix it there."] },
      { match: "^helmfile", error: true, output: ["Usage: helmfile -e CLUSTER diff|sync   (this ticket: eqiad)"] },
    ],
    hints: [
      "Run `kafka-consumer-groups.sh --bootstrap-server kafka-main1006.eqiad.wmnet:9092 --describe --group page-change-scorer` twice. Which CURRENT-OFFSET does not move?",
      "Run `kube_env page-change-scorer eqiad`, then `kubectl logs POD --previous`. Every crash names the same partition and offset.",
      "Do not move offsets. In `values.yaml`, set `on_event_error: dead_letter` and `dead_letter_topic: eqiad.page-change-scorer.dead-letter`. Then `helmfile -e eqiad diff` and `sync`, and describe the group again.",
    ],
    solution: [
      `kafka-consumer-groups.sh --bootstrap-server ${BROKER} --describe --group ${GROUP}`,
      "kube_env page-change-scorer eqiad",
      `kubectl logs ${PODS[1]} --previous`,
      { edit: "values.yaml", replace: [["on_event_error: fail", "on_event_error: dead_letter"], ['dead_letter_topic: ""', `dead_letter_topic: ${DLQ}`]] },
      "helmfile -e eqiad diff",
      "helmfile -e eqiad sync",
      `kafka-consumer-groups.sh --bootstrap-server ${BROKER} --describe --group ${GROUP}`,
    ],
    explain:
      "Kafka keeps order inside a partition, and a consumer group commits one offset per partition. The consumer commits only after it processes an event. One `visibility_change` event without `content_slots` is valid for the schema, but the handler expects that field and raises `KeyError`. The pod exits before the commit, restarts, and reads the same offset again. The group then moves partition 3 to the next pod, and that pod crashes too. Lag grows only where the poison event sits. A **dead-letter topic** fixes the loop without data loss: the consumer stores the failed event with its error, commits, and continues. Later, you fix `handler.py` and replay the dead-letter events. `--reset-offsets --to-latest` skips thousands of good events. More partitions do not move the bad event. Restarts only repeat the crash. `skip` unblocks the partition but leaves no record of the event.",
    source: { title: "Apache Kafka documentation — Managing consumer groups", url: "https://kafka.apache.org/documentation/#basic_ops_consumer_group" },
  });
})();
