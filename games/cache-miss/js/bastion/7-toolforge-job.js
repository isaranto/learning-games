// Bastion session: a Toolforge job that never runs. See README.md for the schema.
(function () {
  "use strict";

  const JOBS = [
    "- name: update-stats",
    "  command: ./update_stats.sh",
    "  image: python3.11",
    "  schedule: \"0 0 * * *\"",
    "",
  ].join("\n");

  window.CM_DOJO = window.CM_DOJO || [];
  window.CM_DOJO.push({
    id: "bastion-toolforge-job",
    line: "cloud",
    title: "The Job That Never Ran",
    teaser: "A volunteer's daily stats job fails every night. Fix the tool and be kind to the cluster.",
    difficulty: 2,
    host: "login.toolforge.org",
    user: "tools.mytool",
    cwd: "~",
    task: "T405512",
    recovery: "update-stats job succeeded",
    brief: "The tool `mytool` has a scheduled job, `update-stats`, that should refresh a page every day. The maintainer says it has not worked for a week. Find out why, fix it, test it with a one-off run, and make the schedule friendlier to the cluster.",
    objectives: [
      { id: "list", text: "List the tool's jobs" },
      { id: "logs", text: "Read the job's logs" },
      { id: "fix", text: "Make the script executable" },
      { id: "test", text: "Test it with a one-off job" },
      { id: "schedule", text: "Use the `@daily` macro in `jobs.yaml`" },
      { id: "load", text: "Load `jobs.yaml`" },
    ],
    help: [
      "toolforge jobs list",
      "toolforge jobs logs JOB",
      "chmod +x FILE",
      "toolforge jobs run NAME --command ./update_stats.sh --image python3.11",
      "edit jobs.yaml",
      "toolforge jobs load jobs.yaml",
    ],
    vocabulary: ["toolforge", "jobs", "list", "logs", "run", "load", "restart", "update-stats", "update_stats.sh", "jobs.yaml", "chmod", "+x", "--command", "--image", "python3.11", "@daily"],
    files: {
      "jobs.yaml": JOBS,
      "update_stats.sh": "#!/bin/bash\n# Refresh the stats page.\npython3 stats.py --write\n",
      "stats.py": "# Reads the wiki replicas and writes a stats page.\n",
    },
    fileRules: [
      { file: "jobs.yaml", test: "schedule: [\"']?@daily[\"']?\\s*$", set: { macro: true }, unset: { macro: false }, complete: "schedule", note: "@daily picks a randomized time in the day, so jobs do not all start at midnight." },
    ],
    commands: [
      { match: "^toolforge jobs list$", output: ["Job name:      Job type:                  Status:", "update-stats   schedule: 0 0 * * *        Last schedule time: 2026-12-06T00:00:00Z, Failed"], complete: "list" },
      { match: "^toolforge jobs logs update-stats", output: ["2026-12-06T00:00:03Z [update-stats] /bin/sh: 1: ./update_stats.sh: Permission denied"], complete: "logs", note: "The script is not executable." },
      { match: "^ls -l", output: ["-rw-r--r-- 1 tools.mytool tools.mytool  74 Nov 29 jobs.yaml", "-rw-r--r-- 1 tools.mytool tools.mytool  51 Nov 29 stats.py", "-rw-r--r-- 1 tools.mytool tools.mytool  64 Nov 29 update_stats.sh"] },
      { match: "^chmod (\\+x|u\\+x|755|0755|750|700) update_stats\\.sh$", set: { executable: true }, output: [], complete: "fix" },
      { match: "^chmod (777|a\\+w|o\\+w)", output: [], cost: 15, note: "World-writable files in a shared tool are a security risk. Use +x." },
      { match: "^toolforge jobs run [a-z0-9-]+ .*--command \\.?/?update_stats\\.sh.*--image", when: { executable: true }, output: ["# job started. Check `toolforge jobs logs`", "Stats page refreshed: 1,204 rows written."], complete: "test" },
      { match: "^toolforge jobs run [a-z0-9-]+ .*--command \\.?/?update_stats\\.sh.*--image", when: { executable: false }, output: ["/bin/sh: 1: ./update_stats.sh: Permission denied"], error: true },
      { match: "^toolforge jobs run", output: ["usage: toolforge jobs run NAME --command CMD --image IMAGE [--schedule WHEN]"], error: true },
      { match: "^toolforge jobs load jobs\\.yaml", when: { macro: true }, output: ["Loaded 1 job: update-stats (schedule: @daily)"], complete: "load" },
      { match: "^toolforge jobs load jobs\\.yaml", when: { macro: false }, output: ["Loaded 1 job: update-stats (schedule: 0 0 * * *)"], note: "Loaded, but still at midnight with everyone else." },
      { match: "^toolforge jobs restart update-stats", output: ["# Restarting a scheduled job does not test it now. Use a one-off `toolforge jobs run`."] },
      { match: "^python3 stats\\.py", output: ["# Heavy work belongs in a job, not on the bastion."], cost: 10, note: "Running it on the shared bastion slows things down for everyone." },
      { match: "^\\./update_stats\\.sh|^bash update_stats\\.sh", output: ["# Heavy work belongs in a job, not on the bastion."], cost: 10, note: "Running it on the shared bastion slows things down for everyone." },
      { match: "^crontab", output: ["crontab: cron is not available on Toolforge bastions. Use toolforge jobs."], error: true },
    ],
    hints: [
      "`toolforge jobs list`, then `toolforge jobs logs update-stats`.",
      "`chmod +x update_stats.sh`, then a one-off run: `toolforge jobs run test-stats --command ./update_stats.sh --image python3.11`.",
      "Edit `jobs.yaml`: `schedule: \"@daily\"`, then `toolforge jobs load jobs.yaml`.",
    ],
    solution: [
      "toolforge jobs list",
      "toolforge jobs logs update-stats",
      "chmod +x update_stats.sh",
      "toolforge jobs run test-stats --command ./update_stats.sh --image python3.11",
      { edit: "jobs.yaml", replace: [["\"0 0 * * *\"", "\"@daily\""]] },
      "toolforge jobs load jobs.yaml",
    ],
    explain: "Toolforge runs jobs on Kubernetes. Read logs with `toolforge jobs logs`, test with a one-off job instead of the shared bastion, and prefer macros like `@daily`: Toolforge randomizes their time, which spreads the load over the cluster.",
    source: { title: "Help:Toolforge/Running jobs", url: "https://wikitech.wikimedia.org/wiki/Help:Toolforge/Running_jobs" },
  });
})();
