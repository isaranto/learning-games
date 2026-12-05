// Token Rush engine: an on-call triage game about AI engineering.
// During a shift, incident tickets arrive with a symptom and an SLA timer. Pick a ticket,
// deploy the technique that fixes it, and keep the error budget above zero.
// Content comes from js/stages/*.js (window.TR_STAGES).
(function () {
  "use strict";

  const STAGES = window.TR_STAGES || [];
  const SFX = window.TR_AUDIO || { play() {}, startMusic() {}, stopMusic() {}, setSound() {}, setMusic() {}, unlock() {}, sound: false, music: false };
  const BRAND = window.LL_BRAND || { img: () => "" };
  const STORE = "tokenrush.v1";

  // Three waves of tickets, then the SEV-1. Each wave is faster and its SLAs are shorter.
  const WAVES = [
    { count: 6, gap: 4.5, sla: 26 },
    { count: 8, gap: 3.4, sla: 20 },
    { count: 10, gap: 2.6, sla: 16 },
  ];
  const BOSS = { sla: 32, trickleGap: 8, trickleSla: 20 };
  const MAX_OPEN = 5; // No new ticket arrives while this many are open.
  const BUDGET = { start: 100, wrong: 5, expired: 14, bossWrong: 8, bossExpired: 18, standup: 15 };
  const WRONG_SLA_CUT = 0.25; // A wrong fix burns this share of the ticket's SLA.
  const POINTS = { fix: 100, speed: 100, combo: 25, standup: 250, phase: 600, boss: 1500, budget: 20 };
  const LEAVE = 0.55; // Seconds a resolved card stays on screen.
  const REPORTERS = ["Support ticket", "Pager alert", "User report", "Dashboard alert", "#ai-product", "Customer success", "Eval run", "On-call handover"];

  // ------------------------------------------------------------ saved state

  function fresh() {
    return { version: 1, started: false, stages: {}, codex: {} };
  }
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) || "null");
      if (saved && saved.version === 1) return Object.assign(fresh(), saved);
    } catch (e) {
      /* Storage is not available. */
    }
    return fresh();
  }
  let saved = load();
  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(saved));
    } catch (e) {
      /* Storage is not available. */
    }
  }

  // ------------------------------------------------------------ DOM

  const playEl = document.getElementById("play");
  const hudEl = document.getElementById("hud");
  const queueEl = document.getElementById("queue");
  const feedEl = document.getElementById("feed");
  const techsEl = document.getElementById("techs");
  const screenEl = document.getElementById("screen");
  const helpEl = document.getElementById("controls-help");

  function esc(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }
  function shuffled(items) {
    const a = items.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const pick = (items) => items[Math.floor(Math.random() * items.length)];
  const sourceLink = (source) => (source ? `<a class="src" href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">📖 ${esc(source.title)} ↗</a>` : "");
  const isCleared = (i) => !!(saved.stages[STAGES[i].id] && saved.stages[STAGES[i].id].stars >= 1);
  const isOpen = (i) => i === 0 || isCleared(i - 1);
  const techOf = (stage, id) => stage.techniques.find((t) => t.id === id);
  const codexCount = () => Object.keys(saved.codex).length;
  const enemyTotal = () => STAGES.reduce((n, s) => n + s.enemies.length, 0);

  // ------------------------------------------------------------ screens over the game

  let modal = null;
  function showScreen(html, options) {
    screenEl.innerHTML = html;
    screenEl.className = "screen open " + ((options && options.kind) || "");
    modal = { onKey: options && options.onKey };
    const first = screenEl.querySelector("[autofocus]") || screenEl.querySelector(".btn.primary") || screenEl.querySelector("button");
    if (first && first.focus) first.focus({ preventScroll: true });
  }
  function closeScreen() {
    screenEl.innerHTML = "";
    screenEl.className = "screen";
    modal = null;
  }
  // Arrow keys move between the buttons of a menu; Enter and Space press the focused one.
  function menuKeys(extra) {
    return (event) => {
      if (extra && extra(event)) return true;
      const buttons = [...screenEl.querySelectorAll("button:not(:disabled)")];
      const index = buttons.indexOf(document.activeElement);
      if (event.key === "ArrowDown" || event.key === "ArrowRight") {
        (buttons[index + 1] || buttons[0]).focus();
        return true;
      }
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        (buttons[index - 1] || buttons[buttons.length - 1]).focus();
        return true;
      }
      return false;
    };
  }
  const enterCloses = (then) => (e) => (e.key === "Enter" || e.key === " " ? (then(), true) : false);
  // A numbered choice: keys 1–4 pick an option.
  const numberKeys = (count, choose) => (e) => {
    const n = Number(e.key);
    if (n >= 1 && n <= count) {
      choose(n - 1);
      return true;
    }
    return menuKeys()(e);
  };

  // ------------------------------------------------------------ the shift

  let game = null;

  function startStage(index) {
    const stage = STAGES[index];
    saved.started = true;
    save();
    game = {
      index,
      stage,
      running: false,
      time: 0,
      step: "wave", // wave, boss, done
      wave: 0,
      toSpawn: [],
      spawnTimer: 1,
      tickets: [],
      nextId: 1,
      selected: null,
      boss: null,
      budget: BUDGET.start,
      score: 0,
      combo: 0,
      bestCombo: 0,
      feed: [],
      questions: shuffled(stage.terminals),
      stats: { right: 0, firstTry: 0, wrong: 0, expired: 0, standupAsked: 0, standupRight: 0 },
      dirty: true,
    };
    playEl.hidden = false;
    renderTechs();
    loadWave(0);
    renderAll();
    updateHelp();
    showBriefing();
  }

  // Every failure mode appears in each wave; the rest of the wave is random.
  function loadWave(n) {
    const wave = WAVES[n];
    const enemies = game.stage.enemies;
    const list = shuffled(enemies);
    while (list.length < wave.count) list.push(pick(enemies));
    game.wave = n;
    game.step = "wave";
    game.toSpawn = list;
    game.spawnTimer = 1.2;
  }

  function openTickets() {
    return game.tickets.filter((t) => !t.leaving);
  }

  function spawn(enemy, sla) {
    const ticket = {
      id: game.nextId++,
      enemy,
      sla,
      max: sla,
      tried: [],
      isNew: !saved.codex[enemy.id],
      reporter: pick(REPORTERS),
      users: 2 + Math.floor(Math.random() * 400),
      leaving: 0,
      result: "",
    };
    game.tickets.push(ticket);
    if (game.selected === null) game.selected = ticket.id;
    game.dirty = true;
    SFX.play("token");
  }

  function update(dt) {
    if (!game || !game.running || modal) return;
    game.time += dt;

    // New tickets.
    game.spawnTimer -= dt;
    if (game.spawnTimer <= 0 && openTickets().length < MAX_OPEN) {
      if (game.step === "wave" && game.toSpawn.length) {
        spawn(game.toSpawn.shift(), WAVES[game.wave].sla);
        game.spawnTimer = WAVES[game.wave].gap;
      } else if (game.step === "boss") {
        spawn(pick(game.stage.enemies), BOSS.trickleSla);
        game.spawnTimer = BOSS.trickleGap;
      }
    }

    // SLA timers.
    for (const t of game.tickets) {
      if (t.leaving) {
        t.leaving -= dt;
        if (t.leaving <= 0) {
          t.gone = true;
          game.dirty = true;
        }
        continue;
      }
      t.sla -= dt;
      if (t.sla <= 0) expire(t);
    }
    game.tickets = game.tickets.filter((t) => !t.gone);

    if (game.boss) {
      game.boss.sla -= dt;
      if (game.boss.sla <= 0) bossExpired();
    }

    if (!game.running) return;
    if (!openTickets().some((t) => t.id === game.selected) && !(game.boss && game.selected === "boss")) selectMostUrgent();

    // The wave is over when it has spawned everything and the queue is empty.
    if (game.step === "wave" && !game.toSpawn.length && !game.tickets.length) {
      game.running = false;
      openStandup();
    }
    if (game.dirty) renderAll();
    else updateTimers();
  }

  function selectMostUrgent() {
    const open = openTickets().sort((a, b) => a.sla - b.sla);
    game.selected = game.boss ? "boss" : open.length ? open[0].id : null;
    game.dirty = true;
  }

  function select(id) {
    if (!game) return;
    game.selected = id;
    game.dirty = true;
    renderAll();
  }

  // Move the selection up or down the list of open items, boss first.
  function moveSelection(dir) {
    const ids = (game.boss ? ["boss"] : []).concat(openTickets().map((t) => t.id));
    if (!ids.length) return;
    const at = ids.indexOf(game.selected);
    select(ids[(at + dir + ids.length) % ids.length]);
  }

  function record(enemy, fields) {
    saved.codex[enemy.id] = Object.assign({ seen: true }, saved.codex[enemy.id], fields);
    save();
  }

  function log(kind, title, text, source) {
    game.feed.unshift({ kind, title, text, source, at: game.time });
    game.feed = game.feed.slice(0, 5);
  }

  function spendBudget(amount) {
    if (game.step === "done") return;
    game.budget = Math.max(0, game.budget - amount);
    if (game.budget <= 0) {
      game.running = false;
      renderAll();
      gameOver();
    }
  }

  // Deploy technique number i on the selected ticket or on the SEV-1.
  function deploy(i) {
    if (!game || !game.running || modal) return;
    const tech = game.stage.techniques[i];
    if (!tech) return;
    if (game.selected === "boss" && game.boss) return deployOnBoss(tech);
    const ticket = game.tickets.find((t) => t.id === game.selected && !t.leaving);
    if (!ticket) return;
    if (ticket.tried.includes(tech.id)) return;
    const counter = techOf(game.stage, ticket.enemy.counter);
    if (tech.id === ticket.enemy.counter) {
      const first = !ticket.tried.length;
      game.stats.right++;
      if (first) game.stats.firstTry++;
      game.combo++;
      game.bestCombo = Math.max(game.bestCombo, game.combo);
      const points = POINTS.fix + Math.round((ticket.sla / ticket.max) * POINTS.speed) + (game.combo - 1) * POINTS.combo;
      game.score += points;
      ticket.leaving = LEAVE;
      ticket.result = "good";
      ticket.points = points;
      record(ticket.enemy, { fixed: true });
      log("good", `✓ ${ticket.enemy.name} fixed with ${counter.name}`, ticket.enemy.note, ticket.enemy.source);
      SFX.play("correct");
      selectMostUrgent();
    } else {
      ticket.tried.push(tech.id);
      ticket.sla = Math.max(0.5, ticket.sla - ticket.max * WRONG_SLA_CUT);
      game.stats.wrong++;
      game.combo = 0;
      log("bad", `✗ ${tech.name} did not help`, `“${ticket.enemy.symptom}” is still happening.`);
      SFX.play("wrong");
      spendBudget(BUDGET.wrong);
    }
    game.dirty = true;
    if (game.running) renderAll();
  }

  function expire(ticket) {
    const counter = techOf(game.stage, ticket.enemy.counter);
    ticket.leaving = LEAVE;
    ticket.result = "bad";
    game.stats.expired++;
    game.combo = 0;
    record(ticket.enemy, {});
    log("miss", `⏰ SLA missed: ${ticket.enemy.name}`, `The fix was ${counter.name}. ${ticket.enemy.note}`, ticket.enemy.source);
    if (game.selected === ticket.id) selectMostUrgent();
    SFX.play("hurt");
    game.dirty = true;
    spendBudget(BUDGET.expired);
  }

  // ------------------------------------------------------------ the SEV-1

  function startBoss() {
    game.step = "boss";
    game.boss = { phase: 0, sla: BOSS.sla, max: BOSS.sla, tried: [] };
    game.selected = "boss";
    game.spawnTimer = BOSS.trickleGap;
    game.dirty = true;
    SFX.play("roar");
    showBossIntro();
  }

  function deployOnBoss(tech) {
    const boss = game.boss;
    const phase = game.stage.boss.phases[boss.phase];
    if (boss.tried.includes(tech.id)) return;
    if (tech.id === phase.counter) {
      game.stats.right++;
      if (!boss.tried.length) game.stats.firstTry++;
      game.combo++;
      game.bestCombo = Math.max(game.bestCombo, game.combo);
      game.score += POINTS.phase + Math.round((boss.sla / boss.max) * POINTS.speed * 2);
      log("good", `✓ Symptom ${boss.phase + 1} of 3 fixed with ${tech.name}`, phase.symptom);
      boss.phase++;
      if (boss.phase >= game.stage.boss.phases.length) {
        game.score += POINTS.boss;
        game.boss = null;
        game.running = false;
        SFX.play("phase");
        renderAll();
        finishStage();
        return;
      }
      boss.sla = boss.max;
      boss.tried = [];
      SFX.play("phase");
    } else {
      boss.tried.push(tech.id);
      boss.sla = Math.max(1, boss.sla - 5);
      game.stats.wrong++;
      game.combo = 0;
      log("bad", `✗ ${tech.name} did not help`, `${game.stage.boss.name}: “${phase.taunt}”`);
      SFX.play("wrong");
      spendBudget(BUDGET.bossWrong);
    }
    game.dirty = true;
    if (game.running) renderAll();
  }

  function bossExpired() {
    const boss = game.boss;
    const phase = game.stage.boss.phases[boss.phase];
    game.stats.expired++;
    game.combo = 0;
    boss.sla = boss.max;
    boss.tried = [];
    log("miss", "⏰ The SEV-1 escalated", `The fix for “${phase.symptom}” was ${techOf(game.stage, phase.counter).name}. The clock restarts.`);
    SFX.play("hurt");
    game.dirty = true;
    spendBudget(BUDGET.bossExpired);
  }

  // ------------------------------------------------------------ rendering the shift

  function renderAll() {
    if (!game) return;
    game.dirty = false;
    renderHud();
    renderQueue();
    renderFeed();
    renderTechs();
  }

  function stepLabel() {
    if (game.step === "boss") return `SEV-1 · symptom ${Math.min(3, (game.boss ? game.boss.phase : 3) + 1)}/3`;
    return `Wave ${game.wave + 1}/${WAVES.length} · ${game.toSpawn.length} incoming`;
  }

  function renderHud() {
    const s = game.stage;
    const low = game.budget <= 30;
    hudEl.innerHTML = `
      <button class="hud-pause" data-hud="pause" aria-label="Pause">❚❚</button>
      <div class="hud-title"><b>${esc(s.name)}</b><span>${esc(stepLabel())}</span></div>
      <div class="budget ${low ? "low" : ""}" title="Error budget"><span>Error budget</span><div class="bar"><i style="width:${game.budget}%"></i></div><b>${Math.round(game.budget)}%</b></div>
      <div class="hud-score"><b>${game.score.toLocaleString("en-US")}</b><span>${game.combo > 1 ? `combo ×${game.combo}` : "points"}</span></div>`;
    const pause = hudEl.querySelector('[data-hud="pause"]');
    if (pause) pause.onclick = openPause;
  }

  function slaClass(left, max) {
    const r = left / max;
    return r < 0.25 ? "crit" : r < 0.5 ? "warn" : "";
  }

  function ticketHtml(t) {
    const s = game.stage;
    const tried = t.tried.map((id) => techOf(s, id));
    const hint = t.tried.length >= 2 ? techOf(s, t.enemy.counter) : null;
    const known = saved.codex[t.enemy.id] && saved.codex[t.enemy.id].fixed;
    const fresh = !t.drawn;
    t.drawn = true;
    const cls = ["ticket", fresh ? "fresh" : "", t.id === game.selected ? "sel" : "", t.leaving ? `leaving ${t.result}` : "", slaClass(t.sla, t.max)].join(" ");
    return `<li><button class="${cls}" data-ticket="${t.id}" aria-pressed="${t.id === game.selected}">
      <span class="meta"><b>#${1000 + t.id}</b> ${esc(t.reporter)} · ${t.users} users ${t.isNew ? '<em class="new">NEW</em>' : ""}</span>
      <span class="sym">“${esc(t.enemy.symptom)}”</span>
      ${t.leaving ? `<span class="outcome">${t.result === "good" ? `✓ ${esc(t.enemy.name)} · +${t.points}` : `⏰ ${esc(t.enemy.name)} · SLA missed`}</span>` : ""}
      ${!t.leaving && tried.length ? `<span class="tried">Tried: ${tried.map((x) => `<s>${esc(x.name)}</s>`).join(" ")}</span>` : ""}
      ${!t.leaving && hint ? `<span class="hint">Hint: try ${esc(hint.name)}</span>` : ""}
      ${!t.leaving && known && !hint ? `<span class="known">Looks like a ${esc(t.enemy.name)}</span>` : ""}
      <span class="sla" aria-hidden="true"><i data-sla="${t.id}" style="width:${(t.sla / t.max) * 100}%"></i></span>
    </button></li>`;
  }

  function bossHtml() {
    const s = game.stage;
    const b = game.boss;
    const phase = s.boss.phases[b.phase];
    const tried = b.tried.map((id) => techOf(s, id));
    const hint = b.tried.length >= 2 ? techOf(s, phase.counter) : null;
    return `<div class="sev1-wrap"><button class="ticket sev1 ${game.selected === "boss" ? "sel" : ""} ${slaClass(b.sla, b.max)}" data-ticket="boss" aria-pressed="${game.selected === "boss"}">
      <span class="meta"><b>SEV-1</b> ${esc(s.boss.name)} <span class="phases">${s.boss.phases.map((_, i) => `<i class="${i < b.phase ? "done" : i === b.phase ? "now" : ""}"></i>`).join("")}</span></span>
      <span class="sym">“${esc(phase.symptom)}”</span>
      <span class="taunt">${esc(phase.taunt)}</span>
      ${tried.length ? `<span class="tried">Tried: ${tried.map((x) => `<s>${esc(x.name)}</s>`).join(" ")}</span>` : ""}
      ${hint ? `<span class="hint">Hint: try ${esc(hint.name)}</span>` : ""}
      <span class="sla" aria-hidden="true"><i data-sla="boss" style="width:${(b.sla / b.max) * 100}%"></i></span>
    </button></div>`;
  }

  function renderQueue() {
    const items = game.tickets.map(ticketHtml).join("");
    const empty = !game.tickets.length && !game.boss ? `<p class="empty">${game.toSpawn.length ? "Quiet… for now. Tickets are on the way." : "Queue clear."}</p>` : "";
    queueEl.innerHTML = `${game.boss ? bossHtml() : ""}<ol class="tickets">${items}</ol>${empty}`;
    queueEl.querySelectorAll("[data-ticket]").forEach((el) => {
      el.onclick = () => {
        SFX.unlock();
        const id = el.dataset.ticket === "boss" ? "boss" : Number(el.dataset.ticket);
        select(id);
      };
    });
  }

  // Between full renders only the SLA bars move.
  function updateTimers() {
    queueEl.querySelectorAll("[data-sla]").forEach((el) => {
      const id = el.dataset.sla;
      const item = id === "boss" ? game.boss : game.tickets.find((t) => String(t.id) === id);
      if (!item) return;
      el.style.width = `${Math.max(0, (item.sla / item.max) * 100)}%`;
      const button = el.closest ? el.closest(".ticket") : null;
      if (button && !button.classList.contains("leaving")) {
        const c = slaClass(item.sla, item.max);
        button.classList.toggle("warn", c === "warn");
        button.classList.toggle("crit", c === "crit");
      }
    });
  }

  function renderFeed() {
    const html = `<h3>Incident log</h3>${game.feed.length ? `<ol>${game.feed.map((f) => `<li class="${f.kind}${f.drawn ? "" : " fresh"}"><b>${esc(f.title)}</b><p>${esc(f.text)}</p>${sourceLink(f.source)}</li>`).join("")}</ol>` : `<p class="empty">Fixes and misses show up here, with why the fix works.</p>`}`;
    game.feed.forEach((f) => (f.drawn = true));
    if (html !== renderFeed.last) feedEl.innerHTML = html;
    renderFeed.last = html;
  }

  function renderTechs() {
    if (!game) return;
    const target = game.selected === "boss" && game.boss ? game.boss : game.tickets.find((t) => t.id === game.selected && !t.leaving);
    const tried = target ? target.tried : [];
    techsEl.innerHTML = game.stage.techniques.map((t, i) => `<button class="tech" data-tech="${i}" style="--tc:${t.color}" ${!target || tried.includes(t.id) ? "disabled" : ""} title="${esc(t.desc)}">
        <kbd>${i + 1}</kbd><span class="g">${esc(t.glyph)}</span><span class="n">${esc(t.name)}</span></button>`).join("");
    techsEl.querySelectorAll("[data-tech]").forEach((el) => {
      el.onclick = () => {
        SFX.unlock();
        deploy(Number(el.dataset.tech));
      };
    });
  }

  function hideShift() {
    playEl.hidden = true;
  }

  function updateHelp() {
    if (helpEl) helpEl.innerHTML = "Click a ticket (or ↑/↓) to select it · click a technique (or 1–4) to deploy it · Esc pause · M music";
  }

  // ------------------------------------------------------------ menus

  function renderTitle() {
    game = null;
    hideShift();
    SFX.stopMusic();
    const cleared = STAGES.filter((_, i) => isCleared(i)).length;
    showScreen(`
      <div class="title">
        <a class="back" href="../../index.html">← All games</a>
        <p class="kicker">An on-call shift for an AI product</p>
        <h1 class="logo" aria-label="Token Rush"><span>TOKEN</span><span>RUSH</span></h1>
        <p class="pitch">Your AI product is live and the pager is going off. Each ticket shows a symptom and an SLA. Read it, work out which failure mode it is, and deploy the technique that fixes it, before the error budget runs out.</p>
        <div class="menu">
          <button class="btn primary" data-go="play">▶ ${saved.started ? "Continue" : "Start your shift"}</button>
          <button class="btn" data-go="codex">📖 Runbook <small>${codexCount()}/${enemyTotal()}</small></button>
          <button class="btn" data-go="how">? How to play</button>
        </div>
        <p class="meta">${STAGES.length} shifts · ${cleared} cleared · prompting, RAG, agents, evals, security, serving</p>
        <div class="toggles"><button class="chip" data-go="sound">${SFX.sound ? "🔊 Sound on" : "🔇 Sound off"}</button><button class="chip" data-go="music">${SFX.music ? "♫ Music on" : "♫ Music off"}</button></div>
        <p class="fine">${BRAND.img ? BRAND.img("wikimedia", "fine-logo", "") : ""} Part of the learning games. No data leaves your browser.</p>
      </div>`, { kind: "title-screen", onKey: menuKeys() });
    bindGo();
  }

  function bindGo() {
    screenEl.querySelectorAll("[data-go]").forEach((el) => {
      el.onclick = () => {
        SFX.unlock();
        const go = el.dataset.go;
        if (go === "play") renderStages();
        else if (go === "codex") renderCodex();
        else if (go === "how") renderHow();
        else if (go === "title") renderTitle();
        else if (go === "sound") {
          SFX.setSound(!SFX.sound);
          renderTitle();
        } else if (go === "music") {
          SFX.setMusic(!SFX.music);
          renderTitle();
        }
      };
    });
  }

  function stars(n) {
    return [0, 1, 2].map((i) => `<i class="${i < n ? "on" : ""}">★</i>`).join("");
  }

  function renderStages() {
    game = null;
    hideShift();
    SFX.stopMusic();
    const first = STAGES.findIndex((_, i) => isOpen(i) && !isCleared(i));
    showScreen(`
      <div class="stages">
        <header><button class="btn ghost" data-go="title">← Title</button><h2>Choose a shift</h2></header>
        <ol class="stage-list">${STAGES.map((s, i) => {
          const r = saved.stages[s.id];
          const open = isOpen(i);
          return `<li><button class="stage-card ${open ? "" : "locked"}" data-stage="${i}" ${open ? "" : "disabled"} style="--a:${s.palette.accent};--s0:${s.palette.sky[0]};--s1:${s.palette.sky[1]}" ${i === first ? "autofocus" : ""}>
              <span class="num">${i + 1}</span>
              <span class="nm">${esc(s.name)}</span>
              <span class="sub">${esc(s.subtitle)}</span>
              <span class="techs">${s.techniques.map((t) => `<em style="--tc:${t.color}">${esc(t.glyph)}</em>`).join("")}</span>
              <span class="stars">${open ? stars(r ? r.stars : 0) : `🔒 Clear ${esc(STAGES[i - 1].name)} first`}</span>
              ${r ? `<span class="best">Best ${r.best.toLocaleString("en-US")} pts</span>` : ""}
            </button></li>`;
        }).join("")}</ol>
      </div>`, { kind: "stages-screen", onKey: menuKeys() });
    bindGo();
    screenEl.querySelectorAll("[data-stage]").forEach((el) => (el.onclick = () => startStage(Number(el.dataset.stage))));
  }

  function renderHow() {
    showScreen(`
      <div class="panel how">
        <h2>How to play</h2>
        <ol class="how-list">
          <li><b>Tickets arrive in the queue.</b> Each one shows a symptom, the way a user or an alert would report it, and an SLA bar that drains.</li>
          <li><b>Diagnose, then deploy.</b> Select a ticket, then deploy one of the shift's four techniques (keys <kbd>1</kbd>–<kbd>4</kbd>). Only the technique that fixes the failure mode closes the ticket.</li>
          <li><b>A wrong fix costs you.</b> It burns a quarter of the ticket's SLA and some error budget. After two wrong fixes, the ticket shows a hint.</li>
          <li><b>A missed SLA costs more.</b> The incident log then tells you what the fix was, and why.</li>
          <li><b>Stand-ups</b> come after each wave: one question about the shift's topic. A right answer wins back error budget.</li>
          <li><b>The SEV-1</b> closes the shift: one incident with three symptoms in a row, each needing a different fix, while normal tickets keep coming.</li>
          <li><b>Error budget</b> is your health. At 0% the shift is over.</li>
          <li><b>Stars</b>: finish the shift; fix at least 80% of incidents on the first try; get 2 of 3 stand-ups right.</li>
        </ol>
        <p class="keys">Keyboard: ↑/↓ select a ticket · 1–4 deploy · Esc pause · M music. Mouse and touch work too.</p>
        <button class="btn primary" data-go="title">Back</button>
      </div>`, { kind: "panel-screen", onKey: menuKeys() });
    bindGo();
  }

  function renderCodex() {
    const entries = STAGES.map((s) => `
      <section class="codex-stage" style="--a:${s.palette.accent}">
        <h3>${esc(s.name)} <small>${esc(s.subtitle)}</small></h3>
        <div class="codex-grid">${s.enemies.map((e) => {
          const known = saved.codex[e.id];
          const counter = techOf(s, e.counter);
          return known
            ? `<article class="codex-card"><h4>${esc(e.name)}</h4><p class="sym">“${esc(e.symptom)}”</p>
                <p class="fix">Fix: <b style="color:${counter.color}">${esc(counter.glyph)} ${esc(counter.name)}</b></p><p>${esc(e.note)}</p>${sourceLink(e.source)}</article>`
            : `<article class="codex-card unknown"><h4>???</h4><p>Meet it on the ${esc(s.name)} shift.</p></article>`;
        }).join("")}</div>
        <details><summary>Techniques on this shift</summary><ul class="tech-list">${s.techniques.map((t) => `<li><b style="color:${t.color}">${esc(t.glyph)} ${esc(t.name)}</b> ${esc(t.desc)}</li>`).join("")}</ul></details>
      </section>`).join("");
    showScreen(`
      <div class="panel codex">
        <header><button class="btn ghost" data-go="title">← Title</button><h2>Runbook</h2><span>${codexCount()} of ${enemyTotal()} failure modes recorded</span></header>
        ${entries}
      </div>`, { kind: "panel-screen", onKey: menuKeys() });
    bindGo();
  }

  // Before a shift: the story and the four techniques.
  function showBriefing() {
    const s = game.stage;
    const go = () => {
      closeScreen();
      game.running = true;
      if (SFX.music) SFX.startMusic([0, 3, -2, 5, -4, 2][game.index % 6]);
    };
    showScreen(`
      <div class="panel briefing" style="--a:${s.palette.accent}">
        <p class="kicker">Shift ${game.index + 1} · ${esc(s.subtitle)}</p>
        <h2>${esc(s.name)}</h2>
        <p>${esc(s.intro)}</p>
        <h3>Your techniques</h3>
        <ol class="brief-tech">${s.techniques.map((t, i) => `<li style="--tc:${t.color}"><kbd>${i + 1}</kbd><span class="g">${esc(t.glyph)}</span><div><b>${esc(t.name)}</b><p>${esc(t.desc)}</p></div></li>`).join("")}</ol>
        <p class="small">${WAVES.length} waves of tickets, a stand-up after each, then a SEV-1. Each of the four techniques fixes exactly one of the shift's four failure modes.</p>
        <button class="btn primary" id="go">Go on call <kbd>Enter</kbd></button>
      </div>`, { kind: "panel-screen", onKey: enterCloses(go) });
    screenEl.querySelector("#go").onclick = go;
  }

  // After each wave: one question. A right answer restores some error budget.
  function openStandup() {
    SFX.play("open");
    const q = game.questions[game.stats.standupAsked % game.questions.length];
    game.stats.standupAsked++;
    const order = shuffled([0, 1, 2, 3]);
    const next = () => {
      closeScreen();
      if (game.wave + 1 < WAVES.length) {
        loadWave(game.wave + 1);
        game.running = true;
        renderAll();
      } else {
        game.running = true;
        startBoss();
        renderAll();
      }
    };
    const answer = (shown) => {
      const right = order[shown] === q.answer;
      if (right) {
        game.stats.standupRight++;
        game.score += POINTS.standup;
        game.budget = Math.min(100, game.budget + BUDGET.standup);
      }
      SFX.play(right ? "correct" : "wrong");
      renderAll();
      showScreen(`
        <div class="panel terminal ${right ? "good" : "bad"}">
          <p class="kicker">${right ? `✓ Right · +${BUDGET.standup}% error budget` : "✗ Not quite"}</p>
          <h2>${esc(q.q)}</h2>
          <p class="answer">Answer: <b>${esc(q.options[q.answer])}</b></p>
          <p>${esc(q.explain)}</p>
          ${sourceLink(q.source)}
          <button class="btn primary" id="go">${game.wave + 1 < WAVES.length ? `Wave ${game.wave + 2}` : "⚠ The SEV-1"} <kbd>Enter</kbd></button>
        </div>`, { kind: "panel-screen", onKey: enterCloses(next) });
      screenEl.querySelector("#go").onclick = next;
    };
    game.standup = { answer, order, q };
    showScreen(`
      <div class="panel terminal">
        <p class="kicker">Stand-up · wave ${game.wave + 1} of ${WAVES.length} done</p>
        <h2>${esc(q.q)}</h2>
        <div class="choices">${order.map((o, i) => `<button class="choice" data-i="${i}"><kbd>${i + 1}</kbd><b>${esc(q.options[o])}</b></button>`).join("")}</div>
      </div>`, { kind: "panel-screen", onKey: numberKeys(4, answer) });
    screenEl.querySelectorAll(".choice").forEach((el) => (el.onclick = () => answer(Number(el.dataset.i))));
  }

  function showBossIntro() {
    const s = game.stage;
    showScreen(`
      <div class="panel boss-intro" style="--a:${s.palette.accent}">
        <p class="kicker">⚠ SEV-1 · production incident</p>
        <h2>${esc(s.boss.name)}</h2>
        <p>${esc(s.boss.intro)}</p>
        <p class="small">The SEV-1 is pinned at the top of the queue. It has three symptoms, one after the other, and each needs a different fix. Normal tickets keep arriving.</p>
        <button class="btn primary" id="go">Take the incident <kbd>Enter</kbd></button>
      </div>`, { kind: "panel-screen", onKey: enterCloses(closeScreen) });
    screenEl.querySelector("#go").onclick = closeScreen;
  }

  function openPause() {
    if (!game || modal || game.step === "done") return;
    showScreen(`
      <div class="panel pause">
        <h2>Paused</h2>
        <div class="menu">
          <button class="btn primary" data-p="resume">Resume</button>
          <button class="btn" data-p="restart">Restart shift</button>
          <button class="btn" data-p="stages">Shift select</button>
          <button class="btn" data-p="music">${SFX.music ? "Music off" : "Music on"}</button>
          <button class="btn" data-p="sound">${SFX.sound ? "Sound off" : "Sound on"}</button>
        </div>
      </div>`, { kind: "panel-screen", onKey: menuKeys((e) => (e.key === "Escape" ? (closeScreen(), true) : false)) });
    screenEl.querySelectorAll("[data-p]").forEach((el) => {
      el.onclick = () => {
        const p = el.dataset.p;
        if (p === "resume") closeScreen();
        else if (p === "restart") startStage(game.index);
        else if (p === "stages") renderStages();
        else if (p === "music") {
          toggleMusic();
          closeScreen();
        } else if (p === "sound") {
          SFX.setSound(!SFX.sound);
          closeScreen();
        }
      };
    });
  }

  function toggleMusic() {
    SFX.setMusic(!SFX.music);
    if (SFX.music && game) SFX.startMusic([0, 3, -2, 5, -4, 2][game.index % 6]);
    else SFX.stopMusic();
  }

  function gameOver() {
    game.step = "done";
    SFX.stopMusic();
    SFX.play("die");
    const index = game.index;
    showScreen(`
      <div class="panel over">
        <p class="kicker">Error budget exhausted</p>
        <h2>The shift is over</h2>
        <p>Every missed incident is an eval case you did not have yet. The incident log and the Runbook show what fixes what. Try again: you know more now.</p>
        <div class="menu"><button class="btn primary" data-p="retry">Retry shift</button><button class="btn" data-p="codex">Runbook</button><button class="btn" data-p="stages">Shift select</button></div>
      </div>`, { kind: "panel-screen", onKey: menuKeys() });
    screenEl.querySelector('[data-p="retry"]').onclick = () => startStage(index);
    screenEl.querySelector('[data-p="codex"]').onclick = renderCodex;
    screenEl.querySelector('[data-p="stages"]').onclick = renderStages;
  }

  function finishStage() {
    game.step = "done";
    game.running = false;
    SFX.stopMusic();
    SFX.play("clear");
    const st = game.stats;
    const attempts = st.right + st.expired;
    const accuracy = attempts ? st.firstTry / attempts : 1;
    const budgetBonus = Math.round(game.budget * POINTS.budget);
    game.score += budgetBonus;
    const accStar = accuracy >= 0.8;
    const standupStar = st.standupRight >= 2;
    const earned = 1 + (accStar ? 1 : 0) + (standupStar ? 1 : 0);
    const s = game.stage;
    const prev = saved.stages[s.id] || { stars: 0, best: 0, clears: 0 };
    saved.stages[s.id] = { stars: Math.max(prev.stars, earned), best: Math.max(prev.best, game.score), clears: (prev.clears || 0) + 1, accuracy: Math.max(prev.accuracy || 0, accuracy) };
    save();
    const index = game.index;
    const next = index + 1 < STAGES.length ? index + 1 : null;
    showScreen(`
      <div class="panel results" style="--a:${s.palette.accent}">
        <p class="kicker">Shift ${index + 1} handed over</p>
        <h2>${esc(s.boss.name)} resolved</h2>
        <p>${esc(s.boss.outro)}</p>
        <div class="big-stars">${stars(earned)}</div>
        <table class="score"><tbody>
          <tr><th>Score</th><td>${game.score.toLocaleString("en-US")} <small>(error budget bonus ${budgetBonus})</small></td></tr>
          <tr><th>Fixed on the first try</th><td>${Math.round(accuracy * 100)}% of ${attempts} incidents ${accStar ? "★" : "<small>(80% for a star)</small>"}</td></tr>
          <tr><th>Stand-ups</th><td>${st.standupRight}/${st.standupAsked} ${standupStar ? "★" : "<small>(2 right for a star)</small>"}</td></tr>
          <tr><th>Wrong fixes · missed SLAs · best combo</th><td>${st.wrong} · ${st.expired} · ×${game.bestCombo}</td></tr>
        </tbody></table>
        <h3>Postmortem: what fixes what</h3>
        <ul class="debrief">${s.enemies.map((e) => {
          const t = techOf(s, e.counter);
          return `<li><b>${esc(e.name)}</b> <span>“${esc(e.symptom)}”</span> → <b style="color:${t.color}">${esc(t.name)}</b></li>`;
        }).join("")}</ul>
        <div class="menu row">
          ${next !== null ? `<button class="btn primary" data-p="next">Next: ${esc(STAGES[next].name)} <kbd>Enter</kbd></button>` : `<button class="btn primary" data-p="title">All shifts done! <kbd>Enter</kbd></button>`}
          <button class="btn" data-p="replay">Replay</button><button class="btn" data-p="stages">Shift select</button><button class="btn" data-p="codex">Runbook</button>
        </div>
      </div>`, { kind: "panel-screen", onKey: menuKeys() });
    const on = (sel, fn) => {
      const el = screenEl.querySelector(sel);
      if (el) el.onclick = fn;
    };
    on('[data-p="next"]', () => startStage(next));
    on('[data-p="title"]', renderTitle);
    on('[data-p="replay"]', () => startStage(index));
    on('[data-p="stages"]', renderStages);
    on('[data-p="codex"]', renderCodex);
  }

  // ------------------------------------------------------------ input

  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (modal && modal.onKey) {
      if (modal.onKey(event)) event.preventDefault();
      return;
    }
    if (!game || !game.running) return;
    const n = Number(event.key);
    if (n >= 1 && n <= 4) deploy(n - 1);
    else if (event.key === "ArrowDown" || event.key === "j") moveSelection(1);
    else if (event.key === "ArrowUp" || event.key === "k") moveSelection(-1);
    else if (event.key === "Escape" || event.key === "p") openPause();
    else if (event.key === "m" || event.key === "M") toggleMusic();
    else return;
    event.preventDefault();
  });
  // Pause when the tab is hidden.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && game && game.running && !modal) openPause();
  });

  // ------------------------------------------------------------ loop

  let lastTime = 0;
  function frame(now) {
    const dt = lastTime ? Math.min(0.1, (now - lastTime) / 1000) : 1 / 60;
    lastTime = now;
    update(dt);
    window.requestAnimationFrame(frame);
  }

  // Hooks for tools/smoke-test.js.
  if (typeof window.TR_TEST_HOOK === "function") {
    window.TR_TEST_HOOK({ get game() { return game; }, get modal() { return modal; }, get saved() { return saved; }, startStage, update, deploy, select, moveSelection, renderTitle, renderStages, renderCodex, renderHow, closeScreen, openPause, WAVES, BOSS });
  }

  function boot() {
    if (!STAGES.length || !queueEl) {
      screenEl.innerHTML = '<p class="fatal">The game could not start. Check the script tags in index.html.</p>';
      return;
    }
    renderTitle();
    updateHelp();
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(frame);
  }

  boot();
})();
