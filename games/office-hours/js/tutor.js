// Office Hours tutor: the Socratic teaching loop, with no DOM.
//
// One session = one course. The session's state is plain JSON (it is saved to
// localStorage and into "save state" blocks). The tutor emits messages into
// state.log; the page renders them. view() says what the page should offer the
// player next, act() applies the player's move, command() runs a typed command.
//
// The rules follow the socratic-tutor skill:
// - a short diagnostic first, no teaching until it is done;
// - a skill map with levels 0-5, shown after every level change;
// - one question at a time; a wrong answer gets a narrower question, not the
//   answer; a direct explanation only after repeated failures, followed at once
//   by a re-test from a different angle;
// - devil's advocate pushback, unannounced spaced reviews that can lower a level;
// - strict levels: 2+ independent checks, at least one unprompted, and level 5
//   needs an edge case and a teach-back;
// - a final mixed assessment with an integrative problem.
(function () {
  "use strict";

  const LEVEL_NAMES = ["unaware", "heard of it", "can follow along", "can do with help", "can do independently", "can teach it / edge cases"];
  const KIND_LABELS = {
    predict: "Predict",
    why: "Explain why",
    flaw: "Find the flaw",
    apply: "Apply",
    connect: "Connect",
    compute: "Compute",
    edge: "Edge case",
    teach: "Teach-back",
  };
  // The question tier that suits each level, and the tier a check needs to count for leaving a level.
  const TIER_FOR = [1, 1, 2, 3, 4, 4];
  const MIN_TIER = [1, 1, 2, 3];
  const RULES = {
    reviewEvery: 4, // loop questions between unannounced reviews
    reviewGap: 6, // turns since a subskill was last practised before it can be reviewed
    recallDelay: 4, // turns before a scheduled re-test of an idea that needed help
    repeatGap: 10, // turns before a question may be asked again
    promptedWindow: 2, // a check within this many turns of being told is "prompted"
    pushback: 0.3, // chance of devil's advocate on a confident answer
    pushbackHigh: 0.45, // ... once the subskill is at level 3 or more
    maxFails: 3, // failed attempts before a direct explanation
    maxTurns: 5, // written replies on one question before a direct explanation
    finalSlack: 1, // subskill questions you may miss in the final and still pass
    aiWhy: 0.35, // with the AI tutor on: chance of "why?" in your own words after a right answer
    aiTries: 2, // written explanations that don't hold before a direct explanation
    logMax: 200,
  };
  const IDK = -1;
  const CONFS = ["sure", "think", "guess"];
  const CONF_LABELS = { sure: "sure", think: "fairly sure", guess: "guessing", idk: "" };

  const RIGHT = ["Right.", "Yes.", "Correct.", "That's it."];
  const WRONG = ["Not quite.", "No.", "Not quite. Let's look closer.", "No. Let's narrow it down."];
  const NOTED = ["Noted.", "Noted. Next one.", "Got it.", "OK."];
  const PUSHBACKS = [
    (o) => `Are you sure? A colleague insists it isn't “${o}”. Do you stand by it?`,
    (o) => `Before you commit: what would have to be true for “${o}” to be wrong? Do you still stand by it?`,
    (o) => `Push back on yourself for a second. Is “${o}” right, or just familiar?`,
    (o) => `Devil's advocate: I could argue against “${o}”. Will you defend it, or reconsider?`,
  ];

  // ------------------------------------------------------------ course index

  function index(course) {
    if (course._ix) return course._ix;
    const byId = {};
    const bySkill = {};
    course.skills.forEach((s) => (bySkill[s.id] = []));
    course.questions.forEach((q) => {
      byId[q.id] = q;
      if (!q.use && bySkill[q.skill]) bySkill[q.skill].push(q);
    });
    Object.defineProperty(course, "_ix", { value: { byId, bySkill }, enumerable: false });
    return course._ix;
  }

  function fresh(course) {
    const per = (v) => Object.fromEntries(course.skills.map((s) => [s.id, typeof v === "function" ? v() : v]));
    return {
      v: 1,
      course: course.id,
      phase: "target",
      target: 4,
      levels: per(0),
      ev: per(() => []),
      fails: per(0),
      asks: per(0),
      seen: {},
      told: {},
      practiced: {},
      introduced: {},
      focus: course.skills[0].id,
      diff: 0,
      mis: {},
      turn: 0,
      sinceReview: 0,
      due: [],
      stats: { asked: 0, right: 0, first: 0, defended: 0, caved: 0, told: 0, reviews: 0, slipped: 0, probes: 0, conf: { sure: [0, 0], think: [0, 0], guess: [0, 0] } },
      diag: null,
      final: null,
      finals: 0,
      completed: 0,
      cur: null,
      log: [],
    };
  }

  // ------------------------------------------------------------ helpers

  function parseNumber(text) {
    const s = String(text == null ? "" : text).trim().replace(/[,_\s]/g, "").replace(/×10\^?/i, "e");
    const frac = s.match(/^(-?\d*\.?\d+)\/(\d*\.?\d+)/);
    if (frac) return Number(frac[1]) / Number(frac[2]);
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : NaN;
  }
  function near(x, target, tol) {
    if (!Number.isFinite(x)) return false;
    const t = tol == null ? 0.01 : tol;
    return Math.abs(x - target) <= Math.max(1e-9, Math.abs(target) * t);
  }
  function isCorrect(q, choice) {
    if (choice === IDK || choice == null) return false;
    if (q.kind === "compute") return near(parseNumber(choice), q.input.answer, q.input.tol);
    return choice === q.answer;
  }
  function answerText(q) {
    if (q.kind === "compute") return `${fmt(q.input.answer)}${q.input.unit ? " " + q.input.unit : ""}`;
    if (q.kind === "teach") return `Sentence ${q.answer + 1} is the wrong one. It should say: ${q.fix.options[q.fix.answer]}`;
    return q.options[q.answer];
  }
  function fmt(n) {
    return Number.isInteger(n) ? n.toLocaleString("en-US") : String(n);
  }
  function choiceText(q, choice) {
    if (choice === IDK) return "I don't know.";
    if (q.kind === "compute") return `${String(choice).trim()}${q.input.unit && !/[a-z]/i.test(String(choice)) ? " " + q.input.unit : ""}`;
    if (q.kind === "teach") return `Sentence ${choice + 1}: “${q.lines[choice]}”`;
    return q.options[choice];
  }
  const short = (text) => (text.length > 90 ? text.slice(0, 87) + "…" : text);

  // ------------------------------------------------------------ save codes

  function encode(state) {
    const copy = Object.assign({}, state, { log: [] });
    const json = JSON.stringify(copy);
    const b64 = btoa(unescape(encodeURIComponent(json)));
    return "OH1." + b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function decode(text) {
    const m = String(text || "").match(/OH1\.([A-Za-z0-9_-]+)/);
    if (!m) return null;
    try {
      let b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const state = JSON.parse(decodeURIComponent(escape(atob(b64))));
      if (!state || state.v !== 1 || !state.course || !state.levels) return null;
      state.log = [];
      return state;
    } catch (e) {
      return null;
    }
  }

  // Quick answers: the guard for one-off questions. It searches every course's subskills.
  function lookup(courses, text) {
    const words = String(text || "")
      .toLowerCase()
      .replace(/^(what is|what's|whats|what are|explain|define|how does|how do|tell me about)\s+/, "")
      .replace(/[?.!]/g, "")
      .split(/\s+/)
      .filter((w) => w.length > 1 && !["a", "an", "the", "of", "in", "is", "it", "do", "does", "work", "works", "and", "to"].includes(w));
    if (!words.length) return null;
    let best = null;
    for (const course of courses) {
      for (const skill of course.skills) {
        const hay = `${skill.name} ${(skill.keywords || []).join(" ")}`.toLowerCase();
        const body = skill.intro.toLowerCase();
        const score = words.reduce((n, w) => n + (hay.includes(w) ? 3 : 0) + (body.includes(w) ? 1 : 0), 0);
        if (score > 0 && (!best || score > best.score)) best = { score, course, skill };
      }
    }
    return best;
  }

  // ------------------------------------------------------------ session

  function session(course, state, opts) {
    const options = opts || {};
    const rnd = options.random || Math.random;
    // The optional AI tutor (js/ai.js). The page runs the requests; the rules stay here.
    const aiOn = () => !!(options.ai && options.ai());
    const ix = index(course);
    const S = state || fresh(course);
    const Q = (id) => ix.byId[id];
    const skillOf = (id) => course.skills.find((s) => s.id === id);
    const name = (id) => (skillOf(id) || { name: id }).name;
    const pick = (items) => items[Math.floor(rnd() * items.length)];
    const shuffle = (n) => {
      const a = Array.from({ length: n }, (_, i) => i);
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };

    function say(m) {
      S.log.push(m);
      if (S.log.length > RULES.logMax) S.log.splice(0, S.log.length - RULES.logMax);
    }
    const tutor = (text, extra) => say(Object.assign({ t: "tutor", text }, extra || {}));

    // ---------------------------------------------------------- the map

    function mapText() {
      const bar = (n) => "█".repeat(n) + "░".repeat(10 - n);
      const total = course.skills.reduce((n, s) => n + S.levels[s.id], 0);
      const pct = Math.round((total / (course.skills.length * 5)) * 100);
      const rule = "-".repeat(65);
      const lines = [`${`Topic: ${course.title}`.padEnd(40)}overall: ${bar(Math.round(pct / 10))} ${pct}%`, rule];
      for (const s of course.skills) {
        const L = S.levels[s.id];
        let tag = "";
        if (S.phase === "loop" && s.id === S.focus) tag = "<- current focus";
        else if (L >= 5) tag = "** can teach it";
        else if (L >= 4) tag = "* independent";
        lines.push(`${s.name.padEnd(22)}[${bar(L * 2)}]  ${L}/5  ${tag}`.trimEnd());
      }
      lines.push(rule);
      return lines.join("\n");
    }
    const showMap = () => say({ t: "map", text: mapText() });

    // ---------------------------------------------------------- choosing questions

    function pickQuestion(skill, o) {
      const want = o || {};
      const L = S.levels[skill];
      let tier = want.review ? Math.min(TIER_FOR[L], 3) : TIER_FOR[L] + S.diff;
      tier = Math.max(1, Math.min(4, tier));
      if (want.maxTier) tier = Math.min(tier, want.maxTier);
      let pool = ix.bySkill[skill].filter((q) => q.id !== want.exclude);
      if (!pool.length) return null;
      const evIds = new Set(S.ev[skill].map((e) => e.q));
      // Level 4 to 5 needs an edge case and a teach-back: ask for what is missing.
      let missing = [];
      if (L === 4 && !want.review && !want.retest) {
        missing = ["edge", "teach"].filter((k) => !S.ev[skill].some((e) => e.kind === k && e.un && !e.as));
      }
      const score = (q) => {
        let s = Math.abs(q.tier - tier) * 10;
        if (want.review && q.tier > tier) s += 20;
        if (want.retest && q.kind === "teach") s += 15;
        if (missing.length && !missing.includes(q.kind)) s += 40;
        const seen = S.seen[q.id];
        if (seen != null) s += S.turn - seen < RULES.repeatGap ? 100 : 6;
        if (evIds.has(q.id)) s += 60;
        if (want.idea && q.idea === want.idea) s -= 4;
        return s + rnd();
      };
      pool = pool.map((q) => [score(q), q]).sort((a, b) => a[0] - b[0]);
      return pool[0][1];
    }

    function suggestFocus() {
      const below = course.skills.filter((s) => S.levels[s.id] < S.target);
      const list = below.length ? below : course.skills;
      return list.reduce((best, s) => (S.levels[s.id] < S.levels[best.id] ? s : best), list[0]).id;
    }

    function reviewCandidate() {
      const options = course.skills.filter(
        (s) => s.id !== S.focus && S.levels[s.id] >= 1 && S.practiced[s.id] != null && S.turn - S.practiced[s.id] >= RULES.reviewGap,
      );
      if (!options.length) return null;
      return options.reduce((a, b) => (S.practiced[b.id] < S.practiced[a.id] ? b : a)).id;
    }

    function schedule(skill, idea, exclude) {
      S.due = S.due.filter((d) => d.skill !== skill);
      S.due.push({ skill, idea: idea || null, ex: exclude || null, at: S.turn + RULES.recallDelay });
    }

    // ---------------------------------------------------------- asking

    function ask(q, ctx) {
      S.turn++;
      S.seen[q.id] = S.turn;
      S.stats.asked++;
      if (S.asks[q.skill] != null) S.asks[q.skill]++;
      if (ctx === "loop") S.sinceReview++;
      S.cur = {
        q: q.id,
        ctx,
        mode: "ask",
        fails: 0,
        whyFails: 0,
        used: [],
        order: q.options ? shuffle(q.options.length) : null,
        porder: null,
        probe: null,
        pushed: false,
        wavered: false,
        defended: false,
        calibrated: false,
        firstConf: null,
        firstChoice: null,
      };
      say({ t: "q", q: q.id, ctx, skill: q.skill });
    }

    function next() {
      if (S.phase !== "loop") return;
      // Everything at target: the final, unless it's already passed at this target (then this is practice).
      const allAtTarget = course.skills.every((s) => S.levels[s.id] >= S.target);
      if (allAtTarget && (S.completed || 0) < S.target) return startFinal();

      // A scheduled re-test of an idea that needed help: unprompted recall.
      const dueAt = S.due.findIndex((d) => d.at <= S.turn);
      if (dueAt >= 0) {
        const d = S.due.splice(dueAt, 1)[0];
        const q = pickQuestion(d.skill, { idea: d.idea, exclude: d.ex, review: S.levels[d.skill] >= S.target });
        if (q) return ask(q, "recall");
      }
      // An unannounced review of an earlier subskill.
      if (S.sinceReview >= RULES.reviewEvery) {
        const s = reviewCandidate();
        if (s) {
          S.sinceReview = 0;
          const q = pickQuestion(s, { review: true });
          if (q) return ask(q, "review");
        }
      }
      if (allAtTarget) {
        // Practice after passing: work on whatever is lowest, quietly.
        if (S.levels[S.focus] >= 5) S.focus = suggestFocus();
      } else if (S.levels[S.focus] >= S.target) {
        const was = S.focus;
        S.focus = suggestFocus();
        tutor(`**${name(was)}** is at ${S.levels[was]}/5. On to **${name(S.focus)}**.`);
      }
      // Genuinely new material gets a short introduction, then straight back to questions.
      if (!S.introduced[S.focus] && S.levels[S.focus] <= 1) {
        S.introduced[S.focus] = true;
        S.told[S.focus] = S.turn;
        say({ t: "intro", skill: S.focus });
      }
      S.introduced[S.focus] = true;
      ask(pickQuestion(S.focus), "loop");
    }

    // ---------------------------------------------------------- evidence and levels

    function calibrate(ok) {
      const c = S.cur;
      if (c.calibrated || !CONFS.includes(c.firstConf)) return;
      c.calibrated = true;
      const bucket = S.stats.conf[c.firstConf];
      bucket[0]++;
      if (ok) bucket[1]++;
    }

    function levelCheck(skill) {
      const L = S.levels[skill];
      if (L >= 5) return;
      const byQ = {};
      for (const e of S.ev[skill]) {
        const prev = byQ[e.q];
        if (!prev || (e.un && !e.as && !(prev.un && !prev.as))) byQ[e.q] = e;
      }
      const ev = Object.values(byQ);
      let up;
      if (L <= 3) {
        const good = ev.filter((e) => e.tier >= MIN_TIER[L] && (L < 3 || !e.as));
        up = good.length >= 2 && good.some((e) => e.un && !e.as);
      } else {
        up = ev.some((e) => e.kind === "edge" && e.un && !e.as) && ev.some((e) => e.kind === "teach" && e.un && !e.as);
      }
      if (!up) return;
      S.levels[skill] = L + 1;
      S.ev[skill] = [];
      say({ t: "level", skill, from: L, to: L + 1 });
    }

    function slip(skill) {
      const L = S.levels[skill];
      S.stats.slipped++;
      if (L > 0) {
        S.levels[skill] = L - 1;
        S.ev[skill] = [];
        S.focus = skill;
        tutor(`That was a review of **${name(skill)}**, from earlier. It didn't hold, so it drops to ${L - 1}/5. We'll revisit it now.`);
      } else {
        tutor(`That was a review of **${name(skill)}**.`);
      }
    }

    // ---------------------------------------------------------- outcomes

    function correct() {
      const c = S.cur;
      const q = Q(c.q);
      const assisted = c.fails > 0 || c.wavered;
      const guess = c.firstConf === "guess";
      const prompted = c.ctx === "retest" || (S.told[q.skill] != null && S.turn - S.told[q.skill] < RULES.promptedWindow);
      S.stats.right++;
      if (!assisted) S.stats.first++;
      // After a written explanation that held, the AI tutor's reply was the confirmation.
      let text = c.aiOk ? "" : c.defended ? "It is right, and you held it under pressure." : pick(RIGHT);
      if (q.note && !c.aiOk) text += " " + q.note;
      if (assisted) text += " You needed help to get there, so I'll come back to this idea later, without the help.";
      else if (guess) text += " But you said you were guessing, so it doesn't count as evidence yet. I'll ask about it again.";
      else if (c.ctx === "retest") text += " That one was right after I told you, so it doesn't prove recall yet. I'll come back to it.";
      if (c.ctx === "review") {
        S.stats.reviews++;
        text += ` (That was a review of ${name(q.skill)}. It held.)`;
      }
      text = text.trim();
      if (text || q.source) tutor(text || "Further reading:", q.source ? { source: q.source } : null);
      S.practiced[q.skill] = S.turn;
      S.cur = null;
      if (!guess) S.ev[q.skill].push({ q: q.id, tier: q.tier, kind: q.kind, un: !prompted, as: assisted });
      if (assisted || guess) schedule(q.skill, q.idea, q.id);
      if (!guess) levelCheck(q.skill);
      next();
    }

    function findProbe(q, choice, used) {
      const ps = q.probes || [];
      const free = (k) => !used.includes(k);
      let i = -1;
      if (q.kind === "compute") {
        const x = parseNumber(choice);
        i = ps.findIndex((p, k) => free(k) && p.value != null && near(x, p.value, q.input.tol));
      } else if (choice !== IDK) {
        i = ps.findIndex((p, k) => free(k) && p.for && p.for.includes(choice));
      }
      if (i < 0) i = ps.findIndex((p, k) => free(k) && p.for == null && p.value == null);
      if (i < 0) i = ps.findIndex((p, k) => free(k));
      return i;
    }

    function wrong(choice) {
      const c = S.cur;
      const q = Q(c.q);
      c.fails++;
      S.fails[q.skill]++;
      if (c.fails === 1) {
        // A wrong answer cancels the latest evidence: levels need consistent performance.
        S.ev[q.skill].pop();
        if (c.ctx === "review") slip(q.skill);
      }
      let lead = choice === IDK ? "Fine: let's work it out together." : pick(WRONG);
      if (c.fails === 1 && c.firstConf === "sure" && choice !== IDK) lead += " You were sure, and that's worth noticing.";
      if (q.kind === "teach") {
        if (c.fails >= RULES.maxFails) return explain(lead);
        tutor(`${lead} That sentence holds up. Test each claim against what you know: which one would fail?`);
        say({ t: "q", q: q.id, ctx: c.ctx, skill: q.skill, again: true });
        return;
      }
      const pi = findProbe(q, choice, c.used);
      if (pi >= 0 && q.probes[pi].mis && c.fails === 1) S.mis[q.probes[pi].mis] = (S.mis[q.probes[pi].mis] || 0) + 1;
      if (c.fails >= RULES.maxFails || pi < 0) return explain(lead);
      c.used.push(pi);
      c.mode = "probe";
      c.probe = pi;
      c.porder = shuffle(q.probes[pi].options.length);
      S.stats.probes++;
      tutor(lead);
      say({ t: "probe", q: q.id, p: pi });
    }

    function explain(lead) {
      const c = S.cur;
      const q = Q(c.q);
      tutor(`${lead ? lead + " " : ""}Let me tell you directly this time.`);
      say({ t: "explain", q: q.id });
      S.told[q.skill] = S.turn;
      S.stats.told++;
      schedule(q.skill, q.idea, q.id);
      S.practiced[q.skill] = S.turn;
      const ctx = c.ctx;
      S.cur = null;
      if (ctx !== "retest") {
        const r = pickQuestion(q.skill, { exclude: q.id, idea: q.idea, retest: true, maxTier: q.tier });
        if (r) {
          tutor("Now the same idea, from a different angle:");
          return ask(r, "retest");
        }
      }
      next();
    }

    // ---------------------------------------------------------- diagnostic and final

    function startDiag() {
      S.phase = "diag";
      S.diag = { i: 0, res: [] };
      tutor(`**${course.title}.** First, ${course.diagnostic.length} questions, easy to hard, to see what you already know. No feedback until the end, and “I don't know” is a fine answer.`);
      ask(Q(course.diagnostic[0]), "diag");
    }

    function finishDiag() {
      for (const r of S.diag.res) {
        const place = Q(r.q).place || 2;
        let L = 0;
        if (r.ok && r.conf === "sure") L = place;
        else if (r.ok && r.conf === "think") L = Math.max(1, place - 1);
        else if (r.ok) L = 1;
        S.levels[r.skill] = Math.max(S.levels[r.skill], L);
      }
      S.phase = "plan";
      S.focus = suggestFocus();
      tutor("That's the diagnostic. Here's where I'd place you:");
      showMap();
      const L = S.levels[S.focus];
      const why = L === 0 ? "it's new to you, and the later subskills build on it" : "it's your lowest level, and the later subskills build on the early ones";
      tutor(`I suggest we start with **${name(S.focus)}**: ${why}. Or pick another on the map.`);
    }

    function startFinal() {
      S.phase = "final";
      const perSkill = course.skills.map((s) => {
        const pool = ix.bySkill[s.id].filter((q) => q.tier >= 3 && q.kind !== "teach");
        return pool.map((q) => [(S.seen[q.id] != null ? S.seen[q.id] + 1000 : 0) + rnd(), q]).sort((a, b) => a[0] - b[0])[0][1].id;
      });
      const order = shuffle(perSkill.length).map((i) => perSkill[i]);
      S.final = { queue: order.concat(course.final), i: 0, res: [] };
      S.finals++;
      tutor(
        `Every subskill is at ${S.target}/5. Time for the final assessment: ${S.final.queue.length} mixed questions, one per subskill plus ` +
          `${course.final.length === 1 ? "an integrative problem" : course.final.length + " integrative problems"}. No hints and no feedback until the end.`,
      );
      ask(Q(S.final.queue[0]), "final");
    }

    function finishFinal() {
      const res = S.final.res;
      const missed = res.filter((r) => !r.ok);
      const integrativeOk = res.filter((r) => Q(r.q).use === "final").every((r) => r.ok);
      const skillMisses = missed.filter((r) => Q(r.q).use !== "final");
      const pass = integrativeOk && skillMisses.length <= RULES.finalSlack;
      say({ t: "final", res: res.map((r) => ({ q: r.q, ok: r.ok, conf: r.conf })), pass });
      if (pass) {
        S.phase = "done";
        S.completed = Math.max(S.completed || 0, S.target);
        tutor("You passed. Here's your final map:");
        showMap();
        const weakest = course.skills
          .map((s) => ({ id: s.id, rate: S.fails[s.id] / Math.max(1, S.asks[s.id]) }))
          .sort((a, b) => b.rate - a.rate)
          .slice(0, 2)
          .map((w) => w.id);
        missed.forEach((r) => {
          const s = Q(r.q).skill;
          if (s && !weakest.includes(s)) weakest.unshift(s);
        });
        const mis = Object.entries(S.mis)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([m]) => m);
        say({ t: "summary", weakest: weakest.slice(0, 3), mis });
        return;
      }
      // Not yet: lower the subskills that failed, and go back to the loop.
      const hit = new Set();
      for (const r of missed) {
        const q = Q(r.q);
        const skills = q.use === "final" ? [q.skills.reduce((a, b) => (S.fails[b] / Math.max(1, S.asks[b]) > S.fails[a] / Math.max(1, S.asks[a]) ? b : a))] : [q.skill];
        skills.forEach((s) => hit.add(s));
      }
      for (const s of hit) {
        S.levels[s] = Math.max(0, Math.min(S.levels[s], S.target) - 1);
        S.ev[s] = [];
      }
      S.phase = "loop";
      S.focus = suggestFocus();
      tutor(`Not yet. ${[...hit].map((s) => `**${name(s)}**`).join(", ")} ${hit.size === 1 ? "drops" : "drop"} one level. Back to work, starting with **${name(S.focus)}**.`);
      showMap();
      next();
    }

    // ---------------------------------------------------------- moves

    // typed: an answer in the player's own words, already graded by the AI tutor: { ok, text, reply, mis }.
    function answer(choice, conf, typed) {
      const c = S.cur;
      if (!c || c.mode !== "ask") return;
      const q = Q(c.q);
      const confidence = choice === IDK ? "idk" : CONFS.includes(conf) ? conf : "think";
      if (!typed) say({ t: "you", text: choiceText(q, choice), conf: confidence });
      if (c.firstConf == null) {
        c.firstConf = confidence;
        c.firstChoice = choice;
      }
      const ok = typed ? typed.ok : isCorrect(q, choice);
      if (typed && !ok && typed.mis && c.fails === 0) S.mis[typed.mis] = (S.mis[typed.mis] || 0) + 1;

      if (c.ctx === "diag" || c.ctx === "final") {
        if (choice !== IDK) calibrate(ok);
        if (!typed && !ok && choice !== IDK && q.probes) {
          const pi = findProbe(q, choice, []);
          if (pi >= 0 && q.probes[pi].mis && q.probes[pi].for) S.mis[q.probes[pi].mis] = (S.mis[q.probes[pi].mis] || 0) + 1;
        }
        const box = c.ctx === "diag" ? S.diag : S.final;
        box.res.push({ q: q.id, skill: q.skill, ok, conf: confidence });
        S.cur = null;
        tutor(pick(NOTED));
        box.i++;
        if (c.ctx === "diag") return box.i < course.diagnostic.length ? ask(Q(course.diagnostic[box.i]), "diag") : finishDiag();
        return box.i < box.queue.length ? ask(Q(box.queue[box.i]), "final") : finishFinal();
      }

      if (q.kind === "teach") {
        calibrate(ok);
        if (!ok) return wrong(choice);
        // With the AI tutor, the correction is written, not picked.
        if (aiOn() && !c.choices) return startSay("teach", "Yes, that's the one. How would you correct it? Write it as you'd tell the new hire.");
        c.mode = "fix";
        c.porder = shuffle(q.fix.options.length);
        tutor("Yes, that's the one.");
        say({ t: "fix", q: q.id });
        return;
      }

      // Devil's advocate: sometimes push back on a confident answer, right or wrong.
      const level = S.levels[q.skill];
      const chance = level >= 3 ? RULES.pushbackHigh : RULES.pushback;
      if (choice !== IDK && confidence !== "guess" && !c.pushed && !c.wavered && c.fails === 0 && c.ctx !== "retest" && rnd() < chance) {
        c.pushed = true;
        c.mode = "push";
        c.pushChoice = choice;
        c.pushOk = ok;
        c.pushTyped = typed || null;
        calibrate(ok);
        tutor(pick(PUSHBACKS)(short(typed ? typed.text : choiceText(q, choice))));
        return;
      }
      if (c.wavered && c.firstOk && !ok) {
        // A right answer abandoned under pressure.
        S.stats.caved++;
        tutor(`Your first answer was the right one: ${answerText(q)}. Changing a correct answer under pressure means it isn't solid yet, so this doesn't count. I'll come back to it.`);
        schedule(q.skill, q.idea, q.id);
        S.fails[q.skill]++;
        S.ev[q.skill].pop();
        S.cur = null;
        return next();
      }
      calibrate(ok);
      if (ok) return afterRight(c.wavered ? "Right. Now, why?" : "Right answer. Now, why is it right?", "Right. Now, in your own words: why?");
      if (typed) return wrongTyped(typed);
      wrong(choice);
    }

    // A wrong answer in the player's own words: the AI tutor's narrower question, then they answer again.
    // A "close" reply to the tutor's follow-up is progress, not another miss; the exchange is still capped.
    function wrongTyped(typed) {
      const c = S.cur;
      const q = Q(c.q);
      c.turns = (c.turns || 0) + 1;
      if (!(typed.close && c.fails > 0)) {
        c.fails++;
        S.fails[q.skill]++;
        if (c.fails === 1) {
          S.ev[q.skill].pop();
          if (c.ctx === "review") slip(q.skill);
        }
      }
      if (c.fails >= RULES.maxFails || c.turns >= RULES.maxTurns) return explain("Not quite.");
      c.mode = "ask";
      tutor(typed.reply || pick(WRONG), { ai: !!typed.reply });
    }

    function writeAnswer(text, conf) {
      const c = S.cur;
      const t = String(text == null ? "" : text).trim();
      if (!c || c.mode !== "ask" || !t) return;
      const q = Q(c.q);
      if (!q.options || q.kind === "teach") return;
      say({ t: "you", text: t, conf: conf === "guess" ? "guess" : undefined });
      c.said = t.slice(0, 2000);
      c.sayConf = conf === "guess" ? "guess" : "think";
      c.gradeKind = "answer";
      c.mode = "grading";
    }

    // A right answer: maybe ask why, as a choice or (with the AI tutor) in your own words.
    function afterRight(whyLead, sayLead) {
      const c = S.cur;
      const q = Q(c.q);
      // An answer written with its reason needs no "why?".
      if (c.reasoned) c.whyDone = true;
      const writable = c.firstConf !== "guess" && !c.saidDone && !c.reasoned && (q.why || c.ctx === "loop" || c.ctx === "recall");
      if (aiOn() && writable && (q.why || rnd() < RULES.aiWhy)) return startSay("why", sayLead);
      if (q.why && !c.whyDone) {
        c.mode = "why";
        c.porder = shuffle(q.why.options.length);
        tutor(whyLead);
        say({ t: "why", q: q.id });
        return;
      }
      return correct();
    }

    // ---------------------------------------------------------- written explanations (AI tutor)

    function startSay(kind, lead) {
      const c = S.cur;
      c.mode = "say";
      c.sayKind = kind;
      c.hist = [];
      if (lead) tutor(lead);
      say({ t: "say", q: c.q, k: kind });
    }

    // The player sends an explanation. The page grades it, then calls graded().
    function sayText(text) {
      const c = S.cur;
      const t = String(text == null ? "" : text).trim();
      if (!c || c.mode !== "say" || !t) return;
      say({ t: "you", text: t });
      c.said = t.slice(0, 2000);
      c.mode = "grading";
    }

    function graded(m) {
      const c = S.cur;
      if (!c || c.mode !== "grading") return;
      const q = Q(c.q);
      if (c.gradeKind === "answer") {
        c.mode = "ask";
        c.gradeKind = null;
        if (m.failed) {
          c.choices = true;
          tutor(`${m.failed} Pick from the choices instead.`);
          return;
        }
        const ok = m.verdict === "right";
        c.hist = c.hist || [];
        c.hist.push({ you: c.said, tutor: ok ? "(right)" : String(m.reply || "") });
        if (ok) c.reasoned = !!m.reasoned;
        return answer(ok ? q.answer : -2, c.sayConf, { ok, close: !!m.close, text: c.said, reply: String(m.reply || "").trim(), mis: m.mis || "" });
      }
      if (m.failed) {
        c.saidDone = true;
        tutor(`${m.failed} I'll skip the written explanation this time.`);
        if (c.sayKind === "why" && q.why && !c.whyDone) {
          c.mode = "why";
          c.porder = shuffle(q.why.options.length);
          tutor("Pick the reason instead:");
          say({ t: "why", q: q.id });
          return;
        }
        return correct();
      }
      const reply = String(m.reply || "").trim();
      c.hist.push({ you: c.said, tutor: reply });
      if (m.verdict === "right") {
        c.saidDone = true;
        c.whyDone = true;
        c.aiOk = true;
        tutor(reply || "That's the reason.", { ai: true });
        return correct();
      }
      c.fails++;
      c.whyFails++;
      S.fails[q.skill]++;
      if (c.whyFails >= RULES.aiTries) {
        return explain(c.sayKind === "teach" ? "That explanation would still mislead a newcomer." : "The answer was right, but the explanation doesn't hold yet.");
      }
      c.mode = "say";
      tutor(reply || "Not quite. What's missing?", { ai: true });
      say({ t: "say", q: q.id, k: c.sayKind, again: true });
    }

    // A one-off question for the AI tutor: the page answers it, then calls aiQuick().
    function aiQuick(m) {
      if (!S.aiq) return;
      S.aiq = null;
      if (m.failed) tutor(m.failed);
      else say({ t: "aiquick", text: String(m.answer || "") });
      if (S.cur) tutor("Back to where we were.");
    }

    function push(hold) {
      const c = S.cur;
      if (!c || c.mode !== "push") return;
      const q = Q(c.q);
      const ok = c.pushOk != null ? c.pushOk : isCorrect(q, c.pushChoice);
      say({ t: "you", text: hold ? "I stand by it." : "Let me reconsider." });
      if (hold) {
        c.mode = "ask";
        if (ok) {
          c.defended = true;
          S.stats.defended++;
          return afterRight("You stood by it. Then tell me why it's right.", "You stood by it. Then tell me, in your own words, why it's right.");
        }
        tutor("You stood by it, but it isn't right.");
        return c.pushTyped ? wrongTyped(c.pushTyped) : wrong(c.pushChoice);
      }
      c.wavered = true;
      c.firstOk = ok;
      c.mode = "ask";
      c.pushOk = null;
      c.pushTyped = null;
      tutor("Then answer again.");
      say({ t: "q", q: q.id, ctx: c.ctx, skill: q.skill, again: true });
    }

    function choose(choice) {
      const c = S.cur;
      if (!c) return;
      const q = Q(c.q);
      if (c.mode === "probe") {
        const p = q.probes[c.probe];
        const ok = choice === p.answer;
        say({ t: "you", text: p.options[choice] });
        if (ok) tutor(`Right. ${p.after}`);
        else {
          c.fails++;
          S.fails[q.skill]++;
          tutor(`No. ${p.after}`);
          if (c.fails >= RULES.maxFails) return explain("");
        }
        c.mode = "ask";
        tutor("With that in mind, back to the question:");
        say({ t: "q", q: q.id, ctx: c.ctx, skill: q.skill, again: true });
        return;
      }
      if (c.mode === "why") {
        const ok = choice === q.why.answer;
        say({ t: "you", text: q.why.options[choice] });
        if (ok) {
          c.whyDone = true;
          return correct();
        }
        c.fails++;
        c.whyFails++;
        S.fails[q.skill]++;
        if (c.whyFails >= 2) return explain("Not quite. The answer was right, but the reasoning wasn't, which means it was luck.");
        c.porder = shuffle(q.why.options.length);
        tutor("Not quite. Your answer stands, but not for that reason. Which reason would still hold in a different example?");
        say({ t: "why", q: q.id });
        return;
      }
      if (c.mode === "fix") {
        const ok = choice === q.fix.answer;
        say({ t: "you", text: q.fix.options[choice] });
        if (ok) return correct();
        c.fails++;
        S.fails[q.skill]++;
        if (c.fails >= RULES.maxFails) return explain("Not quite.");
        c.porder = shuffle(q.fix.options.length);
        tutor("Not quite. What exactly does that sentence get wrong? Which correction would you trust a newcomer to learn?");
        say({ t: "fix", q: q.id });
      }
    }

    function act(a) {
      const move = a || {};
      switch (move.type) {
        case "target":
          if (S.phase !== "target") return;
          S.target = move.value === 5 ? 5 : 4;
          say({ t: "you", text: S.target === 5 ? "Full mastery: 5/5." : "Independent: 4/5." });
          startDiag();
          return;
        case "start":
          if (S.phase !== "plan") return;
          S.focus = move.skill && skillOf(move.skill) ? move.skill : S.focus;
          S.phase = "loop";
          say({ t: "you", text: `Start with ${name(S.focus)}.` });
          tutor("From here on I teach by asking. I explain only what you can't work out, and I come back to earlier subskills without warning.");
          next();
          return;
        case "focus":
          if (!skillOf(move.skill)) return;
          if (S.phase === "plan") return act({ type: "start", skill: move.skill });
          if (S.phase !== "loop" || S.focus === move.skill) return;
          S.focus = move.skill;
          say({ t: "you", text: `Let's work on ${name(move.skill)}.` });
          tutor(S.cur ? `OK: **${name(move.skill)}** after this question.` : `OK: **${name(move.skill)}**.`);
          if (!S.cur) next();
          return;
        case "answer":
          return answer(move.choice, move.conf);
        case "push":
          return push(!!move.hold);
        case "pick":
          return choose(move.choice);
        case "say":
          return sayText(move.text);
        case "write":
          return writeAnswer(move.text, move.conf);
        case "choices":
          if (S.cur && S.cur.mode === "ask") S.cur.choices = true;
          return;
        case "graded":
          return graded(move);
        case "aiquick":
          return aiQuick(move);
        case "mastery":
          if (S.phase !== "done" || S.target >= 5) return;
          S.target = 5;
          S.phase = "loop";
          S.focus = suggestFocus();
          say({ t: "you", text: "Go for full mastery." });
          tutor("Full mastery, then: every subskill to 5/5. Level 5 needs an edge case and a teach-back, both answered without help.");
          next();
          return;
        case "practice":
          if (S.phase !== "done") return;
          S.phase = "loop";
          say({ t: "you", text: "Keep practising." });
          next();
          return;
      }
    }

    // ---------------------------------------------------------- commands

    function saveBlock() {
      const mis = Object.entries(S.mis)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([m]) => m);
      return [
        "OFFICE HOURS · SAVED STATE",
        `course: ${course.title} · target ${S.target}/5 · phase: ${S.phase}`,
        `map: ${course.skills.map((s) => `${s.name} ${S.levels[s.id]}`).join(" · ")}`,
        `focus: ${name(S.focus)} · difficulty: ${["easier", "normal", "harder"][S.diff + 1]}`,
        `misconceptions: ${mis.length ? mis.join("; ") : "none recorded"}`,
        `covered: ${S.stats.asked} questions · ${S.stats.told} direct explanations · ${S.stats.reviews} reviews held, ${S.stats.slipped} slipped`,
        `code: ${encode(S)}`,
      ].join("\n");
    }

    function command(raw) {
      const text = String(raw || "").trim();
      const t = text.toLowerCase();
      if (!t) return {};
      if (/^resume( from)?:?/.test(t) || /OH1\./.test(text)) {
        const st = decode(text);
        if (!st) {
          tutor("I couldn't read that saved state. Paste the whole block, including the line that starts with “code: OH1.”.");
          return {};
        }
        return { resume: st };
      }
      say({ t: "you", text, cmd: true });
      if (/^(show )?(progress|map)$|^status$/.test(t)) {
        showMap();
        return {};
      }
      if (/^harder$/.test(t) || /^easier$/.test(t)) {
        const d = t === "harder" ? 1 : -1;
        const next = Math.max(-1, Math.min(1, S.diff + d));
        if (next === S.diff) tutor(`That's already the ${d > 0 ? "hardest" : "easiest"} setting.`);
        else {
          S.diff = next;
          tutor(["Easier: from the next question, I'll ask one step below your level.", "Back to normal: questions at your level.", "Harder: from the next question, I'll ask one step above your level."][S.diff + 1]);
        }
        return {};
      }
      if (/^(just tell me|tell me the answer|tell me)\b(?! about)/.test(t)) {
        const c = S.cur;
        if (!c) tutor("There's no open question right now.");
        else if (c.ctx === "diag" || c.ctx === "final")
          tutor(`Not during the ${c.ctx === "diag" ? "diagnostic" : "final assessment"}: it would spoil the measurement. Answer “I don't know” instead.`);
        else {
          const q = Q(c.q);
          tutor("Socratic mode off, for this question only.");
          say({ t: "explain", q: q.id });
          S.told[q.skill] = S.turn;
          S.stats.told++;
          S.fails[q.skill]++;
          schedule(q.skill, q.idea, q.id);
          S.cur = null;
          next();
        }
        return {};
      }
      if (/^save( state)?$/.test(t)) {
        say({ t: "save", text: saveBlock() });
        return {};
      }
      if (/^(help|commands|\?)$/.test(t)) {
        tutor(
          "Commands: **show progress** (the skill map) · **harder** / **easier** · **just tell me** (answer the current question directly; it won't count) · " +
            "**save state** (a block you can paste later) · **resume from:** followed by a saved block. With the AI tutor on, anything else is a question for the tutor. Keys: 1–9 pick, G marks a guess, 0 is “I don't know”.",
        );
        return {};
      }
      if (/^(what|what's|whats|explain|define|how|why|tell me about)\b/.test(t) || /\?$/.test(t) || aiOn()) {
        let hit = lookup(options.courses || [course], text);
        // With the AI tutor on, a weak match (a word in an intro, not a name or keyword) goes to the AI instead.
        if (hit && aiOn() && hit.score < 3) hit = null;
        if (hit) say({ t: "quick", course: hit.course.id, skill: hit.skill.id });
        else if (aiOn()) {
          const c = S.cur;
          if (c && (c.ctx === "diag" || c.ctx === "final")) tutor(`Not during the ${c.ctx === "diag" ? "diagnostic" : "final assessment"}. Ask me again afterwards.`);
          else if (S.aiq) tutor("One at a time: I'm still answering your last question.");
          else {
            S.aiq = { text: text.slice(0, 1000), open: c ? c.q : null };
            return { ai: true };
          }
        } else tutor("That's a one-off question, and I don't have a quick answer for it here. The quick-answer desk on the home screen lists every subskill.");
        if (S.cur) tutor("Back to where we were.");
        return {};
      }
      tutor("I didn't recognise that command. Try: show progress, harder, easier, just tell me, save state, or help.");
      return {};
    }

    // ---------------------------------------------------------- what the page should offer

    function view() {
      const c = S.cur;
      if (!c) return { type: S.phase };
      const q = Q(c.q);
      const base = { q, ctx: c.ctx, mode: c.mode };
      if (c.mode === "push") return Object.assign(base, { type: "push" });
      if (c.mode === "say") return Object.assign(base, { type: "text", kind: c.sayKind });
      if (c.mode === "grading") return Object.assign(base, { type: "wait" });
      if (c.mode === "probe") {
        const p = q.probes[c.probe];
        return Object.assign(base, { type: "choice", conf: false, options: c.porder.map((i) => ({ i, text: p.options[i] })) });
      }
      if (c.mode === "why") return Object.assign(base, { type: "choice", conf: false, options: c.porder.map((i) => ({ i, text: q.why.options[i] })) });
      if (c.mode === "fix") return Object.assign(base, { type: "choice", conf: false, options: c.porder.map((i) => ({ i, text: q.fix.options[i] })) });
      if (q.kind === "compute") return Object.assign(base, { type: "input", conf: true, unit: q.input.unit || "", idk: true });
      // With the AI tutor: answer in your own words; the choices are one click away.
      if (q.kind !== "teach" && aiOn() && !c.choices) return Object.assign(base, { type: "open", conf: true, idk: true, followup: c.fails > 0 });
      if (q.kind === "teach") return Object.assign(base, { type: "choice", conf: true, idk: true, lines: true, options: q.lines.map((t, i) => ({ i, text: t })) });
      return Object.assign(base, { type: "choice", conf: true, idk: true, options: c.order.map((i) => ({ i, text: q.options[i] })) });
    }

    // What the focus subskill still needs for its next level, in plain words.
    function progressNote(skill) {
      const L = S.levels[skill];
      if (L >= 5) return "Top level. Reviews keep checking that it holds.";
      const ev = S.ev[skill];
      if (L === 4) {
        const edge = ev.some((e) => e.kind === "edge" && e.un && !e.as);
        const teach = ev.some((e) => e.kind === "teach" && e.un && !e.as);
        return `For 5/5: an edge case ${edge ? "✓" : "✗"} and a teach-back ${teach ? "✓" : "✗"}, both without help.`;
      }
      const ids = new Set(ev.filter((e) => e.tier >= MIN_TIER[L] && (L < 3 || !e.as)).map((e) => e.q));
      const un = ev.some((e) => e.tier >= MIN_TIER[L] && e.un && !e.as);
      return `For ${L + 1}/5: 2 separate right answers ${L >= 3 ? "without help" : ""} (${Math.min(2, ids.size)}/2), at least one unprompted ${un ? "✓" : "✗"}.`.replace("  ", " ");
    }

    // A new course starts with the diagnostic. The target is 4/5; 5/5 is offered after the final.
    if (S.phase === "target") {
      S.target = 4;
      startDiag();
    }

    return { state: S, course, act, command, view, mapText, saveBlock, progressNote, Q, name, pickQuestion };
  }

  window.OH_TUTOR = {
    session,
    fresh,
    encode,
    decode,
    lookup,
    index,
    parseNumber,
    isCorrect,
    answerText,
    IDK,
    LEVEL_NAMES,
    KIND_LABELS,
    CONF_LABELS,
    RULES,
  };
})();
