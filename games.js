// The list of games on the library page.
// To add a game: put it in games/<id>/ and add one entry here.
(function () {
  "use strict";

  function readJson(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  window.LL_GAMES = [
    {
      id: "loss-landscape",
      title: "Loss Landscape",
      path: "games/loss-landscape/index.html",
      image: "games/loss-landscape/cover.webp",
      tagline: "From attention math to your first Lift Wing incident.",
      description:
        "Six chapters on an RPG map. Bet on your confidence, fight incident bosses, and debug broken services in a simulated shell.",
      tags: ["ML theory", "LLM serving", "MLOps", "Lift Wing", "Incidents", "Terminal"],
      cover: "loss-landscape",
      accent: "var(--liftwing)",
      facts: [
        ["6", "chapters"],
        ["149", "challenges"],
        ["6", "dojo scenarios"],
      ],
      // Read the game's own saved state. Return null when the player has not started.
      progress() {
        const saved = readJson("losslandscape.v1");
        if (!saved || !saved.started) return null;
        const levels = saved.levels || {};
        const dojo = saved.dojo || {};
        const stars = [...Object.values(levels), ...Object.values(dojo)].reduce((sum, r) => sum + (r.stars || 0), 0);
        // 30 levels and 6 dojo scenarios, 3 stars each.
        const maxStars = (30 + 6) * 3;
        const xp = [...Object.values(levels), ...Object.values(dojo)].reduce((sum, r) => sum + (r.bestXp || 0), 0);
        const chaptersDone = Object.entries(levels).filter(([id, r]) => /-boss$/.test(id) && r.stars >= 1).length;
        return {
          percent: Math.round((stars / maxStars) * 100),
          stats: [
            [`${xp}`, "XP"],
            [`★ ${stars}/${maxStars}`, "stars"],
            [`${chaptersDone}/6`, "chapters"],
          ],
        };
      },
    },
    {
      id: "cache-miss",
      title: "Cache Miss",
      path: "games/cache-miss/index.html",
      image: "games/cache-miss/cover.webp",
      tagline: "Ride a Wikipedia request from DNS to the database.",
      description:
        "Eight metro lines through Wikimedia infrastructure: the CDN, MediaWiki, databases, Kubernetes, observability, the fleet, data and the cloud. Each line ends at a real incident. Fix broken services from a simulated bastion.",
      tags: ["Wikimedia SRE", "CDN", "MediaWiki", "Kubernetes", "Incidents", "Terminal"],
      cover: "cache-miss",
      accent: "#c8312b",
      facts: [
        ["8", "lines"],
        ["152", "challenges"],
        ["7", "bastion sessions"],
      ],
      // Read the game's own saved state. Return null when the player has not started.
      progress() {
        const saved = readJson("cachemiss.v1");
        if (!saved || !saved.started) return null;
        const records = [...Object.values(saved.stations || {}), ...Object.values(saved.dojo || {})];
        const lights = records.reduce((sum, r) => sum + (r.tier || 0), 0);
        // 32 stations and 7 bastion sessions, 3 lights each.
        const maxLights = (32 + 7) * 3;
        const requests = records.reduce((sum, r) => sum + (r.best || 0), 0);
        const lines = Object.entries(saved.stations || {}).filter(([id, r]) => /-boss$/.test(id) && r.tier >= 1).length;
        return {
          percent: Math.round((lights / maxLights) * 100),
          stats: [
            [requests.toLocaleString("en-US"), "requests"],
            [`${lights}/${maxLights}`, "lights"],
            [`${lines}/8`, "lines"],
          ],
        };
      },
    },
    {
      id: "latent-space",
      title: "Latent Space",
      path: "games/latent-space/index.html",
      image: "games/latent-space/cover.webp",
      tagline: "A team word game of hidden AI concepts, for 4–8 players.",
      description:
        "Two rival labs, two Prompters, one-word clues. Find your concepts among 25 terms from ML, LLMs, agents and MLOps, and never wake the Rogue AI. Lightning-round quizzes after every board.",
      tags: ["Team game", "Party", "LLMs", "Agents", "ML theory", "MLOps"],
      cover: "latent-space",
      accent: "#22d3ee",
      facts: [
        ["4–8", "players"],
        ["240", "concepts"],
        ["6", "packs"],
      ],
      // Read the game's own saved state. Return null when the player has not started.
      progress() {
        const saved = readJson("latentspace.v1");
        if (!saved || !saved.started) return null;
        // The number of concepts in games/latent-space/js/words.js (tools/validate-content.js checks it).
        const total = 240;
        const discovered = Object.keys(saved.learned || {}).length;
        const mastered = Object.keys(saved.mastered || {}).length;
        const rounds = (saved.stats && saved.stats.rounds) || 0;
        return {
          percent: Math.min(100, Math.round((discovered / total) * 100)),
          stats: [
            [`${rounds}`, rounds === 1 ? "round" : "rounds"],
            [`${discovered}/${total}`, "concepts"],
            [`★ ${mastered}`, "mastered"],
          ],
        };
      },
    },
    {
      id: "token-rush",
      title: "Token Rush",
      path: "games/token-rush/index.html",
      image: "games/token-rush/cover.webp",
      tagline: "An on-call shift for an AI product. Diagnose, fix, keep the budget.",
      description:
        "Incident tickets arrive with a symptom and an SLA. Work out the failure mode, such as a hallucination, a runaway agent or a prompt injection, and deploy the technique that fixes it. Six shifts: prompting, RAG, agents, evals, security and serving.",
      tags: ["AI engineering", "RAG", "Agents", "Evals", "LLM security", "Incidents"],
      cover: "token-rush",
      accent: "#ffcc4d",
      facts: [
        ["6", "shifts"],
        ["24", "failure modes"],
        ["36", "stand-up questions"],
      ],
      // Read the game's own saved state. Return null when the player has not started.
      progress() {
        const saved = readJson("tokenrush.v1");
        if (!saved || !saved.started) return null;
        const records = Object.values(saved.stages || {});
        const stars = records.reduce((sum, r) => sum + (r.stars || 0), 0);
        // 6 shifts, 3 stars each.
        const maxStars = 6 * 3;
        const cleared = records.filter((r) => r.stars >= 1).length;
        const best = records.reduce((sum, r) => sum + (r.best || 0), 0);
        return {
          percent: Math.round((stars / maxStars) * 100),
          stats: [
            [best.toLocaleString("en-US"), "points"],
            [`★ ${stars}/${maxStars}`, "stars"],
            [`${cleared}/6`, "shifts"],
          ],
        };
      },
    },
    {
      id: "peak-load",
      title: "Peak Load",
      path: "games/peak-load/index.html",
      image: "games/peak-load/cover.webp",
      tagline: "Run the LLM serving floor for a week. Solo or co-op.",
      description:
        "Carry requests to GPUs and launch batches with one button. Six shifts add one serving concept each: batching, prefix caching, KV memory, load shedding, model routing, continuous batching and GPU failures. Then survive Overload.",
      tags: ["LLM serving", "Batching", "KV cache", "Routing", "Load shedding", "Co-op"],
      cover: "peak-load",
      accent: "#4dd2ff",
      facts: [
        ["6", "shifts"],
        ["1–2", "operators"],
        ["∞", "Overload"],
      ],
      // Read the game's own saved state. Return null when the player has not started.
      progress() {
        const saved = readJson("peakload.v1");
        if (!saved || !saved.started) return null;
        // The six campaign shifts in games/peak-load/js/content/shifts.js, 3 stars each.
        const ids = ["soft-launch", "many-voices", "fine-print", "going-viral", "right-sizing", "always-on"];
        const shifts = saved.shifts || {};
        const stars = ids.reduce((sum, id) => sum + ((shifts[id] && shifts[id].stars) || 0), 0);
        const maxStars = ids.length * 3;
        const cleared = ids.filter((id) => shifts[id] && shifts[id].stars >= 1).length;
        const best = (shifts.overload && shifts.overload.survived) || 0;
        return {
          percent: Math.round((stars / maxStars) * 100),
          stats: [
            [`★ ${stars}/${maxStars}`, "stars"],
            [`${cleared}/${ids.length}`, "shifts"],
            [`${Math.floor(best / 60)}:${String(Math.floor(best % 60)).padStart(2, "0")}`, "Overload"],
          ],
        };
      },
    },
    {
      id: "gradient-travel",
      title: "Gradient Travel",
      path: "games/gradient-travel/index.html",
      image: "games/gradient-travel/cover.webp",
      tagline: "A training run went wrong. Say why, pick the fix, watch it work.",
      description:
        "A diagnosis game about training dynamics. A traveller crosses a loss landscape by real gradient descent. In each case a run goes wrong: read the clues (like the curvature that caps the learning rate), name the cause, and pick the fix from learning rate, momentum, schedules, warmup, batch size, clipping, Adam, weight decay and early stopping. Every option really runs.",
      tags: ["Training", "Optimizers", "Learning rate", "Regularisation", "Puzzle"],
      cover: "gradient-travel",
      accent: "#ffd166",
      facts: [
        ["12", "cases"],
        ["10", "causes"],
        ["12", "manual entries"],
      ],
      // Read the game's own saved state. Return null when the player has not started.
      progress() {
        const saved = readJson("gradienttravel.v1");
        if (!saved || !saved.started) return null;
        // The 12 cases in games/gradient-travel/js/content/levels.js, 3 stars each.
        const records = Object.values(saved.levels || {});
        const stars = records.reduce((sum, r) => sum + (r.stars || 0), 0);
        const maxStars = 12 * 3;
        const cleared = records.filter((r) => r.stars >= 1).length;
        const runs = records.reduce((sum, r) => sum + (r.attempts || 0), 0);
        return {
          percent: Math.round((stars / maxStars) * 100),
          stats: [
            [`★ ${stars}/${maxStars}`, "stars"],
            [`${cleared}/12`, "cases"],
            [`${runs}`, "runs"],
          ],
        };
      },
    },
    {
      id: "office-hours",
      title: "Office Hours",
      path: "games/office-hours/index.html",
      tagline: "A Socratic tutor that teaches by asking, until you've mastered it.",
      description:
        "Answer in your own words; an AI tutor (Qwen3.8 on Wikimedia's LiftWing) grades it, and when you're wrong it asks a narrower question instead of telling you. A skill map from 0 to 5, reviews without warning, and levels earned on evidence. Three courses: how models learn, attention, and serving LLMs.",
      tags: ["Tutor", "AI tutor", "ML theory", "Transformers", "LLM serving"],
      cover: "office-hours",
      accent: "#e2a03f",
      facts: [
        ["3", "courses"],
        ["15", "subskills"],
        ["141", "questions"],
      ],
      // Read the game's own saved state. Return null when the player has not started.
      progress() {
        const saved = readJson("officehours.v1");
        if (!saved || !saved.started) return null;
        // 3 courses of 5 subskills in games/office-hours/js/courses/ (tools/validate-content.js checks it).
        const total = 15;
        const sessions = Object.values(saved.sessions || {});
        const levels = sessions.flatMap((s) => Object.values(s.levels || {}));
        const points = levels.reduce((sum, l) => sum + Math.min(4, l), 0);
        const independent = levels.filter((l) => l >= 4).length;
        const passed = sessions.filter((s) => s.completed).length;
        return {
          percent: Math.min(100, Math.round((points / (total * 4)) * 100)),
          stats: [
            [`${independent}/${total}`, "subskills ≥ 4"],
            [`${passed}/3`, "courses passed"],
            [`${sessions.reduce((n, s) => n + ((s.stats && s.stats.asked) || 0), 0)}`, "questions"],
          ],
        };
      },
    },
  ];
})();
