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
  ];
})();
