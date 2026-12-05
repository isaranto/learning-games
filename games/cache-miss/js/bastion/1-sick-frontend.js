// Bastion session: depool one broken cache server with confctl. See README.md for the schema.
(function () {
  "use strict";

  const HOST = "cp3066\\.esams\\.wmnet";
  const tags = (host, pooled) => `{"${host}.esams.wmnet": {"weight": 1, "pooled": "${pooled}"}, "tags": "dc=esams,cluster=cache_text,service=varnish-fe"}`;
  const SITE_GET = (sick) => [
    tags("cp3065", "yes"),
    tags("cp3066", sick),
    tags("cp3067", "yes"),
    tags("cp3068", "yes"),
  ];

  window.CM_DOJO = window.CM_DOJO || [];
  window.CM_DOJO.push({
    id: "bastion-sick-frontend",
    line: "edge",
    title: "The Sick Frontend",
    teaser: "One cache server in esams answers with `503`. Take it out, without taking out its neighbours.",
    difficulty: 2,
    host: "cumin1002.eqiad.wmnet",
    cwd: "~",
    task: "T401066",
    recovery: "Varnish frontend 5xx rate in esams is OK",
    brief: "Error rates for the text CDN in esams went up. One cache server seems to fail. Find it, depool its Varnish frontend with `confctl`, check that it is depooled, and log what you did.",
    objectives: [
      { id: "find", text: "Find which cache server is failing" },
      { id: "depool", text: "Depool only that server's `varnish-fe` service" },
      { id: "verify", text: "Check the pooled state after the change" },
      { id: "log", text: "Log the change in the SAL with `!log`" },
    ],
    help: [
      "cat alerts.txt                                       read the current alerts",
      "confctl select 'dc=esams,cluster=cache_text,service=varnish-fe' get",
      "confctl select 'name=HOST' get                       one host",
      "confctl select 'name=HOST' set/pooled=no             depool it",
      "!log MESSAGE                                          write to the Server Admin Log",
    ],
    vocabulary: ["confctl", "select", "get", "set/pooled=no", "set/pooled=yes", "alerts.txt", "name=cp3066.esams.wmnet", "'dc=esams,cluster=cache_text,service=varnish-fe'", "!log"],
    chatter: [{ who: "jinxer-wm", text: "FIRING: VarnishFrontendErrorsHigh: elevated 5xx errors from cache_text in esams" }],
    files: {
      "alerts.txt": [
        "FIRING  VarnishFrontendErrorsHigh   cache_text esams   5xx ratio 0.8%",
        "FIRING  HAProxyBackendDown          cp3066.esams.wmnet varnish-fe: connection refused",
        "OK      cp3065.esams.wmnet          varnish-fe healthy",
        "OK      cp3067.esams.wmnet          varnish-fe healthy",
        "OK      cp3068.esams.wmnet          varnish-fe healthy",
        "",
      ].join("\n"),
    },
    onRead: { "alerts.txt": "find" },
    commands: [
      { match: "^(sudo )?confctl select '?dc=esams,cluster=cache_text,service=varnish-fe'? get$", when: { depooled: false }, output: SITE_GET("yes"), complete: "find", note: "All four are pooled. alerts.txt says which one is sick." },
      { match: "^(sudo )?confctl select '?dc=esams,cluster=cache_text,service=varnish-fe'? get$", when: { depooled: true }, output: SITE_GET("no"), complete: "verify" },
      { match: "^(sudo )?confctl select '?name=" + HOST + "'? get$", when: { depooled: false }, output: [tags("cp3066", "yes")], complete: "find" },
      { match: "^(sudo )?confctl select '?name=" + HOST + "'? get$", when: { depooled: true }, output: [tags("cp3066", "no")], complete: "verify" },
      {
        match: "^(sudo )?confctl select '?(name=" + HOST + "|dc=esams,cluster=cache_text,service=varnish-fe,name=" + HOST + ")'? set/pooled=no$",
        set: { depooled: true },
        output: ["esams/cache_text/varnish-fe/cp3066.esams.wmnet: pooled changed yes => no"],
        complete: "depool",
        chatter: [{ who: "jinxer-wm", text: "RESOLVED: HAProxyBackendDown: cp3066.esams.wmnet removed from the pool" }],
      },
      {
        match: "^(sudo )?confctl select '?dc=esams[^ ]*'? set/pooled=no$",
        output: ["esams/cache_text/varnish-fe/cp3065.esams.wmnet: pooled changed yes => no", "esams/cache_text/varnish-fe/cp3066.esams.wmnet: pooled changed yes => no", "esams/cache_text/varnish-fe/cp3067.esams.wmnet: pooled changed yes => no", "esams/cache_text/varnish-fe/cp3068.esams.wmnet: pooled changed yes => no"],
        cost: 70,
        note: "That selector matched every frontend in esams. Readers in Europe just lost their cache site. Repool them now.",
        chatter: [{ who: "jinxer-wm", text: "FIRING: ProbeDown: Service text-https:443 has failed probes @ esams #page" }],
      },
      { match: "^(sudo )?confctl select '?dc=esams[^ ]*'? set/pooled=yes$", set: { depooled: false }, output: ["esams/cache_text/varnish-fe: 4 objects set pooled=yes"], note: "Everything is back in the pool, the sick server too." },
      { match: "^(sudo )?confctl select '?name=" + HOST + "'? set/pooled=yes$", set: { depooled: false }, output: ["esams/cache_text/varnish-fe/cp3066.esams.wmnet: pooled changed no => yes"], cost: 15, note: "You put the broken server back in the pool." },
      { match: "^(sudo -i )?cookbook sre\\.dns\\.admin.*depool", output: ["Depooling esams for text-addrs..."], cost: 40, note: "Depooling the whole site moves all of Europe for one broken server. Too big a hammer." },
      { match: "^(sudo )?confctl", output: ["usage: confctl select 'SELECTOR' (get | set/pooled=yes|no | set/weight=N)", "Example: confctl select 'name=cp3066.esams.wmnet' get"], error: true },
      { match: "^ssh ", output: ["# You can depool from here. No need to log in to the cache server."] },
    ],
    logRules: [{ match: "cp3066", when: { depooled: true }, complete: "log", note: "Logged. Others now know why cp3066 is out." }],
    hints: [
      "`cat alerts.txt` names the server whose frontend refuses connections.",
      "Select by name, so that only one object matches: `confctl select 'name=cp3066.esams.wmnet' get`.",
      "Then `confctl select 'name=cp3066.esams.wmnet' set/pooled=no`, run `get` again, and `!log depooled cp3066 varnish-fe T401066`.",
    ],
    solution: [
      "cat alerts.txt",
      "confctl select 'name=cp3066.esams.wmnet' get",
      "confctl select 'name=cp3066.esams.wmnet' set/pooled=no",
      "confctl select 'name=cp3066.esams.wmnet' get",
      "!log depooled cp3066.esams.wmnet varnish-fe, frontend refuses connections - T401066",
    ],
    explain: "conftool keeps pooled state in etcd, and the load balancers follow it. Select by `name=` for one host, check with `get` before and after, and log every change so the next person knows what you did.",
    source: { title: "Conftool", url: "https://wikitech.wikimedia.org/wiki/Conftool" },
  });
})();
