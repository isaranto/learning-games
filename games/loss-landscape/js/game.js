// Loss Landscape: game engine and UI.
// The engine reads chapters from window.LL_CHAPTERS.
// It keeps progress in localStorage only. It sends no data off the device.
(function () {
  "use strict";

  const STORAGE_KEY = "losslandscape.v1";
  const MAX_COMBO_STEPS = 5;
  const COMBO_STEP_BONUS = 0.1;

  const REGIONS = {
    theory: { name: "Theory Peaks", track: "ML & LLM theory", color: "var(--theory)" },
    data: { name: "Drift Marsh", track: "MLOps & data", color: "var(--data)" },
    infra: { name: "GPU Foundry", track: "Serving & infra", color: "var(--infra)" },
    liftwing: { name: "Lift Wing Citadel", track: "WMF / Lift Wing", color: "var(--liftwing)" },
    boss: { name: "Incident", track: "Incident response", color: "var(--boss)" },
  };

  const RANKS = [
    { xp: 0, title: "Intern" },
    { xp: 300, title: "Junior MLE" },
    { xp: 900, title: "MLE" },
    { xp: 2000, title: "Senior MLE" },
    { xp: 3500, title: "Staff MLE" },
    { xp: 5500, title: "Principal MLE" },
    { xp: 8000, title: "Distinguished Engineer" },
  ];

  const ICONS = window.LL_ICONS || { icon: () => "", iconBody: () => "" };
  const BRAND = window.LL_BRAND || { img: () => "", url: () => "", svgImage: () => "", forUrl: () => null, label: () => "", sisters: [] };
  const FX = window.LL_FX || { startAmbient() {}, setTint() {}, burst() {}, play() {}, setMuted() {}, isMuted: () => true };
  const REGION_ICONS = { theory: "neural", data: "database", infra: "gpu", liftwing: "helm", boss: "bell" };
  const TYPE_ICONS = { mcq: "list", estimate: "ruler", bug: "bug", order: "steps", incident: "bell" };
  const STACK_ICONS = [
    ["helm", "Helm and Kubernetes"],
    ["container", "Containers and KServe"],
    ["gpu", "GPUs"],
    ["neural", "Models"],
    ["stream", "Event streams and Kafka"],
    ["database", "Data Lake"],
    ["bucket", "Swift object storage"],
    ["branch", "Gerrit and Git"],
    ["chart", "Grafana and Prometheus"],
  ];

  // One visual theme per chapter, by chapter position. A content pack can set "icon" to override the icon.
  const CHAPTER_THEMES = [
    { id: "valley", icon: "helm", tint: "var(--liftwing)", props: ["book", "puzzle", "pencil", "history", "globe", "diff"] },
    { id: "peaks", icon: "gpu", tint: "var(--theory)", props: ["gpu", "server", "neural", "attention", "container", "flask"] },
    { id: "observatory", icon: "scales", tint: "var(--data)", props: ["scales", "ruler", "chart", "shield", "book", "quote"] },
    { id: "rivers", icon: "stream", tint: "var(--liftwing)", props: ["stream", "database", "bucket", "branch", "terminal", "globe"] },
    { id: "fortress", icon: "shield", tint: "var(--boss)", props: ["shield", "gauge", "bell", "chart", "helm", "container"] },
    { id: "space", icon: "telescope", tint: "var(--theory)", props: ["telescope", "robot", "search", "graph", "book", "puzzle"] },
  ];
  const PROP_POSITIONS = [[60, 70], [940, 70], [42, 320], [958, 320], [60, 586], [962, 588]];
  // Wikimedia project logos that float over each chapter map, like landmarks.
  const CHAPTER_LANDMARKS = [
    ["wikipedia", "wikidata", "commons"],
    ["mediawiki", "wikitech", "wiktionary"],
    ["wikidata", "wikisource", "wikiquote"],
    ["commons", "wikibooks", "wikivoyage"],
    ["wikitech", "meta", "wikiversity"],
    ["wikipedia", "wikispecies", "wikidata"],
  ];
  const LANDMARK_POSITIONS = [[140, 300], [860, 300], [360, 566]];

  function chapterTheme(chapterIndex) {
    return CHAPTER_THEMES[chapterIndex % CHAPTER_THEMES.length];
  }

  function chapterIcon(chapterIndex) {
    return chapters[chapterIndex].icon || chapterTheme(chapterIndex).icon;
  }

  // Draw an icon inside an SVG at the center (x, y) with the given size.
  function svgIcon(name, x, y, size, className) {
    const scale = size / 24;
    return `<g class="${className || ""}" transform="translate(${x - size / 2},${y - size / 2}) scale(${scale})"><g fill="none" stroke="currentColor" stroke-width="${(1.75 / scale).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">${ICONS.iconBody(name)}</g></g>`;
  }

  const PORTRAITS = {
    Ada: `<svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="32" class="av-bg"/>
        <circle cx="32" cy="12" r="6.5" class="av-hair"/>
        <path class="av-hair" d="M15 36c0-14 7-21 17-21s17 7 17 21c0 6-2 10-4 12V31c0-6-6-9.5-13-9.5S19 25 19 31v17c-2-2-4-6-4-12z"/>
        <path class="av-shirt" d="M11 64c2-10 10-14.5 21-14.5S51 54 53 64z"/>
        <path class="av-collar" d="M26 50l6 6 6-6"/>
        <ellipse cx="32" cy="35" rx="11.5" ry="13.5" class="av-skin"/>
        <circle cx="27" cy="34" r="3.6" class="av-line"/><circle cx="37" cy="34" r="3.6" class="av-line"/><path class="av-line" d="M30.6 34h2.8"/>
        <path class="av-line" d="M28 41.5q4 3 8 0"/>
        <path class="av-headset" d="M18.5 33a13.5 13.5 0 0 1 27 0"/>
        <rect x="15.5" y="31" width="5" height="8.5" rx="2.2" class="av-headset-ear"/>
        <path class="av-headset" d="M18 39.5q1.5 6.5 9 6"/>
      </svg>`,
  };

  function portraitFor(who) {
    if (PORTRAITS[who]) return PORTRAITS[who];
    if (who === "SYSTEM") return BRAND.img("wikitech", "portrait-logo", "") || ICONS.icon("terminal");
    return esc(who[0]);
  }

  // The engine places a level by its region when the level has no "pos".
  const REGION_POSITIONS = {
    theory: { x: 230, y: 150 },
    data: { x: 230, y: 440 },
    infra: { x: 770, y: 150 },
    liftwing: { x: 770, y: 440 },
    boss: { x: 500, y: 295 },
  };

  // Penalty, in base XP, for a wrong answer at each bet. With these values a higher bet
  // pays off only when the player is right often enough: ×2 above 50%, ×3 above 75%.
  const WRONG_BET_PENALTY = { 1: 0, 2: 1, 3: 4 };

  const WAGERS = [
    { value: 1, label: "Hunch", hint: "×1 · no penalty" },
    { value: 2, label: "Fairly sure", hint: "×2 · lose 1× base if wrong" },
    { value: 3, label: "Certain", hint: "×3 · lose 4× base if wrong" },
  ];

  const ACHIEVEMENTS = {
    "first-clear": { icon: "🗺️", title: "Cartographer", desc: "Clear your first region." },
    "perfect-level": { icon: "⭐", title: "No Notes", desc: "Get 3 stars on a level." },
    "high-roller": { icon: "🎲", title: "High Roller", desc: "Win 5 bets at ×3." },
    "overconfident": { icon: "🫠", title: "Dunning–Kruger", desc: "Lose a ×3 bet." },
    "streak-7": { icon: "🔥", title: "Converged", desc: "Answer 7 in a row correctly." },
    "zero-downtime": { icon: "🛡️", title: "Zero Downtime", desc: "Finish an incident with ≥ 80% error budget left." },
    "chapter-1": { icon: "🧯", title: "First Responder", desc: "Finish Chapter 1." },
    "chapter-3": { icon: "🧭", title: "Halfway Down", desc: "Finish Chapter 3." },
    "global-minimum": { icon: "🏔️", title: "Global Minimum", desc: "Finish every chapter." },
  };

  const TYPE_LABELS = { mcq: "Multiple choice", estimate: "Fermi estimate", bug: "Spot the bug", order: "Order the steps", incident: "Incident" };
  const WAGERED_TYPES = new Set(["mcq", "estimate", "bug", "order"]);

  const chapters = window.LL_CHAPTERS || [];
  const dojoScenarios = window.LL_DOJO || [];
  const levelLookup = {};
  chapters.forEach((chapter, chapterIndex) =>
    chapter.levels.forEach((level) => {
      if (!level.pos) level.pos = REGION_POSITIONS[level.region];
      levelLookup[level.id] = { level, chapter, chapterIndex };
    }),
  );

  const THEME_KEY = "losslandscape.theme";
  const THEMES = [
    { id: "auto", icon: "◐", label: "Auto theme" },
    { id: "light", icon: "☀", label: "Light theme" },
    { id: "dark", icon: "☾", label: "Dark theme" },
  ];

  const LOGOMARK = `<svg class="logomark" viewBox="0 0 32 32" aria-hidden="true">
      <path class="logomark-curve" d="M3 5 C 7 27, 12 27, 16 19 S 24 9, 29 26" />
      <circle class="logomark-dot" cx="11.6" cy="23.4" r="3.2" />
    </svg>`;

  const app = document.getElementById("app");
  const overlay = document.getElementById("overlay");
  const toastStack = document.getElementById("toasts");

  // ---------------------------------------------------------------- state

  function freshState() {
    return {
      version: 1,
      started: false,
      levels: {},
      streak: 0,
      bestStreak: 0,
      highRollerWins: 0,
      stats: { tracks: {}, wager: { 1: { n: 0, c: 0 }, 2: { n: 0, c: 0 }, 3: { n: 0, c: 0 } } },
      achievements: {},
      seenDialogs: {},
      dojo: {},
      chapterIndex: 0,
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.version === 1) return Object.assign(freshState(), parsed);
      }
    } catch (e) {
      /* Storage is not available. The game runs without saved progress. */
    }
    return freshState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      /* Storage is not available. Progress lasts for this session only. */
    }
  }

  let state = loadState();
  let themeId = "auto";
  try {
    themeId = localStorage.getItem(THEME_KEY) || "auto";
  } catch (e) {
    /* Storage is not available. Use the system theme. */
  }
  applyTheme(themeId);

  function applyTheme(id) {
    if (id === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", id);
  }

  function cycleTheme() {
    const index = THEMES.findIndex((t) => t.id === themeId);
    themeId = THEMES[(index + 1) % THEMES.length].id;
    try {
      localStorage.setItem(THEME_KEY, themeId);
    } catch (e) {
      /* Storage is not available. The theme lasts for this page only. */
    }
    applyTheme(themeId);
    const theme = THEMES.find((t) => t.id === themeId);
    app.querySelectorAll('[data-action="theme"]').forEach((el) => {
      el.textContent = theme.icon;
      el.title = theme.label + " (click to change)";
      el.setAttribute("aria-label", el.title);
    });
  }
  let run = null;
  let dojoRun = null;
  let keyHandler = null;
  let dialogKeyHandler = null;

  // ---------------------------------------------------------------- helpers

  function esc(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  function md(text) {
    return esc(text)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  }

  function shuffledIndexes(count) {
    const indexes = [...Array(count).keys()];
    for (let i = indexes.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indexes[i], indexes[j]] = [indexes[j], indexes[i]];
    }
    return indexes;
  }

  function totalXp() {
    const levelXp = Object.values(state.levels).reduce((sum, record) => sum + (record.bestXp || 0), 0);
    return levelXp + Object.values(state.dojo || {}).reduce((sum, record) => sum + (record.bestXp || 0), 0);
  }

  function rankInfo(xp) {
    let index = 0;
    RANKS.forEach((rank, i) => {
      if (xp >= rank.xp) index = i;
    });
    const rank = RANKS[index];
    const nextRank = RANKS[index + 1];
    const progress = nextRank ? (xp - rank.xp) / (nextRank.xp - rank.xp) : 1;
    return { title: rank.title, next: nextRank, progress: Math.max(0, Math.min(1, progress)) };
  }

  function isPassed(levelId) {
    const record = state.levels[levelId];
    return !!(record && record.stars >= 1);
  }

  function isChapterDone(chapter) {
    return chapter.levels.every((level) => isPassed(level.id));
  }

  function isChapterUnlocked(chapterIndex) {
    return chapterIndex === 0 || isChapterDone(chapters[chapterIndex - 1]);
  }

  function isUnlocked(level) {
    return isChapterUnlocked(levelLookup[level.id].chapterIndex) && level.requires.every(isPassed);
  }

  function currentChapterIndex() {
    const index = Math.min(state.chapterIndex || 0, chapters.length - 1);
    return isChapterUnlocked(index) ? index : 0;
  }

  function starsText(count) {
    return "★".repeat(count) + "☆".repeat(3 - count);
  }

  function difficultyPips(difficulty) {
    return "●".repeat(difficulty) + "○".repeat(5 - difficulty);
  }

  function toast(html, kind) {
    const node = document.createElement("div");
    node.className = "toast " + (kind || "");
    node.innerHTML = html;
    toastStack.appendChild(node);
    setTimeout(() => node.classList.add("leaving"), 3200);
    setTimeout(() => node.remove(), 3700);
  }

  function prefersReducedMotion() {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  // Count a number up or down in an element. Show the final value at once when motion is reduced.
  function animateCount(element, from, to, format, durationMs) {
    if (!element) return;
    if (prefersReducedMotion() || typeof window.requestAnimationFrame !== "function" || from === to) {
      element.textContent = format(to);
      return;
    }
    const startTime = performance.now();
    const tick = (now) => {
      const progress = Math.min(1, (now - startTime) / (durationMs || 600));
      const eased = 1 - Math.pow(1 - progress, 3);
      element.textContent = format(Math.round(from + (to - from) * eased));
      if (progress < 1) window.requestAnimationFrame(tick);
    };
    window.requestAnimationFrame(tick);
  }

  // Show a short chip that rises over the challenge card and fades out.
  function floatChip(text, kind) {
    const card = document.querySelector(".console");
    if (!card || prefersReducedMotion()) return;
    const chip = document.createElement("span");
    chip.className = "float-chip " + (kind || "");
    chip.textContent = text;
    card.appendChild(chip);
    setTimeout(() => chip.remove(), 1400);
  }

  // Flash the challenge card green or red for a moment.
  function flashCard(kind) {
    const card = document.querySelector(".console");
    if (!card) return;
    card.classList.remove("flash-good", "flash-part", "flash-bad");
    void card.offsetWidth;
    card.classList.add("flash-" + kind);
  }

  // The three Wikimedia logo colors, the track colors and gold.
  const CONFETTI_COLORS = ["#990000", "#339966", "#006699", "var(--theory)", "var(--infra)", "var(--color-gold)"];
  const CONFETTI_LOGOS = ["wikipedia", "wikimedia", "wikidata", "commons", "mediawiki"];

  function confetti(pieceCount) {
    if (prefersReducedMotion()) return;
    const layer = document.createElement("div");
    layer.className = "confetti";
    layer.setAttribute("aria-hidden", "true");
    let html = "";
    for (let i = 0; i < pieceCount; i++) {
      const left = Math.random() * 100;
      const drift = (Math.random() - 0.5) * 240;
      const delay = Math.random() * 0.35;
      const duration = 1.6 + Math.random() * 1.2;
      const spin = (Math.random() - 0.5) * 1440;
      const color = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
      // Every eighth piece is a small Wikimedia logo.
      if (i % 8 === 7 && BRAND.url("wikipedia")) {
        const logo = CONFETTI_LOGOS[(i >> 3) % CONFETTI_LOGOS.length];
        html += `<img class="confetti-logo" src="${BRAND.url(logo)}" alt="" style="left:${left}%;--drift:${drift}px;--spin:${spin / 3}deg;animation-delay:${delay}s;animation-duration:${duration + 0.6}s" />`;
      } else html += `<i style="left:${left}%;--drift:${drift}px;--spin:${spin}deg;background:${color};animation-delay:${delay}s;animation-duration:${duration}s"></i>`;
    }
    layer.innerHTML = html;
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 3400);
  }

  // A "source" line. Wikimedia sites show their logo; other sites show a book icon.
  function sourceHtml(source) {
    if (!source) return "";
    const logo = BRAND.forUrl(source.url);
    const mark = logo ? BRAND.img(logo, "source-logo", "") : ICONS.icon("book", "source-icon");
    return `<p class="source">${mark}<span><span class="source-label">${logo ? esc(BRAND.label(logo)) : "Read more"}</span><a href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">${esc(source.title)}</a></span></p>`;
  }

  function streakHtml(streak) {
    const flameLevel = Math.min(5, Math.floor(streak / 2));
    return `<span class="flame flame-${flameLevel}" aria-hidden="true">🔥</span><span class="streak-num">${streak}</span>`;
  }

  function unlockAchievement(id) {
    if (state.achievements[id]) return;
    state.achievements[id] = new Date().toISOString().slice(0, 10);
    const achievement = ACHIEVEMENTS[id];
    toast(`<span class="toast-icon">${achievement.icon}</span><div><b>Achievement: ${esc(achievement.title)}</b><br>${esc(achievement.desc)}</div>`, "gold");
    FX.play("unlock");
    saveState();
  }

  document.addEventListener("keydown", (event) => {
    if (event.target && /INPUT|TEXTAREA/.test(event.target.tagName) && event.key !== "Enter") return;
    if (dialogKeyHandler) return dialogKeyHandler(event);
    if (keyHandler) keyHandler(event);
  });

  // ---------------------------------------------------------------- dialog

  function playDialog(lines, onDone) {
    if (!lines || !lines.length) return onDone();
    let index = 0;
    const show = () => {
      const line = lines[index];
      const isSystem = line.who === "SYSTEM";
      overlay.innerHTML = `
        <div class="dialog ${isSystem ? "system" : ""}" role="dialog" aria-live="polite">
          <div class="portrait ${PORTRAITS[line.who] || isSystem ? "illustrated" : ""}" aria-hidden="true">${portraitFor(line.who)}</div>
          <div class="dialog-body">
            <div class="speaker">${isSystem ? "Wikitech · system" : esc(line.who)}${isSystem ? "" : '<span class="speaker-role">ML team lead</span>'}</div>
            <div class="dialog-progress" aria-hidden="true">${lines.map((_, i) => `<i class="${i <= index ? "on" : ""}"></i>`).join("")}</div>
            <p>${md(line.text)}</p>
            <button class="btn small dialog-next">${index < lines.length - 1 ? "Next" : "Continue"} <kbd>Enter</kbd></button>
          </div>
        </div>`;
      overlay.classList.add("open", "story");
      overlay.onclick = null;
      FX.play("click");
      overlay.querySelector(".dialog-next").focus();
      overlay.querySelector(".dialog-next").onclick = advance;
      startTyping(overlay.querySelector(".dialog-body p"));
    };
    // Type the line out one character at a time. The first Enter shows the full line.
    let typing = null;
    const startTyping = (paragraph) => {
      typing = null;
      if (!paragraph || prefersReducedMotion() || typeof document.createTreeWalker !== "function") return;
      const walker = document.createTreeWalker(paragraph, 4);
      const textNodes = [];
      while (walker.nextNode()) textNodes.push({ node: walker.currentNode, text: walker.currentNode.nodeValue });
      textNodes.forEach((t) => (t.node.nodeValue = ""));
      paragraph.classList.add("typing");
      let nodeIndex = 0;
      let charIndex = 0;
      const finish = () => {
        clearInterval(timer);
        textNodes.forEach((t) => (t.node.nodeValue = t.text));
        paragraph.classList.remove("typing");
        typing = null;
      };
      const timer = setInterval(() => {
        for (let n = 0; n < 2 && nodeIndex < textNodes.length; n++) {
          const current = textNodes[nodeIndex];
          charIndex++;
          current.node.nodeValue = current.text.slice(0, charIndex);
          if (charIndex >= current.text.length) {
            nodeIndex++;
            charIndex = 0;
          }
        }
        if (nodeIndex >= textNodes.length) finish();
      }, 16);
      typing = { finish };
    };
    const advance = () => {
      if (typing) return typing.finish();
      index++;
      if (index < lines.length) return show();
      overlay.classList.remove("open", "story");
      overlay.innerHTML = "";
      dialogKeyHandler = null;
      onDone();
    };
    dialogKeyHandler = (event) => {
      if (event.key === "Enter" || event.key === " " || event.key === "Escape") {
        event.preventDefault();
        advance();
      }
    };
    show();
  }

  // ---------------------------------------------------------------- HUD

  function hud() {
    const xp = totalXp();
    const rank = rankInfo(xp);
    return `
      <header class="hud">
        <button class="brand" data-action="map" title="World map">${LOGOMARK}<span>Loss Landscape</span></button>
        <span class="hud-org" title="Wikimedia Machine Learning">${BRAND.img("wikimedia", "hud-org-logo", "")}<span>Wikimedia ML</span></span>
        <div class="hud-rank">
          <span class="rank-badge" aria-hidden="true">${RANKS.findIndex((r) => r.title === rank.title) + 1}</span>
          <span class="rank-title">${esc(rank.title)}</span>
          <div class="xpbar" title="${xp} XP${rank.next ? " · next rank at " + rank.next.xp : ""}"><div style="width:${Math.round(rank.progress * 100)}%"></div></div>
          <span class="xp-num">${xp} XP</span>
        </div>
        <div class="hud-streak" title="Current streak (best ${state.bestStreak})" aria-label="Streak ${state.streak}">${streakHtml(state.streak)}</div>
        ${dojoScenarios.length ? `<button class="btn ghost small" data-action="dojo">${ICONS.icon("terminal")}<span class="hud-label">Debug Dojo</span></button>` : ""}
        <button class="btn ghost small" data-action="profile">${ICONS.icon("chart")}<span class="hud-label">Profile</span></button>
        ${soundButton()}
        ${themeButton()}
      </header>`;
  }

  function themeButton() {
    const theme = THEMES.find((t) => t.id === themeId);
    return `<button class="btn ghost small icon-only" data-action="theme" title="${theme.label} (click to change)" aria-label="${theme.label} (click to change)">${theme.icon}</button>`;
  }

  function soundButton() {
    const off = FX.isMuted();
    return `<button class="btn ghost small icon-only" data-action="sound" title="Sound ${off ? "off" : "on"} (click to change)" aria-label="Sound ${off ? "off" : "on"}" aria-pressed="${!off}">${off ? "🔇" : "🔊"}</button>`;
  }

  function toggleSound() {
    FX.setMuted(!FX.isMuted());
    app.querySelectorAll('[data-action="sound"]').forEach((el) => (el.outerHTML = soundButton()));
    app.querySelectorAll('[data-action="sound"]').forEach((el) => (el.onclick = toggleSound));
  }

  function bindHud() {
    app.querySelectorAll('[data-action="theme"]').forEach((el) => (el.onclick = cycleTheme));
    app.querySelectorAll('[data-action="sound"]').forEach((el) => (el.onclick = toggleSound));
    app.querySelectorAll('[data-action="map"]').forEach((el) => (el.onclick = () => confirmLeave(renderMap)));
    app.querySelectorAll('[data-action="profile"]').forEach((el) => (el.onclick = renderProfile));
    app.querySelectorAll('[data-action="dojo"]').forEach((el) => (el.onclick = () => confirmLeave(renderDojo)));
  }

  function confirmLeave(next) {
    if (run && !run.finished && !window.confirm("Leave this level? Progress in this attempt is lost.")) return;
    if (dojoRun && !dojoRun.finished && !window.confirm("Leave this scenario? Progress in this attempt is lost.")) return;
    run = null;
    dojoRun = null;
    next();
  }

  // ---------------------------------------------------------------- title

  // The title hero: a loss surface in perspective. A ball rolls down to the
  // global minimum, where the Wikipedia globe sits with the sister projects in orbit.
  function heroScene() {
    const loss = (x) => 0.92 - 0.78 * Math.exp(-(((x - 400) / 115) ** 2)) - 0.3 * Math.exp(-(((x - 655) / 50) ** 2)) + 0.04 * Math.sin(x / 37);
    const frontY = (x) => 300 - loss(x) * 230;
    const line = (fn, from, to) => {
      let d = "";
      for (let x = from; x <= to; x += 8) d += `${d ? "L" : "M"}${x},${fn(x).toFixed(1)} `;
      return d.trim();
    };
    const rows = Array.from({ length: 9 }, (_, i) => {
      const r = i + 1;
      const d = line((x) => 300 - r * 15 - loss(x + r * 9) * 230 * (1 - r * 0.075), 0, 800);
      return `<path class="hero-row" d="${d}" style="opacity:${(0.55 - r * 0.05).toFixed(2)}"/>`;
    }).join("");
    const front = line(frontY, 0, 800);
    const descent = line(frontY, 40, 360);
    const globeX = 400;
    const globeY = frontY(globeX) - 36;
    const random = seededRandom(4242);
    const stars = Array.from({ length: 46 }, () => `<circle class="hero-star" cx="${Math.round(random() * 800)}" cy="${Math.round(random() * 150)}" r="${(0.5 + random() * 1.3).toFixed(1)}" style="animation-delay:${(random() * 4).toFixed(1)}s"/>`).join("");
    const orbitPath = `M${globeX},${globeY + 60} A190,60 0 1,1 ${globeX},${globeY - 60} A190,60 0 1,1 ${globeX},${globeY + 60}`;
    const sisters = BRAND.sisters.slice(0, 8);
    const orbit = sisters
      .map((name, i) => {
        const begin = -((i / sisters.length) * 36).toFixed(2);
        return `<g class="orbit-item"><circle class="orbit-disc" r="21"/>${BRAND.svgImage(name, 0, 0, 28, "orbit-logo")}
          <animateMotion dur="36s" repeatCount="indefinite" begin="${begin}s" path="${orbitPath}"/>
          <animate attributeName="opacity" dur="36s" repeatCount="indefinite" begin="${begin}s" values="1;0.28;1" keyTimes="0;0.5;1"/></g>`;
      })
      .join("");
    return `<svg class="hero-scene" viewBox="0 0 800 340" aria-hidden="true">
        <defs>
          <linearGradient id="hero-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" class="hero-sky-top"/><stop offset="100%" class="hero-sky-bottom"/></linearGradient>
          <linearGradient id="hero-stroke" x1="0" x2="1"><stop offset="0%" stop-color="#990000"/><stop offset="45%" stop-color="#006699"/><stop offset="100%" stop-color="#339966"/></linearGradient>
          <linearGradient id="hero-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" class="hero-fill-top"/><stop offset="100%" class="hero-fill-bottom"/></linearGradient>
          <radialGradient id="hero-halo"><stop offset="0%" class="halo-in"/><stop offset="100%" class="halo-out"/></radialGradient>
        </defs>
        <rect width="800" height="340" fill="url(#hero-sky)"/>
        <g class="hero-stars">${stars}</g>
        <g class="hero-rows">${rows}</g>
        <path d="${front} L800,340 L0,340 Z" fill="url(#hero-fill)"/>
        <path class="hero-front" d="${front}" stroke="url(#hero-stroke)"/>
        <path class="hero-descent" d="${descent}"/>
        <g class="hero-local"><line x1="655" y1="${frontY(655) - 4}" x2="655" y2="${frontY(655) - 34}"/><path d="M655,${frontY(655) - 34} l18,6 -18,6z"/>
          <text x="${655}" y="${frontY(655) + 22}">local minimum?</text></g>
        <circle cx="${globeX}" cy="${globeY}" r="96" fill="url(#hero-halo)" class="hero-halo"/>
        <path class="orbit-ring" d="${orbitPath}"/>
        ${orbit}
        <g class="hero-globe">${BRAND.svgImage("wikipedia", globeX, globeY, 72, "")}</g>
        <text class="hero-min" x="${globeX}" y="${frontY(globeX) + 28}">global minimum</text>
        <g class="hero-ball"><circle r="7"/><animateMotion dur="5s" repeatCount="indefinite" path="${descent}" keyPoints="0;1;1" keyTimes="0;0.72;1" calcMode="spline" keySplines="0.55 0 0.45 1;0 0 1 1"/></g>
      </svg>`;
  }

  const FEATURES = [
    ["globe", "var(--liftwing)", "Six worlds", "Clear theory, data, infra and Lift Wing regions, then beat the incident boss."],
    ["scales", "var(--theory)", "Bet on yourself", "Wager ×1, ×2 or ×3 on each answer. Calibration is a skill too."],
    ["bell", "var(--boss)", "Own the incident", "An alert fires and the service is yours. The error budget burns while you think."],
    ["terminal", "var(--data)", "Debug Dojo", "A simulated shell: kubectl, helmfile, curl and Kafka on broken services."],
  ];

  function renderTitle() {
    FX.setTint("var(--liftwing)");
    keyHandler = (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        startGame();
      }
    };
    app.innerHTML = `
      <div class="title-topbar">
        <a class="library-link" href="../../index.html">← All games</a>
        <span class="title-org">${BRAND.img("wikimedia", "title-org-logo", "")}<span>Wikimedia<br><b>Machine Learning</b></span></span>
        <span class="title-corner">${soundButton()}${themeButton()}</span>
      </div>
      <main class="title-screen">
        <div class="hero-frame">${heroScene()}</div>
        <p class="title-eyebrow">A learning game for ML engineers</p>
        <h1 class="title-name">Loss Landscape</h1>
        <p class="tagline">From attention math to your first Lift Wing incident. Descend the landscape that keeps Wikipedia's models running.</p>
        <div class="title-actions">
          <button class="btn primary hero-cta" id="start">${state.started ? "Continue your descent" : "Start the descent"} <kbd>Enter</kbd></button>
          ${dojoScenarios.length ? `<button class="btn" id="title-dojo">${ICONS.icon("terminal")} Debug Dojo</button>` : ""}
          ${state.started ? '<button class="btn ghost" id="reset">New game</button>' : ""}
        </div>
        <ul class="features">${FEATURES.map(([icon, color, title, text], i) => `
          <li class="feature-card" style="--node-color:${color};animation-delay:${0.15 + i * 0.08}s">
            <span class="feature-icon">${ICONS.icon(icon)}</span><b>${title}</b><span>${text}</span></li>`).join("")}
        </ul>
        <section class="territory" aria-label="Topics">
          <h2 class="territory-title">Your territory</h2>
          <div class="territory-row">
            <span class="strip-group">${STACK_ICONS.map(([name, label]) => `<span class="strip-icon" title="${esc(label)}">${ICONS.icon(name)}</span>`).join("")}</span>
            <span class="strip-sep" aria-hidden="true"></span>
            <span class="strip-group logos">${["wikipedia", ...BRAND.sisters].map((name) => `<span class="strip-logo" title="${esc(BRAND.label(name))}">${BRAND.img(name, "", BRAND.label(name))}</span>`).join("")}</span>
          </div>
          <p class="keys"><kbd>1</kbd>–<kbd>4</kbd> answer · <kbd>W</kbd> change bet · <kbd>Enter</kbd> continue</p>
        </section>
        <p class="fineprint">Progress stays in this browser (localStorage). Nothing is sent anywhere.<br>
          Wikipedia, Wikimedia and the project logos are trademarks of the Wikimedia Foundation. This is not an official Wikimedia product.</p>
      </main>`;
    const scene = app.querySelector(".hero-scene");
    if (scene && typeof scene.pauseAnimations === "function" && prefersReducedMotion()) scene.pauseAnimations();
    document.getElementById("start").onclick = startGame;
    app.querySelectorAll('[data-action="theme"]').forEach((el) => (el.onclick = cycleTheme));
    app.querySelectorAll('[data-action="sound"]').forEach((el) => (el.onclick = toggleSound));
    const resetButton = document.getElementById("reset");
    if (resetButton) resetButton.onclick = resetProgress;
    const dojoButton = document.getElementById("title-dojo");
    if (dojoButton) dojoButton.onclick = renderDojo;
  }

  function startGame() {
    if (!state.started) {
      state.started = true;
      saveState();
    }
    openChapter(currentChapterIndex());
  }

  function openChapter(chapterIndex) {
    if (!isChapterUnlocked(chapterIndex)) return;
    state.chapterIndex = chapterIndex;
    saveState();
    const chapter = chapters[chapterIndex];
    const dialogKey = chapter.id + ":intro";
    if (!state.seenDialogs[dialogKey]) {
      state.seenDialogs[dialogKey] = true;
      saveState();
      playDialog(chapter.intro, renderMap);
    } else renderMap();
  }

  function resetProgress() {
    if (!window.confirm("Delete all progress, XP and achievements?")) return;
    state = freshState();
    saveState();
    run = null;
    overlay.classList.remove("open");
    overlay.innerHTML = "";
    overlay.onclick = null;
    dialogKeyHandler = null;
    renderTitle();
  }

  // ---------------------------------------------------------------- map

  function regionDecor(region, x, y) {
    switch (region) {
      case "theory":
        return `<path class="decor" d="M${x - 200},${y + 60} l30,-50 l20,25 l30,-60 l30,85" />
                <path class="decor" d="M${x + 85},${y + 60} l30,-45 l25,30 l25,-55 l35,70" />`;
      case "data":
        return `<path class="decor" d="M${x - 170},${y + 100} q20,-12 40,0 t40,0 t40,0 t40,0 t40,0 t40,0 t40,0 t40,0" />
                <path class="decor" d="M${x - 200},${y - 10} q15,-10 30,0 t30,0 t30,0 M${x + 110},${y + 5} q15,-10 30,0 t30,0 t30,0" />`;
      case "infra":
        return `<rect class="decor" x="${x - 175}" y="${y + 30}" width="60" height="40" rx="4"/><rect class="decor" x="${x + 115}" y="${y + 30}" width="60" height="40" rx="4"/>
                <circle class="decor" cx="${x - 145}" cy="${y - 50}" r="16"/><circle class="decor" cx="${x + 150}" cy="${y - 55}" r="11"/>`;
      case "liftwing":
        return `<path class="decor" d="M${x - 175},${y + 75} v-40 h14 v10 h14 v-10 h14 v40 M${x + 130},${y + 75} v-55 h12 v10 h12 v-10 h12 v55" />`;
      default:
        return "";
    }
  }

  // Deterministic pseudo-random numbers, so the stars stay in place between renders.
  function seededRandom(seed) {
    let value = seed;
    return () => {
      value = (value * 16807) % 2147483647;
      return (value - 1) / 2147483646;
    };
  }

  function mapBackdrop(theme) {
    const random = seededRandom(theme.id.length * 7919 + 17);
    const stars = (count, maxY) =>
      Array.from({ length: count }, () => `<circle class="star" cx="${Math.round(random() * 1000)}" cy="${Math.round(random() * maxY)}" r="${(0.6 + random() * 1.4).toFixed(1)}" />`).join("");
    switch (theme.id) {
      case "valley":
        return `<path class="terrain far" d="M0,600 L0,500 Q120,455 260,495 T540,485 T800,470 T1000,480 L1000,600Z"/>
          <path class="terrain near" d="M0,600 L0,548 Q180,515 360,552 T720,542 T1000,538 L1000,600Z"/>
          <path class="feature" d="M120,505 l0,-18 M112,495 l8,-10 8,10 M880,492 l0,-20 M872,481 l8,-11 8,11"/>`;
      case "peaks":
        return `<path class="terrain far" d="M0,600 L0,420 L70,360 L130,410 L210,300 L300,430 L380,380 L450,455 L540,370 L620,440 L700,320 L790,420 L860,350 L940,410 L1000,380 L1000,600Z"/>
          <path class="snow" d="M190,327 L210,300 L232,332 M680,348 L700,320 L722,352 M520,392 L540,370 L558,394"/>
          <path class="terrain near" d="M0,600 L0,520 Q200,480 400,525 T800,515 T1000,505 L1000,600Z"/>`;
      case "observatory":
        return `${stars(40, 240)}
          <path class="terrain near" d="M0,600 L0,530 Q250,505 500,530 T1000,522 L1000,600Z"/>
          <path class="terrain far" d="M70,532 a42,42 0 0 1 84,0z M840,526 a42,42 0 0 1 84,0z"/>
          <path class="feature" d="M108,492 l10,-26 M878,486 l12,-28"/>`;
      case "rivers":
        return `<path class="water" d="M-10,250 C150,225 250,335 400,300 S650,195 800,258 S950,335 1010,300"/>
          <path class="water flow" d="M-10,250 C150,225 250,335 400,300 S650,195 800,258 S950,335 1010,300"/>
          <path class="water" d="M-10,520 C200,480 300,575 520,560 S820,470 1010,505"/>
          <path class="water flow slow" d="M-10,520 C200,480 300,575 520,560 S820,470 1010,505"/>
          <ellipse class="terrain far" cx="110" cy="585" rx="120" ry="26"/>`;
      case "fortress": {
        let wall = "M0,600 V548";
        for (let x = 0; x < 1000; x += 40) wall += ` H${x + 20} V536 H${x + 40} V548`;
        wall += " V600Z";
        return `<path class="terrain near" d="${wall}"/>
          <path class="terrain far" d="M0,600 V470 h18 v-12 h12 v12 h12 v-12 h12 v12 h12 V600Z M934,600 V470 h18 v-12 h12 v12 h12 v-12 h12 v12 h12 V600Z"/>
          <path class="feature" d="M20,500 h40 M944,500 h40"/>`;
      }
      case "space":
        return `${stars(120, 600)}
          <path class="constellation" d="M120,120 L180,90 L240,130 L300,100 M640,520 L700,480 L760,505 L820,470 L880,500"/>
          <circle class="planet" cx="905" cy="135" r="22"/><ellipse class="planet-ring" cx="905" cy="135" rx="36" ry="9" transform="rotate(-18 905 135)"/>`;
      default:
        return "";
    }
  }

  function mapProps(theme) {
    return theme.props
      .map((name, i) => {
        const [x, y] = PROP_POSITIONS[i % PROP_POSITIONS.length];
        return `${svgIcon(name, x, y, 26, "map-prop")}`;
      })
      .join("");
  }

  // Wikimedia logos that float over the map like landmarks, each on a soft halo.
  function mapLandmarks(chapterIndex) {
    const names = CHAPTER_LANDMARKS[chapterIndex % CHAPTER_LANDMARKS.length];
    return names
      .map((name, i) => {
        const [x, y] = LANDMARK_POSITIONS[i];
        return `<g class="landmark" style="animation-delay:${(i * -1.7).toFixed(1)}s"><title>${esc(BRAND.label(name))}</title>
          <ellipse class="landmark-shadow" cx="${x}" cy="${y + 34}" rx="20" ry="5"/>
          <circle class="landmark-halo" cx="${x}" cy="${y}" r="26"/>${BRAND.svgImage(name, x, y, 34, "landmark-logo")}</g>`;
      })
      .join("");
  }

  // Slow clouds that drift across the map.
  function mapClouds(theme) {
    if (theme.id === "space") return "";
    const cloud = (x, y, scale, duration, delay) => `<g class="cloud" style="animation-duration:${duration}s;animation-delay:${delay}s">
        <g transform="translate(${x},${y}) scale(${scale})"><path d="M0,20 a18,18 0 0 1 30,-14 a24,24 0 0 1 44,4 a16,16 0 0 1 14,24 h-82 a12,12 0 0 1 -6,-14z"/></g></g>`;
    return cloud(-120, 80, 1.1, 90, -10) + cloud(-120, 210, 0.8, 120, -70) + cloud(-120, 470, 0.9, 105, -40);
  }

  // The level the player should do next: the first open region, then the boss.
  function nextLevel(chapter) {
    const open = chapter.levels.filter((level) => isUnlocked(level) && !isPassed(level.id));
    return open.find((level) => !level.boss) || open[0] || null;
  }

  function chapterTabs(activeIndex) {
    return chapters
      .map((chapter, index) => {
        const unlocked = isChapterUnlocked(index);
        const done = isChapterDone(chapter);
        const label = chapter.title.replace(/^Chapter \d+\s*[—-]\s*/, "");
        return `<button class="chapter-tab ${index === activeIndex ? "on" : ""} ${done ? "done" : ""}" ${unlocked ? `data-chapter="${index}"` : "disabled"}
          title="${esc(chapter.title)}${unlocked ? "" : " (locked: finish the previous chapter)"}" ${index === activeIndex ? 'aria-current="page"' : ""}>
          <span class="tab-num">${done ? "✓" : unlocked ? index + 1 : ICONS.icon("lock")}</span>${unlocked ? ICONS.icon(chapterIcon(index), "tab-icon") : ""}<span class="tab-label">${esc(label)}</span></button>`;
      })
      .join("");
  }

  function renderMap() {
    run = null;
    const chapterIndex = currentChapterIndex();
    const chapter = chapters[chapterIndex];
    const headquarters = { x: 500, y: 45 };
    const teaserPos = { x: 500, y: 545 };
    const bossLevel = chapter.levels.find((level) => level.boss);
    const regionLevels = chapter.levels.filter((level) => !level.boss);

    const blobs = regionLevels
      .map((level) => `
        <ellipse cx="${level.pos.x}" cy="${level.pos.y}" rx="215" ry="120" fill="url(#glow-${level.region})" />
        <g style="color:${REGIONS[level.region].color}">${regionDecor(level.region, level.pos.x, level.pos.y)}</g>
        <text class="region-label" x="${level.pos.x}" y="${level.pos.y - 78}" style="fill:${REGIONS[level.region].color}">${esc(REGIONS[level.region].name.toUpperCase())}</text>`)
      .join("");

    // A trail is "done" (solid, in the region color) when the player passed the level at its end.
    const pathLine = (from, to, active, doneColor) => {
      const d = `M${from.x},${from.y} Q${(from.x + to.x) / 2},${(from.y + to.y) / 2 + 40} ${to.x},${to.y}`;
      return doneColor
        ? `<path class="trail" d="${d}" /><path class="trail done" pathLength="1" d="${d}" style="stroke:${doneColor}" />`
        : `<path class="trail ${active ? "active" : ""}" d="${d}" />`;
    };
    const trails =
      regionLevels.map((level) => pathLine(headquarters, level.pos, true, isPassed(level.id) && REGIONS[level.region].color)).join("") +
      regionLevels.map((level) => pathLine(level.pos, bossLevel.pos, isPassed(level.id), isPassed(bossLevel.id) && REGIONS.boss.color)).join("") +
      (chapter.teaser ? pathLine(bossLevel.pos, teaserPos, isPassed(bossLevel.id)) : "");
    const theme = chapterTheme(chapterIndex);
    FX.setTint(theme.tint);
    const suggested = nextLevel(chapter);
    const marker = suggested
      ? `<g class="you-are-here" transform="translate(${suggested.pos.x + (suggested.boss ? 42 : 34) + 4},${suggested.pos.y - (suggested.boss ? 42 : 34) - 6})">
          <g class="yah-bob"><path class="yah-pin" d="M0,14 L-9,0 A11,11 0 1 1 9,0 Z"/>${BRAND.svgImage("wikipedia", 0, -6, 16, "")}</g>
          <ellipse class="yah-shadow" cx="0" cy="22" rx="8" ry="2.5"/></g>`
      : "";

    const nodes = chapter.levels
      .map((level) => {
        const unlocked = isUnlocked(level);
        const record = state.levels[level.id];
        const stars = record ? record.stars : 0;
        const statusClass = !unlocked ? "locked" : record && record.stars >= 1 ? "cleared" : "open";
        const radius = level.boss ? 42 : 34;
        const iconName = !unlocked ? "lock" : REGION_ICONS[level.region];
        return `
          <g class="node ${statusClass} ${level.boss ? "boss" : ""}" data-level="${level.id}" tabindex="${unlocked ? 0 : -1}" role="button"
             aria-label="${esc(level.title)}${unlocked ? "" : " (locked)"}" style="--node-color:${REGIONS[level.region].color}">
            <circle class="node-aura" cx="${level.pos.x}" cy="${level.pos.y}" r="${radius + 22}" />
            <circle class="node-ring" cx="${level.pos.x}" cy="${level.pos.y}" r="${radius + 8}" />
            <circle class="node-core" cx="${level.pos.x}" cy="${level.pos.y}" r="${radius}" />
            <circle class="node-shine" cx="${level.pos.x}" cy="${level.pos.y}" r="${radius - 4}" />
            ${svgIcon(iconName, level.pos.x, level.pos.y, level.boss ? 38 : 30, "node-icon")}
            <text class="node-title" x="${level.pos.x}" y="${level.pos.y + radius + 26}">${esc(level.title)}</text>
            <text class="node-stars" x="${level.pos.x}" y="${level.pos.y + radius + 45}">${unlocked ? starsText(stars) : "clear all 4 regions"}</text>
          </g>`;
      })
      .join("");

    const gradients = Object.keys(REGIONS)
      .map((region) => `<radialGradient id="glow-${region}"><stop offset="0%" style="stop-color:${REGIONS[region].color};stop-opacity:var(--glow-opacity)"/><stop offset="100%" style="stop-color:${REGIONS[region].color};stop-opacity:0"/></radialGradient>`)
      .join("");

    const questLog = chapter.levels
      .map((level) => {
        const record = state.levels[level.id];
        const unlocked = isUnlocked(level);
        const maxDifficulty = Math.max(...level.challenges.map((c) => c.difficulty));
        const minDifficulty = Math.min(...level.challenges.map((c) => c.difficulty));
        return `
          <li>
            <button class="quest ${unlocked ? "" : "locked"}" data-level="${level.id}" ${unlocked ? "" : "disabled"} style="--node-color:${REGIONS[level.region].color}">
              <span class="quest-region">${ICONS.icon(REGION_ICONS[level.region])}${esc(REGIONS[level.region].track)}</span>
              <span class="quest-title">${unlocked ? "" : "🔒 "}${esc(level.title)}</span>
              <span class="quest-meta">${level.challenges.length} challenge${level.challenges.length > 1 ? "s" : ""} · tier ${minDifficulty}${maxDifficulty !== minDifficulty ? "–" + maxDifficulty : ""} · ${record ? starsText(record.stars) : "new"}</span>
            </button>
          </li>`;
      })
      .join("");

    app.innerHTML = `
      ${hud()}
      <main class="map-screen" style="--tint:${theme.tint}">
        <section class="map-wrap">
          <nav class="chapter-tabs" aria-label="Chapters">${chapterTabs(chapterIndex)}</nav>
          <h1 class="chapter-title"><span class="chapter-eyebrow">Chapter ${chapterIndex + 1} of ${chapters.length}</span>${ICONS.icon(chapterIcon(chapterIndex), "title-icon")}${esc(chapter.title.replace(/^Chapter \d+\s*[—-]\s*/, ""))} <span class="chapter-progress">${chapter.levels.filter((l) => isPassed(l.id)).length} of ${chapter.levels.length} cleared</span></h1>
          <svg class="map theme-${theme.id}" viewBox="0 0 1000 600" role="img" aria-label="World map of ${esc(chapter.title)}" style="--tint:${theme.tint}">
            <defs>
              ${gradients}
              <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" class="gridline"/></pattern>
              <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" class="sky-top"/><stop offset="100%" class="sky-bottom"/></linearGradient>
              <radialGradient id="shine" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="#fff" stop-opacity=".55"/><stop offset="60%" stop-color="#fff" stop-opacity="0"/></radialGradient>
              <radialGradient id="vignette" r="75%"><stop offset="60%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" class="vignette-edge"/></radialGradient>
            </defs>
            <rect width="1000" height="600" fill="url(#sky)" />
            <rect width="1000" height="600" fill="url(#grid)" />
            <g class="backdrop">${mapBackdrop(theme)}</g>
            <g class="props">${mapProps(theme)}</g>
            <g class="clouds">${mapClouds(theme)}</g>
            ${blobs}
            ${trails}
            <g class="landmarks">${mapLandmarks(chapterIndex)}</g>
            <g class="hq"><circle cx="${headquarters.x}" cy="${headquarters.y}" r="22"/>${BRAND.svgImage("wikimedia", headquarters.x, headquarters.y, 30, "hq-logo")}<text x="${headquarters.x + 32}" y="${headquarters.y + 5}">ML team HQ</text></g>
            ${chapter.teaser ? `<g class="teaser ${isChapterDone(chapter) ? "ready" : ""}" ${isChapterDone(chapter) && chapters[chapterIndex + 1] ? `data-chapter="${chapterIndex + 1}" role="button" tabindex="0"` : ""}>
              <circle cx="${teaserPos.x}" cy="${teaserPos.y}" r="22"/><text class="node-glyph" x="${teaserPos.x}" y="${teaserPos.y + 1}">${isChapterDone(chapter) ? "→" : "?"}</text>
              <text class="teaser-title" x="${teaserPos.x + 34}" y="${teaserPos.y - 2}">${esc(chapter.teaser.title)}</text>
              <text class="teaser-text" x="${teaserPos.x + 34}" y="${teaserPos.y + 16}">${isChapterDone(chapter) ? "Unlocked. Click to travel." : esc(chapter.teaser.text)}</text></g>` : ""}
            ${nodes}
            ${marker}
            <rect class="vignette" width="1000" height="600" fill="url(#vignette)" pointer-events="none"/>
          </svg>
        </section>
        <aside class="quest-log">
          ${dojoScenarios.length ? `<button class="dojo-promo" data-action="dojo">${ICONS.icon("terminal")}<span><b>Debug Dojo</b><small>Type real commands and fix broken services.</small></span></button>` : ""}
          <h2>Quest log</h2>
          <ul>${questLog}</ul>
        </aside>
      </main>`;
    bindHud();
    app.querySelectorAll("[data-chapter]").forEach((el) => {
      const index = Number(el.dataset.chapter);
      el.onclick = () => openChapter(index);
      el.onkeydown = (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openChapter(index);
        }
      };
    });
    app.querySelectorAll("[data-level]").forEach((el) => {
      const level = levelLookup[el.dataset.level].level;
      if (!isUnlocked(level)) return;
      el.onclick = () => {
        FX.play("open");
        openLevel(level.id);
      };
      el.onkeydown = (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openLevel(level.id);
        }
      };
    });
    keyHandler = null;
  }

  // ---------------------------------------------------------------- level flow

  function openLevel(levelId) {
    const level = levelLookup[levelId].level;
    playDialog(level.intro, () => {
      run = {
        levelId,
        level,
        index: 0,
        results: [],
        xp: 0,
        finished: false,
      };
      renderChallenge();
    });
  }

  function prepareChallenge(challenge) {
    const view = { challenge, answered: false, wager: run.lastWager || 1 };
    if (challenge.type === "mcq") view.order = shuffledIndexes(challenge.options.length);
    if (challenge.type === "order") {
      do view.order = shuffledIndexes(challenge.steps.length);
      while (view.order.every((value, i) => value === i));
    }
    if (challenge.type === "incident") {
      view.incident = {
        step: challenge.start,
        budget: challenge.budget,
        log: [],
        history: [challenge.budget],
        acked: false,
        minutes: 0,
        startClock: incidentStartClock(challenge),
        lastSeverity: null,
      };
    }
    return view;
  }

  function renderChallenge() {
    const challenge = run.level.challenges[run.index];
    run.view = prepareChallenge(challenge);
    drawChallenge();
  }

  function drawChallenge() {
    const { challenge } = run.view;
    const level = run.level;
    const pips = level.challenges
      .map((_, i) => {
        const result = run.results[i];
        let cls = i === run.index ? "now" : "";
        if (result) cls = result.fraction >= 1 ? "good" : result.fraction > 0 ? "part" : "bad";
        return `<span class="pip ${cls}"></span>`;
      })
      .join("");

    const wagerRow = WAGERED_TYPES.has(challenge.type)
      ? `<div class="wager" role="radiogroup" aria-label="Confidence bet">
          <span class="wager-label">Your bet <kbd>W</kbd></span>
          <span class="wager-group">${WAGERS.map((w) => `<button class="wager-btn ${run.view.wager === w.value ? "on" : ""}" data-wager="${w.value}" role="radio" aria-checked="${run.view.wager === w.value}" ${run.view.answered ? "disabled" : ""}><b>${w.label}</b><small>${w.hint}</small></button>`).join("")}</span>
        </div>`
      : "";

    FX.setTint(REGIONS[level.region].color);
    app.innerHTML = `
      ${hud()}
      <main class="level-screen" style="--node-color:${REGIONS[level.region].color}">
        <div class="level-head">
          <button class="btn ghost small" data-action="map">← Map</button>
          <span class="level-emblem" aria-hidden="true">${level.region === "liftwing" ? BRAND.img("wikimedia", "", "") : ICONS.icon(REGION_ICONS[level.region])}</span>
          <div class="level-titles"><span class="level-region">${esc(REGIONS[level.region].name)} · ${esc(REGIONS[level.region].track)}</span><h1>${esc(level.title)}</h1></div>
          <div class="pips">${pips}</div>
          <div class="run-xp">${run.xp >= 0 ? "+" : ""}${run.xp} XP</div>
        </div>
        <article class="console">
          <div class="console-bar">
            <span class="chip">${ICONS.icon(TYPE_ICONS[challenge.type])}${TYPE_LABELS[challenge.type]}</span>
            <span class="console-count">Challenge ${run.index + 1} of ${level.challenges.length}</span>
            <span class="diff" title="Difficulty ${challenge.difficulty} of 5">Tier ${challenge.difficulty} <span aria-hidden="true">${difficultyPips(challenge.difficulty)}</span></span>
          </div>
          <div class="console-body" id="challenge-body"></div>
        </article>
        ${wagerRow}
        <section id="feedback"></section>
      </main>`;
    bindHud();
    app.querySelectorAll("[data-wager]").forEach((el) => (el.onclick = () => setWager(Number(el.dataset.wager))));

    const body = document.getElementById("challenge-body");
    ({ mcq: drawMcq, estimate: drawEstimate, bug: drawBug, order: drawOrder, incident: drawIncident })[challenge.type](body);
  }

  function setWager(value) {
    if (run.view.answered) return;
    run.view.wager = value;
    run.lastWager = value;
    app.querySelectorAll("[data-wager]").forEach((el) => {
      const on = Number(el.dataset.wager) === value;
      el.classList.toggle("on", on);
      el.setAttribute("aria-checked", on);
    });
  }

  function commonKeys(event) {
    if ((event.key === "w" || event.key === "W") && !run.view.answered && WAGERED_TYPES.has(run.view.challenge.type)) {
      setWager((run.view.wager % 3) + 1);
      return true;
    }
    if (event.key === "Enter" && run.view.answered) {
      event.preventDefault();
      nextChallenge();
      return true;
    }
    return false;
  }

  // ---- multiple choice

  function drawMcq(body) {
    const { challenge, order } = run.view;
    body.innerHTML = `
      <p class="prompt">${md(challenge.prompt)}</p>
      <ol class="options">
        ${order.map((optionIndex, shownIndex) => `<li><button class="option" data-shown="${shownIndex}"><kbd>${shownIndex + 1}</kbd><span>${md(challenge.options[optionIndex])}</span></button></li>`).join("")}
      </ol>`;
    body.querySelectorAll(".option").forEach((el) => (el.onclick = () => answerMcq(Number(el.dataset.shown))));
    keyHandler = (event) => {
      if (commonKeys(event)) return;
      const number = Number(event.key);
      if (!run.view.answered && number >= 1 && number <= order.length) answerMcq(number - 1);
    };
  }

  function answerMcq(shownIndex) {
    if (run.view.answered) return;
    const { challenge, order } = run.view;
    const correctShown = order.indexOf(challenge.answer);
    const fraction = shownIndex === correctShown ? 1 : 0;
    app.querySelectorAll(".option").forEach((el) => {
      const index = Number(el.dataset.shown);
      el.disabled = true;
      if (index === correctShown) el.classList.add("correct");
      else if (index === shownIndex) el.classList.add("wrong");
    });
    resolve(fraction, fraction ? "Correct." : "Not quite.");
  }

  // ---- estimate

  function drawEstimate(body) {
    const { challenge } = run.view;
    body.innerHTML = `
      <p class="prompt">${md(challenge.prompt)}</p>
      <form class="estimate" autocomplete="off">
        <input id="guess" type="text" inputmode="decimal" placeholder="your estimate" aria-label="Your estimate in ${esc(challenge.unit)}" />
        <span class="unit">${esc(challenge.unit)}</span>
        <button class="btn primary" type="submit">Lock in <kbd>Enter</kbd></button>
      </form>
      <p class="hint">Full credit within ×${challenge.tolerance}. Half credit within ×${(challenge.tolerance * challenge.tolerance).toFixed(2)}. Back-of-envelope math is the point.</p>
      <div id="scale"></div>`;
    const input = body.querySelector("#guess");
    input.focus();
    body.querySelector("form").onsubmit = (event) => {
      event.preventDefault();
      if (run.view.answered) return nextChallenge();
      const guess = parseFloat(input.value.replace(/[,_\s]/g, ""));
      if (!isFinite(guess) || guess <= 0) {
        input.classList.add("shake");
        setTimeout(() => input.classList.remove("shake"), 400);
        return;
      }
      answerEstimate(guess);
    };
    keyHandler = (event) => {
      if (document.activeElement === input) return;
      commonKeys(event);
    };
  }

  function answerEstimate(guess) {
    const { challenge } = run.view;
    const truth = challenge.answer;
    const ratio = Math.max(guess / truth, truth / guess);
    const fraction = ratio <= challenge.tolerance ? 1 : ratio <= challenge.tolerance * challenge.tolerance ? 0.5 : 0;
    const input = document.getElementById("guess");
    input.disabled = true;
    // Show the guess and the truth on a log scale from truth/10 to truth*10.
    const position = (value) => Math.max(0, Math.min(100, ((Math.log10(value / truth) + 1) / 2) * 100));
    const bandLeft = position(truth / challenge.tolerance);
    const bandRight = position(truth * challenge.tolerance);
    document.getElementById("scale").innerHTML = `
      <div class="logscale">
        <div class="band" style="left:${bandLeft}%;width:${bandRight - bandLeft}%"></div>
        <div class="mark truth" style="left:50%"><span>truth ${truth}</span></div>
        <div class="mark guess ${fraction === 1 ? "ok" : fraction ? "meh" : "off"}" style="left:${position(guess)}%"><span>you ${guess}</span></div>
        <div class="ends"><span>÷10</span><span>×10</span></div>
      </div>`;
    const verdict = fraction === 1 ? "Within tolerance." : fraction ? `Close: off by ×${ratio.toFixed(2)}.` : `Off by ×${ratio.toFixed(1)}.`;
    resolve(fraction, verdict);
  }

  // ---- spot the bug

  function drawBug(body) {
    const { challenge } = run.view;
    body.innerHTML = `
      <p class="prompt">${md(challenge.prompt)}</p>
      <pre class="code" data-lang="${esc(challenge.lang)}">${challenge.lines
        .map((line, i) => `<button class="code-line" data-line="${i}"><span class="ln">${i + 1}</span><span class="src">${esc(line) || " "}</span></button>`)
        .join("")}</pre>`;
    body.querySelectorAll(".code-line").forEach((el) => (el.onclick = () => answerBug(Number(el.dataset.line))));
    keyHandler = commonKeys;
  }

  function answerBug(lineIndex) {
    if (run.view.answered) return;
    const { challenge } = run.view;
    const fraction = lineIndex === challenge.answer ? 1 : 0;
    app.querySelectorAll(".code-line").forEach((el) => {
      const index = Number(el.dataset.line);
      el.disabled = true;
      if (index === challenge.answer) el.classList.add("correct");
      else if (index === lineIndex) el.classList.add("wrong");
    });
    resolve(fraction, fraction ? "Bug found." : `The bug is on line ${challenge.answer + 1}.`);
  }

  // ---- ordering

  function drawOrder(body) {
    const { challenge } = run.view;
    body.innerHTML = `
      <p class="prompt">${md(challenge.prompt)}</p>
      <ol class="order-list" id="order-list"></ol>
      <button class="btn primary" id="submit-order">Submit order</button>`;
    drawOrderList();
    body.querySelector("#submit-order").onclick = answerOrder;
    keyHandler = commonKeys;
  }

  function drawOrderList() {
    const { challenge, order, answered } = run.view;
    const list = document.getElementById("order-list");
    list.innerHTML = order
      .map((stepIndex, position) => `
        <li class="order-item ${answered ? (stepIndex === position ? "correct" : "wrong") : ""}" draggable="${!answered}" data-pos="${position}">
          <span class="grip" aria-hidden="true">⋮⋮</span>
          <span class="order-text">${md(challenge.steps[stepIndex])}${answered && stepIndex !== position ? ` <em class="should">→ step ${stepIndex + 1}</em>` : ""}</span>
          ${answered ? "" : `<span class="order-move"><button data-move="-1" aria-label="Move up" ${position === 0 ? "disabled" : ""}>▲</button><button data-move="1" aria-label="Move down" ${position === order.length - 1 ? "disabled" : ""}>▼</button></span>`}
        </li>`)
      .join("");
    if (answered) return;
    list.querySelectorAll("[data-move]").forEach((button) => {
      button.onclick = () => {
        const from = Number(button.closest("li").dataset.pos);
        moveStep(from, from + Number(button.dataset.move));
      };
    });
    let dragFrom = null;
    list.querySelectorAll(".order-item").forEach((item) => {
      item.ondragstart = () => (dragFrom = Number(item.dataset.pos));
      item.ondragover = (event) => event.preventDefault();
      item.ondrop = (event) => {
        event.preventDefault();
        if (dragFrom !== null) moveStep(dragFrom, Number(item.dataset.pos));
        dragFrom = null;
      };
    });
  }

  function moveStep(from, to) {
    const { order } = run.view;
    if (to < 0 || to >= order.length || from === to) return;
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    drawOrderList();
  }

  function answerOrder() {
    if (run.view.answered) return;
    const { order } = run.view;
    const correctCount = order.filter((stepIndex, position) => stepIndex === position).length;
    const share = correctCount / order.length;
    const fraction = share === 1 ? 1 : share >= 0.6 ? 0.5 : 0;
    run.view.answered = true;
    drawOrderList();
    document.getElementById("submit-order").remove();
    resolve(fraction, `${correctCount}/${order.length} steps in the right place.`);
  }

  // ---- incident

  const SPARK_LEVELS = "▁▂▃▄▅▆▇█";
  // A terminal line like "5xx ratio   ▁▂▅▇█  (note)" becomes a chart panel.
  const SPARK_LINE = /^(\S.*?)\s+([▁▂▃▄▅▆▇█╱╲]{3,})\s*(.*)$/;
  const BAD_METRIC = /5xx|error|waiting|preempt|restart|lag|timeout|latency|memory|kv_cache/i;
  const ALERT_LINE = /^\[(FIRING|ALERT|PAGE)\]\s*/;

  function incidentStartClock(challenge) {
    const match = /\b(\d{1,2}):(\d{2})\b/.exec(challenge.steps[challenge.start].text);
    return match ? Number(match[1]) * 60 + Number(match[2]) : 14 * 60 + 12;
  }

  function clockText(totalMinutes) {
    const minutes = ((totalMinutes % 1440) + 1440) % 1440;
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  }

  function sparkValues(glyphs) {
    return [...glyphs].map((g) => (g === "╱" ? 1 : g === "╲" ? 0.3 : (SPARK_LEVELS.indexOf(g) + 1) / SPARK_LEVELS.length));
  }

  function panelSvg(values, bad) {
    const width = 120;
    const height = 36;
    const step = values.length > 1 ? width / (values.length - 1) : width;
    const points = values.map((v, i) => [Math.round(i * step * 10) / 10, Math.round((height - 2 - v * (height - 6)) * 10) / 10]);
    const line = points.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ");
    return `<svg class="panel-chart ${bad ? "bad" : ""}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
        <path class="panel-grid" d="M0,${height / 3} H${width} M0,${(2 * height) / 3} H${width}" />
        <path class="panel-area" d="${line} L${width},${height} L0,${height} Z" />
        <path class="panel-line" d="${line}" />
      </svg>`;
  }

  // Render terminal lines. Group sparkline lines into a row of chart panels.
  function terminalHtml(lines) {
    let html = "";
    let panels = [];
    const flushPanels = () => {
      if (panels.length) html += `<div class="panels">${panels.join("")}</div>`;
      panels = [];
    };
    for (const line of lines) {
      const match = SPARK_LINE.exec(line);
      if (match) {
        const [, label, glyphs, note] = match;
        const values = sparkValues(glyphs);
        panels.push(`<figure class="panel" aria-label="${esc(label)}: ${esc(note)}">
            <figcaption>${esc(label.trim())}</figcaption>${panelSvg(values, BAD_METRIC.test(label))}
            ${note ? `<span class="panel-note">${esc(note.replace(/^\(|\)$/g, ""))}</span>` : ""}</figure>`);
      } else {
        flushPanels();
        const alert = ALERT_LINE.exec(line);
        html += alert
          ? `<div class="t-out t-alert"><span class="t-badge">${esc(alert[1])}</span>${esc(line.slice(alert[0].length))}</div>`
          : `<div class="t-out">${esc(line)}</div>`;
      }
    }
    flushPanels();
    return html;
  }

  // Draw the error budget as a burn-down line over the decisions so far.
  function burnDownSvg(history, budget) {
    const width = 200;
    const height = 54;
    const slots = Math.max(8, history.length);
    const x = (i) => Math.round((i / (slots - 1)) * (width - 8) + 4);
    const y = (v) => Math.round(height - 4 - (Math.max(0, v) / budget) * (height - 8));
    const points = history.map((v, i) => `${x(i)},${y(v)}`).join(" ");
    const last = history[history.length - 1];
    return `<svg class="burn" viewBox="0 0 ${width} ${height}" role="img" aria-label="Error budget ${Math.max(0, last)}% left">
        <line class="burn-target" x1="4" x2="${width - 4}" y1="${y(budget * 0.8)}" y2="${y(budget * 0.8)}" />
        <text class="burn-label" x="${width - 4}" y="${y(budget * 0.8) - 3}">80%</text>
        <line class="burn-floor" x1="4" x2="${width - 4}" y1="${y(0)}" y2="${y(0)}" />
        <polyline class="burn-line" points="${points}" />
        <circle class="burn-dot" cx="${x(history.length - 1)}" cy="${y(last)}" r="3.5" />
      </svg>`;
  }

  function drawPager(body) {
    const { challenge, incident } = run.view;
    const first = challenge.steps[challenge.start];
    const alertIndex = first.terminal.findIndex((line) => ALERT_LINE.test(line));
    const headline = alertIndex >= 0 ? first.terminal[alertIndex].replace(ALERT_LINE, "") : challenge.title;
    const details = first.terminal
      .filter((_, i) => i !== alertIndex)
      .slice(0, 5)
      .map((line) => {
        const pair = /^\s*([^:]{2,28}):\s+(.+)$/.exec(line);
        return pair ? `<dt>${esc(pair[1].trim())}</dt><dd>${esc(pair[2])}</dd>` : `<dd class="wide">${esc(line.trim())}</dd>`;
      })
      .join("");
    body.innerHTML = `
      <div class="pager" role="alertdialog" aria-labelledby="pager-title">
        <div class="pager-device">
          <div class="pager-top"><span class="pager-led" aria-hidden="true"></span>ALERT · ${clockText(incident.startClock)} · incident owner: you</div>
          <h2 id="pager-title" class="pager-title">${esc(headline)}</h2>
          ${details ? `<dl class="pager-details">${details}</dl>` : ""}
          <div class="pager-meta">Error budget left: <b>${incident.budget}%</b>. Every action costs time. Every bad action costs budget.</div>
          <button class="btn destructive" id="ack">Acknowledge and investigate <kbd>Enter</kbd></button>
        </div>
      </div>`;
    const ack = () => {
      incident.acked = true;
      drawIncident(document.getElementById("challenge-body"));
    };
    body.querySelector("#ack").onclick = ack;
    body.querySelector("#ack").focus({ preventScroll: true });
    FX.play("page");
    keyHandler = (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        ack();
      }
    };
  }

  function drawIncident(body) {
    const { challenge, incident } = run.view;
    if (!incident.acked) return drawPager(body);
    const step = incident.done ? null : challenge.steps[incident.step];
    const budgetPercent = Math.max(0, incident.budget);
    const budgetClass = budgetPercent > 66 ? "ok" : budgetPercent > 33 ? "meh" : "off";
    const hitClass = incident.lastSeverity ? `hit-${incident.lastSeverity}` : "";
    body.innerHTML = `
      <div class="incident-head">
        <h2><span class="incident-dot ${incident.done ? "resolved" : ""}" aria-hidden="true"></span>${md(challenge.title)}</h2>
        <div class="budget ${budgetClass} ${hitClass}">
          <div class="budget-text"><span>Error budget</span><b>${budgetPercent}%</b></div>
          ${burnDownSvg(incident.history, challenge.budget)}
        </div>
      </div>
      <div class="terminal-window ${hitClass}">
        <div class="terminal-bar">
          <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
          <span>you@deploy — incident</span>
          <span class="clock" title="Incident time">${clockText(incident.startClock + incident.minutes)} · T+${incident.minutes} min</span>
        </div>
        <div class="terminal" id="terminal">
          ${incident.log.join("")}
          ${step ? `<div class="t-narr">${md(step.text)}</div>${terminalHtml(step.terminal)}` : `<div class="t-final">${md(incident.finalText)}</div>`}
        </div>
      </div>
      ${incident.done ? "" : `<p class="prompt small">What do you do?</p>
      <ol class="options">
        ${step.choices.map((choice, i) => `<li><button class="option" data-choice="${i}"><kbd>${i + 1}</kbd><span>${md(choice.label)}</span></button></li>`).join("")}
      </ol>`}`;
    const terminal = body.querySelector("#terminal");
    terminal.scrollTop = terminal.scrollHeight;
    body.querySelectorAll("[data-choice]").forEach((el) => (el.onclick = () => chooseIncident(Number(el.dataset.choice))));
    keyHandler = (event) => {
      if (commonKeys(event)) return;
      const number = Number(event.key);
      if (step && number >= 1 && number <= step.choices.length) chooseIncident(number - 1);
    };
  }

  function chooseIncident(choiceIndex) {
    const { challenge, incident } = run.view;
    if (incident.done || !incident.acked) return;
    const step = challenge.steps[incident.step];
    const choice = step.choices[choiceIndex];
    incident.budget -= choice.cost;
    incident.history.push(Math.max(0, incident.budget));
    // Each action takes time. A bad action takes longer.
    incident.minutes += 3 + Math.round(choice.cost / 3);
    const severity = choice.cost <= 5 ? "good" : choice.cost <= 15 ? "meh" : "bad";
    incident.lastSeverity = severity;
    if (choice.next !== "end") FX.play(severity === "good" ? "select" : severity === "meh" ? "partial" : "wrong");
    incident.log.push(
      `<div class="t-narr">${md(step.text)}</div>` +
        terminalHtml(step.terminal) +
        `<div class="t-cmd">› ${md(choice.label)}</div>` +
        `<div class="t-note ${severity}"># ${md(choice.feedback)}${choice.cost ? ` <b>(−${choice.cost}% budget)</b>` : ""}</div>`,
    );
    if (choice.cost > 0) floatChip(`−${choice.cost}% budget`, severity === "good" ? "meh" : "bad");
    if (incident.budget <= 0) {
      incident.budget = 0;
      incident.done = true;
      finishIncident(true);
      return;
    }
    if (choice.next === "end") {
      incident.done = true;
      finishIncident(false);
      return;
    }
    incident.step = choice.next;
    drawIncident(document.getElementById("challenge-body"));
  }

  function finishIncident(breached) {
    const { challenge, incident } = run.view;
    const body = document.getElementById("challenge-body");
    const fraction = breached ? 0 : incident.budget / challenge.budget;
    incident.finalText = breached
      ? `**SLO breached** at ${clockText(incident.startClock + incident.minutes)}. The error budget is gone. Time to write the postmortem.`
      : `**Incident resolved** at ${clockText(incident.startClock + incident.minutes)}, after ${incident.minutes} minutes, with ${incident.budget}% of the error budget left.`;
    drawIncident(body);
    if (!breached && incident.budget >= 80) unlockAchievement("zero-downtime");
    resolve(fraction, breached ? "SLO breached." : `Resolved with ${incident.budget}% budget left.`);
  }

  // ---- scoring and feedback

  function resolve(fraction, verdict) {
    const { challenge } = run.view;
    run.view.answered = true;
    const base = 10 * challenge.difficulty;
    const wagered = WAGERED_TYPES.has(challenge.type);
    const wager = wagered ? run.view.wager : 1;
    const comboMultiplier = 1 + Math.min(state.streak, MAX_COMBO_STEPS) * COMBO_STEP_BONUS;

    let xpDelta;
    if (challenge.type === "incident") xpDelta = Math.round(base * 3 * fraction);
    else if (fraction > 0) xpDelta = Math.round(base * wager * fraction * comboMultiplier);
    else xpDelta = -Math.round(base * WRONG_BET_PENALTY[wager]);

    if (fraction >= 1) {
      state.streak++;
      state.bestStreak = Math.max(state.bestStreak, state.streak);
    } else if (fraction === 0) state.streak = 0;

    const track = run.level.region;
    state.stats.tracks[track] = state.stats.tracks[track] || { n: 0, c: 0 };
    state.stats.tracks[track].n++;
    state.stats.tracks[track].c += fraction;
    if (wagered) {
      state.stats.wager[wager].n++;
      state.stats.wager[wager].c += fraction;
      if (wager === 3 && fraction >= 1) {
        state.highRollerWins++;
        if (state.highRollerWins >= 5) unlockAchievement("high-roller");
      }
      if (wager === 3 && fraction === 0) unlockAchievement("overconfident");
    }
    if (state.streak >= 7) unlockAchievement("streak-7");
    saveState();

    const previousRunXp = run.xp;
    run.xp += xpDelta;
    run.results[run.index] = { fraction, xp: xpDelta };

    const signedXp = (value) => `${value >= 0 ? "+" : ""}${value} XP`;
    app.querySelectorAll("[data-wager]").forEach((el) => (el.disabled = true));
    animateCount(app.querySelector(".run-xp"), previousRunXp, run.xp, signedXp, 700);
    const streakNode = app.querySelector(".hud-streak");
    if (streakNode) {
      streakNode.innerHTML = streakHtml(state.streak);
      streakNode.setAttribute("aria-label", `Streak ${state.streak}`);
      if (fraction >= 1) {
        streakNode.classList.remove("bump");
        void streakNode.offsetWidth;
        streakNode.classList.add("bump");
      }
    }
    const verdictKind = fraction >= 1 ? "good" : fraction > 0 ? "part" : "bad";
    flashCard(verdictKind);
    FX.play(fraction >= 1 ? "correct" : fraction > 0 ? "partial" : "wrong");
    if (fraction >= 1) {
      const hit = app.querySelector(".option.correct, .code-line.correct, .logscale .truth, .incident-dot") || app.querySelector(".console");
      FX.burst(hit, { count: wagered ? 12 + wager * 6 : 22 });
    }
    if (xpDelta !== 0) floatChip(signedXp(xpDelta), xpDelta > 0 ? "good" : "bad");
    if (fraction >= 1 && [3, 5, 7, 10, 15, 20].includes(state.streak)) {
      toast(`<span class="toast-icon">🔥</span><div><b>${state.streak} in a row</b><br>Combo bonus ×${(1 + Math.min(state.streak, MAX_COMBO_STEPS) * COMBO_STEP_BONUS).toFixed(1)} on the next answer.</div>`, "gold");
    }
    const pip = app.querySelectorAll(".pip")[run.index];
    if (pip) pip.className = "pip " + (fraction >= 1 ? "good" : fraction > 0 ? "part" : "bad");

    const verdictClass = fraction >= 1 ? "good" : fraction > 0 ? "part" : "bad";
    const comboNote = fraction > 0 && comboMultiplier > 1 && challenge.type !== "incident" ? ` · combo ×${comboMultiplier.toFixed(1)}` : "";
    const isLast = run.index === run.level.challenges.length - 1;
    document.getElementById("feedback").innerHTML = `
      <div class="feedback ${verdictClass}">
        <div class="feedback-head">
          <span class="verdict">${fraction >= 1 ? "✔" : fraction > 0 ? "◐" : "✘"} ${esc(verdict)}</span>
          <span class="xp-delta"><span class="xp-count">${signedXp(0)}</span>${wagered ? ` · bet ×${wager}` : ""}${comboNote}</span>
        </div>
        <p>${md(challenge.explain)}</p>
        ${sourceHtml(challenge.source)}
        <button class="btn primary" id="next">${isLast ? "Finish level" : "Next"} <kbd>Enter</kbd></button>
      </div>`;
    animateCount(document.querySelector(".xp-count"), 0, xpDelta, signedXp, 700);
    const nextButton = document.getElementById("next");
    nextButton.onclick = nextChallenge;
    nextButton.focus({ preventScroll: true });
    document.getElementById("feedback").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function nextChallenge() {
    if (!run || !run.view.answered) return;
    if (run.index < run.level.challenges.length - 1) {
      run.index++;
      renderChallenge();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else finishLevel();
  }

  function finishLevel() {
    run.finished = true;
    keyHandler = null;
    const level = run.level;
    const meanFraction = run.results.reduce((sum, r) => sum + r.fraction, 0) / run.results.length;
    const stars = meanFraction >= 0.95 ? 3 : meanFraction >= 0.75 ? 2 : meanFraction >= 0.5 ? 1 : 0;
    const levelXp = Math.max(0, run.xp);
    const rankBefore = rankInfo(totalXp()).title;
    const previous = state.levels[level.id] || { stars: 0, bestXp: 0, attempts: 0 };
    const xpGain = Math.max(0, levelXp - previous.bestXp);
    state.levels[level.id] = {
      stars: Math.max(previous.stars, stars),
      bestXp: Math.max(previous.bestXp, levelXp),
      attempts: (previous.attempts || 0) + 1,
    };
    if (stars >= 1 && !level.boss) unlockAchievement("first-clear");
    if (stars === 3) unlockAchievement("perfect-level");
    const { chapter, chapterIndex } = levelLookup[level.id];
    const chapterDone = isChapterDone(chapter);
    if (chapterDone && chapterIndex === 0) unlockAchievement("chapter-1");
    if (chapterDone && chapterIndex === 2) unlockAchievement("chapter-3");
    if (chapters.every(isChapterDone)) unlockAchievement("global-minimum");
    const rankAfter = rankInfo(totalXp()).title;
    const nextChapterIndex = chapterDone && level.boss && chapters[chapterIndex + 1] ? chapterIndex + 1 : null;
    const gameDone = chapterDone && level.boss && !chapters[chapterIndex + 1];
    saveState();

    const showResults = () => {
      const recap = level.challenges
        .map((challenge, i) => {
          const result = run.results[i];
          const icon = result.fraction >= 1 ? "✔" : result.fraction > 0 ? "◐" : "✘";
          const label = challenge.type === "incident" ? challenge.title : challenge.prompt;
          return `<li class="${result.fraction >= 1 ? "good" : result.fraction > 0 ? "part" : "bad"}"><span>${icon}</span><span class="recap-text">${md(label.length > 110 ? label.slice(0, 107) + "…" : label)}</span><span>${result.xp >= 0 ? "+" : ""}${result.xp}</span></li>`;
        })
        .join("");
      app.innerHTML = `
        ${hud()}
        <main class="results-screen" style="--node-color:${REGIONS[level.region].color}">
          <div class="results-emblem ${stars ? "won" : ""}" aria-hidden="true"><span class="rays"></span>${BRAND.img(stars ? "wikipedia" : "wikimedia", "", "")}</div>
          <p class="level-region">${esc(REGIONS[level.region].name)}</p>
          <h1>${esc(level.title)}</h1>
          <div class="big-stars ${stars ? "" : "fail"}" aria-label="${stars} of 3 stars">${[0, 1, 2].map((i) => `<span class="${i < stars ? "star-on" : "star-off"}" style="animation-delay:${0.25 + i * 0.35}s">${i < stars ? "★" : "☆"}</span>`).join("")}</div>
          <p class="results-summary">${stars ? (chapterDone && level.boss ? `${esc(chapter.title)} complete.` : "Level cleared.") : "Not cleared. You need at least 50% to pass. Read the explanations and try again."}
            Score ${Math.round(meanFraction * 100)}% · <span class="level-xp">${levelXp}</span> XP this run${xpGain ? ` · <b>+${xpGain} XP to your total</b>` : previous.bestXp ? " · no improvement on your best run" : ""}</p>
          <ol class="recap">${recap}</ol>
          ${gameDone ? `<div class="teaser-card"><b>You finished Loss Landscape.</b><p>Every region cleared. Check your calibration in the profile, then replay levels for three stars.</p></div>` : ""}
          <div class="title-actions">
            ${nextChapterIndex !== null ? `<button class="btn primary" id="next-chapter">Start ${esc(chapters[nextChapterIndex].title)} <kbd>Enter</kbd></button>` : ""}
            <button class="btn ${nextChapterIndex !== null ? "" : "primary"}" id="to-map">World map${nextChapterIndex !== null ? "" : " <kbd>Enter</kbd>"}</button>
            <button class="btn ghost" id="retry">Retry level</button>
          </div>
        </main>`;
      bindHud();
      FX.setTint(stars ? "var(--color-gold)" : REGIONS[level.region].color);
      FX.play(stars ? "level" : "fail");
      for (let i = 0; i < stars; i++) setTimeout(() => FX.play("star"), 550 + i * 350);
      animateCount(app.querySelector(".level-xp"), 0, levelXp, String, 900);
      if (stars === 3 || (chapterDone && level.boss && stars >= 1)) setTimeout(() => confetti(level.boss ? 140 : 80), 900);
      if (rankAfter !== rankBefore) {
        setTimeout(() => {
          toast(`<span class="toast-icon">🎓</span><div><b>Promoted to ${esc(rankAfter)}</b><br>${totalXp()} XP in total.</div>`, "gold");
          confetti(60);
        }, 1600);
      }
      const goForward = nextChapterIndex !== null ? () => openChapter(nextChapterIndex) : renderMap;
      document.getElementById("to-map").onclick = renderMap;
      const nextChapterButton = document.getElementById("next-chapter");
      if (nextChapterButton) nextChapterButton.onclick = goForward;
      document.getElementById("retry").onclick = () => openLevel(level.id);
      keyHandler = (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          goForward();
        }
      };
    };
    if (stars >= 1) playDialog(level.outro, showResults);
    else showResults();
  }

  // ---------------------------------------------------------------- debug dojo
  // A simulated shell. No command runs for real. Each scenario scripts the output
  // of its commands, its files, and the state changes that a fix causes.

  const SHELL_BUILTINS = ["help", "clear", "history", "hint", "ls", "cat", "grep", "edit", "vim", "vi", "nano", "pwd", "whoami", "echo", "objectives", "cd"];
  const KNOWN_BINARIES = new Set(["python", "python3", "pip", "ssh", "sudo", "docker", "git", "make", "top", "ps", "kill", "systemctl", "journalctl", "sed", "awk", "less", "more", "tail", "head", "wget", "rm", "mv", "cp", "find", "jq"]);
  const HINT_PENALTY = 0.15;

  function isScenarioUnlocked(scenario) {
    if (!scenario.unlockAfter) return true;
    const chapter = chapters.find((c) => c.id === scenario.unlockAfter);
    return !chapter || isChapterDone(chapter);
  }

  function renderDojo() {
    FX.setTint("var(--data)");
    run = null;
    dojoRun = null;
    keyHandler = null;
    const cards = dojoScenarios
      .map((scenario) => {
        const unlocked = isScenarioUnlocked(scenario);
        const record = state.dojo[scenario.id];
        const region = REGIONS[scenario.track] || REGIONS.liftwing;
        const chapter = chapters.find((c) => c.id === scenario.unlockAfter);
        return `<button class="dojo-card ${unlocked ? "" : "locked"}" data-scenario="${esc(scenario.id)}" ${unlocked ? "" : "disabled"} style="--node-color:${region.color}">
            <span class="dojo-card-icon">${ICONS.icon(unlocked ? scenario.icon || "terminal" : "lock")}</span>
            <span class="dojo-card-track">${esc(region.track)} · tier ${scenario.difficulty}</span>
            <span class="dojo-card-title">${esc(scenario.title)}</span>
            <span class="dojo-card-teaser">${unlocked ? md(scenario.teaser || "") : `Unlocks when you finish ${esc(chapter ? chapter.title : scenario.unlockAfter)}.`}</span>
            <span class="dojo-card-stars">${record ? starsText(record.stars) : unlocked ? "new" : ""}</span>
          </button>`;
      })
      .join("");
    app.innerHTML = `
      ${hud()}
      <main class="dojo-screen">
        <h1 class="chapter-title"><span class="chapter-eyebrow">${BRAND.img("wikitech", "eyebrow-logo", "")} Runbooks from Wikitech</span>${ICONS.icon("terminal", "title-icon")}Debug Dojo</h1>
        <p class="dojo-intro">Each scenario drops you on a deployment host with a broken service. Type commands, read the output, fix the config, and verify. Type <code>help</code> to see what works. Destructive commands burn error budget. Hints cost XP.</p>
        <div class="dojo-grid">${cards}</div>
      </main>`;
    bindHud();
    app.querySelectorAll("[data-scenario]").forEach((el) => {
      if (!el.disabled) el.onclick = () => openScenario(el.dataset.scenario);
    });
  }

  function openScenario(scenarioId) {
    const scenario = dojoScenarios.find((s) => s.id === scenarioId);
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
    };
    renderShell();
    shellPrint(`<div class="t-narr">${md(scenario.brief)}</div>`);
    shellPrint(`<div class="t-dim"># Type <b>help</b> for the commands you can use. Type <b>objectives</b> to see your goals.</div>`);
  }

  function renderShell() {
    const { scenario } = dojoRun;
    const region = REGIONS[scenario.track] || REGIONS.liftwing;
    app.innerHTML = `
      ${hud()}
      <main class="dojo-play" style="--node-color:${region.color}">
        <div class="level-head">
          <button class="btn ghost small" data-action="dojo">← Dojo</button>
          <h1>${esc(scenario.title)}</h1>
        </div>
        <div class="dojo-layout">
          <section class="terminal-window shell-window">
            <div class="terminal-bar">
              <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
              <span>${esc(scenario.host || "you@deploy")} — bash</span>
              <span class="clock">${dojoRun.commandCount} commands</span>
            </div>
            <div class="terminal shell-out" id="shell-out" aria-live="polite"></div>
            <div id="shell-bottom"></div>
          </section>
          <aside class="dojo-side" id="dojo-side"></aside>
        </div>
      </main>`;
    bindHud();
    drawShellInput();
    updateDojoSide();
    keyHandler = null;
  }

  function shellPrompt() {
    return `${esc(dojoRun.scenario.host || "you@deploy")}:${esc(dojoRun.scenario.cwd || "~")}$`;
  }

  function shellPrint(html) {
    const out = document.getElementById("shell-out");
    if (!out) return;
    out.insertAdjacentHTML ? out.insertAdjacentHTML("beforeend", html) : (out.innerHTML += html);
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
    bottom.innerHTML = `
      <form class="shell-input" autocomplete="off">
        <label class="ps1" for="shell-in">${shellPrompt()}</label>
        <input id="shell-in" type="text" spellcheck="false" autocapitalize="off" aria-label="Shell command" />
      </form>`;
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
      }
    };
    input.focus({ preventScroll: true });
    const out = document.getElementById("shell-out");
    if (out) out.onclick = () => input.focus({ preventScroll: true });
  }

  // Complete the last word from built-ins, file names and the scenario vocabulary.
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
      floatChip("✔ objective", "good");
    }
  }

  function spendBudget(cost, note) {
    if (!cost) return;
    dojoRun.budget = Math.max(0, dojoRun.budget - cost);
    shellPrint(`<div class="t-note bad"># ${md(note || "That action hurt production.")} <b>(−${cost}% budget)</b></div>`);
    const side = document.querySelector(".dojo-budget");
    if (side) {
      side.classList.remove("hit-bad");
      void side.offsetWidth;
      side.classList.add("hit-bad");
    }
  }

  // Run one built-in command. Return null when the command is not a built-in.
  function runBuiltin(name, args) {
    const files = dojoRun.files;
    switch (name) {
      case "help": {
        const lines = ["Built-in: help, objectives, hint, clear, history, ls, cat FILE, grep [-i] [-n] PATTERN FILE, edit FILE (also vim/nano), CMD | grep PATTERN, CMD | head -n N, CMD | tail -n N"];
        if (dojoRun.scenario.help) lines.push("", "In this scenario:", ...dojoRun.scenario.help.map((h) => "  " + h));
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
        return { lines: [dojoRun.scenario.cwd ? dojoRun.scenario.cwd.replace(/^~/, "/home/you") : "/home/you"] };
      case "whoami":
        return { lines: ["you"] };
      case "cd":
        return { lines: [`# This scenario keeps you in ${dojoRun.scenario.cwd || "~"}. Give paths to commands instead.`] };
      case "echo":
        return { lines: [args.join(" ").replace(/^["']|["']$/g, "")] };
      case "ls":
        return { lines: [Object.keys(files).sort().join("  ")] };
      case "cat": {
        if (!args.length) return { lines: ["cat: missing file operand"], kind: "err" };
        const lines = [];
        for (const file of args) {
          if (!(file in files)) return { lines: [`cat: ${file}: No such file or directory`], kind: "err" };
          lines.push(...files[file].replace(/\n$/, "").split("\n"));
        }
        return { lines };
      }
      case "grep": {
        const flags = args.filter((a) => a.startsWith("-"));
        const rest = args.filter((a) => !a.startsWith("-"));
        const [pattern, file] = [rest[0], rest[1]];
        if (!pattern || !file) return { lines: ["usage: grep [-i] [-n] PATTERN FILE"], kind: "err" };
        if (!(file in files)) return { lines: [`grep: ${file}: No such file or directory`], kind: "err" };
        return { lines: grepLines(files[file].split("\n"), pattern.replace(/^["']|["']$/g, ""), flags.join("")) };
      }
      case "edit":
      case "vim":
      case "vi":
      case "nano": {
        const file = args[0];
        if (!file) return { lines: [`${name}: give a file name`], kind: "err" };
        if (!(file in files)) return { lines: [`${name}: ${file}: no such file in this scenario`], kind: "err" };
        dojoRun.editing = file;
        drawShellInput();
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

  // Evaluate one command without a pipe. Return { lines, kind }.
  function evaluateCommand(command) {
    const [name, ...args] = command.split(" ");
    const scenario = dojoRun.scenario;
    // Scenario commands win over built-ins, so a scenario can script "cat" of a pod file, for example.
    for (const entry of scenario.commands) {
      let matcher;
      try {
        matcher = new RegExp(entry.match);
      } catch (e) {
        continue;
      }
      if (!matcher.test(command) || !conditionHolds(entry.when)) continue;
      if (entry.set) Object.assign(dojoRun.flags, entry.set);
      const output = typeof entry.output === "string" ? entry.output.split("\n") : entry.output || [];
      // The caller prints the output first, then the note, the cost and the objectives.
      return { lines: output, kind: entry.error ? "err" : "out", complete: entry.complete, cost: entry.cost, note: entry.note };
    }
    const builtin = runBuiltin(name, args);
    if (builtin) return builtin;
    if (scenario.usage && scenario.usage[name]) return { lines: [].concat(scenario.usage[name]), kind: "err" };
    if (KNOWN_BINARIES.has(name)) return { lines: [`${name}: not available in this scenario. Type help to see what you can use.`], kind: "err" };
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
    const clock = document.querySelector(".shell-window .clock");
    if (clock) clock.textContent = `${dojoRun.commandCount} commands`;

    // Support one simple pipe into grep, head or tail.
    const [left, ...pipes] = command.split(" | ");
    const result = evaluateCommand(left);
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
    completeObjectives(result.complete);
    afterShellStep();
  }

  // Save an edited file, then apply the scenario's file rules.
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
        <div class="editor-bar">${ICONS.icon("pencil")} Editing <b>${esc(file)}</b><span class="editor-keys"><kbd>Ctrl</kbd>+<kbd>S</kbd> save · <kbd>Esc</kbd> cancel</span></div>
        <textarea id="editor-text" spellcheck="false" aria-label="Contents of ${esc(file)}">${esc(dojoRun.files[file])}</textarea>
        <div class="editor-actions"><button class="btn primary small" id="editor-save">Save</button><button class="btn small" id="editor-cancel">Cancel</button></div>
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
    updateDojoSide();
  }

  function scenarioXp() {
    const { scenario, budget, hintsUsed } = dojoRun;
    const base = 40 * scenario.difficulty;
    return Math.round(base * (budget / 100) * Math.max(0.4, 1 - HINT_PENALTY * hintsUsed));
  }

  function afterShellStep() {
    if (!dojoRun || dojoRun.finished) return;
    const { scenario } = dojoRun;
    if (dojoRun.budget <= 0) return finishScenario("breached");
    if (scenario.objectives.every((o) => dojoRun.done.has(o.id))) return finishScenario("solved");
    updateDojoSide();
  }

  function finishScenario(outcome) {
    const { scenario } = dojoRun;
    dojoRun.finished = true;
    dojoRun.outcome = outcome;
    let stars = 0;
    let xp = 0;
    if (outcome === "solved") {
      stars = dojoRun.budget >= 80 && dojoRun.hintsUsed === 0 ? 3 : dojoRun.budget >= 50 && dojoRun.hintsUsed <= 1 ? 2 : 1;
      xp = scenarioXp();
      const rankBefore = rankInfo(totalXp()).title;
      const previous = state.dojo[scenario.id] || { stars: 0, bestXp: 0, attempts: 0 };
      state.dojo[scenario.id] = { stars: Math.max(previous.stars, stars), bestXp: Math.max(previous.bestXp, xp), attempts: previous.attempts + 1 };
      saveState();
      const rankAfter = rankInfo(totalXp()).title;
      confetti(stars === 3 ? 120 : 60);
      FX.play("level");
      if (rankAfter !== rankBefore) toast(`<span class="toast-icon">🎓</span><div><b>Promoted to ${esc(rankAfter)}</b><br>${totalXp()} XP in total.</div>`, "gold");
      shellPrint(`<div class="t-final">✔ Service healthy. Solved in ${dojoRun.commandCount} commands with ${dojoRun.budget}% budget left.</div>`);
    } else if (outcome === "breached") {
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
    const side = document.getElementById("dojo-side");
    if (side) {
      side.innerHTML = `
        <div class="dojo-result ${outcome}">
          <div class="big-stars ${stars ? "" : "fail"}" aria-label="${stars} of 3 stars">${[0, 1, 2].map((i) => `<span class="${i < stars ? "star-on" : "star-off"}" style="animation-delay:${0.2 + i * 0.3}s">${i < stars ? "★" : "☆"}</span>`).join("")}</div>
          <p><b>${outcome === "solved" ? `+${xp} XP` : outcome === "breached" ? "SLO breached" : "Solution shown"}</b> · ${dojoRun.commandCount} commands · ${dojoRun.hintsUsed} hints · ${dojoRun.budget}% budget</p>
          <div class="feedback ${outcome === "solved" ? "good" : "bad"}"><p>${md(scenario.explain)}</p>
            ${sourceHtml(scenario.source)}</div>
          <div class="title-actions"><button class="btn primary" id="dojo-back">Back to the Dojo</button><button class="btn" id="dojo-retry">Retry</button></div>
        </div>`;
      side.querySelector("#dojo-back").onclick = renderDojo;
      side.querySelector("#dojo-retry").onclick = () => openScenario(scenario.id);
    }
  }

  function updateDojoSide() {
    const side = document.getElementById("dojo-side");
    if (!side || !dojoRun || dojoRun.finished) return;
    const { scenario, budget } = dojoRun;
    const budgetClass = budget > 66 ? "ok" : budget > 33 ? "meh" : "off";
    const hintsLeft = (scenario.hints || []).length - dojoRun.hintsUsed;
    side.innerHTML = `
      <section class="dojo-brief"><h2>${BRAND.img("wikitech", "ticket-logo", "")}Ticket</h2><p>${md(scenario.brief)}</p></section>
      <section><h2>Objectives</h2><ul class="objectives">${scenario.objectives
        .map((o) => `<li class="${dojoRun.done.has(o.id) ? "done" : ""}"><span class="check" aria-hidden="true">${dojoRun.done.has(o.id) ? "✔" : ""}</span>${md(o.text)}</li>`)
        .join("")}</ul></section>
      <section class="dojo-budget budget ${budgetClass}">
        <div class="budget-text"><span>Error budget</span><b>${budget}%</b></div>
        <div class="budget-bar"><div style="width:${budget}%"></div></div>
      </section>
      <section class="dojo-buttons">
        <button class="btn small" id="dojo-hint" ${hintsLeft ? "" : "disabled"}>💡 Hint (${hintsLeft} left, −${Math.round(HINT_PENALTY * 100)}% XP)</button>
        <button class="btn ghost small" id="dojo-solution">Show solution</button>
      </section>`;
    side.querySelector("#dojo-hint").onclick = () => {
      giveHint();
      const input = document.getElementById("shell-in");
      if (input) input.focus({ preventScroll: true });
    };
    side.querySelector("#dojo-solution").onclick = () => {
      if (window.confirm("Show the solution? This ends the attempt with no stars.")) finishScenario("gave-up");
    };
  }

  // ---------------------------------------------------------------- profile

  // The accuracy above which each bet pays off, from WRONG_BET_PENALTY.
  // ×2 beats ×1 above 50%. ×3 beats ×2 above 75%. ×1 has no threshold.
  const CALIBRATION_TARGETS = { 1: 0, 2: 50, 3: 75 };

  // Horizontal bars: accuracy per track. The label names each bar, so the chart needs no legend.
  function masteryChart() {
    return `<div class="mastery" role="list">${Object.keys(REGIONS)
      .map((region) => {
        const stats = state.stats.tracks[region] || { n: 0, c: 0 };
        const percent = stats.n ? Math.round((stats.c / stats.n) * 100) : 0;
        const tooltip = stats.n ? `${REGIONS[region].track}: ${percent}% over ${stats.n} answers` : `${REGIONS[region].track}: no answers yet`;
        return `<div class="mastery-row" role="listitem" title="${esc(tooltip)}" style="--node-color:${REGIONS[region].color}">
            <span class="mastery-label">${ICONS.icon(REGION_ICONS[region])}${esc(REGIONS[region].track)}</span>
            <span class="mastery-track"><span class="mastery-bar" style="width:${percent}%"></span></span>
            <span class="mastery-value">${stats.n ? percent + "%" : "—"} <small>${stats.n} ans.</small></span>
          </div>`;
      })
      .join("")}</div>`;
  }

  // Columns: your accuracy per bet level, with a dashed target mark for each level.
  function calibrationChart() {
    const width = 420;
    const height = 190;
    const left = 40;
    const bottom = 160;
    const top = 16;
    const y = (percent) => bottom - (percent / 100) * (bottom - top);
    const slot = (width - left - 10) / WAGERS.length;
    const columns = WAGERS.map((w, i) => {
      const stats = state.stats.wager[w.value];
      const percent = stats.n ? Math.round((stats.c / stats.n) * 100) : null;
      const center = left + slot * i + slot / 2;
      const target = CALIBRATION_TARGETS[w.value];
      const barWidth = 34;
      const bar = percent === null
        ? `<text class="calib-empty" x="${center}" y="${bottom - 8}">no bets yet</text>`
        : `<path class="calib-bar" d="M${center - barWidth / 2},${bottom} V${y(percent) + 4} q0,-4 4,-4 H${center + barWidth / 2 - 4} q4,0 4,4 V${bottom} Z"><title>${w.label} ×${w.value}: ${percent}% right over ${stats.n} bets${target ? ` (pays off above ${target}%)` : ""}</title></path>
           <text class="calib-value" x="${center}" y="${y(percent) - 6}">${percent}%</text>`;
      return `${bar}
        ${target ? `<line class="calib-target" x1="${center - 30}" x2="${center + 30}" y1="${y(target)}" y2="${y(target)}"><title>×${w.value} pays off above ${target}%</title></line>` : ""}
        <rect class="calib-hit" x="${center - slot / 2}" y="${top}" width="${slot}" height="${bottom - top}"><title>${w.label} ×${w.value}: ${percent === null ? "no bets yet" : `${percent}% right over ${stats.n} bets`}${target ? ` (pays off above ${target}%)` : ""}</title></rect>
        <text class="calib-axis" x="${center}" y="${bottom + 18}">${w.label} ×${w.value}</text>`;
    }).join("");
    const grid = [0, 50, 100]
      .map((p) => `<line class="calib-grid" x1="${left}" x2="${width - 10}" y1="${y(p)}" y2="${y(p)}"/><text class="calib-tick" x="${left - 6}" y="${y(p) + 4}">${p}%</text>`)
      .join("");
    return `<div class="calib-chart">
        <div class="chart-legend"><span><i class="swatch bar"></i>Your accuracy</span><span><i class="swatch target"></i>Break-even accuracy</span></div>
        <svg viewBox="0 0 ${width} ${height + 6}" role="img" aria-label="Accuracy per bet level compared with targets">${grid}${columns}</svg>
      </div>`;
  }

  function renderProfile() {
    const xp = totalXp();
    const rank = rankInfo(xp);
    const trackRows = masteryChart();
    const calibrationRows = WAGERS.map((w) => {
      const stats = state.stats.wager[w.value];
      return `<tr><td>${w.label} ×${w.value}</td><td>${stats.n}</td><td>${stats.n ? Math.round((stats.c / stats.n) * 100) + "%" : "—"}</td><td>${CALIBRATION_TARGETS[w.value] ? CALIBRATION_TARGETS[w.value] + "%" : "—"}</td></tr>`;
    }).join("");
    const achievementCards = Object.entries(ACHIEVEMENTS)
      .map(([id, a]) => `<div class="ach ${state.achievements[id] ? "got" : ""}" title="${esc(a.desc)}"><span>${a.icon}</span><b>${esc(a.title)}</b><small>${esc(a.desc)}</small></div>`)
      .join("");
    overlay.innerHTML = `
      <div class="modal" role="dialog" aria-label="Profile">
        <button class="modal-close" aria-label="Close">✕</button>
        <div class="profile-head">${BRAND.img("wikimedia", "profile-logo", "")}<div><span class="level-region">Wikimedia ML · rank ${RANKS.findIndex((r) => r.title === rank.title) + 1} of ${RANKS.length}</span>
        <h2>${esc(rank.title)} · ${xp} XP</h2></div></div>
        <p class="muted">${rank.next ? `${rank.next.xp - xp} XP to ${esc(rank.next.title)}` : "Top rank reached."} · Best streak ${state.bestStreak}</p>
        <h3>Chapters</h3>
        <ul class="chapter-summary">${chapters
          .map((chapter, index) => {
            const earned = chapter.levels.reduce((sum, l) => sum + ((state.levels[l.id] || {}).stars || 0), 0);
            return `<li class="${isChapterUnlocked(index) ? "" : "locked"}"><span>${esc(chapter.title)}</span><span class="stars-count">${isChapterUnlocked(index) ? `★ ${earned} / ${chapter.levels.length * 3}` : "🔒"}</span></li>`;
          })
          .join("")}</ul>
        <h3>Mastery by track</h3>
        ${trackRows}
        <h3>Calibration</h3>
        <p class="muted small">A bet pays off only when you are right often enough: ×2 above 50%, ×3 above 75%. Bars below their dashed mark mean you bet too high.</p>
        ${calibrationChart()}
        <details class="table-view"><summary>Show as a table</summary>
          <table class="calib"><thead><tr><th>Bet</th><th>Answers</th><th>Accuracy</th><th>Pays off above</th></tr></thead><tbody>${calibrationRows}</tbody></table>
        </details>
        <h3>Achievements</h3>
        <div class="ach-grid">${achievementCards}</div>
        <div class="title-actions"><button class="btn ghost small" id="reset-progress">Reset all progress</button></div>
      </div>`;
    overlay.classList.add("open");
    const close = () => {
      overlay.classList.remove("open");
      overlay.innerHTML = "";
      overlay.onclick = null;
      dialogKeyHandler = null;
    };
    overlay.querySelector(".modal-close").onclick = close;
    overlay.querySelector("#reset-progress").onclick = resetProgress;
    overlay.onclick = (event) => {
      if (event.target === overlay) close();
    };
    dialogKeyHandler = (event) => {
      if (event.key === "Escape") close();
    };
  }

  // ---------------------------------------------------------------- boot

  FX.startAmbient(document.getElementById("ambient"));

  if (!chapters.length) {
    app.innerHTML = '<p class="fatal">No content packs found. Check the script tags in index.html.</p>';
    return;
  }
  renderTitle();
})();
