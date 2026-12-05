// Bastion session: depool a lagging database replica with dbctl. See README.md for the schema.
(function () {
  "use strict";

  const GET = (pooled) => [
    "{",
    '  "db1206": {',
    '    "host_ip": "10.64.16.42",',
    '    "port": 3306,',
    '    "sections": {',
    '      "s1": {',
    `        "pooled": ${pooled},`,
    '        "weight": 400,',
    '        "groups": { "api": { "pooled": ' + pooled + ', "weight": 100 } }',
    "      }",
    "    },",
    '    "note": ""',
    "  },",
    '  "tags": "datacenter=eqiad"',
    "}",
  ];

  window.CM_DOJO = window.CM_DOJO || [];
  window.CM_DOJO.push({
    id: "bastion-lagging-replica",
    line: "storage",
    title: "The Lagging Replica",
    teaser: "An s1 replica is ten minutes behind. Readers may see old pages.",
    difficulty: 2,
    host: "cumin1002.eqiad.wmnet",
    cwd: "~",
    task: "T402213",
    recovery: "MariaDB replication lag on s1 replicas is OK",
    brief: "An alert says that an s1 replica in eqiad is lagging. MediaWiki may read stale data from it. Check the lag, depool the replica with `dbctl`, review and commit the change, and log it.",
    objectives: [
      { id: "check", text: "Confirm the replication lag on the replica" },
      { id: "depool", text: "Depool the replica with `dbctl instance`" },
      { id: "commit", text: "Review the diff and commit the config" },
      { id: "log", text: "`!log` the change" },
    ],
    help: [
      "cat alerts.txt",
      "sudo db-mysql db1206 -e 'SHOW SLAVE STATUS\\G'      replication status",
      "dbctl instance db1206 get",
      "dbctl instance db1206 depool",
      "dbctl config diff",
      "dbctl config commit -m 'MESSAGE'",
    ],
    vocabulary: ["dbctl", "instance", "db1206", "depool", "pool", "get", "config", "diff", "commit", "-m", "alerts.txt", "db-mysql"],
    files: {
      "alerts.txt": [
        "FIRING  MysqlReplicationLag   db1206 (s1, eqiad)   lag 642 s",
        "OK      MysqlReplicationLag   db1184 (s1, eqiad)   lag 0 s",
        "OK      MysqlReplicationLag   db1163 (s1, eqiad)   lag 0 s",
        "",
      ].join("\n"),
    },
    commands: [
      {
        match: "db-mysql db1206.*(SLAVE|REPLICA) STATUS",
        output: [
          "*************************** 1. row ***************************",
          "               Slave_IO_Running: Yes",
          "              Slave_SQL_Running: Yes",
          "          Seconds_Behind_Master: 642",
          "                     Last_Error: ",
        ],
        complete: "check",
        note: "Replication runs but is far behind: probably a heavy query or a slow disk. Investigate later, depool now.",
      },
      { match: "db-mysql db1(184|163).*(SLAVE|REPLICA) STATUS", output: ["          Seconds_Behind_Master: 0"] },
      { match: "^(sudo )?dbctl instance db1206 get$", when: { depooled: false }, output: GET("true") },
      { match: "^(sudo )?dbctl instance db1206 get$", when: { depooled: true }, output: GET("false") },
      { match: "^(sudo )?dbctl instance db1206 depool$", set: { depooled: true }, output: [], complete: "depool", note: "Staged. MediaWiki still sees the old config until you commit." },
      { match: "^(sudo )?dbctl instance db1(184|163) depool$", output: [], cost: 25, note: "That replica is healthy. You staged the removal of good capacity. Pool it again before you commit." },
      { match: "^(sudo )?dbctl instance db1(184|163) pool$", output: [], cost: 0, note: "Staged: healthy replica back in." },
      {
        match: "^(sudo )?dbctl config diff$",
        when: { depooled: true },
        output: ["--- eqiad/sectionLoads/s1 live", "+++ eqiad/sectionLoads/s1 generated", "@@ -4 +3 @@", '-   "db1206": 400,', '--- eqiad/groupLoadsBySection/s1/api live', '+++ eqiad/groupLoadsBySection/s1/api generated', '-   "db1206": 100'],
        set: { diffed: true },
      },
      { match: "^(sudo )?dbctl config diff$", when: { depooled: false }, output: [] },
      {
        match: "^(sudo )?dbctl config commit( -m .+|$)",
        when: { depooled: true },
        set: { committed: true },
        output: ["--- eqiad/sectionLoads/s1 live", "+++ eqiad/sectionLoads/s1 generated", '-   "db1206": 400,', "Committed configuration to datacenter eqiad"],
        complete: "commit",
        chatter: [{ who: "jinxer-wm", text: "RESOLVED: MysqlReplicationLag db1206 is no longer serving traffic" }],
      },
      { match: "^(sudo )?dbctl config commit", when: { depooled: false }, output: ["Nothing to commit"] },
      { match: "^(sudo )?dbctl", output: ["usage: dbctl instance NAME (get | depool | pool [-p PCT])", "       dbctl config (diff | commit -m MESSAGE)"], error: true },
      { match: "^(sudo )?systemctl (stop|restart) mariadb", output: [], cost: 40, note: "You stopped a database that was still pooled. MediaWiki connections to it now fail. Depool first." },
      { match: "^ssh db1206", output: ["# You can do all of this from the cumin host."] },
    ],
    logRules: [{ match: "db1206", when: { committed: true }, complete: "log", note: "Logged." }],
    onRead: { "alerts.txt": "check" },
    hints: [
      "`cat alerts.txt` or ask the replica: `sudo db-mysql db1206 -e 'SHOW SLAVE STATUS\\G'`.",
      "`dbctl instance db1206 depool` only stages the change.",
      "`dbctl config diff`, then `dbctl config commit -m \"Depool db1206: replication lag - T402213\"`, then `!log`.",
    ],
    solution: [
      "cat alerts.txt",
      "dbctl instance db1206 depool",
      "dbctl config diff",
      "dbctl config commit -m \"Depool db1206: replication lag - T402213\"",
      "!log depooled db1206 (s1) because of replication lag - T402213",
    ],
    explain: "dbctl stores MediaWiki's database load balancer config in etcd. `instance ... depool` stages the change and `config commit` publishes it, after showing the diff. Stop traffic before you touch the server.",
    source: { title: "Dbctl", url: "https://wikitech.wikimedia.org/wiki/Dbctl" },
  });
})();
