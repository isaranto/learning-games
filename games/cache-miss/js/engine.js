// Cache Miss: game engine and UI.
// The engine reads metro lines from window.CM_LINES and bastion scenarios from window.CM_DOJO.
// Progress stays in localStorage. The game sends no data anywhere.
(function () {
  "use strict";

  const STORAGE_KEY = "cachemiss.v1";
  const THEME_KEY = "cachemiss.theme";
  const ICONS = window.LL_ICONS || { icon: () => "" };
  const BRAND = window.LL_BRAND || { img: () => "", url: () => "", svgImage: () => "", forUrl: () => null, label: () => "" };
  const FX = window.CM_FX || { play() {}, setMuted() {}, isMuted: () => true, reducedMotion: () => true };
  const LINES = window.CM_LINES || [];
  const DOJO = window.CM_DOJO || [];
  const GUIDE = window.CM_GUIDE || { lines: {}, stations: {}, bastion: {}, glossary: [] };

  // Requests served per challenge, per difficulty tier.
  const REQUESTS_PER_TIER = 1000;
  const EXPRESS_STREAK = 3;
  const EXPRESS_BONUS = 1.5;
  const MYTH_SECONDS = 12;
  const HINT_PENALTY = 0.15;

  const SITES = ["eqiad", "codfw", "esams", "ulsfo", "eqsin", "drmrs", "magru"];
  const SITE_INFO = {
    eqiad: "Ashburn, Virginia · core",
    codfw: "Carrollton, Texas · core",
    esams: "Amsterdam · edge",
    ulsfo: "San Francisco · edge",
    eqsin: "Singapore · edge",
    drmrs: "Marseille · edge",
    magru: "São Paulo · edge",
  };

  const TYPE_LABELS = {
    signal: "Signal check",
    route: "Plan the route",
    host: "Read the label",
    review: "Code review",
    myth: "Runbook or myth?",
    timeline: "Rebuild the timeline",
    actions: "Follow-ups",
  };
  const TYPE_ICONS = { signal: "list", route: "steps", host: "server", review: "diff", myth: "scales", timeline: "history", actions: "shield" };

  const RANKS = [
    [0, "Reader"],
    [8000, "Editor"],
    [25000, "Patroller"],
    [50000, "Deployer"],
    [90000, "SRE on duty"],
    [140000, "Traffic wizard"],
    [200000, "Keeper of the Core"],
  ];

  // ------------------------------------------------------------ state

  function freshState() {
    return { version: 1, started: false, stations: {}, dojo: {}, seen: {}, read: {}, at: null, bestStreak: 0 };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.version === 1) return Object.assign(freshState(), parsed);
      }
    } catch (e) {
      /* Storage is not available. */
    }
    return freshState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      /* Storage is not available. Progress lasts for this page only. */
    }
  }

  let state = loadState();
  let run = null;
  let dojoRun = null;
  let keyHandler = null;
  let modalKeyHandler = null;
  let mythTimer = null;
  let themeId = "auto";
  try {
    themeId = localStorage.getItem(THEME_KEY) || "auto";
  } catch (e) {
    /* Storage is not available. */
  }
  applyTheme();

  const app = document.getElementById("app");
  const overlay = document.getElementById("overlay");
  const toastStack = document.getElementById("toasts");

  // Index the stations.
  const stationLookup = {};
  LINES.forEach((line, lineIndex) => {
    line.stations.forEach((station, stationIndex) => {
      station.boss = !!station.boss;
      stationLookup[station.id] = { station, line, lineIndex, stationIndex };
    });
  });

  // ------------------------------------------------------------ helpers

  function esc(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  function md(text) {
    return esc(text)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }

  function shuffled(items) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function formatNumber(value) {
    return Math.round(value).toLocaleString("en-US");
  }

  function applyTheme() {
    if (themeId === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", themeId);
  }

  function cycleTheme() {
    const order = ["auto", "light", "dark"];
    themeId = order[(order.indexOf(themeId) + 1) % order.length];
    try {
      localStorage.setItem(THEME_KEY, themeId);
    } catch (e) {
      /* Storage is not available. */
    }
    applyTheme();
    app.querySelectorAll('[data-action="theme"]').forEach((el) => (el.innerHTML = themeLabel()));
  }

  function themeLabel() {
    return { auto: "◐", light: "☀", dark: "☾" }[themeId];
  }

  function toast(html, kind) {
    const node = document.createElement("div");
    node.className = "toast " + (kind || "");
    node.innerHTML = html;
    toastStack.appendChild(node);
    setTimeout(() => node.classList.add("leaving"), 3400);
    setTimeout(() => node.remove(), 3900);
  }

  function animateCount(element, from, to, durationMs) {
    if (!element) return;
    if (FX.reducedMotion() || typeof window.requestAnimationFrame !== "function" || from === to) {
      element.textContent = formatNumber(to);
      return;
    }
    const startTime = performance.now();
    const tick = (now) => {
      const progress = Math.min(1, (now - startTime) / (durationMs || 700));
      element.textContent = formatNumber(from + (to - from) * (1 - Math.pow(1 - progress, 3)));
      if (progress < 1) window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  }

  // Split-flap text: each character flips through a few random glyphs, then settles.
  const FLAP_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789·:-";
  function flapHtml(text, className) {
    return `<span class="flaps ${className || ""}" aria-label="${esc(text)}">${[...String(text)]
      .map((c, i) => `<span class="flap" data-c="${esc(c)}" style="--i:${i}" aria-hidden="true">${c === " " ? "&nbsp;" : esc(c)}</span>`)
      .join("")}</span>`;
  }

  function runFlaps(root) {
    if (!root || FX.reducedMotion()) return;
    const flaps = root.querySelectorAll ? root.querySelectorAll(".flap") : [];
    if (!flaps.length) return;
    FX.play("flap");
    flaps.forEach((flap, index) => {
      const target = flap.dataset.c;
      if (target === " ") return;
      let steps = 3 + (index % 5);
      flap.classList.add("flipping");
      const timer = setInterval(() => {
        steps--;
        if (steps <= 0) {
          clearInterval(timer);
          flap.textContent = target;
          flap.classList.remove("flipping");
          return;
        }
        flap.textContent = FLAP_GLYPHS[Math.floor(Math.random() * FLAP_GLYPHS.length)];
      }, 55 + (index % 3) * 10);
    });
  }

  function sourceHtml(source) {
    if (!source) return "";
    const logo = BRAND.forUrl(source.url);
    const mark = logo ? BRAND.img(logo, "source-logo", "") : ICONS.icon("book", "source-icon");
    return `<a class="source" href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${mark}<span><small>${logo ? esc(BRAND.label(logo)) : "Source"}</small>${esc(source.title)}</span><span class="source-arrow" aria-hidden="true">↗</span></a>`;
  }

  // ------------------------------------------------------------ learning: reading lists and glossary

  const WIKITECH = "https://wikitech.wikimedia.org/";
  function isRead(url) {
    return !!(state.read && state.read[url]);
  }

  // A list of Wikitech pages to read, each with one line on why.
  function readingHtml(items, title, compact) {
    if (!items || !items.length) return "";
    return `<section class="reading ${compact ? "compact" : ""}">
        <h3>${BRAND.img("wikitech", "reading-logo", "")}<span>${esc(title)}</span></h3>
        <ul>${items
          .map((item) => `<li><a class="read-link ${isRead(item.url) ? "read" : ""}" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">
            <span class="read-title">${esc(item.title)}</span>${item.why ? `<small>${esc(item.why)}</small>` : ""}
            <span class="read-mark" aria-hidden="true">${isRead(item.url) ? "✓" : "↗"}</span></a></li>`)
          .join("")}</ul>
      </section>`;
  }

  // Glossary entries, longest match first, so "Apache Traffic Server" wins over "ATS".
  const GLOSS = (GUIDE.glossary || []).flatMap((entry) => (entry.match || [entry.term]).map((word) => ({ word, entry }))).sort((a, b) => b.word.length - a.word.length);
  const GLOSS_RE = GLOSS.length ? new RegExp(`(?<![\\w-])(${GLOSS.map((g) => g.word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\w-])`, "g") : null;

  // Link the first mention of each glossary term in a piece of HTML to its Wikitech page.
  function glossify(html) {
    if (!GLOSS_RE) return html;
    const used = new Set();
    let inLink = 0;
    return html
      .split(/(<[^>]+>)/)
      .map((part) => {
        if (part.startsWith("<")) {
          if (/^<a[\s>]/.test(part)) inLink++;
          else if (part === "</a>") inLink--;
          return part;
        }
        if (inLink) return part;
        return part.replace(GLOSS_RE, (word) => {
          const { entry } = GLOSS.find((g) => g.word === word);
          if (used.has(entry.term)) return word;
          used.add(entry.term);
          return `<a class="gloss" href="${esc(entry.url)}" target="_blank" rel="noopener noreferrer" data-def="${esc(entry.def)}">${word}<span class="sr-only"> (${esc(entry.def)})</span></a>`;
        });
      })
      .join("");
  }

  // Remember which Wikitech pages the player has opened.
  document.addEventListener("click", (event) => {
    const link = event.target && event.target.closest ? event.target.closest("a[href]") : null;
    const url = link && link.getAttribute("href");
    if (!url || url.indexOf(WIKITECH) !== 0) return;
    state.read = state.read || {};
    if (!state.read[url]) {
      state.read[url] = true;
      saveState();
    }
    link.classList.add("read");
    const mark = link.querySelector(".read-mark");
    if (mark) mark.textContent = "✓";
  });

  // Every page the game links to, for the field guide's counter.
  function allGuideUrls() {
    const urls = new Set();
    const add = (items) => (items || []).forEach((i) => urls.add(i.url));
    Object.values(GUIDE.lines || {}).forEach(add);
    Object.values(GUIDE.stations || {}).forEach(add);
    Object.values(GUIDE.bastion || {}).forEach(add);
    LINES.forEach((line) => line.stations.forEach((st) => {
      st.challenges.forEach((c) => c.source && urls.add(c.source.url));
      if (st.incident) urls.add(st.incident.url);
    }));
    DOJO.forEach((d) => d.source && urls.add(d.source.url));
    return [...urls];
  }

  // ------------------------------------------------------------ progress

  function record(stationId) {
    return state.stations[stationId] || null;
  }

  function isCleared(stationId) {
    const r = record(stationId);
    return !!(r && r.tier >= 1);
  }

  function isLineDone(line) {
    return line.stations.every((s) => isCleared(s.id));
  }

  function isLineOpen(lineIndex) {
    return lineIndex === 0 || isLineDone(LINES[lineIndex - 1]);
  }

  function isStationOpen(station) {
    const { line, lineIndex, stationIndex } = stationLookup[station.id];
    if (!isLineOpen(lineIndex)) return false;
    if (station.boss) return line.stations.filter((s) => !s.boss).every((s) => isCleared(s.id));
    return stationIndex === 0 || isCleared(line.stations[stationIndex - 1].id);
  }

  function totalRequests() {
    const stations = Object.values(state.stations).reduce((sum, r) => sum + (r.best || 0), 0);
    return stations + Object.values(state.dojo).reduce((sum, r) => sum + (r.best || 0), 0);
  }

  function hitRatio() {
    const records = Object.values(state.stations).filter((r) => typeof r.ratio === "number");
    if (!records.length) return null;
    return records.reduce((sum, r) => sum + r.ratio, 0) / records.length;
  }

  function rankInfo(total) {
    let index = 0;
    RANKS.forEach(([min], i) => {
      if (total >= min) index = i;
    });
    const next = RANKS[index + 1];
    return { title: RANKS[index][1], index, next: next ? { at: next[0], title: next[1] } : null };
  }

  function rackedCount() {
    return Object.values(state.stations).filter((r) => r.tier >= 1).length;
  }

  function totalStations() {
    return LINES.reduce((sum, line) => sum + line.stations.length, 0);
  }

  function nextStation() {
    for (const line of LINES) {
      for (const station of line.stations) {
        if (isStationOpen(station) && !isCleared(station.id)) return station;
      }
    }
    return null;
  }

  // ------------------------------------------------------------ keyboard

  document.addEventListener("keydown", (event) => {
    if (event.target && /INPUT|TEXTAREA/.test(event.target.tagName) && event.key !== "Enter" && event.key !== "Escape") return;
    if (modalKeyHandler) return modalKeyHandler(event);
    if (keyHandler) keyHandler(event);
  });

  // ------------------------------------------------------------ announcements

  // A station announcement: a chime, then lines of text on a PA strip.
  function announce(lines, onDone) {
    if (!lines || !lines.length) return onDone();
    let index = 0;
    FX.play("chime");
    const show = () => {
      const line = lines[index];
      overlay.innerHTML = `
        <div class="pa" role="dialog" aria-live="polite">
          <div class="pa-head"><span class="pa-icon" aria-hidden="true">${line.who === "SYSTEM" ? BRAND.img("wikitech", "", "") : "📢"}</span>
            <span class="pa-who">${line.who === "SYSTEM" ? "Wikitech notice" : esc(line.who || "Station announcement")}</span>
            <span class="pa-count">${index + 1} / ${lines.length}</span></div>
          <p class="pa-text">${md(line.text)}</p>
          <button class="btn pa-next">${index < lines.length - 1 ? "Next" : "Continue"} <kbd>Enter</kbd></button>
        </div>`;
      overlay.classList.add("open", "pa-mode");
      const button = overlay.querySelector(".pa-next");
      button.onclick = advance;
      button.focus({ preventScroll: true });
    };
    const advance = () => {
      index++;
      if (index < lines.length) return show();
      overlay.classList.remove("open", "pa-mode");
      overlay.innerHTML = "";
      modalKeyHandler = null;
      onDone();
    };
    modalKeyHandler = (event) => {
      if (event.key === "Enter" || event.key === " " || event.key === "Escape") {
        event.preventDefault();
        advance();
      }
    };
    show();
  }

  // ------------------------------------------------------------ HUD

  const LOGO = `<svg class="cm-logo" viewBox="0 0 40 40" aria-hidden="true">
      <rect x="2" y="2" width="36" height="36" rx="9" class="cm-logo-tile"/>
      <path d="M2 20h36" class="cm-logo-split"/>
      <circle cx="20" cy="20" r="9.5" class="cm-logo-ring"/>
      <path d="M6 28 L34 12" class="cm-logo-miss"/>
    </svg>`;

  function hud(active) {
    const total = totalRequests();
    const rank = rankInfo(total);
    const ratio = hitRatio();
    return `
      <header class="hud">
        <button class="hud-brand" data-action="map" title="Network map">${LOGO}<span><b>Cache Miss</b><small>${BRAND.img("wikimedia", "hud-wm", "")} Wikimedia infrastructure</small></span></button>
        <nav class="hud-nav" aria-label="Main">
          <button class="hud-tab ${active === "map" ? "on" : ""}" data-action="map">${ICONS.icon("globe")}<span>Network</span></button>
          <button class="hud-tab ${active === "rack" ? "on" : ""}" data-action="rack">${ICONS.icon("server")}<span>Rack <em>${rackedCount()}/${totalStations()}U</em></span></button>
          ${DOJO.length ? `<button class="hud-tab ${active === "bastion" ? "on" : ""}" data-action="bastion">${ICONS.icon("terminal")}<span>Bastion</span></button>` : ""}
          <button class="hud-tab ${active === "guide" ? "on" : ""}" data-action="guide">${ICONS.icon("book")}<span>Field guide</span></button>
        </nav>
        <div class="hud-meters">
          <div class="meter-box" title="Requests served: the sum of your best runs"><small>Requests served</small><b class="odometer" id="hud-requests">${formatNumber(total)}</b></div>
          <div class="meter-box" title="Average hit ratio over cleared stations"><small>Hit ratio</small><b>${ratio === null ? "—" : Math.round(ratio * 100) + "%"}</b></div>
          <div class="meter-box rank" title="${rank.next ? `${formatNumber(rank.next.at - total)} requests to ${rank.next.title}` : "Top rank"}"><small>Rank</small><b>${esc(rank.title)}</b></div>
        </div>
        <button class="icon-btn" data-action="sound" title="Sound on or off" aria-label="Sound ${FX.isMuted() ? "off" : "on"}">${FX.isMuted() ? "🔇" : "🔊"}</button>
        <button class="icon-btn" data-action="theme" title="Theme: auto, light or dark" aria-label="Change theme">${themeLabel()}</button>
      </header>`;
  }

  function bindHud() {
    app.querySelectorAll('[data-action="map"]').forEach((el) => (el.onclick = () => confirmLeave(renderMap)));
    app.querySelectorAll('[data-action="rack"]').forEach((el) => (el.onclick = () => confirmLeave(renderRack)));
    app.querySelectorAll('[data-action="bastion"]').forEach((el) => (el.onclick = () => confirmLeave(renderBastion)));
    app.querySelectorAll('[data-action="guide"]').forEach((el) => (el.onclick = () => confirmLeave(renderGuide)));
    app.querySelectorAll('[data-action="theme"]').forEach((el) => (el.onclick = cycleTheme));
    app.querySelectorAll('[data-action="sound"]').forEach((el) => {
      el.onclick = () => {
        FX.setMuted(!FX.isMuted());
        app.querySelectorAll('[data-action="sound"]').forEach((b) => {
          b.textContent = FX.isMuted() ? "🔇" : "🔊";
          b.setAttribute("aria-label", `Sound ${FX.isMuted() ? "off" : "on"}`);
        });
      };
    });
  }

  // An in-game yes/no dialog. Browser dialogs would block the page.
  function ask(question, detail, yesLabel, noLabel, onYes) {
    overlay.innerHTML = `
      <div class="pa ask" role="alertdialog" aria-modal="true" aria-labelledby="ask-q">
        <div class="pa-head"><span class="pa-icon" aria-hidden="true">📢</span><span class="pa-who">Control</span></div>
        <p class="pa-text" id="ask-q"><b>${esc(question)}</b><br>${esc(detail)}</p>
        <div class="ask-buttons"><button class="btn" id="ask-no">${esc(noLabel)} <kbd>Esc</kbd></button><button class="btn pa-next" id="ask-yes">${esc(yesLabel)}</button></div>
      </div>`;
    overlay.classList.add("open", "pa-mode");
    const close = () => {
      overlay.classList.remove("open", "pa-mode");
      overlay.innerHTML = "";
      modalKeyHandler = null;
    };
    overlay.querySelector("#ask-no").onclick = close;
    overlay.querySelector("#ask-yes").onclick = () => {
      close();
      onYes();
    };
    modalKeyHandler = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    overlay.querySelector("#ask-no").focus({ preventScroll: true });
  }

  function confirmLeave(next) {
    const leave = () => {
      stopMythTimer();
      run = null;
      dojoRun = null;
      next();
    };
    if (run && !run.finished && run.results.length) return ask("Leave this station?", "Your answers in this run are lost.", "Leave", "Stay", leave);
    if (dojoRun && !dojoRun.finished && dojoRun.commandCount) return ask("Detach from this session?", "Progress in this attempt is lost.", "Detach", "Stay", leave);
    leave();
  }

  // ------------------------------------------------------------ title

  function renderTitle() {
    keyHandler = (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        startGame();
      }
    };
    const rows = LINES.map((line, i) => {
      const done = line.stations.filter((s) => isCleared(s.id)).length;
      const status = isLineDone(line) ? "CLEARED" : isLineOpen(i) ? (done ? `${done}/${line.stations.length}` : "BOARDING") : "LATER";
      return `<li style="--line:${line.color}"><span class="row-num">${i + 1}</span>${flapHtml(line.name.toUpperCase().padEnd(15, " "), "row-line")}${flapHtml(line.terminus.toUpperCase().slice(0, 18).padEnd(18, " "), "row-dest")}${flapHtml(status.padEnd(8, " "), "row-status " + status.toLowerCase().replace(/[^a-z]/g, ""))}</li>`;
    }).join("");
    app.innerHTML = `
      <div class="title-top">
        <a class="back-link" href="../../index.html">← All games</a>
        <span class="operator">${BRAND.img("wikimedia", "", "")}<span>Operated on <b>Wikimedia infrastructure</b></span></span>
        <span class="title-tools"><button class="icon-btn" data-action="sound" aria-label="Sound">${FX.isMuted() ? "🔇" : "🔊"}</button><button class="icon-btn" data-action="theme" aria-label="Theme">${themeLabel()}</button></span>
      </div>
      <main class="title-screen">
        <div class="board">
          <div class="board-head">
            <span class="board-clock" id="board-clock">--:--</span>
            ${flapHtml("CACHE MISS", "board-title")}
            <span class="board-sub">Departures from the edge · All lines to the Core</span>
          </div>
          <ol class="board-rows">${rows}</ol>
          <div class="board-foot"><span>${LINES.reduce((n, l) => n + l.stations.length, 0)} stations</span><span>${LINES.length} lines</span><span>${DOJO.length} bastion sessions</span><span>Source: Wikitech</span></div>
        </div>
        <h1 class="title-pitch">Every page view starts as a request.<br><span>Some of them miss the cache.</span></h1>
        <p class="title-lede">Ride a Wikipedia request from the edge to the database, and learn the infrastructure that serves it: DNS, load balancers, CDN, MediaWiki on Kubernetes, MariaDB, Kafka, search, the fleet, and the cloud. Each line ends at a real incident. Rebuild what happened.</p>
        <div class="title-actions">
          <button class="btn primary big" id="start">${state.started ? "Continue your journey" : "Board the first train"} <kbd>Enter</kbd></button>
          ${DOJO.length ? `<button class="btn big" id="title-bastion">${ICONS.icon("terminal")} Bastion</button>` : ""}
          ${state.started ? `<button class="btn ghost" id="reset">Reset progress</button>` : ""}
        </div>
        <ul class="title-howto">
          <li><b>${ICONS.icon("steps")} Plan routes</b><span>Put the hops of a request in order, from DNS to disk.</span></li>
          <li><b>${ICONS.icon("server")} Read host labels</b><span>Decode <code>ms-be2071.codfw.wmnet</code> like an SRE.</span></li>
          <li><b>${ICONS.icon("diff")} Review patches</b><span>Find the line that would break production, or give +2.</span></li>
          <li><b>${ICONS.icon("history")} Rebuild incidents</b><span>Each terminus is a real incident report from Wikitech.</span></li>
        </ul>
        <p class="fineprint">Content is new text based on public Wikitech pages (CC BY-SA), each linked as a source. Progress stays in this browser.<br>Wikipedia, Wikimedia and the project logos are trademarks of the Wikimedia Foundation. This is not an official Wikimedia product.</p>
      </main>`;
    bindHud();
    runFlaps(app.querySelector(".board"));
    const clock = document.getElementById("board-clock");
    if (clock) {
      const now = new Date();
      clock.textContent = `${String(now.getUTCHours()).padStart(2, "0")}:${String(now.getUTCMinutes()).padStart(2, "0")} UTC`;
    }
    document.getElementById("start").onclick = startGame;
    const bastion = document.getElementById("title-bastion");
    if (bastion) bastion.onclick = renderBastion;
    const reset = document.getElementById("reset");
    if (reset) reset.onclick = resetProgress;
  }

  function startGame() {
    if (!state.started) {
      state.started = true;
      saveState();
      return announce(LINES[0] && LINES[0].intro, renderMap);
    }
    renderMap();
  }

  function resetProgress() {
    if (!window.confirm("Delete all progress, racked servers and bastion results?")) return;
    state = freshState();
    saveState();
    renderTitle();
  }

  // ------------------------------------------------------------ map

  // The map is a schematic: the Core in the middle, four lines to each side, all straight.
  const MAP_W = 1280;
  const MAP_H = 640;
  const CORE_X = 640;
  const CORE_TOP = 78;
  const CORE_BOTTOM = 566;
  const ROW_Y = [140, 260, 380, 500];
  const STATION_DX = [168, 284, 400, 512];
  const BADGE_DX = 82;
  const ROUNDEL_DX = 588;
  const CORE_HOME = [CORE_X, 200];

  function lineGeometry(lineIndex) {
    const side = lineIndex < 4 ? -1 : 1;
    const y = ROW_Y[lineIndex % 4];
    const x = (dx) => CORE_X + side * dx;
    const points = STATION_DX.map((dx) => [x(dx), y]);
    return { side, y, points, x, coreY: y };
  }

  function stationPosition(stationId) {
    const { lineIndex, stationIndex } = stationLookup[stationId];
    return lineGeometry(lineIndex).points[stationIndex];
  }

  // The path from one place (a station id, or null for the Core) to a station, as a polyline.
  function travelPath(fromId, toId) {
    const to = stationLookup[toId];
    const toGeo = lineGeometry(to.lineIndex);
    const outbound = [[CORE_X, toGeo.y], ...toGeo.points.slice(0, to.stationIndex + 1)];
    if (!fromId || !stationLookup[fromId]) return [CORE_HOME, ...outbound];
    const from = stationLookup[fromId];
    const fromGeo = lineGeometry(from.lineIndex);
    if (from.lineIndex === to.lineIndex) {
      const a = from.stationIndex;
      const b = to.stationIndex;
      const segment = fromGeo.points.slice(Math.min(a, b), Math.max(a, b) + 1);
      return a <= b ? segment : segment.reverse();
    }
    const inbound = fromGeo.points.slice(0, from.stationIndex + 1).reverse();
    return [...inbound, [CORE_X, fromGeo.y], ...outbound];
  }

  function wrapLabel(text) {
    const words = text.split(" ");
    if (text.length <= 13 || words.length === 1) return [text];
    let best = 1;
    let bestDiff = Infinity;
    for (let i = 1; i < words.length; i++) {
      const diff = Math.abs(words.slice(0, i).join(" ").length - words.slice(i).join(" ").length);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = i;
      }
    }
    return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
  }

  function stationStatus(station) {
    const r = record(station.id);
    return r && r.tier >= 1 ? "cleared" : isStationOpen(station) ? "open" : "locked";
  }

  const PADLOCK = (x, y) => `<g class="padlock" transform="translate(${x - 6},${y - 7})"><path d="M2.5 6V4a3.5 3.5 0 0 1 7 0v2" /><rect x="0" y="6" width="12" height="8" rx="2"/></g>`;

  function mapSvg(next) {
    const groups = LINES.map((line, lineIndex) => {
      const geo = lineGeometry(lineIndex);
      const open = isLineOpen(lineIndex);
      const portX = CORE_X + geo.side * 32;
      const endX = geo.x(ROUNDEL_DX - 30);
      const track = `M${portX},${geo.y} L${endX},${geo.y}`;
      const cleared = line.stations.filter((st) => isCleared(st.id)).length;
      const lit = cleared ? `<path class="track-lit" d="M${portX},${geo.y} L${geo.points[cleared - 1][0]},${geo.y}"/>` : "";
      const stops = line.stations.map((station, stationIndex) => {
        const [x, y] = geo.points[stationIndex];
        const status = stationStatus(station);
        const r = record(station.id);
        const label = wrapLabel(station.name);
        const isNext = next && next.id === station.id;
        const labelY = y + (station.boss ? 38 : 32);
        const lights = status === "locked" ? "" : `<g class="stop-lights">${[0, 1, 2].map((i) => `<circle cx="${x - 10 + i * 10}" cy="${labelY + label.length * 15 + 1}" r="3.2" class="${r && r.tier > i ? "on" : ""}"/>`).join("")}</g>`;
        const text = `<text class="stop-label" x="${x}" y="${labelY}">${label.map((t, i) => `<tspan x="${x}" dy="${i ? 15 : 0}">${esc(t)}</tspan>`).join("")}</text>`;
        const shape = station.boss
          ? `<rect class="stop-hit" x="${x - 30}" y="${y - 30}" width="60" height="${60 + label.length * 15 + 12}" rx="14"/>
             <rect class="terminus" x="${x - 19}" y="${y - 19}" width="38" height="38" rx="9"/>
             ${status === "locked" ? PADLOCK(x, y) : `<text class="terminus-glyph" x="${x}" y="${y + 6}">${status === "cleared" ? "✓" : "!"}</text>`}`
          : `<rect class="stop-hit" x="${x - 30}" y="${y - 24}" width="60" height="${54 + label.length * 15 + 10}" rx="12"/>
             ${isNext ? `<circle class="stop-halo" cx="${x}" cy="${y}" r="15"/>` : ""}
             <circle class="stop-ring" cx="${x}" cy="${y}" r="12"/>
             ${status === "cleared" ? `<path class="stop-check" d="M${x - 5},${y} l3.5,3.5 l6.5,-7"/>` : status === "open" ? `<circle class="stop-dot" cx="${x}" cy="${y}" r="4.5"/>` : ""}`;
        return `<g class="stop ${station.boss ? "boss" : ""} ${status} ${isNext ? "next" : ""}" data-station="${station.id}" tabindex="0" role="button"
            aria-label="${esc(line.name)}: ${esc(station.name)}${station.boss ? ", incident terminus" : ""}, ${status}">${shape}${text}${lights}</g>`;
      });
      const [rx, ry] = [geo.x(ROUNDEL_DX), geo.y];
      return `<g class="line-group ${open ? "" : "closed"}" data-line="${line.id}" style="--line:${line.color}">
          <path class="track-casing" d="${track}"/><path class="track" d="${track}"/>${lit}
          <g class="line-badge" transform="translate(${geo.x(BADGE_DX)},${geo.y})"><rect x="-34" y="-13" width="68" height="26" rx="13"/><text y="4.5">${esc(line.short || line.name)}</text></g>
          <g class="roundel" data-line-roundel="${line.id}"><circle cx="${rx}" cy="${ry}" r="27"/>${BRAND.svgImage(line.logo || "wikimedia", rx, ry, 30, "line-logo")}
            <circle class="roundel-num-bg" cx="${rx + geo.side * -20}" cy="${ry - 20}" r="11"/><text class="roundel-num" x="${rx + geo.side * -20}" y="${ry - 16}">${lineIndex + 1}</text></g>
          ${stops.join("")}
        </g>`;
    });
    const trainAt = state.at && stationLookup[state.at] ? stationPosition(state.at) : CORE_HOME;
    return `<svg class="netmap" id="netmap" viewBox="0 0 ${MAP_W} ${MAP_H}" role="group" aria-label="Network map. Each line is a part of Wikimedia infrastructure.">
        <defs>
          <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" class="map-grid"/></pattern>
        </defs>
        <rect width="${MAP_W}" height="${MAP_H}" class="map-paper"/>
        <rect width="${MAP_W}" height="${MAP_H}" fill="url(#grid)"/>
        <text class="part-label" x="34" y="42">◀ PART I · FOLLOW THE REQUEST</text>
        <text class="part-label end" x="${MAP_W - 34}" y="42">PART II · KEEPING IT RUNNING ▶</text>
        <g class="core">
          <rect x="${CORE_X - 32}" y="${CORE_TOP}" width="64" height="${CORE_BOTTOM - CORE_TOP}" rx="32" class="core-capsule"/>
          <text class="core-label" x="${CORE_X}" y="${CORE_TOP + 38}">CORE</text>
          <circle cx="${CORE_X}" cy="${(ROW_Y[1] + ROW_Y[2]) / 2}" r="24" class="core-disc"/>${BRAND.svgImage("wikimedia", CORE_X, (ROW_Y[1] + ROW_Y[2]) / 2, 38, "core-logo")}
          <text class="core-sub" x="${CORE_X}" y="${CORE_BOTTOM + 26}">eqiad · codfw</text>
        </g>
        ${groups.join("")}
        <g class="train" id="train" transform="translate(${trainAt[0]},${trainAt[1]})" aria-hidden="true">
          <g class="train-body"><rect x="-19" y="-36" width="38" height="24" rx="8"/>${BRAND.svgImage("wikipedia", 0, -24, 18, "")}<path d="M-5,-12 L0,-6 L5,-12"/></g>
        </g>
      </svg>`;
  }

  // The departure board above the map: the next departure, or the station you point at.
  function departureHtml(stationId, isNext) {
    const info = stationLookup[stationId];
    if (!info) return `<div class="dep-main"><span class="dep-label">Next departure</span>${flapHtml("ALL LINES CLEARED", "dep-text")}</div>`;
    const { station, line, lineIndex, stationIndex } = info;
    const status = stationStatus(station);
    const r = record(station.id);
    const prev = stationIndex ? line.stations[stationIndex - 1] : null;
    const why = status !== "locked" ? "" : !isLineOpen(lineIndex) ? `Opens after the ${LINES[lineIndex - 1].name}` : station.boss ? "Opens when the line's stations are cleared" : `Opens after ${prev.name}`;
    const state = status === "locked" ? `${ICONS.icon("lock")} ${esc(why)}` : r && r.tier ? `<span class="insp-lights">${[0, 1, 2].map((i) => `<i class="${r.tier > i ? "on" : ""}"></i>`).join("")}</span> best ${Math.round(r.ratio * 100)}% hit` : "not ridden yet";
    const where = station.boss ? `incident ${esc(station.incident.date)}` : `<code>${esc(station.host || "")}</code>`;
    const reading = (GUIDE.stations[station.id] || []).slice(0, 2);
    const button = isNext ? `Board <kbd>Enter</kbd>` : status === "locked" ? "Locked" : status === "cleared" ? "Ride again" : "Ride";
    return `<span class="dep-num">${lineIndex + 1}</span>
      <div class="dep-main">
        <span class="dep-label">${isNext ? "Next departure" : "Selected"} · ${esc(line.name)} · ${esc(line.theme)}</span>
        ${flapHtml(station.name.toUpperCase().slice(0, 30), "dep-text")}
        <div class="dep-meta"><span>${where}</span><span>${state}</span>${reading.map((item) => `<a class="read-chip ${isRead(item.url) ? "read" : ""}" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" title="${esc(item.why)}">${BRAND.img("wikitech", "", "")}${esc(item.title)}</a>`).join("")}</div>
      </div>
      <button class="btn primary" data-ride="${station.id}" ${status === "locked" ? "disabled" : ""}>${button}</button>`;
  }

  function renderMap() {
    run = null;
    stopMythTimer();
    keyHandler = null;
    const next = nextStation();
    const nextInfo = next ? stationLookup[next.id] : null;
    app.innerHTML = `
      ${hud("map")}
      <main class="map-screen">
        <div class="departure" id="departure" style="--line:${nextInfo ? nextInfo.line.color : "var(--ok)"}">${departureHtml(next ? next.id : null, true)}</div>
        <div class="map-frame">${mapSvg(next)}</div>
        <div class="map-help"><span><i class="key-dot open"></i>Open</span><span><i class="key-dot cleared"></i>Cleared</span><span><i class="key-dot locked"></i>Locked</span><span><i class="key-sq"></i>Incident</span><span class="map-tip">Point at a station to see it on the board. Click it to ride. <kbd>Enter</kbd> boards the next departure.</span></div>
        <section class="line-cards">${LINES.map((line, i) => lineCard(line, i)).join("")}</section>
      </main>`;
    bindHud();
    runFlaps(app.querySelector(".departure"));
    const svg = document.getElementById("netmap");
    const focusLine = (lineId) => {
      if (!svg || !svg.classList) return;
      svg.classList.toggle("focusing", !!lineId);
      svg.querySelectorAll(".line-group").forEach((g) => g.classList.toggle("focus", g.dataset.line === lineId));
    };
    const board = document.getElementById("departure");
    let shown = next ? next.id : null;
    const bindBoard = () => {
      const ride = board.querySelector("[data-ride]");
      if (ride) ride.onclick = () => travelTo(ride.dataset.ride);
    };
    const inspect = (stationId) => {
      focusLine(stationLookup[stationId].line.id);
      if (shown === stationId) return;
      shown = stationId;
      board.innerHTML = departureHtml(stationId, !!next && next.id === stationId);
      if (board.style && board.style.setProperty) board.style.setProperty("--line", stationLookup[stationId].line.color);
      bindBoard();
    };
    bindBoard();
    if (svg) svg.onmouseleave = () => next && inspect(next.id);
    app.querySelectorAll(".stop").forEach((el) => {
      const station = stationLookup[el.dataset.station].station;
      el.onmouseenter = () => inspect(station.id);
      el.onfocus = () => inspect(station.id);
      el.onmouseleave = () => focusLine(null);
      el.onblur = () => focusLine(null);
      const go = () => (isStationOpen(station) ? travelTo(station.id) : inspect(station.id));
      el.onclick = go;
      el.onkeydown = (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          go();
        }
      };
    });
    app.querySelectorAll(".line-card").forEach((card) => {
      card.onmouseenter = () => focusLine(card.dataset.line);
      card.onmouseleave = () => focusLine(null);
    });
    app.querySelectorAll("[data-open-station]").forEach((el) => (el.onclick = () => travelTo(el.dataset.openStation)));
    keyHandler = (event) => {
      if (event.key === "Enter" && next && !(event.target && event.target.closest && event.target.closest(".stop, button, a"))) {
        event.preventDefault();
        travelTo(next.id);
      }
    };
  }

  function lineCard(line, lineIndex) {
    const open = isLineOpen(lineIndex);
    const cleared = line.stations.filter((st) => isCleared(st.id)).length;
    return `<article class="line-card ${open ? "" : "locked"}" data-line="${line.id}" style="--line:${line.color}">
        <header><span class="line-num">${lineIndex + 1}</span><div><h2>${esc(line.name)}</h2><small>${esc(line.theme)}</small></div>${BRAND.img(line.logo || "wikimedia", "line-card-logo", "")}</header>
        <ol class="line-stops">${line.stations
          .map((st) => {
            const status = stationStatus(st);
            return `<li class="${status} ${st.boss ? "boss" : ""}"><button ${status !== "locked" ? `data-open-station="${st.id}"` : "disabled"} title="${esc(st.name)}"><i></i><span>${esc(st.name)}</span></button></li>`;
          })
          .join("")}</ol>
        <footer><span class="line-progress">${cleared}/${line.stations.length}</span> ${open ? (cleared === line.stations.length ? "Line cleared" : "stations cleared") : `Opens after the ${esc(LINES[lineIndex - 1].name)}`}</footer>
      </article>`;
  }

  // Move the train along the tracks, then open the station.
  function travelTo(stationId) {
    const train = document.getElementById("train");
    const path = travelPath(state.at, stationId);
    const done = () => openStation(stationId);
    if (!train || FX.reducedMotion() || typeof window.requestAnimationFrame !== "function" || path.length < 2) return done();
    keyHandler = null;
    FX.play("depart");
    const lengths = [];
    let total = 0;
    for (let i = 1; i < path.length; i++) {
      const len = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
      lengths.push(len);
      total += len;
    }
    const duration = Math.min(1600, Math.max(450, total * 1.3));
    const start = performance.now();
    train.classList.add("moving");
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      let distance = eased * total;
      let i = 0;
      while (i < lengths.length - 1 && distance > lengths[i]) {
        distance -= lengths[i];
        i++;
      }
      const ratio = lengths[i] ? Math.min(1, distance / lengths[i]) : 1;
      const x = path[i][0] + (path[i + 1][0] - path[i][0]) * ratio;
      const y = path[i][1] + (path[i + 1][1] - path[i][1]) * ratio;
      train.setAttribute("transform", `translate(${x.toFixed(1)},${y.toFixed(1)})`);
      if (t < 1) window.requestAnimationFrame(tick);
      else setTimeout(done, 180);
    };
    window.requestAnimationFrame(tick);
  }

  // ------------------------------------------------------------ station flow

  function openStation(stationId) {
    const { station, line } = stationLookup[stationId];
    if (!isStationOpen(station)) return;
    state.at = stationId;
    saveState();
    run = { stationId, station, line, index: 0, results: [], requests: 0, streak: 0, finished: false };
    if (!station.boss) return renderBriefing();
    const key = station.id + ":intro";
    const intro = state.seen[key] ? [] : station.intro || [];
    state.seen[key] = true;
    saveState();
    announce(intro, renderIncidentCover);
  }

  // The platform briefing: what this station is about, and what to read on Wikitech.
  function renderBriefing() {
    const { station, line } = run;
    const r = record(station.id);
    const counts = {};
    station.challenges.forEach((c) => (counts[c.type] = (counts[c.type] || 0) + 1));
    const intro = (station.intro || []).map((l) => `<p>${glossify(md(l.text))}</p>`).join("") || `<p>${esc(line.theme)}</p>`;
    FX.play("chime");
    app.innerHTML = `
      ${hud("map")}
      <main class="briefing-screen" style="--line:${line.color}">
        <div class="station-sign">
          <span class="sign-line">${esc(line.name)}</span>
          <h1>${esc(station.name)}</h1>
          <span class="sign-host">${esc(station.host || "")}</span>
        </div>
        <div class="briefing">
          <article class="card briefing-main">
            <span class="eyebrow">📢 Platform briefing</span>
            ${intro}
            <h3>On this platform</h3>
            <ul class="practice">${Object.entries(counts).map(([type, n]) => `<li>${ICONS.icon(TYPE_ICONS[type] || "list")}${TYPE_LABELS[type]}${n > 1 ? ` <b>×${n}</b>` : ""}</li>`).join("")}</ul>
            ${r && r.tier ? `<p class="brief-best">Your best: ${Math.round(r.ratio * 100)}% hit ratio, ${formatNumber(r.best)} requests.</p>` : ""}
            <div class="brief-actions"><button class="btn primary" id="brief-start">Start <kbd>Enter</kbd></button><button class="btn ghost" data-action="map">← Network</button></div>
          </article>
          <aside>${readingHtml(GUIDE.stations[station.id], "Read on Wikitech")}<p class="reading-note">Reading first is optional. Every answer also links to its source.</p></aside>
        </div>
      </main>`;
    bindHud();
    document.getElementById("brief-start").onclick = renderChallenge;
    document.getElementById("brief-start").focus({ preventScroll: true });
    keyHandler = (event) => {
      if (event.key === "Enter" && !(event.target && event.target.closest && event.target.closest("a, button:not(#brief-start)"))) {
        event.preventDefault();
        renderChallenge();
      }
    };
  }

  function prepareView(challenge) {
    const view = { challenge, answered: false };
    if (challenge.type === "signal") view.order = shuffled([...challenge.options.keys()]);
    if (challenge.type === "route") {
      view.pool = shuffled([...challenge.hops.map((text, i) => ({ text, hop: i })), ...(challenge.decoys || []).map((text) => ({ text, hop: -1 }))]);
      view.picked = [];
    }
    if (challenge.type === "host") view.site = null;
    if (challenge.type === "host") view.roleOrder = shuffled([...challenge.roles.keys()]);
    if (challenge.type === "myth") {
      view.items = shuffled([...challenge.statements.keys()]);
      view.position = 0;
      view.answers = [];
    }
    if (challenge.type === "timeline") {
      do view.order = shuffled([...challenge.events.keys()]);
      while (view.order.every((v, i) => v === i));
    }
    if (challenge.type === "actions") {
      view.order = shuffled([...challenge.options.keys()]);
      view.chosen = new Set();
    }
    return view;
  }

  function renderChallenge() {
    stopMythTimer();
    const challenge = run.station.challenges[run.index];
    run.view = prepareView(challenge);
    drawStation();
  }

  function stopsStrip() {
    return run.station.challenges
      .map((_, i) => {
        const result = run.results[i];
        const cls = result ? (result.fraction >= 1 ? "good" : result.fraction > 0 ? "part" : "bad") : i === run.index ? "now" : "";
        return `<span class="strip-stop ${cls}"><i></i></span>`;
      })
      .join('<span class="strip-rail"></span>');
  }

  function drawStation() {
    const { station, line } = run;
    const { challenge } = run.view;
    app.innerHTML = `
      ${hud("map")}
      <main class="station-screen ${station.boss ? "boss-screen" : ""}" style="--line:${line.color}">
        <div class="station-sign">
          <span class="sign-line">${esc(line.name)}</span>
          <h1>${esc(station.name)}</h1>
          <span class="sign-host">${station.boss ? "Incident report" : esc(station.host || "")}</span>
        </div>
        <div class="station-strip"><button class="btn ghost small" data-action="map">← Network</button><div class="strip">${stopsStrip()}</div><span class="run-requests"><small>this run</small><b id="run-requests">${formatNumber(run.requests)}</b></span></div>
        <article class="card" id="card">
          <div class="card-top"><span class="type-chip">${ICONS.icon(TYPE_ICONS[challenge.type] || "list")}${TYPE_LABELS[challenge.type]}</span><span class="card-count">${run.index + 1} / ${station.challenges.length}</span><span class="tier" title="Difficulty ${challenge.difficulty} of 5">${"▮".repeat(challenge.difficulty)}<i>${"▮".repeat(5 - challenge.difficulty)}</i></span></div>
          <div class="card-body" id="card-body"></div>
        </article>
        <section id="feedback"></section>
      </main>`;
    bindHud();
    const body = document.getElementById("card-body");
    ({ signal: drawSignal, route: drawRoute, host: drawHost, review: drawReview, myth: drawMyth, timeline: drawTimeline, actions: drawActions })[challenge.type](body);
  }

  // ---- signal (multiple choice)

  function drawSignal(body) {
    const { challenge, order } = run.view;
    body.innerHTML = `
      <p class="prompt">${md(challenge.prompt)}</p>
      <div class="platforms">${order.map((optionIndex, shown) => `<button class="platform" data-shown="${shown}"><span class="plat-letter">${"ABCD"[shown]}</span><span>${md(challenge.options[optionIndex])}</span></button>`).join("")}</div>`;
    body.querySelectorAll(".platform").forEach((el) => (el.onclick = () => answerSignal(Number(el.dataset.shown))));
    keyHandler = (event) => {
      if (nextKey(event)) return;
      const index = "1234".indexOf(event.key) >= 0 ? Number(event.key) - 1 : "abcd".indexOf(event.key.toLowerCase());
      if (!run.view.answered && index >= 0 && index < order.length) answerSignal(index);
    };
  }

  function answerSignal(shown) {
    if (run.view.answered) return;
    const { challenge, order } = run.view;
    const correctShown = order.indexOf(challenge.answer);
    app.querySelectorAll(".platform").forEach((el) => {
      const i = Number(el.dataset.shown);
      el.disabled = true;
      if (i === correctShown) el.classList.add("correct");
      else if (i === shown) el.classList.add("wrong");
    });
    resolve(shown === correctShown ? 1 : 0, shown === correctShown ? "Signal clear." : "Signal failure.");
  }

  // ---- route (put the hops of a request in order, with decoys)

  function drawRoute(body) {
    const { challenge } = run.view;
    body.innerHTML = `
      <p class="prompt">${md(challenge.prompt)}</p>
      <div class="route-track" id="route-track"></div>
      <p class="hint">Click the stops in order. Not every stop belongs on this route.</p>
      <div class="route-pool" id="route-pool"></div>
      <div class="route-actions"><button class="btn small" id="route-undo">Undo</button><button class="btn small ghost" id="route-clear">Clear</button><button class="btn primary" id="route-go">Depart <kbd>Enter</kbd></button></div>`;
    drawRouteParts();
    body.querySelector("#route-undo").onclick = () => {
      run.view.picked.pop();
      drawRouteParts();
    };
    body.querySelector("#route-clear").onclick = () => {
      run.view.picked = [];
      drawRouteParts();
    };
    body.querySelector("#route-go").onclick = answerRoute;
    keyHandler = (event) => {
      if (nextKey(event)) return;
      if (event.key === "Enter" && !run.view.answered) {
        event.preventDefault();
        answerRoute();
      }
      if (event.key === "Backspace" && !run.view.answered) {
        run.view.picked.pop();
        drawRouteParts();
      }
    };
  }

  function drawRouteParts() {
    const { pool, picked, answered, challenge } = run.view;
    const track = document.getElementById("route-track");
    const poolNode = document.getElementById("route-pool");
    if (!track || !poolNode) return;
    const shown = answered ? challenge.hops.map((text, hop) => ({ text, hop })) : picked.map((i) => pool[i]);
    track.innerHTML = `<span class="route-start">${esc(challenge.from || "Reader")}</span>` +
      shown
        .map((item, position) => {
          let cls = "";
          if (answered) {
            const playerItem = picked[position] !== undefined ? pool[picked[position]] : null;
            cls = playerItem && playerItem.hop === position ? "good" : "bad";
          }
          return `<span class="route-hop ${cls}"><i>${position + 1}</i>${md(item.text)}</span>`;
        })
        .join("") +
      (answered ? "" : `<span class="route-hop ghost"><i>${picked.length + 1}</i>…</span>`);
    poolNode.innerHTML = pool
      .map((item, i) => `<button class="route-chip ${picked.includes(i) ? "used" : ""} ${answered && item.hop < 0 ? "decoy" : ""}" data-chip="${i}" ${picked.includes(i) || answered ? "disabled" : ""}>${md(item.text)}</button>`)
      .join("");
    poolNode.querySelectorAll("[data-chip]").forEach((el) => {
      el.onclick = () => {
        run.view.picked.push(Number(el.dataset.chip));
        FX.play("tick");
        drawRouteParts();
      };
    });
  }

  function answerRoute() {
    if (run.view.answered) return;
    const { pool, picked, challenge } = run.view;
    if (!picked.length) return;
    const hops = picked.map((i) => pool[i].hop);
    const inPlace = hops.filter((hop, position) => hop === position).length;
    const decoys = hops.filter((hop) => hop < 0).length;
    const exact = inPlace === challenge.hops.length && hops.length === challenge.hops.length;
    const share = inPlace / challenge.hops.length;
    const fraction = exact ? 1 : share >= 0.6 && decoys === 0 ? 0.5 : 0;
    run.view.answered = true;
    drawRouteParts();
    document.querySelector(".route-actions").remove();
    resolve(fraction, exact ? "Route correct. The request arrives." : `${inPlace} of ${challenge.hops.length} stops in the right place${decoys ? `, ${decoys} wrong stop${decoys > 1 ? "s" : ""}` : ""}.`);
  }

  // ---- host (decode a hostname: site and role)

  function drawHost(body) {
    const { challenge, roleOrder } = run.view;
    body.innerHTML = `
      <p class="prompt">${md(challenge.prompt || "A host shows up in an alert. Read its label.")}</p>
      <div class="server-unit"><span class="leds"><i></i><i></i><i></i></span><span class="label-tape">${esc(challenge.hostname)}</span><span class="vents"></span></div>
      <h3 class="ask">Where is it?</h3>
      <div class="site-grid">${SITES.map((site) => `<button class="site-chip" data-site="${site}"><b>${site}</b><small>${esc(SITE_INFO[site])}</small></button>`).join("")}</div>
      <h3 class="ask">What does it do?</h3>
      <div class="platforms compact">${roleOrder.map((roleIndex, shown) => `<button class="platform" data-role="${roleIndex}"><span class="plat-letter">${"ABCD"[shown]}</span><span>${md(challenge.roles[roleIndex])}</span></button>`).join("")}</div>`;
    body.querySelectorAll(".site-chip").forEach((el) => {
      el.onclick = () => {
        if (run.view.answered) return;
        run.view.site = el.dataset.site;
        FX.play("tick");
        body.querySelectorAll(".site-chip").forEach((b) => b.classList.toggle("on", b === el));
      };
    });
    body.querySelectorAll("[data-role]").forEach((el) => {
      el.onclick = () => {
        if (run.view.answered) return;
        if (!run.view.site) {
          const grid = body.querySelector(".site-grid");
          grid.classList.remove("nudge");
          void grid.offsetWidth;
          grid.classList.add("nudge");
          return;
        }
        answerHost(Number(el.dataset.role));
      };
    });
    keyHandler = nextKey;
  }

  function answerHost(roleIndex) {
    if (run.view.answered) return;
    const { challenge, site } = run.view;
    const siteOk = site === challenge.site;
    const roleOk = roleIndex === challenge.answer;
    app.querySelectorAll(".site-chip").forEach((el) => {
      el.disabled = true;
      if (el.dataset.site === challenge.site) el.classList.add("correct");
      else if (el.dataset.site === site) el.classList.add("wrong");
    });
    app.querySelectorAll("[data-role]").forEach((el) => {
      el.disabled = true;
      const i = Number(el.dataset.role);
      if (i === challenge.answer) el.classList.add("correct");
      else if (i === roleIndex) el.classList.add("wrong");
    });
    const fraction = siteOk && roleOk ? 1 : siteOk || roleOk ? 0.5 : 0;
    resolve(fraction, siteOk && roleOk ? "Label read correctly." : siteOk ? "Right site, wrong role." : roleOk ? "Right role, wrong site." : "Wrong site and wrong role.");
  }

  // ---- review (Gerrit-style patch: +2 or find the bad line)

  function drawReview(body) {
    const { challenge } = run.view;
    body.innerHTML = `
      <p class="prompt">${md(challenge.prompt)}</p>
      <div class="patch">
        <div class="patch-head">${ICONS.icon("branch")}<span class="patch-repo">${esc(challenge.repo || "operations/puppet")}</span><span class="patch-file">${esc(challenge.file)}</span></div>
        <div class="patch-lines">${challenge.lines
          .map((line, i) => {
            const kind = line[0] === "+" ? "add" : line[0] === "-" ? "del" : "ctx";
            return `<button class="patch-line ${kind}" data-line="${i}"><span class="ln">${i + 1}</span><span class="mark">${kind === "add" ? "+" : kind === "del" ? "−" : " "}</span><span class="src">${esc(line.slice(1)) || " "}</span></button>`;
          })
          .join("")}</div>
      </div>
      <div class="review-actions"><span class="hint">Click the line that would break production, or approve the patch.</span><button class="btn approve" id="approve">Code-Review +2</button></div>`;
    body.querySelectorAll(".patch-line").forEach((el) => (el.onclick = () => answerReview(Number(el.dataset.line))));
    body.querySelector("#approve").onclick = () => answerReview("ok");
    keyHandler = nextKey;
  }

  function answerReview(choice) {
    if (run.view.answered) return;
    const { challenge } = run.view;
    const correct = choice === challenge.answer;
    app.querySelectorAll(".patch-line").forEach((el) => {
      el.disabled = true;
      const i = Number(el.dataset.line);
      if (i === challenge.answer) el.classList.add("correct");
      else if (i === choice) el.classList.add("wrong");
    });
    const approve = document.getElementById("approve");
    approve.disabled = true;
    if (challenge.answer === "ok") approve.classList.add(choice === "ok" ? "correct" : "missed");
    else if (choice === "ok") approve.classList.add("wrong");
    resolve(correct ? 1 : 0, correct ? (challenge.answer === "ok" ? "Approved. The patch is safe." : "Good catch. Code-Review −1.") : challenge.answer === "ok" ? "That line is fine. The patch was safe to merge." : choice === "ok" ? "You approved a patch that breaks production." : `The problem is on line ${challenge.answer + 1}.`);
  }

  // ---- myth (rapid-fire true or false with a timer)

  function stopMythTimer() {
    if (mythTimer) clearInterval(mythTimer);
    mythTimer = null;
  }

  function drawMyth(body) {
    const { challenge, items, position } = run.view;
    if (position >= items.length) return finishMyth(body);
    const statement = challenge.statements[items[position]];
    body.innerHTML = `
      <p class="prompt">${md(challenge.prompt || "Runbook or myth? Answer before the timer runs out.")}</p>
      <div class="myth-count">${items.map((_, i) => `<i class="${i < position ? (run.view.answers[i] ? "good" : "bad") : i === position ? "now" : ""}"></i>`).join("")}</div>
      <blockquote class="myth-card" id="myth-card">${md(statement.text)}</blockquote>
      <div class="myth-timer"><span id="myth-bar"></span></div>
      <div class="myth-buttons"><button class="btn myth-btn myth" data-truth="false"><kbd>←</kbd> Myth</button><button class="btn myth-btn runbook" data-truth="true">Runbook <kbd>→</kbd></button></div>`;
    body.querySelectorAll("[data-truth]").forEach((el) => (el.onclick = () => answerMyth(el.dataset.truth === "true")));
    keyHandler = (event) => {
      if (nextKey(event)) return;
      if (event.key === "ArrowLeft" || event.key.toLowerCase() === "m") answerMyth(false);
      if (event.key === "ArrowRight" || event.key.toLowerCase() === "r") answerMyth(true);
    };
    stopMythTimer();
    const started = Date.now();
    const bar = document.getElementById("myth-bar");
    mythTimer = setInterval(() => {
      const left = 1 - (Date.now() - started) / (MYTH_SECONDS * 1000);
      if (bar && bar.style) bar.style.width = `${Math.max(0, left) * 100}%`;
      if (left <= 0) answerMyth(null);
    }, 100);
  }

  function answerMyth(truth) {
    if (run.view.answered) return;
    stopMythTimer();
    const { challenge, items, position } = run.view;
    const statement = challenge.statements[items[position]];
    const correct = truth === statement.truth;
    run.view.answers.push(correct);
    FX.play(correct ? "tick" : "wrong");
    const card = document.getElementById("myth-card");
    if (card && card.classList) card.classList.add(correct ? "good" : "bad");
    run.view.position++;
    setTimeout(() => {
      if (run && run.view && !run.view.answered) drawMyth(document.getElementById("card-body"));
    }, FX.reducedMotion() ? 0 : 380);
    if (FX.reducedMotion()) return;
  }

  function finishMyth(body) {
    const { challenge, items, answers } = run.view;
    const right = answers.filter(Boolean).length;
    body.innerHTML = `
      <p class="prompt">${md(challenge.prompt || "Runbook or myth?")}</p>
      <ul class="myth-review">${items
        .map((index, i) => {
          const s = challenge.statements[index];
          return `<li class="${answers[i] ? "good" : "bad"}"><span class="verdict-tag ${s.truth ? "runbook" : "myth"}">${s.truth ? "Runbook" : "Myth"}</span><div><p>${md(s.text)}</p><small>${md(s.why)}</small></div></li>`;
        })
        .join("")}</ul>`;
    const fraction = right / items.length;
    resolve(fraction >= 1 ? 1 : fraction, `${right} of ${items.length} right.`);
  }

  // ---- timeline (boss: order the events of the incident)

  function drawTimeline(body) {
    body.innerHTML = `<p class="prompt">${md(run.view.challenge.prompt)}</p><ol class="timeline" id="timeline"></ol><button class="btn primary" id="timeline-go">File the timeline <kbd>Enter</kbd></button>`;
    drawTimelineList();
    body.querySelector("#timeline-go").onclick = answerTimeline;
    keyHandler = (event) => {
      if (nextKey(event)) return;
      if (event.key === "Enter" && !run.view.answered) {
        event.preventDefault();
        answerTimeline();
      }
    };
  }

  function drawTimelineList() {
    const { challenge, order, answered } = run.view;
    const list = document.getElementById("timeline");
    if (!list) return;
    list.innerHTML = order
      .map((eventIndex, position) => {
        const event = challenge.events[eventIndex];
        const cls = answered ? (eventIndex === position ? "good" : "bad") : "";
        return `<li class="tl-item ${cls}" draggable="${!answered}" data-pos="${position}">
          <span class="tl-time">${answered ? esc(event.time) : "??:??"}</span>
          <span class="tl-text">${md(event.text)}</span>
          ${answered ? (eventIndex === position ? "" : `<em class="tl-should">→ #${eventIndex + 1}</em>`) : `<span class="tl-move"><button data-move="-1" aria-label="Earlier" ${position === 0 ? "disabled" : ""}>▲</button><button data-move="1" aria-label="Later" ${position === order.length - 1 ? "disabled" : ""}>▼</button></span>`}
        </li>`;
      })
      .join("");
    if (answered) return;
    list.querySelectorAll("[data-move]").forEach((button) => {
      button.onclick = () => {
        const from = Number(button.closest("li").dataset.pos);
        moveTimeline(from, from + Number(button.dataset.move));
      };
    });
    let dragFrom = null;
    list.querySelectorAll(".tl-item").forEach((item) => {
      item.ondragstart = () => (dragFrom = Number(item.dataset.pos));
      item.ondragover = (event) => event.preventDefault();
      item.ondrop = (event) => {
        event.preventDefault();
        if (dragFrom !== null) moveTimeline(dragFrom, Number(item.dataset.pos));
        dragFrom = null;
      };
    });
  }

  function moveTimeline(from, to) {
    const { order } = run.view;
    if (to < 0 || to >= order.length || from === to) return;
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    FX.play("tick");
    drawTimelineList();
  }

  function answerTimeline() {
    if (run.view.answered) return;
    const { order } = run.view;
    const right = order.filter((v, i) => v === i).length;
    const share = right / order.length;
    run.view.answered = true;
    drawTimelineList();
    const go = document.getElementById("timeline-go");
    if (go) go.remove();
    resolve(share >= 1 ? 1 : share >= 0.6 ? 0.5 : 0, `${right} of ${order.length} events in the right place.`);
  }

  // ---- actions (boss: choose the follow-ups)

  function drawActions(body) {
    const { challenge, order } = run.view;
    body.innerHTML = `
      <p class="prompt">${md(challenge.prompt)}</p>
      <p class="hint">Choose ${challenge.correct.length}.</p>
      <div class="actions-list">${order.map((i) => `<button class="action-item" data-action-item="${i}" aria-pressed="false"><span class="checkbox"></span><span>${md(challenge.options[i])}</span></button>`).join("")}</div>
      <button class="btn primary" id="actions-go">File the follow-ups <kbd>Enter</kbd></button>`;
    body.querySelectorAll("[data-action-item]").forEach((el) => {
      el.onclick = () => {
        if (run.view.answered) return;
        const i = Number(el.dataset.actionItem);
        const chosen = run.view.chosen;
        if (chosen.has(i)) chosen.delete(i);
        else if (chosen.size < challenge.correct.length) chosen.add(i);
        FX.play("tick");
        body.querySelectorAll("[data-action-item]").forEach((b) => {
          const on = chosen.has(Number(b.dataset.actionItem));
          b.classList.toggle("on", on);
          b.setAttribute("aria-pressed", on);
        });
      };
    });
    body.querySelector("#actions-go").onclick = answerActions;
    keyHandler = (event) => {
      if (nextKey(event)) return;
      if (event.key === "Enter" && !run.view.answered) {
        event.preventDefault();
        answerActions();
      }
    };
  }

  function answerActions() {
    if (run.view.answered) return;
    const { challenge, chosen } = run.view;
    if (!chosen.size) return;
    const hits = [...chosen].filter((i) => challenge.correct.includes(i)).length;
    const misses = chosen.size - hits;
    const fraction = Math.max(0, (hits - misses) / challenge.correct.length);
    app.querySelectorAll("[data-action-item]").forEach((el) => {
      el.disabled = true;
      const i = Number(el.dataset.actionItem);
      if (challenge.correct.includes(i)) el.classList.add("correct");
      else if (chosen.has(i)) el.classList.add("wrong");
    });
    const go = document.getElementById("actions-go");
    if (go) go.remove();
    resolve(fraction >= 1 ? 1 : fraction >= 0.5 ? 0.5 : 0, `${hits} of ${challenge.correct.length} follow-ups match the report.`);
  }

  // ---- scoring and feedback

  function nextKey(event) {
    if (event.key === "Enter" && run && run.view && run.view.answered) {
      event.preventDefault();
      nextChallenge();
      return true;
    }
    return false;
  }

  function resolve(fraction, verdict) {
    const { challenge } = run.view;
    run.view.answered = true;
    stopMythTimer();
    const express = run.streak >= EXPRESS_STREAK && fraction >= 1;
    const earned = Math.round(REQUESTS_PER_TIER * challenge.difficulty * fraction * (express ? EXPRESS_BONUS : 1));
    if (fraction >= 1) run.streak++;
    else if (fraction === 0) run.streak = 0;
    state.bestStreak = Math.max(state.bestStreak || 0, run.streak);
    const before = run.requests;
    run.requests += earned;
    run.results[run.index] = { fraction, earned, verdict };
    saveState();
    const kind = fraction >= 1 ? "good" : fraction > 0 ? "part" : "bad";
    FX.play(fraction >= 1 ? "correct" : fraction > 0 ? "partial" : "wrong");
    const card = document.getElementById("card");
    if (card && card.classList) {
      card.classList.remove("flash-good", "flash-part", "flash-bad");
      void card.offsetWidth;
      card.classList.add("flash-" + kind);
    }
    animateCount(document.getElementById("run-requests"), before, run.requests, 700);
    const stops = app.querySelectorAll(".strip-stop");
    if (stops[run.index]) stops[run.index].className = "strip-stop " + kind;
    const isLast = run.index === run.station.challenges.length - 1;
    const feedback = document.getElementById("feedback");
    feedback.innerHTML = `
      <div class="announce ${kind}">
        <div class="announce-head"><span class="announce-verdict">${fraction >= 1 ? "✔" : fraction > 0 ? "◐" : "✘"} ${esc(verdict)}</span>
          <span class="announce-gain">+${formatNumber(earned)} requests${express ? ` <em class="express">Express ×${EXPRESS_BONUS}</em>` : ""}</span></div>
        <p>${glossify(md(challenge.explain))}</p>
        ${sourceHtml(challenge.source)}
        <button class="btn primary" id="next">${isLast ? (run.station.boss ? "Close the report" : "Arrive at the station") : "Next"} <kbd>Enter</kbd></button>
      </div>`;
    const next = document.getElementById("next");
    next.onclick = nextChallenge;
    next.focus({ preventScroll: true });
    if (typeof feedback.scrollIntoView === "function") feedback.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function nextChallenge() {
    if (!run || !run.view.answered) return;
    if (run.index < run.station.challenges.length - 1) {
      run.index++;
      renderChallenge();
      if (typeof window.scrollTo === "function") window.scrollTo({ top: 0, behavior: "smooth" });
    } else finishStation();
  }

  function finishStation() {
    run.finished = true;
    keyHandler = null;
    const { station, line } = run;
    const ratio = run.results.reduce((sum, r) => sum + r.fraction, 0) / run.results.length;
    const tier = ratio >= 0.9 ? 3 : ratio >= 0.7 ? 2 : ratio >= 0.5 ? 1 : 0;
    const previous = record(station.id) || { tier: 0, best: 0, ratio: 0, attempts: 0 };
    const firstClear = tier >= 1 && previous.tier < 1;
    const gain = Math.max(0, run.requests - previous.best);
    state.stations[station.id] = {
      tier: Math.max(previous.tier, tier),
      best: Math.max(previous.best, run.requests),
      ratio: Math.max(previous.ratio || 0, ratio),
      attempts: (previous.attempts || 0) + 1,
    };
    saveState();
    const lineDone = isLineDone(line);
    const lineIndex = LINES.indexOf(line);
    const nextLine = lineDone && station.boss ? LINES[lineIndex + 1] : null;
    const outro = tier >= 1 ? station.outro || [] : [];
    const show = () => renderArrival({ station, line, ratio, tier, firstClear, gain, nextLine, lineDone });
    announce(outro, show);
  }

  function renderArrival({ station, line, ratio, tier, firstClear, gain, nextLine, lineDone }) {
    const pct = Math.round(ratio * 100);
    const unlockedDojo = DOJO.filter((d) => d.line === line.id && firstClear && isDojoOpen(d));
    app.innerHTML = `
      ${hud("map")}
      <main class="arrival-screen" style="--line:${line.color}">
        <div class="arrival-sign ${tier ? "hit" : "miss"}">
          <span class="sign-line">${esc(line.name)}</span>
          <h1>${esc(station.name)}</h1>
          <div class="hit-gauge" style="--pct:${pct}"><div><b id="hit-pct">${pct}%</b><small>${tier ? "cache HIT ratio" : "cache MISS"}</small></div></div>
          <div class="lamps" aria-label="${tier} of 3 signals">${[0, 1, 2].map((i) => `<i class="${i < tier ? "on" : ""}" style="animation-delay:${0.4 + i * 0.3}s"></i>`).join("")}</div>
          <p class="arrival-summary">${tier ? (station.boss ? "Incident report filed. Status: <b>final</b>." : "Station cleared.") : "You need a hit ratio of 50% to clear the station. Read the explanations and ride again."}
            ${formatNumber(run.requests)} requests this run${gain ? ` · <b>+${formatNumber(gain)}</b> to your total` : ""}.</p>
        </div>
        ${firstClear ? `<div class="rack-install" aria-live="polite"><div class="mini-rack"><div class="mini-unit" style="--line:${line.color}"><span class="leds"><i></i><i></i></span><span>${esc(station.boss ? "IR · " + station.incident.date : station.host)}</span></div></div><p><b>${station.boss ? "Incident report shelved" : "Server racked"}</b> · ${rackedCount()}/${totalStations()}U in your rack</p></div>` : ""}
        ${unlockedDojo.length ? `<div class="unlock-note">${ICONS.icon("terminal")} New bastion session: <b>${esc(unlockedDojo[0].title)}</b></div>` : ""}
        ${nextLine ? `<div class="unlock-note line" style="--line:${nextLine.color}">${BRAND.img(nextLine.logo || "wikimedia", "", "")} <span>Now boarding: <b>${esc(nextLine.name)}</b> · ${esc(nextLine.theme)}</span></div>` : ""}
        ${lineDone && station.boss && !nextLine ? `<div class="unlock-note gold">🏁 Every line cleared. The Core is yours.</div>` : ""}
        ${reviewHtml(station)}
        ${readingHtml(GUIDE.stations[station.id], station.boss ? "Keep reading" : "Keep reading on Wikitech")}
        <div class="arrival-actions">
          <button class="btn primary" id="to-map">Back to the network <kbd>Enter</kbd></button>
          <button class="btn" id="retry">Ride again</button>
          ${unlockedDojo.length ? `<button class="btn" id="to-bastion">${ICONS.icon("terminal")} Open the bastion</button>` : ""}
        </div>
      </main>`;
    bindHud();
    FX.play(tier ? "fanfare" : "wrong");
    if (firstClear) setTimeout(() => FX.play("rack"), 900);
    if (tier === 3 || (station.boss && tier)) confetti(station.boss ? 120 : 70);
    document.getElementById("to-map").onclick = renderMap;
    document.getElementById("retry").onclick = () => openStation(station.id);
    const toBastion = document.getElementById("to-bastion");
    if (toBastion) toBastion.onclick = renderBastion;
    keyHandler = (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        renderMap();
      }
    };
  }

  // A list of every challenge of the run, with the key point and the source.
  function challengeTitle(c) {
    if (c.type === "host") return `Read the label: ${c.hostname}`;
    if (c.type === "myth") return "Runbook or myth";
    return (c.prompt || TYPE_LABELS[c.type]).replace(/[`*]/g, "");
  }

  function firstSentence(text) {
    const match = /^(.+?[.!?])(\s|$)/.exec(text);
    return match ? match[1] : text;
  }

  function reviewHtml(station) {
    if (!run || !run.results.length) return "";
    return `<section class="review">
        <h3>What you learned</h3>
        <ol>${station.challenges
          .map((c, i) => {
            const result = run.results[i] || { fraction: 0 };
            const kind = result.fraction >= 1 ? "good" : result.fraction > 0 ? "part" : "bad";
            const title = challengeTitle(c);
            return `<li class="${kind}"><span class="review-mark">${kind === "good" ? "✔" : kind === "part" ? "◐" : "✘"}</span>
              <div><b>${esc(title.length > 110 ? title.slice(0, 107) + "…" : title)}</b>
              <p>${glossify(md(kind === "good" ? firstSentence(c.explain) : c.explain))}</p>
              <a class="mini-source ${isRead(c.source.url) ? "read" : ""}" href="${esc(c.source.url)}" target="_blank" rel="noopener noreferrer">${BRAND.img("wikitech", "", "")}${esc(c.source.title)} ↗</a></div></li>`;
          })
          .join("")}</ol>
      </section>`;
  }

  function confetti(count) {
    if (FX.reducedMotion() || !document.body) return;
    const colors = LINES.map((l) => l.color).concat(["#990000", "#339966", "#006699"]);
    const layer = document.createElement("div");
    layer.className = "confetti";
    layer.setAttribute("aria-hidden", "true");
    let html = "";
    for (let i = 0; i < count; i++) {
      const style = `left:${(Math.random() * 100).toFixed(1)}%;--drift:${((Math.random() - 0.5) * 260).toFixed(0)}px;--spin:${((Math.random() - 0.5) * 1080).toFixed(0)}deg;animation-delay:${(Math.random() * 0.4).toFixed(2)}s;animation-duration:${(1.8 + Math.random()).toFixed(2)}s`;
      html += i % 9 === 8 ? `<img src="${BRAND.url(["wikipedia", "wikimedia", "mediawiki", "wikitech"][i % 4])}" alt="" style="${style}"/>` : `<i style="${style};background:${colors[i % colors.length]}"></i>`;
    }
    layer.innerHTML = html;
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 3600);
  }

  // ---- boss: the incident cover page

  function renderIncidentCover() {
    const { station, line } = run;
    const incident = station.incident;
    app.innerHTML = `
      ${hud("map")}
      <main class="incident-screen" style="--line:${line.color}">
        <article class="ir-doc">
          <div class="ir-banner">${BRAND.img("wikitech", "", "")}<span>Wikitech · Incidents</span><span class="ir-status">status: reconstructing</span></div>
          <h1>${esc(incident.title)}</h1>
          <table class="scorecard"><tbody>
            <tr><th>Date</th><td>${esc(incident.date)}</td></tr>
            <tr><th>Duration</th><td>${esc(incident.duration)}</td></tr>
            <tr><th>Impact</th><td>${md(incident.impact)}</td></tr>
            ${incident.detected ? `<tr><th>Detected by</th><td>${md(incident.detected)}</td></tr>` : ""}
          </tbody></table>
          <p class="ir-brief">${md(incident.brief)}</p>
          <p class="ir-task">Your job: rebuild the report. ${station.challenges.length} sections: ${station.challenges.map((c) => TYPE_LABELS[c.type].toLowerCase()).join(", ")}.</p>
          <div class="ir-actions"><button class="btn primary" id="ir-start">Start the review <kbd>Enter</kbd></button>${sourceHtml({ title: "Read the original report", url: incident.url })}</div>
          ${readingHtml(GUIDE.stations[station.id], "Background on Wikitech", true)}
        </article>
      </main>`;
    bindHud();
    FX.play("alarm");
    const start = () => renderChallenge();
    document.getElementById("ir-start").onclick = start;
    keyHandler = (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        start();
      }
    };
  }

  // ------------------------------------------------------------ rack

  function renderRack() {
    run = null;
    keyHandler = null;
    const units = [];
    let u = totalStations();
    LINES.forEach((line) => {
      line.stations.forEach((station) => {
        const r = record(station.id);
        const installed = r && r.tier >= 1;
        units.push(`<div class="rack-unit ${installed ? "installed" : "blank"} ${station.boss ? "binder" : ""}" style="--line:${line.color}">
            <span class="u-num">${u--}</span>
            ${installed
              ? `<span class="leds"><i></i><i></i><i class="${r.tier === 3 ? "" : "off"}"></i></span><span class="u-name">${esc(station.boss ? "IR " + station.incident.date : station.host)}</span><span class="u-role">${esc(station.boss ? station.incident.title : station.hostRole || station.name)}</span><span class="u-tier">${"●".repeat(r.tier)}${"○".repeat(3 - r.tier)}</span>`
              : `<span class="u-blank">${station.boss ? "incident shelf" : "blanking panel"}</span>`}
          </div>`);
      });
    });
    const dojoDone = DOJO.filter((d) => state.dojo[d.id]).length;
    app.innerHTML = `
      ${hud("rack")}
      <main class="rack-screen">
        <div class="rack-intro">
          <h1>Your rack</h1>
          <p>Each station you clear racks the server you met there. Each incident you rebuild puts its report on the shelf. Three green lights mean a hit ratio of 90% or more.</p>
          <dl class="rack-stats">
            <div><dt>Racked</dt><dd>${rackedCount()} / ${totalStations()}U</dd></div>
            <div><dt>Requests served</dt><dd>${formatNumber(totalRequests())}</dd></div>
            <div><dt>Hit ratio</dt><dd>${hitRatio() === null ? "—" : Math.round(hitRatio() * 100) + "%"}</dd></div>
            <div><dt>Best express streak</dt><dd>${state.bestStreak || 0}</dd></div>
            <div><dt>Bastion sessions</dt><dd>${dojoDone} / ${DOJO.length}</dd></div>
            <div><dt>Rank</dt><dd>${esc(rankInfo(totalRequests()).title)}</dd></div>
          </dl>
          <button class="btn ghost small" id="reset-progress">Reset all progress</button>
        </div>
        <div class="rack-cabinet"><div class="rack-top">${BRAND.img("wikimedia", "", "")}<span>rack A1 · your-dc</span></div><div class="rack-units">${units.join("")}</div><div class="rack-base"></div></div>
      </main>`;
    bindHud();
    document.getElementById("reset-progress").onclick = resetProgress;
  }

  // ------------------------------------------------------------ bastion (dojo)

  const SHELL_BUILTINS = ["help", "clear", "history", "hint", "ls", "cat", "grep", "edit", "vim", "vi", "nano", "pwd", "whoami", "echo", "objectives", "cd", "hostname"];
  const KNOWN_BINARIES = new Set(["python", "python3", "ssh", "sudo", "docker", "git", "top", "ps", "kill", "systemctl", "journalctl", "sed", "awk", "less", "tail", "head", "rm", "mv", "cp", "find", "jq", "curl", "kubectl", "helmfile", "confctl", "dbctl", "scap", "cumin", "cookbook", "mysql", "kafkacat", "kcat", "puppet", "run-puppet-agent", "toolforge", "openstack", "ceph", "mwscript-k8s", "helm"]);

  function isDojoOpen(scenario) {
    const line = LINES.find((l) => l.id === scenario.line);
    if (!line) return true;
    return line.stations.filter((s) => !s.boss).every((s) => isCleared(s.id));
  }

  function renderBastion() {
    run = null;
    dojoRun = null;
    keyHandler = null;
    const sessions = DOJO.map((scenario, i) => {
      const open = isDojoOpen(scenario);
      const line = LINES.find((l) => l.id === scenario.line) || { color: "var(--ink)", name: "" };
      const r = state.dojo[scenario.id];
      return `<button class="session ${open ? "" : "locked"}" data-session="${scenario.id}" ${open ? "" : "disabled"} style="--line:${line.color}">
          <span class="session-id">${i}:</span>
          <span class="session-main"><b>${esc(scenario.title)}</b><small>${esc(scenario.host)} · ${esc(line.name)} · tier ${scenario.difficulty}</small><span>${open ? md(scenario.teaser) : `Opens when you clear the stations of the ${esc(line.name)}.`}</span></span>
          <span class="session-state">${r ? `${"●".repeat(r.tier)}${"○".repeat(3 - r.tier)}` : open ? "attach →" : "🔒"}</span>
        </button>`;
    }).join("");
    app.innerHTML = `
      ${hud("bastion")}
      <main class="bastion-screen">
        <div class="bastion-term">
          <div class="bastion-line"><span class="ps1">you@bast1004</span>:~$ tmux list-sessions</div>
          <div class="sessions">${sessions}</div>
          <div class="bastion-line dim"># Each session drops you on a production host with a broken service. Nothing runs for real.</div>
          <div class="bastion-line dim"># Type commands, read the output, fix it, verify, and !log what you did. Type <b>help</b> inside a session.</div>
        </div>
      </main>`;
    bindHud();
    app.querySelectorAll("[data-session]").forEach((el) => {
      if (!el.disabled) el.onclick = () => openSession(el.dataset.session);
    });
  }

  function openSession(scenarioId) {
    const scenario = DOJO.find((s) => s.id === scenarioId);
    if (!scenario) return;
    dojoRun = {
      scenario,
      flags: Object.assign({}, scenario.initialState || {}),
      files: Object.assign({}, scenario.files || {}),
      budget: scenario.budget || 100,
      hintsUsed: 0,
      commandCount: 0,
      history: [],
      historyIndex: 0,
      done: new Set(),
      editing: null,
      finished: false,
      outcome: null,
      sal: [],
    };
    const line = LINES.find((l) => l.id === scenario.line) || { color: "var(--ink)" };
    app.innerHTML = `
      ${hud("bastion")}
      <main class="tmux" style="--line:${line.color}">
        <div class="tmux-panes">
          <section class="pane pane-shell"><div class="pane-title">${esc(scenario.host)} — bash</div><div class="term" id="shell-out" aria-live="polite"></div><div id="shell-bottom"></div></section>
          <section class="pane pane-ticket" id="pane-ticket"></section>
          <section class="pane pane-sal"><div class="pane-title">#wikimedia-operations</div><div class="sal" id="sal"></div></section>
        </div>
        <div class="tmux-status"><span class="tmux-session">[${esc(scenario.id)}]</span><span class="tmux-win">0:bash*</span><span class="tmux-budget" id="tmux-budget"></span><span class="tmux-host">"${esc(scenario.host)}"</span><span class="tmux-clock" id="tmux-clock"></span></div>
      </main>`;
    bindHud();
    salSay("stashbot", `you joined #wikimedia-operations. Topic: Status: up · ${scenario.title}`, "sys");
    for (const line of scenario.chatter || []) salSay(line.who, line.text);
    updateTicket();
    shellPrint(`<div class="t-narr">${md(scenario.brief)}</div>`);
    shellPrint(`<div class="t-dim"># Type <b>help</b> for the commands. Type <b>objectives</b> to see your goals. Log what you change with <b>!log message</b>.</div>`);
    drawShellInput();
    keyHandler = null;
  }

  function salSay(who, text, kind) {
    const now = new Date();
    const time = `${String(now.getUTCHours()).padStart(2, "0")}:${String(now.getUTCMinutes()).padStart(2, "0")}`;
    if (dojoRun) dojoRun.sal.push({ who, text });
    const sal = document.getElementById("sal");
    if (!sal) return;
    const html = `<div class="sal-line ${kind || ""}"><span class="sal-time">${time}</span><span class="sal-who">&lt;${esc(who)}&gt;</span><span class="sal-text">${md(text)}</span></div>`;
    if (sal.insertAdjacentHTML) sal.insertAdjacentHTML("beforeend", html);
    else sal.innerHTML += html;
    sal.scrollTop = sal.scrollHeight;
  }

  function shellPrompt() {
    return `${esc(dojoRun.scenario.user || "you")}@${esc(dojoRun.scenario.host.split(".")[0])}:${esc(dojoRun.scenario.cwd || "~")}$`;
  }

  function shellPrint(html) {
    const out = document.getElementById("shell-out");
    if (!out) return;
    if (out.insertAdjacentHTML) out.insertAdjacentHTML("beforeend", html);
    else out.innerHTML += html;
    out.scrollTop = out.scrollHeight;
  }

  function printLines(lines, kind) {
    if (!lines.length) return;
    shellPrint(lines.map((line) => `<div class="${kind === "err" ? "t-err" : "t-out"}">${esc(line) || " "}</div>`).join(""));
  }

  function drawShellInput() {
    const bottom = document.getElementById("shell-bottom");
    if (!bottom) return;
    if (dojoRun.editing) return drawEditor(bottom);
    if (dojoRun.finished) {
      bottom.innerHTML = "";
      return;
    }
    bottom.innerHTML = `<form class="shell-input" autocomplete="off"><label class="ps1" for="shell-in">${shellPrompt()}</label><input id="shell-in" type="text" spellcheck="false" autocapitalize="off" aria-label="Shell command" /></form>`;
    const input = bottom.querySelector("#shell-in");
    bottom.querySelector("form").onsubmit = (event) => {
      event.preventDefault();
      const command = input.value;
      input.value = "";
      runShellCommand(command);
    };
    input.onkeydown = (event) => {
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        const { history } = dojoRun;
        if (!history.length) return;
        dojoRun.historyIndex = Math.max(0, Math.min(history.length, dojoRun.historyIndex + (event.key === "ArrowUp" ? -1 : 1)));
        input.value = history[dojoRun.historyIndex] || "";
      } else if (event.key === "Tab") {
        event.preventDefault();
        input.value = completeCommand(input.value);
      } else if (event.key === "l" && event.ctrlKey) {
        event.preventDefault();
        document.getElementById("shell-out").innerHTML = "";
      } else if (event.key.length === 1) FX.play("key");
    };
    input.focus({ preventScroll: true });
    const out = document.getElementById("shell-out");
    if (out) out.onclick = () => input.focus({ preventScroll: true });
  }

  function completeCommand(value) {
    const words = value.split(" ");
    const prefix = words[words.length - 1];
    if (!prefix) return value;
    const vocabulary = new Set([...SHELL_BUILTINS, ...Object.keys(dojoRun.files), ...(dojoRun.scenario.vocabulary || [])]);
    const candidates = [...vocabulary].filter((word) => word.startsWith(prefix));
    if (candidates.length === 1) {
      words[words.length - 1] = candidates[0];
      return words.join(" ") + " ";
    }
    if (candidates.length > 1) {
      shellPrint(`<div class="t-dim">${candidates.map(esc).join("   ")}</div>`);
      let common = candidates[0];
      for (const c of candidates) while (!c.startsWith(common)) common = common.slice(0, -1);
      words[words.length - 1] = common;
      return words.join(" ");
    }
    return value;
  }

  function conditionHolds(when) {
    if (!when) return true;
    return Object.entries(when).every(([key, value]) => (dojoRun.flags[key] || false) === value);
  }

  function completeObjectives(ids) {
    if (!ids) return;
    for (const id of [].concat(ids)) {
      if (dojoRun.done.has(id)) continue;
      const objective = dojoRun.scenario.objectives.find((o) => o.id === id);
      if (!objective) continue;
      dojoRun.done.add(id);
      shellPrint(`<div class="t-objective">✔ Objective done: ${md(objective.text)}</div>`);
      FX.play("correct");
    }
  }

  function spendBudget(cost, note) {
    if (!cost) return;
    dojoRun.budget = Math.max(0, dojoRun.budget - cost);
    shellPrint(`<div class="t-note bad"># ${md(note || "That action hurt production.")} <b>(−${cost}% budget)</b></div>`);
    FX.play("wrong");
  }

  function runBuiltin(name, args, raw) {
    const files = dojoRun.files;
    switch (name) {
      case "help": {
        const lines = ["Built-in: help, objectives, hint, clear, history, ls, cat FILE, grep [-i] [-n] PATTERN FILE, edit FILE (also vim/nano),", "          !log MESSAGE (writes to the Server Admin Log), CMD | grep PATTERN, | head, | tail, | wc -l"];
        if (dojoRun.scenario.help) lines.push("", "On this host:", ...dojoRun.scenario.help.map((h) => "  " + h));
        return { lines };
      }
      case "objectives":
        return { lines: dojoRun.scenario.objectives.map((o) => `${dojoRun.done.has(o.id) ? "[x]" : "[ ]"} ${o.text.replace(/[`*]/g, "")}`) };
      case "hint":
        giveHint();
        return { lines: [] };
      case "clear":
        document.getElementById("shell-out").innerHTML = "";
        return { lines: [] };
      case "history":
        return { lines: dojoRun.history.map((h, i) => `${String(i + 1).padStart(4)}  ${h}`) };
      case "pwd":
        return { lines: [(dojoRun.scenario.cwd || "~").replace(/^~/, "/home/you")] };
      case "whoami":
        return { lines: [dojoRun.scenario.user || "you"] };
      case "hostname":
        return { lines: [dojoRun.scenario.host] };
      case "cd":
        return { lines: [`# This session keeps you in ${dojoRun.scenario.cwd || "~"}. Give paths to commands instead.`] };
      case "echo":
        return { lines: [args.join(" ").replace(/^["']|["']$/g, "")] };
      case "ls":
        return { lines: [Object.keys(files).sort().join("  ")] };
      case "cat": {
        if (!args.length) return { lines: ["cat: missing file operand"], kind: "err" };
        const lines = [];
        const complete = [];
        for (const file of args) {
          if (!(file in files)) return { lines: [`cat: ${file}: No such file or directory`], kind: "err" };
          lines.push(...files[file].replace(/\n$/, "").split("\n"));
          if (dojoRun.scenario.onRead && dojoRun.scenario.onRead[file]) complete.push(dojoRun.scenario.onRead[file]);
        }
        return { lines, complete };
      }
      case "grep": {
        const flags = args.filter((a) => a.startsWith("-"));
        const rest = args.filter((a) => !a.startsWith("-"));
        const [pattern, file] = [rest[0], rest[1]];
        if (!pattern || !file) return { lines: ["usage: grep [-i] [-n] PATTERN FILE"], kind: "err" };
        if (!(file in files)) return { lines: [`grep: ${file}: No such file or directory`], kind: "err" };
        const onRead = dojoRun.scenario.onRead && dojoRun.scenario.onRead[file];
        return { lines: grepLines(files[file].split("\n"), pattern.replace(/^["']|["']$/g, ""), flags.join("")), complete: onRead || undefined };
      }
      case "edit":
      case "vim":
      case "vi":
      case "nano": {
        const file = args[0];
        if (!file) return { lines: [`${name}: give a file name`], kind: "err" };
        if (!(file in files)) return { lines: [`${name}: ${file}: no such file in this session`], kind: "err" };
        dojoRun.editing = file;
        drawShellInput();
        return { lines: [] };
      }
      case "!log": {
        const message = raw.replace(/^!log\s*/, "");
        if (!message) return { lines: ["!log: give a message, for example: !log depooled cp3066 T123456"], kind: "err" };
        salSay(dojoRun.scenario.user || "you", `!log ${message}`, "log");
        salSay("stashbot", "Logged the message at https://wikitech.wikimedia.org/wiki/Server_Admin_Log", "bot");
        dojoRun.flags.logged = true;
        let matched = null;
        for (const rule of dojoRun.scenario.logRules || []) {
          if (new RegExp(rule.match, "i").test(message) && conditionHolds(rule.when)) {
            matched = rule;
            break;
          }
        }
        if (matched) return { lines: [], complete: matched.complete, note: matched.note };
        return { lines: [] };
      }
      default:
        return null;
    }
  }

  function grepLines(lines, pattern, flags) {
    let matcher;
    try {
      matcher = new RegExp(pattern, flags.includes("i") ? "i" : "");
    } catch (e) {
      const needle = flags.includes("i") ? pattern.toLowerCase() : pattern;
      matcher = { test: (line) => (flags.includes("i") ? line.toLowerCase() : line).includes(needle) };
    }
    const invert = flags.includes("v");
    return lines
      .map((line, i) => [line, i])
      .filter(([line]) => matcher.test(line) !== invert)
      .map(([line, i]) => (flags.includes("n") ? `${i + 1}:${line}` : line));
  }

  // The first scenario command that matches, or null.
  // With pipeline true, only entries that script a pipe (their pattern contains "\\|") match.
  function scenarioCommand(command, pipeline) {
    if (command.startsWith("!log")) return null;
    for (const entry of dojoRun.scenario.commands) {
      if (pipeline && !entry.match.includes("\\|")) continue;
      let matcher;
      try {
        matcher = new RegExp(entry.match);
      } catch (e) {
        continue;
      }
      if (!matcher.test(command) || !conditionHolds(entry.when)) continue;
      if (entry.set) Object.assign(dojoRun.flags, entry.set);
      const output = typeof entry.output === "string" ? entry.output.split("\n") : entry.output || [];
      return { lines: output, kind: entry.error ? "err" : "out", complete: entry.complete, cost: entry.cost, note: entry.note, chatter: entry.chatter };
    }
    return null;
  }

  function evaluateCommand(command) {
    const [name, ...args] = command.split(" ");
    const scenario = dojoRun.scenario;
    const scripted = scenarioCommand(command);
    if (scripted) return scripted;
    const builtin = runBuiltin(name, args, command);
    if (builtin) return builtin;
    if (scenario.usage && scenario.usage[name]) return { lines: [].concat(scenario.usage[name]), kind: "err" };
    if (KNOWN_BINARIES.has(name)) return { lines: [`${name}: that does not do anything useful in this session. Type help to see what you can use.`], kind: "err" };
    return { lines: [`bash: ${name}: command not found`], kind: "err" };
  }

  function runShellCommand(raw) {
    if (!dojoRun || dojoRun.finished || dojoRun.editing) return;
    const command = raw.trim().replace(/\s+/g, " ");
    shellPrint(`<div class="t-cmd"><span class="ps1">${shellPrompt()}</span> ${esc(raw)}</div>`);
    if (!command) return;
    dojoRun.history.push(command);
    dojoRun.historyIndex = dojoRun.history.length;
    dojoRun.commandCount++;
    // A scenario can script a whole pipeline, such as "kubectl get jobs | wc -l".
    const whole = command.includes(" | ") ? scenarioCommand(command, true) : null;
    const [left, ...pipes] = whole ? [command] : command.split(" | ");
    const result = whole || evaluateCommand(left);
    let lines = result.lines;
    for (const pipe of pipes) {
      const [tool, ...pipeArgs] = pipe.split(" ");
      const count = Number((pipeArgs.join(" ").match(/-n ?(\d+)|-(\d+)/) || [])[1] || (pipeArgs.join(" ").match(/-(\d+)/) || [])[1] || 10);
      if (tool === "grep") {
        const flags = pipeArgs.filter((a) => a.startsWith("-")).join("");
        const pattern = pipeArgs.filter((a) => !a.startsWith("-")).join(" ").replace(/^["']|["']$/g, "");
        lines = grepLines(lines, pattern, flags);
      } else if (tool === "head") lines = lines.slice(0, count);
      else if (tool === "tail") lines = lines.slice(-count);
      else if (tool === "wc" && pipeArgs[0] === "-l") lines = [String(lines.length)];
      else {
        lines = [`bash: ${tool}: pipes into ${tool} are not supported here (grep, head, tail and wc -l are)`];
        result.kind = "err";
      }
    }
    printLines(lines, result.kind);
    if (result.cost) spendBudget(result.cost, result.note);
    else if (result.note) shellPrint(`<div class="t-note good"># ${md(result.note)}</div>`);
    for (const line of result.chatter || []) salSay(line.who, line.text);
    completeObjectives(result.complete);
    afterShellStep();
  }

  function shellWriteFile(file, text) {
    dojoRun.files[file] = text;
    dojoRun.editing = null;
    shellPrint(`<div class="t-dim">"${esc(file)}" ${text.split("\n").length}L written</div>`);
    for (const rule of dojoRun.scenario.fileRules || []) {
      if (rule.file !== file) continue;
      let passes;
      try {
        passes = new RegExp(rule.test, "m").test(text) && !(rule.not && new RegExp(rule.not, "m").test(text));
      } catch (e) {
        passes = false;
      }
      if (passes) {
        if (rule.set) Object.assign(dojoRun.flags, rule.set);
        if (rule.note) shellPrint(`<div class="t-note good"># ${md(rule.note)}</div>`);
        completeObjectives(rule.complete);
      } else if (rule.unset) Object.assign(dojoRun.flags, rule.unset);
    }
    drawShellInput();
    afterShellStep();
  }

  function drawEditor(bottom) {
    const file = dojoRun.editing;
    bottom.innerHTML = `
      <div class="shell-editor">
        <div class="editor-bar">-- INSERT -- <b>${esc(file)}</b><span class="editor-keys"><kbd>Ctrl</kbd>+<kbd>S</kbd> save · <kbd>Esc</kbd> cancel</span></div>
        <textarea id="editor-text" spellcheck="false" aria-label="Contents of ${esc(file)}">${esc(dojoRun.files[file])}</textarea>
        <div class="editor-actions"><button class="btn primary small" id="editor-save">:wq</button><button class="btn small" id="editor-cancel">:q!</button></div>
      </div>`;
    const textarea = bottom.querySelector("#editor-text");
    const save = () => shellWriteFile(file, textarea.value);
    const cancel = () => {
      dojoRun.editing = null;
      shellPrint(`<div class="t-dim">Edit of "${esc(file)}" cancelled. No changes written.</div>`);
      drawShellInput();
    };
    bottom.querySelector("#editor-save").onclick = save;
    bottom.querySelector("#editor-cancel").onclick = cancel;
    textarea.onkeydown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "s") {
        event.preventDefault();
        save();
      } else if (event.key === "Escape") {
        event.preventDefault();
        cancel();
      } else if (event.key === "Tab") {
        event.preventDefault();
        const start = textarea.selectionStart;
        textarea.value = textarea.value.slice(0, start) + "  " + textarea.value.slice(textarea.selectionEnd);
        textarea.selectionStart = textarea.selectionEnd = start + 2;
      }
    };
    textarea.focus({ preventScroll: true });
  }

  function giveHint() {
    const hints = dojoRun.scenario.hints || [];
    if (dojoRun.hintsUsed >= hints.length) {
      shellPrint(`<div class="t-dim"># No more hints. Use "Show solution" if you are stuck.</div>`);
      return;
    }
    const hint = hints[dojoRun.hintsUsed];
    dojoRun.hintsUsed++;
    shellPrint(`<div class="t-hint">💡 Hint ${dojoRun.hintsUsed}/${hints.length}: ${md(hint)}</div>`);
    updateTicket();
  }

  function sessionRequests() {
    const { scenario, budget, hintsUsed } = dojoRun;
    return Math.round(4000 * scenario.difficulty * (budget / 100) * Math.max(0.4, 1 - HINT_PENALTY * hintsUsed));
  }

  function afterShellStep() {
    if (!dojoRun || dojoRun.finished) return;
    if (dojoRun.budget <= 0) return finishSession("breached");
    if (dojoRun.scenario.objectives.every((o) => dojoRun.done.has(o.id))) return finishSession("solved");
    updateTicket();
  }

  function updateTicket() {
    const pane = document.getElementById("pane-ticket");
    const budgetNode = document.getElementById("tmux-budget");
    const clock = document.getElementById("tmux-clock");
    if (!dojoRun) return;
    const { scenario, budget } = dojoRun;
    if (budgetNode) {
      budgetNode.textContent = `budget ${budget}%`;
      budgetNode.className = "tmux-budget " + (budget > 66 ? "ok" : budget > 33 ? "meh" : "off");
    }
    if (clock) clock.textContent = `${dojoRun.commandCount} cmds`;
    if (!pane || dojoRun.finished) return;
    const hintsLeft = (scenario.hints || []).length - dojoRun.hintsUsed;
    pane.innerHTML = `
      <div class="pane-title">${esc(scenario.task || "T000000")} — ticket</div>
      <div class="ticket">
        <h2>${esc(scenario.title)}</h2>
        <p>${md(scenario.brief)}</p>
        <h3>Objectives</h3>
        <ul class="objectives">${scenario.objectives.map((o) => `<li class="${dojoRun.done.has(o.id) ? "done" : ""}"><span class="check">${dojoRun.done.has(o.id) ? "✔" : ""}</span>${md(o.text)}</li>`).join("")}</ul>
        <div class="ticket-buttons">
          <button class="btn small" id="dojo-hint" ${hintsLeft ? "" : "disabled"}>💡 Hint (${hintsLeft} left)</button>
          <button class="btn ghost small" id="dojo-solution">Show solution</button>
        </div>
        ${readingHtml(GUIDE.bastion[scenario.id], "Runbooks on Wikitech", true)}
      </div>`;
    pane.querySelector("#dojo-hint").onclick = () => {
      giveHint();
      const input = document.getElementById("shell-in");
      if (input) input.focus({ preventScroll: true });
    };
    pane.querySelector("#dojo-solution").onclick = () => ask("Show the solution?", "This ends the attempt with no lights.", "Show it", "Keep trying", () => finishSession("gave-up"));
  }

  function finishSession(outcome) {
    const { scenario } = dojoRun;
    dojoRun.finished = true;
    dojoRun.outcome = outcome;
    let tier = 0;
    let requests = 0;
    if (outcome === "solved") {
      tier = dojoRun.budget >= 80 && dojoRun.hintsUsed === 0 ? 3 : dojoRun.budget >= 50 && dojoRun.hintsUsed <= 1 ? 2 : 1;
      requests = sessionRequests();
      const previous = state.dojo[scenario.id] || { tier: 0, best: 0, attempts: 0 };
      state.dojo[scenario.id] = { tier: Math.max(previous.tier, tier), best: Math.max(previous.best, requests), attempts: previous.attempts + 1 };
      saveState();
      FX.play("fanfare");
      confetti(tier === 3 ? 100 : 50);
      salSay("icinga-wm", `RECOVERY - ${scenario.recovery || "service is OK"}`, "ok");
      shellPrint(`<div class="t-final">✔ Service healthy. ${dojoRun.commandCount} commands, ${dojoRun.budget}% budget left.</div>`);
    } else if (outcome === "breached") {
      salSay("icinga-wm", `PROBLEM - ${scenario.recovery || "service"} is CRITICAL`, "bad");
      shellPrint(`<div class="t-final bad">✘ The error budget is gone. Read the solution, then try again.</div>`);
    } else {
      shellPrint(`<div class="t-final bad"># Solution walkthrough:</div>`);
      for (const step of scenario.solution || []) {
        shellPrint(typeof step === "string"
          ? `<div class="t-cmd"><span class="ps1">${shellPrompt()}</span> ${esc(step)}</div>`
          : `<div class="t-dim"># edit ${esc(step.edit)}: ${step.replace.map(([from, to]) => `${esc(from)} → ${esc(to)}`).join("; ")}</div>`);
      }
    }
    drawShellInput();
    updateTicket();
    const pane = document.getElementById("pane-ticket");
    if (pane) {
      pane.innerHTML = `
        <div class="pane-title">${esc(scenario.task || "T000000")} — ${outcome === "solved" ? "Resolved" : "Open"}</div>
        <div class="ticket result">
          <div class="lamps" aria-label="${tier} of 3 lights">${[0, 1, 2].map((i) => `<i class="${i < tier ? "on" : ""}" style="animation-delay:${0.2 + i * 0.25}s"></i>`).join("")}</div>
          <p><b>${outcome === "solved" ? `+${formatNumber(requests)} requests` : outcome === "breached" ? "Error budget gone" : "Solution shown"}</b> · ${dojoRun.commandCount} commands · ${dojoRun.hintsUsed} hints · ${dojoRun.budget}% budget</p>
          <p>${glossify(md(scenario.explain))}</p>
          ${sourceHtml(scenario.source)}
          ${readingHtml(GUIDE.bastion[scenario.id], "Read more on Wikitech", true)}
          <div class="ticket-buttons"><button class="btn primary small" id="dojo-back">Detach</button><button class="btn small" id="dojo-retry">Retry</button></div>
        </div>`;
      pane.querySelector("#dojo-back").onclick = renderBastion;
      pane.querySelector("#dojo-retry").onclick = () => openSession(scenario.id);
    }
  }

  // ------------------------------------------------------------ field guide

  function renderGuide() {
    run = null;
    keyHandler = null;
    const urls = allGuideUrls();
    const readCount = urls.filter(isRead).length;
    const glossary = (GUIDE.glossary || []).slice().sort((a, b) => a.term.localeCompare(b.term, "en", { sensitivity: "base" }));
    app.innerHTML = `
      ${hud("guide")}
      <main class="guide-screen">
        <header class="guide-head">
          <div><h1>${BRAND.img("wikitech", "guide-logo", "")} Field guide</h1>
            <p>Every page this game is built on, line by line. The game teaches the outline; Wikitech has the detail. Pages you open get a tick.</p></div>
          <div class="guide-meter"><b>${readCount}</b><span>of ${urls.length} pages read</span><div class="bar"><i style="width:${urls.length ? (readCount / urls.length) * 100 : 0}%"></i></div></div>
        </header>
        <nav class="guide-jump" aria-label="Lines">${LINES.map((l, i) => `<a href="#g-${l.id}" style="--line:${l.color}"><span>${i + 1}</span>${esc(l.name)}</a>`).join("")}<a href="#g-glossary" class="gl">A–Z Glossary</a></nav>
        ${LINES.map((line, lineIndex) => `
          <section class="guide-line" id="g-${line.id}" style="--line:${line.color}">
            <header><span class="line-num">${lineIndex + 1}</span><div><h2>${esc(line.name)}</h2><small>${esc(line.theme)}</small></div>${BRAND.img(line.logo || "wikimedia", "line-card-logo", "")}</header>
            ${readingHtml(GUIDE.lines[line.id], "Start here")}
            <div class="guide-stations">${line.stations.map((st) => {
              const r = record(st.id);
              const sources = [...new Map(st.challenges.map((c) => [c.source.url, c.source])).values()].filter((src) => !(GUIDE.stations[st.id] || []).some((x) => x.url === src.url));
              return `<article class="guide-station ${st.boss ? "boss" : ""}">
                <h3>${st.boss ? "⚠ " : ""}${esc(st.name)} <span class="insp-lights">${[0, 1, 2].map((i) => `<i class="${r && r.tier > i ? "on" : ""}"></i>`).join("")}</span></h3>
                ${st.boss ? `<a class="mini-source ${isRead(st.incident.url) ? "read" : ""}" href="${esc(st.incident.url)}" target="_blank" rel="noopener noreferrer">${BRAND.img("wikitech", "", "")}Incident report: ${esc(st.incident.title)} ↗</a>` : ""}
                ${readingHtml(GUIDE.stations[st.id], "Reading", true)}
                ${sources.length ? `<p class="also">Also used: ${sources.map((src) => `<a class="${isRead(src.url) ? "read" : ""}" href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">${esc(src.title)}</a>`).join(", ")}</p>` : ""}
              </article>`;
            }).join("")}
            ${DOJO.filter((d) => d.line === line.id).map((d) => `<article class="guide-station bastion"><h3>${ICONS.icon("terminal")} Bastion: ${esc(d.title)}</h3>${readingHtml(GUIDE.bastion[d.id], "Runbooks", true)}</article>`).join("")}
            </div>
          </section>`).join("")}
        <section class="glossary" id="g-glossary">
          <header><h2>Glossary</h2><input type="search" id="gloss-filter" placeholder="Filter terms" aria-label="Filter glossary terms"/></header>
          <dl>${glossary.map((g) => `<div class="gloss-entry" data-text="${esc((g.term + " " + g.def).toLowerCase())}"><dt>${esc(g.term)}</dt><dd>${esc(g.def)} <a class="${isRead(g.url) ? "read" : ""}" href="${esc(g.url)}" target="_blank" rel="noopener noreferrer">${esc(g.title)} ↗</a></dd></div>`).join("")}</dl>
        </section>
      </main>`;
    bindHud();
    const filter = document.getElementById("gloss-filter");
    filter.oninput = () => {
      const q = filter.value.trim().toLowerCase();
      app.querySelectorAll(".gloss-entry").forEach((el) => (el.hidden = !!q && !el.dataset.text.includes(q)));
    };
  }

  // ------------------------------------------------------------ boot

  function boot() {
    if (!LINES.length) {
      app.innerHTML = '<p class="fatal">No lines found. Check the script tags in index.html.</p>';
      return;
    }
    renderTitle();
  }

  boot();
})();
