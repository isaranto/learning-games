// Bastion session: a duplicate plugin breaks OpenSearch Dashboards. See README.md for the schema.
(function () {
  "use strict";

  const BIN = "(/usr/share/opensearch-dashboards/bin/)?opensearch-dashboards-plugin";
  const STATUS = (ok) => ok
    ? ["● opensearch-dashboards.service - OpenSearch Dashboards", "     Loaded: loaded (/lib/systemd/system/opensearch-dashboards.service; enabled)", "     Active: active (running) since Mon 2026-12-07 15:51:02 UTC; 12s ago"]
    : ["● opensearch-dashboards.service - OpenSearch Dashboards", "     Loaded: loaded (/lib/systemd/system/opensearch-dashboards.service; enabled)", "     Active: failed (Result: exit-code) since Mon 2026-12-07 15:34:16 UTC; 8min ago", "    Process: 26092 ExecStart=/usr/share/opensearch-dashboards/bin/opensearch-dashboards (code=exited, status=1/FAILURE)"];

  window.CM_DOJO = window.CM_DOJO || [];
  window.CM_DOJO.push({
    id: "bastion-plugin-twice",
    line: "observability",
    title: "Plugin Twice",
    teaser: "logstash.wikimedia.org returns `502`. The dashboards service will not start.",
    difficulty: 3,
    host: "logstash1023.eqiad.wmnet",
    cwd: "~",
    task: "T374880",
    recovery: "PyBal backends health check for kibana7_443 is OK",
    brief: "A plugin was just deployed to the logging hosts, and the Logstash UI returns 502. You are on one of the hosts. Find out why `opensearch-dashboards` does not start, fix it on this host, and prove that it answers again. One healthy host is enough for users to recover.",
    objectives: [
      { id: "status", text: "Check the state of `opensearch-dashboards`" },
      { id: "cause", text: "Find the error in the service's logs" },
      { id: "remove", text: "Remove the broken plugin" },
      { id: "restart", text: "Restart the service" },
      { id: "verify", text: "Get an HTTP 200 from the local dashboards port (5601)" },
      { id: "log", text: "`!log` what you did" },
    ],
    help: [
      "systemctl status opensearch-dashboards",
      "journalctl -u opensearch-dashboards -n 20",
      "/usr/share/opensearch-dashboards/bin/opensearch-dashboards-plugin list|remove NAME",
      "systemctl restart opensearch-dashboards",
      "curl -s -o /dev/null -w '%{http_code}' http://localhost:5601/",
    ],
    vocabulary: ["systemctl", "status", "restart", "opensearch-dashboards", "journalctl", "-u", "-n", "/usr/share/opensearch-dashboards/bin/opensearch-dashboards-plugin", "list", "remove", "phatality", "curl", "http://localhost:5601/"],
    files: {},
    commands: [
      { match: "^(sudo )?systemctl status opensearch-dashboards", when: { restarted: false }, output: STATUS(false), complete: "status" },
      { match: "^(sudo )?systemctl status opensearch-dashboards", when: { restarted: true }, output: STATUS(true), complete: "status" },
      {
        match: "^(sudo )?journalctl .*-u opensearch-dashboards",
        output: [
          "Dec 07 15:34:16 logstash1023 opensearch-dashboards[26092]: FATAL  Error: Plugin with id \"phatality\" already registered!",
          "Dec 07 15:34:16 logstash1023 systemd[1]: opensearch-dashboards.service: Main process exited, code=exited, status=1/FAILURE",
          "Dec 07 15:34:16 logstash1023 systemd[1]: opensearch-dashboards.service: Failed with result 'exit-code'.",
        ],
        complete: "cause",
        note: "The same plugin is registered twice. A deploy installed it again without removing the old copy.",
      },
      { match: "^(sudo )?" + BIN + " (--allow-root )?list$", when: { removed: false }, output: ["phatality@2.13.0", "phatality@2.13.0-1"], complete: "cause" },
      { match: "^(sudo )?" + BIN + " (--allow-root )?list$", when: { removed: true }, output: [] },
      { match: "^(sudo )?" + BIN + " (--allow-root )?remove phatality$", set: { removed: true }, output: ["Removing phatality...", "Plugin removal complete"], complete: "remove", note: "The duplicate is gone. The fixed version can be deployed later." },
      { match: "^(sudo )?systemctl (restart|start) opensearch-dashboards", when: { removed: true }, set: { restarted: true }, output: [], complete: "restart", chatter: [{ who: "icinga-wm", text: "RECOVERY - PyBal backends health check on lvs1019 is OK: PYBAL OK - kibana7_443 has a healthy backend" }] },
      { match: "^(sudo )?systemctl (restart|start) opensearch-dashboards", when: { removed: false }, output: [], cost: 5, note: "It fails again within seconds: the duplicate plugin is still there." },
      { match: "^curl .*localhost:5601", when: { restarted: true }, output: ["200"], complete: "verify" },
      { match: "^curl .*localhost:5601", when: { restarted: false }, output: ["000"], error: true, note: "Nothing listens on port 5601." },
      { match: "^(sudo )?rm -rf? /usr/share/opensearch-dashboards", output: [], cost: 80, note: "You deleted the whole application. Now Puppet has to reinstall it." },
      { match: "^(sudo )?apt(-get)? (remove|purge)", output: [], cost: 40, note: "Removing the package takes the whole UI away. Only the plugin is broken." },
      { match: "^(sudo )?cumin", output: ["# cumin runs from the cumin hosts, not from here. Fix this host first: one healthy backend brings users back."], error: true },
    ],
    logRules: [{ match: "phatality|plugin", when: { restarted: true }, complete: "log", note: "Logged." }],
    hints: [
      "`systemctl status opensearch-dashboards`, then `journalctl -u opensearch-dashboards -n 20`.",
      "Remove the plugin: `/usr/share/opensearch-dashboards/bin/opensearch-dashboards-plugin remove phatality`.",
      "Then `systemctl restart opensearch-dashboards`, `curl -s -o /dev/null -w '%{http_code}' http://localhost:5601/`, and `!log`.",
    ],
    solution: [
      "systemctl status opensearch-dashboards",
      "journalctl -u opensearch-dashboards -n 20",
      "/usr/share/opensearch-dashboards/bin/opensearch-dashboards-plugin remove phatality",
      "systemctl restart opensearch-dashboards",
      "curl -s -o /dev/null -w '%{http_code}' http://localhost:5601/",
      "!log logstash1023: removed duplicate phatality plugin and restarted opensearch-dashboards - T374880",
    ],
    explain: "This is the 2024 Logstash incident. A deploy script's check failed because of an unnecessary `sudo`, so it installed the plugin again on top of the old one. One healthy host in the primary site brought users back; then the same fix was applied everywhere with cumin.",
    source: { title: "Incidents/2024-09-16 logstash unavailability", url: "https://wikitech.wikimedia.org/wiki/Incidents/2024-09-16_logstash_unavailability" },
  });
})();
