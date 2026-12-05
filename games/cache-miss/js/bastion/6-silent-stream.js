// Bastion session: a stream went quiet after a config change. See README.md for the schema.
(function () {
  "use strict";

  const KCAT = "^kcat -C -b kafka-jumbo10\\d\\d\\.eqiad\\.wmnet(:9092)? .*-t ";

  window.CM_DOJO = window.CM_DOJO || [];
  window.CM_DOJO.push({
    id: "bastion-silent-stream",
    line: "data",
    title: "Silent Stream",
    teaser: "A dataset has no rows since last week. Nothing crashed, nothing paged.",
    difficulty: 3,
    host: "deploy1003.eqiad.wmnet",
    cwd: "/srv/mediawiki-staging",
    task: "T398187",
    recovery: "eventgate-analytics event rate is back to normal",
    brief: "An analyst reports that the API request dataset has no data for the last five days. Check whether events still arrive in Kafka, find the change that stopped them, revert it with scap, and check that events flow again.",
    objectives: [
      { id: "silent", text: "Confirm that the API request stream is silent in Kafka" },
      { id: "compare", text: "Check that another stream still flows" },
      { id: "find", text: "Find the config change that stopped the events" },
      { id: "revert", text: "Revert it with `scap backport --revert`" },
      { id: "verify", text: "See fresh events in the stream" },
      { id: "log", text: "`!log` the revert" },
    ],
    help: [
      "kcat -C -b kafka-jumbo1013.eqiad.wmnet:9092 -t TOPIC -o -3 -e      last 3 messages",
      "    topics: eqiad.mediawiki.api-request, eqiad.mediawiki.page_change.v1",
      "git log --oneline -5                       recent config changes",
      "git show COMMIT                            one change",
      "scap backport --revert CHANGE_NUMBER       revert a merged change and deploy the revert",
    ],
    vocabulary: ["kcat", "-C", "-b", "kafka-jumbo1013.eqiad.wmnet:9092", "-t", "eqiad.mediawiki.api-request", "eqiad.mediawiki.page_change.v1", "-o", "-e", "git", "log", "--oneline", "show", "scap", "backport", "--revert", "1159871"],
    files: {},
    commands: [
      { match: KCAT + "eqiad\\.mediawiki\\.api-request", when: { reverted: false }, output: ['{"meta":{"dt":"2025-06-25T09:45:58Z","stream":"mediawiki.api-request"},"http":{"method":"GET"},"api_action":"query"}', "% Reached end of topic eqiad.mediawiki.api-request [0] at offset 9827361102: exiting"], complete: "silent", note: "The newest event is from 25 June, 09:45. Nothing since." },
      { match: KCAT + "eqiad\\.mediawiki\\.api-request", when: { reverted: true }, output: ['{"meta":{"dt":"2025-06-30T11:42:03Z","stream":"mediawiki.api-request"},"api_action":"parse"}', '{"meta":{"dt":"2025-06-30T11:42:03Z","stream":"mediawiki.api-request"},"api_action":"query"}'], complete: "verify" },
      { match: KCAT + "eqiad\\.mediawiki\\.page_change", output: ['{"meta":{"dt":"2025-06-30T11:02:17Z","stream":"mediawiki.page_change.v1"},"page_change_kind":"edit"}', "% Reached end of topic: exiting"], complete: "compare", note: "Page change events are fresh. Kafka and EventGate work: the producer stopped sending." },
      { match: "^kcat", output: ["% ERROR: give a broker (-b kafka-jumbo1013.eqiad.wmnet:9092) and a topic (-t)"], error: true },
      {
        match: "^git log",
        output: [
          "a41c9e2 (HEAD -> master) Enable new search UI on group1 wikis",
          "7d03b55 Logging: move api-request channel to the new structured config",
          "c2e8f10 Add a new interwiki prefix",
          "9fb1a77 Raise upload size limit on testwiki",
        ],
        note: "One change on 25 June touched logging.",
      },
      {
        match: "^git show 7d03b55",
        output: [
          "commit 7d03b55",
          "Date:   Wed Jun 25 09:46:12 2025",
          "",
          "    Logging: move api-request channel to the new structured config",
          "",
          "    Change-Id: I6a1e...  Reviewed-on: https://gerrit.wikimedia.org/r/1159871",
          "",
          "-\t'api-request' => [ 'eventbus' => 'debug' ],",
          "+\t'api-request' => [ 'eventbus' => false ],",
        ],
        complete: "find",
        note: "`eventbus => false`: the channel no longer sends events through EventBus.",
      },
      { match: "^git show", output: ["# This change does not touch logging."] },
      { match: "^git revert", output: ["# A local revert is not deployed. Use scap backport --revert with the Gerrit change number."] },
      {
        match: "^scap backport --revert 1159871$",
        set: { reverted: true },
        output: [
          "Created revert patch https://gerrit.wikimedia.org/r/1160402",
          "Waiting for CI... Verified +2. Merged.",
          "Deploying to testservers... Changes are live on the testservers.",
          "Continue with sync? [y/N]: y",
          "sync-world: 100% (in-flight: 0; ok: 1; fail: 0; left: 0)",
          "Finished scap backport (duration: 08m 41s)",
        ],
        complete: "revert",
        chatter: [{ who: "logmsgbot", text: "you@deploy1003 Finished scap backport: Revert \"Logging: move api-request channel to the new structured config\" (duration: 08m 41s)" }],
      },
      { match: "^scap backport --revert", output: ["That change is not about logging. Find the right change number with git."], cost: 15, note: "Reverting the wrong change ships a regression of its own." },
      { match: "^scap", output: ["usage: scap backport --revert CHANGE_NUMBER"], error: true },
    ],
    logRules: [{ match: "1159871|api-request|eventbus|logging", when: { reverted: true }, complete: "log", note: "Logged. Also file a task: this data loss had no alert." }],
    hints: [
      "Read the last messages of `eqiad.mediawiki.api-request` with kcat. Look at the timestamps.",
      "Compare with `eqiad.mediawiki.page_change.v1`, then look at `git log --oneline -5` and `git show 7d03b55`.",
      "`scap backport --revert 1159871`, read the api-request topic again, then `!log`.",
    ],
    solution: [
      "kcat -C -b kafka-jumbo1013.eqiad.wmnet:9092 -t eqiad.mediawiki.api-request -o -3 -e",
      "kcat -C -b kafka-jumbo1013.eqiad.wmnet:9092 -t eqiad.mediawiki.page_change.v1 -o -3 -e",
      "git log --oneline -5",
      "git show 7d03b55",
      "scap backport --revert 1159871",
      "kcat -C -b kafka-jumbo1013.eqiad.wmnet:9092 -t eqiad.mediawiki.api-request -o -3 -e",
      "!log reverted 1159871: api-request logging stopped flowing through EventBus - T398187",
    ],
    explain: "In June 2025 a MediaWiki config change disabled logging through EventBus, and four streams went silent for five days. Nothing alerted, because nothing failed. The data could not be recovered. The follow-up: alert when an event rate drops sharply.",
    source: { title: "Incidents/2025-06-30 eventgate-analytics has stopped producing events", url: "https://wikitech.wikimedia.org/wiki/Incidents/2025-06-30_eventgate-analytics_has_stopped_producing_events" },
  });
})();
