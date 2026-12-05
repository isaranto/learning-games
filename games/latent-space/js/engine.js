// Latent Space: the game screens and the match flow.
// The rules live in core.js; the words in words.js; sound and particles in fx.js.
// State is saved in localStorage under "latentspace.v1". Nothing is sent anywhere.
(function () {
  "use strict";

  const CORE = window.LS_CORE;
  const PACKS = window.LS_PACKS || [];
  const WORDS = window.LS_WORDS || [];
  const FX = window.LS_FX || { play() {}, isMuted: () => true, setMuted() {}, startBackground() {}, setTint() {}, burstAt() {}, confetti() {}, reducedMotion: () => true };

  const STORE_KEY = "latentspace.v1";
  const MARKS_KEY = "latentspace.prompterMarks";
  const TEAM_COLORS = { a: ["#22d3ee", "#67e8f9", "#a5f3fc", "#ffffff"], b: ["#f59e0b", "#fbbf24", "#fde68a", "#ffffff"] };
  const TEAM_TINT = { a: "34, 211, 238", b: "245, 158, 11" };
  const DEFAULT_NAMES = { a: "Cyan Lab", b: "Amber Lab" };
  const KEY_LABEL = { a: "", b: "", n: "Padding token", x: "Rogue AI" };
  const GLYPH = { a: "◆", b: "●", n: "∅", x: "☠" };
  const STREAK_WORDS = ["", "", "Double!", "Triple!", "Quad combo!", "Unstoppable!", "Overfitting… on WINNING!"];

  const app = document.getElementById("app");
  const overlay = document.getElementById("overlay");
  const toasts = document.getElementById("toasts");
  const banner = document.getElementById("banner");
  const combo = document.getElementById("combo");

  let state = load();
  let view = "title";
  let armed = -1;
  let peek = false;
  let clueDraft = { word: "", number: null, override: false };
  let setupDraft = null;
  let codex = { pack: "all", query: "", study: false };
  let pv = { input: "", code: null, round: 1, mode: "mark", team: null };
  let installPrompt = null; // The browser's install event (Android Chrome), kept until the player taps Install.
  const timer = { left: 0, total: 0, running: false, expired: false, handle: null, lastTick: 0 };

  // ---------- storage
  function blank() {
    return { version: 1, started: false, stats: { rounds: 0, matches: 0, finished: 0, cards: 0, lightning: 0, rogue: 0 }, learned: {}, mastered: {}, lastSetup: null, match: null };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return blank();
      const saved = JSON.parse(raw);
      const base = blank();
      return Object.assign(base, saved, { stats: Object.assign(base.stats, saved.stats || {}) });
    } catch (e) {
      return blank();
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      /* Storage is full or not available. The game keeps working in memory. */
    }
  }

  function loadMarks() {
    try {
      return JSON.parse(localStorage.getItem(MARKS_KEY) || "{}") || {};
    } catch (e) {
      return {};
    }
  }

  function saveMarks(marks) {
    try {
      // Keep only the 10 most recent boards.
      const keys = Object.keys(marks);
      while (keys.length > 10) delete marks[keys.shift()];
      localStorage.setItem(MARKS_KEY, JSON.stringify(marks));
    } catch (e) {
      /* Not available. */
    }
  }

  // ---------- helpers
  function esc(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  function packOf(id) {
    return PACKS.find((p) => p.id === id) || { id, name: id, short: id, color: "#999" };
  }

  function teamName(t) {
    const m = state.match;
    return (m && m.teams[t] && m.teams[t].name) || DEFAULT_NAMES[t];
  }

  function teamTag(t) {
    return `<span class="team-tag t-${t}">${GLYPH[t]} ${esc(teamName(t))}</span>`;
  }

  function prompterOf(t) {
    const m = state.match;
    const players = (m && m.teams[t].players) || [];
    if (!players.length) return "";
    return players[(m.roundIndex - 1) % players.length];
  }

  function decodersOf(t) {
    const m = state.match;
    const players = (m && m.teams[t].players) || [];
    const p = prompterOf(t);
    return players.filter((name) => name !== p);
  }

  function learn(word) {
    if (!state.learned[word]) state.learned[word] = Date.now();
  }

  function lenClass(word) {
    if (word.length >= 13) return "len-xl";
    if (word.length >= 11) return "len-l";
    if (word.length >= 9) return "len-m";
    return "";
  }

  function plural(n, one, many) {
    return `${n} ${n === 1 ? one : many || one + "s"}`;
  }

  function soundButton() {
    const muted = FX.isMuted();
    return `<button class="btn ghost icon-btn" data-action="sound" title="${muted ? "Sound off" : "Sound on"}" aria-label="${muted ? "Turn sound on" : "Turn sound off"}">${muted ? "🔇" : "🔊"}</button>`;
  }

  function toast(text, kind) {
    if (!toasts) return;
    const el = document.createElement("div");
    el.className = `toast ${kind || ""}`;
    el.textContent = text;
    toasts.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  function showBanner(html, cls, ms) {
    if (!banner) return;
    banner.className = `banner show ${cls || ""}`;
    banner.innerHTML = html;
    clearTimeout(showBanner.handle);
    showBanner.handle = setTimeout(() => {
      banner.className = "banner";
      banner.innerHTML = "";
    }, ms || 1700);
  }

  function turnBanner(t) {
    FX.play("turn");
    FX.setTint(TEAM_TINT[t]);
    const p = prompterOf(t);
    showBanner(`<div class="banner-inner t-${t}"><small>Your turn</small><b>${GLYPH[t]} ${esc(teamName(t))}</b>${p ? `<span>Prompter: ${esc(p)}</span>` : ""}</div>`, `t-${t}`);
  }

  function comboPop(text, t) {
    if (!combo) return;
    combo.className = `combo show t-${t}`;
    combo.textContent = text;
    clearTimeout(comboPop.handle);
    comboPop.handle = setTimeout(() => {
      combo.className = "combo";
    }, 1300);
  }

  // ---------- modal
  function openModal(html, cls) {
    overlay.innerHTML = `<div class="modal ${cls || ""}" role="dialog" aria-modal="true">${html}</div>`;
    overlay.classList.add("open");
  }

  function closeModal() {
    overlay.classList.remove("open");
    overlay.innerHTML = "";
  }

  function modalOpen() {
    return overlay.classList.contains("open");
  }

  function howTo() {
    openModal(`
      <h2>How to play</h2>
      <ol class="howto">
        <li><b>Split into two labs</b> of 2–4 players. Each lab picks a <b>Prompter</b>; everyone else is a <b>Decoder</b>.</li>
        <li>The board shows 25 concepts from AI and machine learning. Only the Prompters know which concepts belong to which lab. They see the secret key on their phone (enter the match code) or with <b>Prompter view</b> while Decoders look away.</li>
        <li>On your turn, your Prompter gives <b>one word and a number</b>, like <code>OPTIMIZE · 2</code>. The word links concepts on the board; the number says how many.</li>
        <li>Decoders discuss, then tap a card to select it and tap again to reveal it.
          <ul>
            <li>${GLYPH.a}${GLYPH.b} <b>Your lab's concept</b>: keep guessing, up to the number + 1.</li>
            <li>${GLYPH.n} <b>Padding token</b>: no meaning, your turn ends.</li>
            <li>The <b>other lab's concept</b>: your turn ends, and you just helped them.</li>
            <li>${GLYPH.x} <b>Rogue AI</b>: your lab loses the round at once.</li>
          </ul>
        </li>
        <li>The first lab to find all its concepts wins the round: <b>3 points</b>. The lab that starts has 9 concepts, the other 8.</li>
        <li><b>Lightning round</b> after each board: a definition from the board appears and a lab names the concept. <b>1 point</b> each; if they miss, the other lab can steal.</li>
      </ol>
      <h3>Clue rules</h3>
      <p>No words that are on the board (or part of one), no gestures, no hints in your voice. A number of 0 or ∞ means unlimited guesses. Prompters keep a poker face!</p>
      <h3>Make it a learning game</h3>
      <p>The debate is where the learning happens: Decoders, say out loud <i>why</i> a concept fits the clue. Tap any revealed card to read its definition, and read the debrief together after each round.</p>
      <h3>Teams</h3>
      <p>4 players: 2 v 2 · 5: 3 v 2 · 6: 3 v 3 · 7: 4 v 3 · 8: 4 v 4. Playing remotely? The host shares this screen; each Prompter opens the key on their own device.</p>
      <div class="modal-actions"><button class="btn primary" data-action="close-modal">Got it</button></div>`, "wide");
  }

  // ---------- routing
  function render() {
    if (document.body && document.body.dataset) document.body.dataset.view = view;
    if (view === "setup") renderSetup();
    else if (view === "codex") renderCodex();
    else if (view === "prompter") renderPrompter();
    else if (view === "match" && state.match) renderMatch();
    else {
      view = "title";
      renderTitle();
    }
  }

  function go(next) {
    view = next;
    closeModal();
    if (next !== "match") stopTimer();
    FX.setTint(next === "match" && state.match && state.match.round ? TEAM_TINT[state.match.round.turn] : "140, 160, 255");
    render();
    if (typeof window.scrollTo === "function") window.scrollTo(0, 0);
  }

  // ---------- title
  function renderTitle() {
    const m = state.match;
    const discovered = Object.keys(state.learned).length;
    const mastered = Object.keys(state.mastered).length;
    const floaters = CORE.shuffle(WORDS.slice(), CORE.rngFrom(String(new Date().getDate()))).slice(0, 18);
    app.innerHTML = `
      <main class="title-screen">
        <nav class="topbar"><a class="link-back" href="../../index.html">← Game library</a>${soundButton()}</nav>
        <div class="floaters" aria-hidden="true">${floaters
          .map((w, i) => `<span style="--x:${(i * 37) % 100}%;--y:${(i * 53) % 100}%;--d:${(i % 6) * -3}s;--c:${packOf(w[1]).color}">${esc(w[0])}</span>`)
          .join("")}</div>
        <div class="title-hero">
          <p class="eyebrow">A team word game for 4–8 players</p>
          <h1 class="logo"><span class="logo-a">LATENT</span><span class="logo-b">SPACE</span></h1>
          <p class="tagline">Two rival AI labs. Two Prompters who know the secret key. Twenty-five concepts from machine learning, LLMs and AI engineering. Find yours with one-word clues, and never wake the <b>Rogue AI</b>.</p>
          <div class="title-actions">
            ${m ? `<button class="btn primary big" data-action="continue">Continue match <small>Round ${m.roundIndex} · ${esc(teamName("a"))} ${m.score.a} – ${m.score.b} ${esc(teamName("b"))}</small></button>` : ""}
            <button class="btn ${m ? "" : "primary"} big" data-action="new-match">New match <small>Set up labs, packs and rules</small></button>
            <button class="btn big" data-action="prompter">I'm a Prompter <small>Open the secret key on my device</small></button>
          </div>
          <div class="title-links">
            <button class="btn ghost" data-action="howto">How to play</button>
            <button class="btn ghost" data-action="codex">Concept Codex <b>${discovered}/${WORDS.length}</b></button>
            ${installPrompt ? `<button class="btn ghost" data-action="install">⤓ Install app</button>` : ""}
          </div>
          ${state.started ? `<dl class="title-stats">
            <div><dt>Rounds played</dt><dd>${state.stats.rounds}</dd></div>
            <div><dt>Concepts discovered</dt><dd>${discovered}</dd></div>
            <div><dt>Concepts mastered</dt><dd>${mastered}</dd></div>
            <div><dt>Rogue AIs unleashed</dt><dd>${state.stats.rogue}</dd></div>
          </dl>` : ""}
        </div>
      </main>`;
  }

  // ---------- setup
  function defaultSetup() {
    const last = state.lastSetup;
    if (last) return JSON.parse(JSON.stringify(last));
    return { names: { ...DEFAULT_NAMES }, players: { a: ["", "", "", ""], b: ["", "", "", ""] }, packs: PACKS.map((p) => p.id), rounds: 3, timer: 0, lightning: 4 };
  }

  function segmented(opt, choices, current) {
    return `<div class="segmented" role="group">${choices
      .map(([value, label]) => `<button class="${value === current ? "on" : ""}" data-action="set-opt" data-opt="${opt}" data-value="${value}" aria-pressed="${value === current}">${label}</button>`)
      .join("")}</div>`;
  }

  function renderSetup() {
    const d = setupDraft || (setupDraft = defaultSetup());
    const pool = CORE.wordsFor(d.packs).length;
    const team = (t) => `
      <section class="setup-team t-${t}">
        <label class="field"><span>Lab name</span><input data-field="name-${t}" value="${esc(d.names[t])}" maxlength="22" placeholder="${DEFAULT_NAMES[t]}"></label>
        <div class="field"><span>Players <small>optional · the Prompter role rotates each round</small></span>
          ${d.players[t].map((p, i) => `<input data-field="player-${t}-${i}" value="${esc(p)}" maxlength="18" placeholder="Player ${i + 1}">`).join("")}
        </div>
        <div class="setup-glyph" aria-hidden="true">${GLYPH[t]}</div>
      </section>`;
    app.innerHTML = `
      <main class="setup">
        <nav class="topbar"><button class="btn ghost" data-action="title">← Back</button><h1>New match</h1>${soundButton()}</nav>
        <div class="setup-teams">${team("a")}<div class="versus">VS</div>${team("b")}</div>
        <section class="setup-block">
          <h2>Concept packs <small>${pool} concepts in play</small></h2>
          <div class="packs">${PACKS.map((p) => {
            const on = d.packs.includes(p.id);
            const count = WORDS.filter((w) => w[1] === p.id).length;
            return `<button class="pack ${on ? "on" : ""}" style="--c:${p.color}" data-action="toggle-pack" data-pack="${p.id}" aria-pressed="${on}">
              <b>${esc(p.name)}</b><span>${esc(p.blurb)}</span><small>${count} concepts</small></button>`;
          }).join("")}</div>
          ${pool < CORE.BOARD_SIZE ? `<p class="warn">Choose packs with at least ${CORE.BOARD_SIZE} concepts.</p>` : ""}
        </section>
        <section class="setup-block options">
          <div><h2>Rounds</h2>${segmented("rounds", [[1, "1"], [3, "3"], [5, "5"]], d.rounds)}</div>
          <div><h2>Turn timer</h2>${segmented("timer", [[0, "Off"], [60, "60 s"], [90, "90 s"], [120, "2 min"], [180, "3 min"]], d.timer)}</div>
          <div><h2>Lightning round</h2>${segmented("lightning", [[0, "Off"], [4, "4 questions"], [6, "6 questions"]], d.lightning)}</div>
        </section>
        <div class="setup-go"><button class="btn primary big" data-action="start-match" ${pool < CORE.BOARD_SIZE ? "disabled" : ""}>Start match →</button></div>
      </main>`;
  }

  function startMatch() {
    const d = setupDraft || defaultSetup();
    if (CORE.wordsFor(d.packs).length < CORE.BOARD_SIZE) return;
    const code = CORE.makeCode(d.packs);
    const clean = (list) => list.map((p) => String(p).trim()).filter(Boolean);
    state.started = true;
    state.lastSetup = JSON.parse(JSON.stringify(d));
    state.stats.matches += 1;
    state.match = {
      code,
      packs: d.packs.slice(),
      teams: {
        a: { name: String(d.names.a).trim() || DEFAULT_NAMES.a, players: clean(d.players.a) },
        b: { name: String(d.names.b).trim() || DEFAULT_NAMES.b, players: clean(d.players.b) },
      },
      rounds: Number(d.rounds),
      timer: Number(d.timer),
      lightningCount: Number(d.lightning),
      score: { a: 0, b: 0 },
      roundIndex: 1,
      history: [],
      phase: "intro",
      round: CORE.newRound(code, 1),
      lightning: null,
      bestClue: null,
      discoveredAtStart: Object.keys(state.learned).length,
    };
    clueDraft = { word: "", number: null, override: false };
    save();
    go("match");
  }

  // ---------- match
  function renderMatch() {
    const m = state.match;
    if (m.phase === "intro") renderIntro();
    else if (m.phase === "play") renderBoard();
    else if (m.phase === "debrief") renderDebrief();
    else if (m.phase === "lightning") renderLightning();
    else renderMatchEnd();
  }

  function promptLink() {
    const m = state.match;
    let base = "";
    try {
      base = String(window.location.href).split("#")[0];
    } catch (e) {
      base = "";
    }
    return `${base}#prompter=${m.code}&round=${m.roundIndex}`;
  }

  function codePanel() {
    const m = state.match;
    return `
      <div class="code-panel">
        <div class="code-label">Prompter code</div>
        <div class="code-value">${CORE.formatCode(m.code)}</div>
        <div class="code-round">Round ${m.roundIndex}</div>
        <p class="code-help">On your phone: open this game, choose <b>I'm a Prompter</b>, enter the code and round ${m.roundIndex}. The key's top-left word must be <b>${esc(m.round.cards[0].word)}</b>.</p>
        <div class="code-link"><input readonly value="${esc(promptLink())}" aria-label="Prompter link"><button class="btn" data-action="copy-link">Copy link</button></div>
      </div>`;
  }

  function renderIntro() {
    const m = state.match;
    const r = m.round;
    const tiebreak = m.roundIndex > m.rounds;
    const teamCard = (t) => {
      const p = prompterOf(t);
      const decoders = decodersOf(t);
      return `<div class="intro-team t-${t} ${r.starter === t ? "starter" : ""}">
          <div class="intro-glyph">${GLYPH[t]}</div>
          <h2>${esc(teamName(t))}</h2>
          <p class="intro-role">${p ? `Prompter: <b>${esc(p)}</b>` : "Choose a Prompter"}</p>
          ${decoders.length ? `<p class="intro-decoders">Decoders: ${decoders.map(esc).join(", ")}</p>` : ""}
          <p class="intro-count">${r.starter === t ? "Starts · 9 concepts" : "Second · 8 concepts"}</p>
          <div class="intro-score">${m.score[t]} pts</div>
        </div>`;
    };
    app.innerHTML = `
      <main class="intro">
        <nav class="topbar"><button class="btn ghost" data-action="title">← Title</button><span class="intro-round">${tiebreak ? "Tiebreaker round" : `Round ${m.roundIndex} of ${m.rounds}`}</span>${soundButton()}</nav>
        <h1>Prompters, take your positions</h1>
        <div class="intro-teams">${teamCard("a")}${teamCard("b")}</div>
        ${codePanel()}
        <div class="intro-actions"><button class="btn primary big" data-action="deal">Deal the board →</button></div>
        <p class="intro-note">One screen only? Skip the phones: Prompters use <b>Prompter view</b> on the board while the Decoders look away.</p>
      </main>`;
  }

  function deal() {
    const m = state.match;
    m.phase = "play";
    armed = -1;
    peek = false;
    clueDraft = { word: "", number: null, override: false };
    save();
    go("match");
    resetTimer();
    renderBoard();
    turnBanner(m.round.turn);
  }

  // ---------- board
  function cardHtml(i, fresh) {
    const r = state.match.round;
    const c = r.cards[i];
    const pack = packOf(c.pack);
    const showKey = c.revealed || peek || r.phase === "over";
    const cls = ["card", lenClass(c.word)];
    if (showKey) cls.push(`key-${c.key}`);
    if (c.revealed) cls.push("revealed");
    if (fresh) cls.push("fresh");
    if (peek && !c.revealed) cls.push("peeked");
    if (armed === i) cls.push("armed");
    const label = c.revealed ? `${c.word}: ${c.key === "a" || c.key === "b" ? teamName(c.key) : KEY_LABEL[c.key]}` : c.word;
    return `<button class="${cls.join(" ")}" data-action="card" data-i="${i}" style="--pack:${pack.color}" aria-label="${esc(label)}">
        <span class="card-pack">${esc(pack.short)}</span>
        <span class="card-word">${esc(c.word)}</span>
        ${showKey ? `<span class="card-glyph" aria-hidden="true">${GLYPH[c.key]}</span>` : ""}
        ${c.revealed ? `<span class="card-tag">${c.key === "n" ? "padding" : c.key === "x" ? "rogue AI" : esc(teamName(c.key))}</span>` : ""}
        ${armed === i ? `<span class="card-armed">Tap again to reveal</span>` : ""}
      </button>`;
  }

  function teamPanel(t) {
    const r = state.match.round;
    const total = CORE.total(r, t);
    const left = CORE.remaining(r, t);
    const p = prompterOf(t);
    return `<div class="team-panel t-${t} ${r.turn === t && r.phase !== "over" ? "active" : ""}">
        <div class="tp-name">${GLYPH[t]} ${esc(teamName(t))}</div>
        <div class="tp-left"><b>${left}</b> left</div>
        <div class="tp-dots">${Array.from({ length: total }, (_, k) => `<i class="${k < total - left ? "on" : ""}"></i>`).join("")}</div>
        ${p ? `<div class="tp-prompter">Prompter: ${esc(p)}</div>` : ""}
      </div>`;
  }

  function hudHtml() {
    const m = state.match;
    const r = m.round;
    return `${teamPanel("a")}
      <div class="hud-center">
        <div class="hud-round">${m.roundIndex > m.rounds ? "Tiebreaker" : `Round ${m.roundIndex}/${m.rounds}`} · ${m.score.a}–${m.score.b}</div>
        <div class="hud-turn t-${r.turn}">${r.phase === "over" ? "Round over" : `${GLYPH[r.turn]} ${esc(teamName(r.turn))}'s turn`}</div>
      </div>
      ${teamPanel("b")}`;
  }

  function clueBarHtml() {
    const m = state.match;
    const r = m.round;
    const t = r.turn;
    const timerBar = m.timer ? `<div class="timer ${timer.expired ? "expired" : ""}"><span id="timer-fill" style="width:${timer.total ? (100 * timer.left) / timer.total : 100}%"></span><b id="timer-text">${Math.ceil(timer.left)}s</b></div>` : "";
    if (r.phase === "over") return `<div class="cluebar over"><div class="clue-display"><span class="clue-word">Round over</span></div></div>`;
    if (r.phase === "clue") {
      const p = prompterOf(t);
      const nums = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, CORE.UNLIMITED];
      return `<div class="cluebar t-${t}">
          <div class="cluebar-label"><b>${GLYPH[t]} ${esc(teamName(t))}</b> · ${p ? `${esc(p)}, give` : "Prompter, give"} a one-word clue and a number</div>
          <div class="clue-form">
            <input class="clue-input" id="clue-input" data-field="clue" maxlength="28" placeholder="Clue word" value="${esc(clueDraft.word)}" autocomplete="off" spellcheck="false" aria-label="Clue word">
            <div class="numbers" role="group" aria-label="Number">${nums
              .map((n) => `<button class="num ${clueDraft.number === n ? "on" : ""}" data-action="clue-num" data-n="${n}">${n === CORE.UNLIMITED ? "∞" : n}</button>`)
              .join("")}</div>
            <button class="btn primary" data-action="send-clue">Send clue</button>
          </div>
          <div class="clue-warning" id="clue-warning" aria-live="polite"></div>
          ${timerBar}
        </div>`;
    }
    const c = r.clue;
    const unlimited = r.guessesLeft >= CORE.UNLIMITED;
    return `<div class="cluebar guess t-${t}">
        <div class="clue-display"><span class="clue-word">${esc(c.word)}</span><span class="clue-num">${c.number >= CORE.UNLIMITED ? "∞" : c.number}</span></div>
        <div class="guess-info">
          <div class="guesses">${unlimited ? "Unlimited guesses" : `${plural(r.guessesLeft, "guess", "guesses")} left`}</div>
          <div class="hint">Tap a card to select it · tap again to reveal</div>
        </div>
        <button class="btn" data-action="end-turn">End turn</button>
        ${timerBar}
      </div>`;
  }

  function sidebarHtml() {
    const r = state.match.round;
    const order = (r.order || []).slice(-3).reverse();
    const recent = order.length
      ? order
          .map((i) => {
            const c = r.cards[i];
            return `<li class="k-${c.key}"><button class="linkish" data-action="card-info" data-i="${i}"><b>${esc(c.word)}</b></button><span class="pack-chip" style="--c:${packOf(c.pack).color}">${esc(packOf(c.pack).short)}</span><p>${esc(c.def)}</p></li>`;
          })
          .join("")
      : `<li class="empty">Revealed concepts and their definitions appear here.</li>`;
    const clues = r.clues.length
      ? r.clues
          .slice()
          .reverse()
          .map(
            (c) => `<li class="t-${c.team}"><span class="cl-word">${GLYPH[c.team]} ${esc(c.word)} · ${c.number >= CORE.UNLIMITED ? "∞" : c.number}</span>
              <span class="cl-hits">${c.hits.map((w) => `<i class="hit">${esc(w)}</i>`).join("")}${c.misses.map((w) => `<i class="miss">${esc(w)}</i>`).join("")}</span></li>`
          )
          .join("")
      : `<li class="empty">No clues yet.</li>`;
    return `<section><h3>Just revealed</h3><ul class="recent">${recent}</ul></section>
      <section><h3>Clue log</h3><ol class="clue-log">${clues}</ol></section>`;
  }

  function renderBoard() {
    const m = state.match;
    const r = m.round;
    app.innerHTML = `
      <main class="board-screen ${peek ? "peeking" : ""}">
        <header class="hud" id="hud">${hudHtml()}</header>
        ${peek ? `<div class="peek-banner">PROMPTER VIEW · Decoders, look away! <button class="btn" data-action="peek">Hide key</button></div>` : ""}
        <div id="cluebar">${clueBarHtml()}</div>
        <div class="board-wrap">
          <div class="board" id="board">${r.cards.map((_, i) => cardHtml(i)).join("")}</div>
          <aside class="sidebar" id="sidebar">${sidebarHtml()}</aside>
        </div>
        <footer class="toolbar">
          <button class="btn ghost" data-action="show-code" title="Show the Prompter code">🔑 ${CORE.formatCode(m.code)}</button>
          <button class="btn ghost ${peek ? "on" : ""}" data-action="peek">👁 Prompter view</button>
          ${m.timer ? `<button class="btn ghost" id="timer-btn" data-action="pause-timer">${timer.running ? "Ⅱ Pause timer" : "▶ Resume timer"}</button>` : ""}
          <span class="spacer"></span>
          <button class="btn ghost" data-action="howto">? Rules</button>
          ${soundButton()}
          <button class="btn ghost" data-action="menu">☰ Menu</button>
        </footer>
      </main>`;
  }

  function refreshChrome() {
    const hud = document.getElementById("hud");
    const bar = document.getElementById("cluebar");
    const side = document.getElementById("sidebar");
    if (hud) hud.innerHTML = hudHtml();
    if (bar) bar.innerHTML = clueBarHtml();
    if (side) side.innerHTML = sidebarHtml();
  }

  function cardEl(i) {
    return app.querySelector(`[data-i="${i}"]`);
  }

  function updateCard(i, fresh) {
    const el = cardEl(i);
    if (el && "outerHTML" in el) el.outerHTML = cardHtml(i, fresh);
  }

  function warnClue(text) {
    const el = document.getElementById("clue-warning");
    if (el) el.textContent = text;
  }

  function setClueNumber(n) {
    clueDraft.number = Number(n);
    clueDraft.override = false;
    app.querySelectorAll(".num").forEach((b) => b.classList.toggle("on", Number(b.dataset.n) === clueDraft.number));
    FX.play("click");
  }

  function sendClue() {
    const r = state.match.round;
    if (r.phase !== "clue") return;
    const word = clueDraft.word.trim();
    if (!word) return warnClue("Type the clue word first.");
    if (clueDraft.number === null) return warnClue("Pick a number: how many concepts does the clue point to?");
    const problem = CORE.clueProblem(r, word);
    if (problem && !clueDraft.override) {
      clueDraft.override = true;
      return warnClue(`${problem} Press Send again to use it anyway.`);
    }
    CORE.giveClue(r, word, clueDraft.number);
    clueDraft = { word: "", number: null, override: false };
    FX.play("clue");
    save();
    resetTimer();
    refreshChrome();
  }

  function clickCard(i) {
    const r = state.match.round;
    const card = r.cards[i];
    if (!card) return;
    if (card.revealed || r.phase === "over") return showCardInfo(card);
    if (r.phase === "clue") {
      toast("Wait for the clue: the Prompter goes first.", "info");
      const input = document.getElementById("clue-input");
      if (input && typeof input.focus === "function") input.focus();
      return;
    }
    if (armed !== i) {
      const previous = armed;
      armed = i;
      if (previous >= 0) updateCard(previous);
      updateCard(i);
      FX.play("arm");
      return;
    }
    armed = -1;
    revealCard(i);
  }

  function revealCard(i) {
    const m = state.match;
    const r = m.round;
    const team = r.turn;
    const result = CORE.reveal(r, i);
    r.order = r.order || [];
    r.order.push(i);
    learn(result.card.word);
    state.stats.cards += 1;
    updateCard(i, true);
    const el = cardEl(i);
    if (result.kind === "own") {
      FX.play("own", result.streak);
      FX.burstAt(el, TEAM_COLORS[team], 18 + result.streak * 8);
      if (result.streak >= 2) {
        comboPop(STREAK_WORDS[Math.min(result.streak, STREAK_WORDS.length - 1)], team);
        FX.play("combo");
      }
    } else if (result.kind === "neutral") {
      FX.play("neutral");
      toast(`${result.card.word} was a padding token. ${teamName(team)}'s turn is over.`, "neutral");
    } else if (result.kind === "opponent") {
      FX.play("opponent");
      toast(`${result.card.word} belonged to ${teamName(CORE.other(team))}!`, "bad");
    } else {
      FX.play("assassin");
      state.stats.rogue += 1;
      if (document.body && document.body.classList) {
        document.body.classList.add("glitching");
        setTimeout(() => document.body.classList.remove("glitching"), 1400);
      }
      showBanner(`<div class="banner-inner rogue"><small>${esc(teamName(team))} revealed ${esc(result.card.word)}</small><b>☠ ROGUE AI UNLEASHED</b><span>${esc(teamName(CORE.other(team)))} wins the round</span></div>`, "rogue", 2500);
    }
    save();
    if (r.phase === "over") {
      stopTimer();
      r.cards.forEach((c, k) => { if (k !== i) updateCard(k); });
      refreshChrome();
      setTimeout(finishRound, result.kind === "assassin" ? 2600 : 1300);
      return;
    }
    refreshChrome();
    if (result.turnEnded) {
      clueDraft = { word: "", number: null, override: false };
      resetTimer();
      setTimeout(() => {
        if (state.match && state.match.phase === "play" && state.match.round === r) turnBanner(r.turn);
      }, result.kind === "own" ? 300 : 900);
    }
  }

  function endTurn() {
    const r = state.match.round;
    if (r.phase !== "guess") return;
    const previous = armed;
    armed = -1;
    CORE.endTurn(r);
    clueDraft = { word: "", number: null, override: false };
    save();
    if (previous >= 0) updateCard(previous);
    refreshChrome();
    resetTimer();
    turnBanner(r.turn);
  }

  function showCardInfo(card) {
    const pack = packOf(card.pack);
    const owner = card.revealed || state.match.round.phase === "over" || peek ? (card.key === "a" || card.key === "b" ? teamName(card.key) : KEY_LABEL[card.key]) : null;
    openModal(`
      <div class="info-card ${owner ? `k-${card.key}` : ""}">
        <span class="pack-chip" style="--c:${pack.color}">${esc(pack.name)}</span>
        <h2>${esc(card.word)}</h2>
        <p>${esc(card.def)}</p>
        ${owner ? `<p class="info-owner">${GLYPH[card.key]} ${esc(owner)}</p>` : ""}
      </div>
      <div class="modal-actions"><button class="btn primary" data-action="close-modal">Close</button></div>`);
  }

  function togglePeek() {
    peek = !peek;
    if (state.match && state.match.phase === "play") renderBoard();
  }

  function finishRound() {
    const m = state.match;
    if (!m || m.phase !== "play") return;
    const r = m.round;
    const w = r.winner;
    m.score[w] += 3;
    const best = CORE.bestClue(r);
    const bestCopy = best ? { team: best.team, word: best.word, number: best.number, hits: best.hits.slice(), round: m.roundIndex } : null;
    m.history.push({ round: m.roundIndex, winner: w, reason: r.reason, best: bestCopy });
    if (bestCopy && (!m.bestClue || bestCopy.hits.length > m.bestClue.hits.length)) m.bestClue = bestCopy;
    r.cards.forEach((c) => learn(c.word));
    state.stats.rounds += 1;
    m.phase = "debrief";
    armed = -1;
    peek = false;
    stopTimer();
    save();
    go("match");
    FX.play("win");
    FX.confetti(TEAM_COLORS[w]);
  }

  // ---------- debrief
  function reasonText(r) {
    const w = r.winner;
    const l = CORE.other(w);
    const rogue = r.cards.find((c) => c.key === "x");
    if (r.reason === "assassin") return `${teamName(l)} woke the Rogue AI hiding behind ${rogue.word}.`;
    if (r.reason === "gifted") return `${teamName(l)} revealed ${teamName(w)}'s last concept for them.`;
    return `${teamName(w)} found all ${CORE.total(r, w)} of their concepts.`;
  }

  function nextStepLabel() {
    const m = state.match;
    return m.roundIndex >= m.rounds ? "Final results →" : "Next round →";
  }

  function renderDebrief() {
    const m = state.match;
    const r = m.round;
    const w = r.winner;
    const best = CORE.bestClue(r);
    const teamStats = (t) => {
      const clues = r.clues.filter((c) => c.team === t);
      const found = CORE.total(r, t) - CORE.remaining(r, t);
      const avg = clues.length ? (clues.reduce((s, c) => s + c.hits.length, 0) / clues.length).toFixed(1) : "–";
      return `<div class="ts t-${t}"><b>${GLYPH[t]} ${esc(teamName(t))}</b><span>${found}/${CORE.total(r, t)} found</span><span>${plural(clues.length, "clue")}</span><span>${avg} per clue</span></div>`;
    };
    const groups = [
      ["a", teamName("a")],
      ["b", teamName("b")],
      ["n", "Padding tokens"],
      ["x", "Rogue AI"],
    ];
    const concept = (c) => `<li class="concept k-${c.key} ${c.revealed ? "" : "hidden-card"}">
        <div class="concept-head"><b>${esc(c.word)}</b><span class="pack-chip" style="--c:${packOf(c.pack).color}">${esc(packOf(c.pack).short)}</span>${c.revealed ? "" : `<span class="unfound">not revealed</span>`}</div>
        <p>${esc(c.def)}</p></li>`;
    app.innerHTML = `
      <main class="debrief">
        <nav class="topbar"><button class="btn ghost" data-action="title">← Title</button><span>Round ${m.roundIndex} debrief</span>${soundButton()}</nav>
        <section class="winner t-${w}">
          <div class="winner-glyph">${GLYPH[w]}</div>
          <h1>${esc(teamName(w))} wins the round</h1>
          <p>${esc(reasonText(r))} <b>+3 points</b></p>
          <div class="scoreline"><span class="t-a">${esc(teamName("a"))} <b>${m.score.a}</b></span><span class="t-b"><b>${m.score.b}</b> ${esc(teamName("b"))}</span></div>
        </section>
        <section class="awards">
          ${best ? `<div class="award t-${best.team}"><small>Best clue</small><b>${esc(best.word)} · ${best.number >= CORE.UNLIMITED ? "∞" : best.number}</b><span>${best.hits.map(esc).join(", ")}</span></div>` : ""}
          ${teamStats("a")}${teamStats("b")}
        </section>
        <section class="concepts">
          <h2>The board, explained <small>Read these together: every concept is now in your Codex.</small></h2>
          ${groups
            .map(([k, label]) => {
              const items = r.cards.filter((c) => c.key === k);
              return `<div class="concept-group"><h3 class="k-${k}">${GLYPH[k]} ${esc(label)} <small>${items.length}</small></h3><ul>${items.map(concept).join("")}</ul></div>`;
            })
            .join("")}
        </section>
        <div class="debrief-actions">
          ${m.lightningCount ? `<button class="btn primary big" data-action="lightning">⚡ Lightning round <small>${m.lightningCount} questions · steals allowed</small></button>` : ""}
          <button class="btn ${m.lightningCount ? "" : "primary"} big" data-action="next-step">${nextStepLabel()}</button>
        </div>
      </main>`;
  }

  // ---------- lightning round
  function startLightning() {
    const m = state.match;
    const r = m.round;
    const first = CORE.other(r.winner); // The team that lost the board answers first.
    m.lightning = {
      questions: CORE.lightningQuestions(r.cards, m.lightningCount, `${m.code}#${m.roundIndex}`),
      i: 0,
      first,
      team: first,
      stage: "answer",
      picked: null,
      stolen: null,
      correctBy: null,
      points: { a: 0, b: 0 },
    };
    m.phase = "lightning";
    save();
    go("match");
    FX.play("whoosh");
  }

  function answerLightning(word) {
    const m = state.match;
    const L = m.lightning;
    const q = L.questions[L.i];
    if (L.stage === "answer") {
      L.picked = word;
      if (word === q.answer) {
        L.points[L.team] += 1;
        m.score[L.team] += 1;
        L.correctBy = L.team;
        L.stage = "result";
        state.mastered[q.answer] = Date.now();
        state.stats.lightning += 1;
        FX.play("right");
      } else {
        L.stage = "steal";
        FX.play("wrong");
      }
    } else if (L.stage === "steal") {
      const thief = CORE.other(L.team);
      L.stolen = word;
      if (word === q.answer) {
        L.points[thief] += 1;
        m.score[thief] += 1;
        L.correctBy = thief;
        state.mastered[q.answer] = Date.now();
        state.stats.lightning += 1;
        FX.play("right");
      } else {
        L.correctBy = null;
        FX.play("wrong");
      }
      L.stage = "result";
    }
    save();
    renderLightning();
  }

  function passSteal() {
    const L = state.match.lightning;
    L.stage = "result";
    L.correctBy = null;
    save();
    renderLightning();
  }

  function nextQuestion() {
    const L = state.match.lightning;
    L.i += 1;
    if (L.i >= L.questions.length) {
      L.stage = "done";
    } else {
      L.team = L.i % 2 === 0 ? L.first : CORE.other(L.first);
      L.stage = "answer";
      L.picked = null;
      L.stolen = null;
      L.correctBy = null;
      FX.play("whoosh");
    }
    save();
    renderLightning();
  }

  function renderLightning() {
    const m = state.match;
    const L = m.lightning;
    if (L.stage === "done") {
      app.innerHTML = `
        <main class="lightning">
          <nav class="topbar"><button class="btn ghost" data-action="title">← Title</button><span>⚡ Lightning round</span>${soundButton()}</nav>
          <section class="winner">
            <h1>Lightning round complete</h1>
            <p>${esc(teamName("a"))} <b>+${L.points.a}</b> · ${esc(teamName("b"))} <b>+${L.points.b}</b></p>
            <div class="scoreline"><span class="t-a">${esc(teamName("a"))} <b>${m.score.a}</b></span><span class="t-b"><b>${m.score.b}</b> ${esc(teamName("b"))}</span></div>
          </section>
          <div class="debrief-actions"><button class="btn primary big" data-action="next-step">${nextStepLabel()}</button></div>
        </main>`;
      return;
    }
    const q = L.questions[L.i];
    const thief = CORE.other(L.team);
    const answering = L.stage === "steal" ? thief : L.team;
    const optionClass = (w) => {
      if (L.stage === "result") {
        if (w === q.answer) return "right";
        if (w === L.picked || w === L.stolen) return "wrong";
        return "dim";
      }
      if (L.stage === "steal" && w === L.picked) return "wrong";
      return "";
    };
    let status = "";
    if (L.stage === "answer") status = `<b>${GLYPH[L.team]} ${esc(teamName(L.team))}</b>, which concept is this? (1 point)`;
    else if (L.stage === "steal") status = `Not ${esc(L.picked)}! <b>${GLYPH[thief]} ${esc(teamName(thief))}</b> can steal the point.`;
    else if (L.correctBy) status = `<b>${GLYPH[L.correctBy]} ${esc(teamName(L.correctBy))}</b> ${L.correctBy === L.team ? "got it" : "stole it"}: +1 point`;
    else status = `Nobody got it. The answer was <b>${esc(q.answer)}</b>.`;
    app.innerHTML = `
      <main class="lightning t-${answering}">
        <nav class="topbar"><button class="btn ghost" data-action="title">← Title</button><span>⚡ Lightning round · ${L.i + 1}/${L.questions.length}</span>${soundButton()}</nav>
        <div class="lq-progress">${L.questions.map((_, k) => `<i class="${k < L.i ? "done" : k === L.i ? "now" : ""}"></i>`).join("")}</div>
        <section class="lq">
          <span class="pack-chip" style="--c:${packOf(q.pack).color}">${esc(packOf(q.pack).name)}</span>
          <p class="lq-prompt">${esc(L.stage === "result" ? q.def : q.prompt)}</p>
          <p class="lq-status">${status}</p>
          <div class="lq-options">${q.options
            .map((w) => `<button class="lq-option ${optionClass(w)}" data-action="lq-answer" data-word="${esc(w)}" ${L.stage === "result" || (L.stage === "steal" && w === L.picked) ? "disabled" : ""}>${esc(w)}</button>`)
            .join("")}</div>
          <div class="lq-actions">
            ${L.stage === "steal" ? `<button class="btn" data-action="lq-pass">No steal</button>` : ""}
            ${L.stage === "result" ? `<button class="btn primary big" data-action="lq-next">${L.i + 1 < L.questions.length ? "Next question →" : "Finish →"}</button>` : ""}
          </div>
        </section>
        <div class="scoreline small"><span class="t-a">${esc(teamName("a"))} <b>${m.score.a}</b></span><span class="t-b"><b>${m.score.b}</b> ${esc(teamName("b"))}</span></div>
      </main>`;
  }

  // ---------- between rounds
  function nextStep() {
    const m = state.match;
    if (m.roundIndex >= m.rounds) {
      m.phase = "done";
      state.stats.finished += 1;
      save();
      go("match");
      const champ = m.score.a === m.score.b ? null : m.score.a > m.score.b ? "a" : "b";
      FX.play("win");
      FX.confetti(champ ? TEAM_COLORS[champ] : [...TEAM_COLORS.a, ...TEAM_COLORS.b]);
      return;
    }
    newRound();
  }

  function newRound() {
    const m = state.match;
    m.roundIndex += 1;
    m.round = CORE.newRound(m.code, m.roundIndex);
    m.lightning = null;
    m.phase = "intro";
    save();
    go("match");
  }

  function renderMatchEnd() {
    const m = state.match;
    const champ = m.score.a === m.score.b ? null : m.score.a > m.score.b ? "a" : "b";
    const discovered = Object.keys(state.learned).length - (m.discoveredAtStart || 0);
    const reason = { cleared: "cleared the board", assassin: "Rogue AI", gifted: "gifted" };
    app.innerHTML = `
      <main class="match-end">
        <nav class="topbar"><button class="btn ghost" data-action="title">← Title</button><span>Final results</span>${soundButton()}</nav>
        <section class="winner big ${champ ? `t-${champ}` : ""}">
          <div class="trophy" aria-hidden="true">🏆</div>
          <h1>${champ ? `${esc(teamName(champ))} wins the match!` : "It's a tie!"}</h1>
          <div class="scoreline"><span class="t-a">${esc(teamName("a"))} <b>${m.score.a}</b></span><span class="t-b"><b>${m.score.b}</b> ${esc(teamName("b"))}</span></div>
          ${champ ? "" : `<p>Settle it with a tiebreaker round.</p>`}
        </section>
        <section class="awards">
          <div class="award"><small>Concepts discovered this match</small><b>${discovered}</b><span>New entries in your Codex</span></div>
          ${m.bestClue ? `<div class="award t-${m.bestClue.team}"><small>Clue of the match</small><b>${esc(m.bestClue.word)} · ${m.bestClue.number >= CORE.UNLIMITED ? "∞" : m.bestClue.number}</b><span>${m.bestClue.hits.map(esc).join(", ")}</span></div>` : ""}
        </section>
        <table class="history"><thead><tr><th>Round</th><th>Winner</th><th>How</th><th>Best clue</th></tr></thead><tbody>${m.history
          .map((h) => `<tr><td>${h.round}</td><td class="t-${h.winner}">${GLYPH[h.winner]} ${esc(teamName(h.winner))}</td><td>${reason[h.reason] || ""}</td><td>${h.best ? `${esc(h.best.word)} (${h.best.hits.length})` : "–"}</td></tr>`)
          .join("")}</tbody></table>
        <div class="debrief-actions">
          ${champ ? "" : `<button class="btn primary big" data-action="tiebreak">Tiebreaker round →</button>`}
          <button class="btn ${champ ? "primary" : ""} big" data-action="rematch">Rematch <small>Same labs, new boards</small></button>
          <button class="btn big" data-action="new-match">New setup</button>
          <button class="btn ghost" data-action="codex">Open the Concept Codex</button>
        </div>
      </main>`;
  }

  function rematch() {
    const m = state.match;
    setupDraft = {
      names: { a: m.teams.a.name, b: m.teams.b.name },
      players: { a: [...m.teams.a.players, "", "", "", ""].slice(0, 4), b: [...m.teams.b.players, "", "", "", ""].slice(0, 4) },
      packs: m.packs.slice(),
      rounds: m.rounds,
      timer: m.timer,
      lightning: m.lightningCount,
    };
    startMatch();
  }

  // ---------- timer
  function resetTimer() {
    stopTimer();
    const m = state.match;
    if (!m || !m.timer || m.phase !== "play") return;
    timer.total = m.timer;
    timer.left = m.timer;
    timer.expired = false;
    timer.running = true;
    timer.lastTick = Date.now();
    timer.handle = setInterval(tickTimer, 250);
    updateTimer();
  }

  function stopTimer() {
    if (timer.handle) clearInterval(timer.handle);
    timer.handle = null;
    timer.running = false;
    updateTimer();
  }

  function toggleTimer() {
    if (timer.running) stopTimer();
    else if (state.match && state.match.timer && !timer.expired) {
      timer.running = true;
      timer.lastTick = Date.now();
      timer.handle = setInterval(tickTimer, 250);
    }
    updateTimer();
  }

  function tickTimer() {
    const m = state.match;
    if (!m || m.phase !== "play" || view !== "match") return stopTimer();
    const now = Date.now();
    const dt = (now - timer.lastTick) / 1000;
    timer.lastTick = now;
    if (modalOpen()) return;
    const before = Math.ceil(timer.left);
    timer.left = Math.max(0, timer.left - dt);
    const after = Math.ceil(timer.left);
    if (after !== before && after <= 5 && after > 0) FX.play("tick");
    updateTimer();
    if (timer.left <= 0) {
      stopTimer();
      timer.expired = true;
      FX.play("timeup");
      const r = m.round;
      if (r.phase === "guess") {
        toast(`Time! ${teamName(r.turn)}'s turn passes.`, "bad");
        endTurn();
      } else {
        toast("Time's up, Prompter! Give your clue.", "bad");
        refreshChrome();
      }
    }
  }

  function updateTimer() {
    const fill = document.getElementById("timer-fill");
    const text = document.getElementById("timer-text");
    if (fill && fill.style) fill.style.width = `${timer.total ? (100 * timer.left) / timer.total : 0}%`;
    if (text) text.textContent = `${Math.ceil(timer.left)}s`;
    const button = document.getElementById("timer-btn");
    if (button) button.textContent = timer.running ? "Ⅱ Pause timer" : "▶ Resume timer";
    const bar = fill && typeof fill.closest === "function" ? fill.closest(".timer") : null;
    if (bar && bar.classList) bar.classList.toggle("low", timer.left <= 10);
  }

  // ---------- codex
  function renderCodex() {
    const discovered = Object.keys(state.learned).length;
    const mastered = Object.keys(state.mastered).length;
    const q = codex.query.trim().toLowerCase();
    const list = WORDS.filter(([word, pack, def]) => (codex.pack === "all" || pack === codex.pack) && (!q || `${word} ${def}`.toLowerCase().includes(q)));
    const packStat = (p) => {
      const all = WORDS.filter((w) => w[1] === p.id);
      return `${all.filter((w) => state.learned[w[0]]).length}/${all.length}`;
    };
    app.innerHTML = `
      <main class="codex">
        <nav class="topbar"><button class="btn ghost" data-action="title">← Title</button><h1>Concept Codex</h1>${soundButton()}</nav>
        <section class="codex-head">
          <div class="codex-meter"><div><b>${discovered}</b>/${WORDS.length} discovered</div><div class="meter"><span style="width:${(100 * discovered) / WORDS.length}%"></span></div><div><b>${mastered}</b> mastered ★ in lightning rounds</div></div>
          <label class="study"><input type="checkbox" data-field="codex-study" ${codex.study ? "checked" : ""}> Study mode: show every definition</label>
        </section>
        <div class="chips">
          <button class="chip ${codex.pack === "all" ? "on" : ""}" data-action="codex-pack" data-pack="all">All</button>
          ${PACKS.map((p) => `<button class="chip ${codex.pack === p.id ? "on" : ""}" style="--c:${p.color}" data-action="codex-pack" data-pack="${p.id}">${esc(p.name)} <small>${packStat(p)}</small></button>`).join("")}
          <input class="codex-search" id="codex-search" data-field="codex-search" type="search" placeholder="Search concepts" value="${esc(codex.query)}" aria-label="Search concepts">
        </div>
        <ul class="codex-grid">${
          list
            .map(([word, pack, def]) => {
              const known = !!state.learned[word];
              const star = state.mastered[word];
              const open = known || codex.study;
              return `<li class="codex-entry ${known ? "known" : "unknown"}" style="--c:${packOf(pack).color}">
                <div class="ce-head"><b>${open ? esc(word) : "• ".repeat(Math.min(word.length, 8)).trim()}</b>${star ? `<span class="star" title="Mastered">★</span>` : ""}</div>
                <span class="pack-chip" style="--c:${packOf(pack).color}">${esc(packOf(pack).short)}</span>
                <p>${open ? esc(def) : "Reveal this concept in a game to unlock it."}</p></li>`;
            })
            .join("") || `<li class="empty">No concept matches.</li>`
        }</ul>
      </main>`;
  }

  // ---------- prompter view (the secret key, on a second device)
  function marksKey() {
    return `${pv.code}#${pv.round}`;
  }

  function openPrompter(codeText, round) {
    const code = CORE.normalizeCode(codeText);
    if (!code) {
      pv.error = "That code does not look right. It has 6 characters, like ABC-DEF.";
      render();
      return false;
    }
    pv.code = code;
    pv.round = Math.max(1, Number(round) || 1);
    pv.error = null;
    render();
    return true;
  }

  function renderPrompter() {
    if (!pv.code) {
      app.innerHTML = `
        <main class="prompter-join">
          <nav class="topbar"><button class="btn ghost" data-action="title">← Title</button><h1>Prompter key</h1>${soundButton()}</nav>
          <div class="join-card">
            <p>Enter the code from the main screen.</p>
            <input class="code-input" id="prompter-code" data-field="prompter-code" value="${esc(pv.input)}" maxlength="8" placeholder="ABC-DEF" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Match code">
            <div class="round-pick">Round ${segmented("pv-round", [1, 2, 3, 4, 5, 6].map((n) => [n, String(n)]), pv.round)}</div>
            ${pv.error ? `<p class="warn">${esc(pv.error)}</p>` : ""}
            <button class="btn primary big" data-action="prompter-open">Open the key</button>
            <p class="small">Keep this screen away from the Decoders!</p>
          </div>
        </main>`;
      return;
    }
    const board = CORE.buildBoard(pv.code, pv.round);
    const marks = loadMarks()[marksKey()] || [];
    const second = CORE.other(board.starter);
    const name = { a: "Cyan", b: "Amber" };
    const mine = pv.team;
    const hiddenOwn = mine ? board.cards.map((c, i) => ({ ...c, i })).filter((c) => c.key === mine && !marks.includes(c.i)) : [];
    const rogue = board.cards.find((c) => c.key === "x");
    app.innerHTML = `
      <main class="prompter">
        <nav class="topbar"><button class="btn ghost" data-action="prompter-exit">← Exit</button>
          <div class="pk-title"><b>${CORE.formatCode(pv.code)}</b>
            <span class="pk-round"><button class="btn ghost icon-btn" data-action="pv-round-step" data-step="-1" aria-label="Previous round">‹</button>Round ${pv.round}<button class="btn ghost icon-btn" data-action="pv-round-step" data-step="1" aria-label="Next round">›</button></span></div>
          ${soundButton()}</nav>
        <div class="pk-legend">
          <span class="k-${board.starter}">${GLYPH[board.starter]} ${name[board.starter]} starts · 9</span>
          <span class="k-${second}">${GLYPH[second]} ${name[second]} · 8</span>
          <span class="k-n">${GLYPH.n} padding · 7</span>
          <span class="k-x">${GLYPH.x} Rogue AI · 1</span>
        </div>
        <p class="pk-check">Check: the top-left word on the main screen is <b>${esc(board.cards[0].word)}</b>.</p>
        <div class="pk-modes">${segmented("pv-mode", [["mark", "Tap = mark as revealed"], ["info", "Tap = read definition"]], pv.mode)}</div>
        <div class="pk-grid">${board.cards
          .map((c, i) => `<button class="pk-card k-${c.key} ${marks.includes(i) ? "marked" : ""} ${lenClass(c.word)}" data-action="pv-card" data-i="${i}"><span class="g">${GLYPH[c.key]}</span>${esc(c.word)}</button>`)
          .join("")}</div>
        <section class="pk-mine">
          <h2>I'm the Prompter for ${segmented("pv-team", [["a", `${GLYPH.a} Cyan`], ["b", `${GLYPH.b} Amber`]], pv.team)}</h2>
          ${mine
            ? `<p class="small">Your concepts still hidden, with their definitions. Look for a word that links two or three of them, and stay far from <b class="k-x">${esc(rogue.word)}</b>.</p>
              <ul class="pk-list">${hiddenOwn.map((c) => `<li><b>${esc(c.word)}</b> <span>${esc(c.def)}</span></li>`).join("") || "<li>All found. Nice work!</li>"}</ul>`
            : `<p class="small">Choose your lab to see a study list of your hidden concepts.</p>`}
        </section>
      </main>`;
  }

  function prompterCard(i) {
    const board = CORE.buildBoard(pv.code, pv.round);
    if (pv.mode === "info") {
      const c = board.cards[i];
      openModal(`<div class="info-card k-${c.key}"><span class="pack-chip" style="--c:${packOf(c.pack).color}">${esc(packOf(c.pack).name)}</span><h2>${esc(c.word)}</h2><p>${esc(c.def)}</p></div>
        <div class="modal-actions"><button class="btn primary" data-action="close-modal">Close</button></div>`);
      return;
    }
    const all = loadMarks();
    const list = all[marksKey()] || [];
    all[marksKey()] = list.includes(i) ? list.filter((k) => k !== i) : [...list, i];
    saveMarks(all);
    FX.play("click");
    renderPrompter();
  }

  // ---------- menus
  function showCode() {
    openModal(`${codePanel()}<div class="modal-actions"><button class="btn primary" data-action="close-modal">Close</button></div>`, "wide");
  }

  function showMenu() {
    openModal(`
      <h2>Menu</h2>
      <div class="menu-list">
        <button class="btn big" data-action="close-modal">Back to the board</button>
        <button class="btn big" data-action="title">Pause and go to the title screen <small>The match is saved</small></button>
        <button class="btn big danger" data-action="abandon">Abandon this match</button>
      </div>`);
  }

  function abandon() {
    if (typeof window.confirm === "function" && !window.confirm("Abandon this match? The score will be lost (your Codex stays).")) return;
    state.match = null;
    stopTimer();
    save();
    go("title");
  }

  function copyLink() {
    const link = promptLink();
    const done = () => toast("Link copied. Send it to the Prompters only!", "info");
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done, () => toast(link, "info"));
      else toast(link, "info");
    } catch (e) {
      toast(link, "info");
    }
  }

  // ---------- events
  const ACTIONS = {
    title: () => go("title"),
    "new-match": () => {
      setupDraft = defaultSetup();
      go("setup");
    },
    continue: () => go("match"),
    prompter: () => {
      pv = { input: "", code: null, round: 1, mode: "mark", team: null };
      go("prompter");
    },
    howto: howTo,
    codex: () => go("codex"),
    sound: () => {
      FX.setMuted(!FX.isMuted());
      FX.play("click");
      if (view === "match" && state.match && state.match.phase === "play") renderBoard();
      else render();
    },
    "close-modal": closeModal,
    install: () => {
      if (!installPrompt) return;
      const prompt = installPrompt;
      installPrompt = null;
      prompt.prompt();
      if (view === "title") renderTitle();
    },
    "toggle-pack": (el) => {
      const d = setupDraft;
      const id = el.dataset.pack;
      d.packs = d.packs.includes(id) ? d.packs.filter((p) => p !== id) : PACKS.map((p) => p.id).filter((p) => p === id || d.packs.includes(p));
      FX.play("click");
      renderSetup();
    },
    "set-opt": (el) => {
      const opt = el.dataset.opt;
      const raw = el.dataset.value;
      if (opt === "pv-round") pv.round = Number(raw);
      else if (opt === "pv-mode") pv.mode = raw;
      else if (opt === "pv-team") pv.team = raw;
      else setupDraft[opt] = Number(raw);
      FX.play("click");
      render();
    },
    "start-match": startMatch,
    deal,
    "copy-link": copyLink,
    "show-code": showCode,
    peek: togglePeek,
    "pause-timer": toggleTimer,
    menu: showMenu,
    abandon,
    card: (el) => clickCard(Number(el.dataset.i)),
    "card-info": (el) => showCardInfo(state.match.round.cards[Number(el.dataset.i)]),
    "clue-num": (el) => setClueNumber(el.dataset.n),
    "send-clue": sendClue,
    "end-turn": endTurn,
    lightning: startLightning,
    "lq-answer": (el) => answerLightning(el.dataset.word),
    "lq-pass": passSteal,
    "lq-next": nextQuestion,
    "next-step": nextStep,
    tiebreak: newRound,
    rematch,
    "codex-pack": (el) => {
      codex.pack = el.dataset.pack;
      renderCodex();
    },
    "prompter-open": () => openPrompter(pv.input, pv.round),
    "prompter-exit": () => {
      pv.code = null;
      try {
        if (window.history && window.history.replaceState) window.history.replaceState(null, "", String(window.location.href).split("#")[0]);
      } catch (e) {
        /* Ignore. */
      }
      render();
    },
    "pv-round-step": (el) => {
      pv.round = Math.max(1, pv.round + Number(el.dataset.step));
      FX.play("click");
      renderPrompter();
    },
    "pv-card": (el) => prompterCard(Number(el.dataset.i)),
  };

  function onClick(event) {
    const el = event.target && typeof event.target.closest === "function" ? event.target.closest("[data-action]") : null;
    if (!el) {
      if (event.target === overlay) closeModal();
      return;
    }
    const action = ACTIONS[el.dataset.action];
    if (action && !el.disabled) action(el, event);
  }

  function onInput(event) {
    const el = event.target;
    const field = el && el.dataset ? el.dataset.field : null;
    if (!field) return;
    if (field === "clue") {
      clueDraft.word = el.value;
      clueDraft.override = false;
      warnClue("");
    } else if (field.startsWith("name-")) setupDraft.names[field.slice(5)] = el.value;
    else if (field.startsWith("player-")) {
      const [, t, i] = field.split("-");
      setupDraft.players[t][Number(i)] = el.value;
    } else if (field === "prompter-code") pv.input = el.value;
    else if (field === "codex-study") {
      codex.study = !!el.checked;
      renderCodex();
    } else if (field === "codex-search") {
      codex.query = el.value;
      renderCodex();
      const again = document.getElementById("codex-search");
      if (again && typeof again.focus === "function") {
        again.focus();
        again.setSelectionRange(again.value.length, again.value.length);
      }
    }
  }

  function onKey(event) {
    if (event.key === "Escape") {
      if (modalOpen()) return closeModal();
      if (armed >= 0 && state.match && state.match.phase === "play") {
        const previous = armed;
        armed = -1;
        updateCard(previous);
      }
      return;
    }
    if (event.key !== "Enter") return;
    const field = event.target && event.target.dataset ? event.target.dataset.field : null;
    if (field === "clue") {
      event.preventDefault();
      sendClue();
    } else if (field === "prompter-code") {
      event.preventDefault();
      openPrompter(pv.input, pv.round);
    }
  }

  function routeFromHash() {
    const hash = String((window.location && window.location.hash) || "");
    const match = hash.match(/prompter=([A-Za-z0-9-]+)(?:&round=(\d+))?/);
    if (match) {
      pv = { input: match[1], code: null, round: Number(match[2]) || 1, mode: "mark", team: null };
      view = "prompter";
      const code = CORE.normalizeCode(match[1]);
      if (code) pv.code = code;
    }
  }

  // Offline support and the Install button. Service workers need http(s), so this does
  // nothing when the game is opened as a local file.
  function setupInstall() {
    const loc = window.location || {};
    if (typeof navigator !== "undefined" && navigator.serviceWorker && /^https?:$/.test(loc.protocol)) {
      navigator.serviceWorker.register("sw.js").catch(() => {
        /* Offline mode is optional. */
      });
    }
    if (typeof window.addEventListener !== "function") return;
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      installPrompt = event;
      if (view === "title") renderTitle();
    });
    window.addEventListener("appinstalled", () => {
      installPrompt = null;
      toast("Installed! Latent Space is on your home screen.", "info");
      if (view === "title") renderTitle();
    });
  }

  function boot() {
    app.addEventListener("click", onClick);
    overlay.addEventListener("click", onClick);
    app.addEventListener("input", onInput);
    app.addEventListener("change", onInput);
    document.addEventListener("keydown", onKey);
    FX.startBackground(document.getElementById("bg"));
    setupInstall();
    routeFromHash();
    if (typeof window.addEventListener === "function") window.addEventListener("hashchange", () => {
      routeFromHash();
      render();
    });
    render();
  }

  boot();
})();
