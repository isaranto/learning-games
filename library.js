// The game library page. It lists the games from games.js.
// It reads each game's saved progress from localStorage. It sends no data anywhere.
(function () {
  "use strict";

  const LAST_PLAYED_KEY = "mlgames.lastPlayed";

  const ICONS = window.LL_ICONS || { icon: () => "" };
  const PWA = window.LL_PWA || { canInstall: () => false, install() {}, onChange() {} };
  const BRAND = window.LL_BRAND || { img: () => "", url: () => "", sisters: [], label: () => "" };
  const games = window.LL_GAMES || [];
  const root = document.getElementById("library");

  let activeTag = "All";
  let query = "";

  function storageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      /* Storage is not available. The page works without it. */
    }
  }

  function esc(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  // The library page is dark only. The shared tokens then use their dark values.
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", "dark");
  }

  function safeProgress(game) {
    try {
      return typeof game.progress === "function" ? game.progress() : null;
    } catch (e) {
      return null;
    }
  }

  // Cover art. Each game can have its own drawing; unknown games get a generic cover.
  const COVERS = {
    "latent-space": `
      <svg class="cover-art ls-cover" viewBox="0 0 320 180" aria-hidden="true">
        <rect width="320" height="180" class="ls-sky"/>
        <path class="ls-edge" d="M40,40 L120,70 L200,36 L280,64 M120,70 L160,130 L240,140 M200,36 L240,140 M40,40 L60,140 L160,130"/>
        ${[[40, 40], [120, 70], [200, 36], [280, 64], [60, 140], [160, 130], [240, 140]].map(([x, y], i) => `<circle class="ls-node ${i % 2 ? "b" : "a"}" cx="${x}" cy="${y}" r="5"/>`).join("")}
        <g transform="translate(70,58)">
          ${[0, 1, 2, 3, 4].map((c) => [0, 1, 2].map((r) => `<rect class="ls-card ${["a", "", "b", "", "n", "a", "b", "", "x", "", "", "a", "", "b", ""][r * 5 + c]}" x="${c * 37}" y="${r * 24}" width="33" height="20" rx="3"/>`).join("")).join("")}
        </g>
        <text x="160" y="160" class="ls-title">LATENT SPACE</text>
      </svg>`,
    "loss-landscape": `
      <svg class="cover-art" viewBox="0 0 320 180" aria-hidden="true">
        <rect width="320" height="180" class="cover-sky"/>
        <path class="cover-hill far" d="M0,180 L0,140 Q70,118 150,138 T320,128 L320,180Z"/>
        <path class="cover-hill near" d="M0,180 L0,158 Q90,146 180,160 T320,152 L320,180Z"/>
        <path class="cover-contour" d="M10,52 C60,52 80,128 130,126 S200,58 240,70 S300,110 315,100"/>
        <path class="cover-curve" d="M10,30 C60,30 82,112 130,110 S198,40 240,52 S298,92 315,82"/>
        <path class="cover-trail" d="M30,32 L58,46 L82,76 L104,100 L126,110"/>
        <circle class="cover-step" cx="30" cy="32" r="4"/><circle class="cover-step" cx="58" cy="46" r="4"/>
        <circle class="cover-step" cx="82" cy="76" r="4"/><circle class="cover-step" cx="104" cy="100" r="4"/>
        <circle class="cover-halo" cx="128" cy="96" r="30"/>
        ${BRAND.url("wikipedia") ? `<image href="${BRAND.url("wikipedia")}" x="110" y="78" width="36" height="36"/>` : '<circle class="cover-here" cx="128" cy="110" r="7"/>'}
        <circle class="cover-node theory" cx="200" cy="118" r="7"/><circle class="cover-node data" cx="232" cy="134" r="7"/>
        <circle class="cover-node infra" cx="266" cy="118" r="7"/><circle class="cover-node liftwing" cx="296" cy="136" r="7"/>
        <g class="cover-terminal" transform="translate(196,14)">
          <rect width="112" height="44" rx="5"/>
          <text x="8" y="18">$ kubectl get pods</text>
          <text x="8" y="33" class="bad">CrashLoopBackOff</text>
        </g>
      </svg>`,
    "office-hours": `
      <svg class="cover-art oh-cover" viewBox="0 0 320 180" aria-hidden="true">
        <defs><radialGradient id="oh-lamp" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#f0b44c"/><stop offset=".7" stop-color="#b86a12"/></radialGradient></defs>
        <rect width="320" height="180" fill="#17150f"/>
        <circle cx="50" cy="56" r="27" fill="url(#oh-lamp)"/>
        <text x="50" y="68" class="oh-q">?</text>
        <g transform="translate(88,30)">
          <rect width="104" height="34" rx="8" fill="#2a2519" stroke="#e2a03f" stroke-width="1.5"/>
          <path d="M8,34 L0,44 L20,34Z" fill="#2a2519" stroke="#e2a03f" stroke-width="1.5" stroke-linejoin="round"/>
          <rect x="7" y="32" width="14" height="4" fill="#2a2519"/>
          <text x="52" y="22" class="oh-bubble">…but why?</text>
        </g>
        <g transform="translate(206,22)" class="oh-map">
          ${[["Gradients", 4], ["Learning rate", 3], ["Batches", 3], ["Overfitting", 2], ["Leakage", 1]].map(([n, l], i) => `<text x="0" y="${i * 15 + 9}">${n}</text>${[0, 1, 2, 3, 4].map((k) => `<rect x="${70 + k * 8.5}" y="${i * 15 + 2}" width="6.5" height="8" rx="1" fill="${k < l ? "#e2a03f" : "#3a3324"}"/>`).join("")}`).join("")}
        </g>
        <text x="20" y="150" class="oh-title">OFFICE HOURS</text>
        <text x="21" y="168" class="oh-sub">diagnose · question · review · master</text>
      </svg>`,
    "token-rush": `
      <svg class="cover-art tr-cover" viewBox="0 0 320 180" aria-hidden="true">
        <defs><linearGradient id="tr-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b1446"/><stop offset="1" stop-color="#0d0c1f"/></linearGradient></defs>
        <rect width="320" height="180" fill="url(#tr-sky)"/>
        <text x="16" y="34" class="tr-title">TOKEN RUSH</text>
        <g transform="translate(230,18)"><rect width="76" height="10" rx="5" fill="#1d1b38" stroke="#2a2850"/><rect x="1" y="1" width="52" height="8" rx="4" fill="#9dff8a"/></g>
        <g transform="translate(16,48)">
          <rect width="200" height="30" rx="5" fill="#2a0b1c" stroke="#ff5c8a" stroke-width="2"/><rect width="5" height="30" rx="2" fill="#ff5c8a"/>
          <text x="12" y="13" class="tr-tag" fill="#ff5c8a">SEV-1</text><rect x="12" y="19" width="140" height="4" rx="2" fill="#f3f1ff" opacity=".8"/>
          <rect x="12" y="26" width="90" height="2" rx="1" fill="#ffb347"/>
        </g>
        <g transform="translate(16,84)">
          <rect width="200" height="26" rx="5" fill="#16223a" stroke="#4dd2ff" stroke-width="2"/><rect width="5" height="26" rx="2" fill="#ff6b6b"/>
          <rect x="12" y="8" width="160" height="4" rx="2" fill="#f3f1ff" opacity=".8"/><rect x="12" y="19" width="30" height="2" rx="1" fill="#ff6b6b"/>
        </g>
        <g transform="translate(16,116)">
          <rect width="200" height="26" rx="5" fill="#14142a" stroke="#2a2850" stroke-width="2"/><rect width="5" height="26" rx="2" fill="#2a2850"/>
          <rect x="12" y="8" width="120" height="4" rx="2" fill="#f3f1ff" opacity=".6"/><rect x="12" y="19" width="150" height="2" rx="1" fill="#9dff8a"/>
        </g>
        <g transform="translate(228,48)">
          <rect width="78" height="94" rx="5" fill="#0b0a18" stroke="#2a2850"/>
          <rect x="8" y="10" width="3" height="18" fill="#9dff8a"/><rect x="16" y="12" width="52" height="4" rx="2" fill="#f3f1ff" opacity=".7"/><rect x="16" y="20" width="44" height="3" rx="1.5" fill="#a9a6c8" opacity=".5"/>
          <rect x="8" y="38" width="3" height="18" fill="#ffb347"/><rect x="16" y="40" width="48" height="4" rx="2" fill="#f3f1ff" opacity=".5"/><rect x="16" y="48" width="40" height="3" rx="1.5" fill="#a9a6c8" opacity=".4"/>
          <rect x="8" y="66" width="3" height="18" fill="#9dff8a"/><rect x="16" y="68" width="52" height="4" rx="2" fill="#f3f1ff" opacity=".4"/><rect x="16" y="76" width="36" height="3" rx="1.5" fill="#a9a6c8" opacity=".3"/>
        </g>
        <g transform="translate(16,152)" class="tr-tag">
          <rect width="68" height="18" rx="4" fill="#2a2414" stroke="#ffcc4d"/><text x="34" y="12" text-anchor="middle">1 System</text>
          <rect x="74" width="68" height="18" rx="4" fill="#102a33" stroke="#7ee0ff"/><text x="108" y="12" text-anchor="middle">2 Few-shot</text>
          <rect x="148" width="68" height="18" rx="4" fill="#15301a" stroke="#9dff8a"/><text x="182" y="12" text-anchor="middle">3 Schema</text>
          <rect x="222" width="68" height="18" rx="4" fill="#33152a" stroke="#ff9de2"/><text x="256" y="12" text-anchor="middle">4 Temp</text>
        </g>
      </svg>`,
    "cache-miss": `
      <svg class="cover-art cm-cover" viewBox="0 0 320 180" aria-hidden="true">
        <rect width="320" height="180" class="cm-paper"/>
        <path class="cm-track" style="--c:#c8312b" d="M160,40 L60,40 L40,60 L10,60"/>
        <path class="cm-track" style="--c:#3366cc" d="M160,72 L70,72 L50,92 L10,92"/>
        <path class="cm-track" style="--c:#b86e00" d="M160,104 L80,104 L60,124 L10,124"/>
        <path class="cm-track" style="--c:#6b4ba1" d="M160,136 L90,136 L70,156 L10,156"/>
        <path class="cm-track" style="--c:#00876f" d="M160,40 L260,40 L280,60 L310,60"/>
        <path class="cm-track" style="--c:#a0522d" d="M160,72 L250,72 L270,92 L310,92"/>
        <path class="cm-track" style="--c:#c2417a" d="M160,104 L240,104 L260,124 L310,124"/>
        <path class="cm-track" style="--c:#2f8a3e" d="M160,136 L230,136 L250,156 L310,156"/>
        <rect x="146" y="26" width="28" height="124" rx="14" class="cm-core"/>
        ${BRAND.url("wikimedia") ? `<image href="${BRAND.url("wikimedia")}" x="150" y="76" width="20" height="20"/>` : ""}
        <circle class="cm-stop" cx="60" cy="40" r="5"/><circle class="cm-stop" cx="50" cy="92" r="5"/>
        <circle class="cm-stop" cx="260" cy="40" r="5"/><circle class="cm-stop" cx="270" cy="92" r="5"/>
        <rect class="cm-term" x="300" y="150" width="14" height="14" rx="3"/>
        <g transform="translate(90,22)"><rect x="-14" y="-12" width="28" height="18" rx="6" class="cm-train"/>
          ${BRAND.url("wikipedia") ? `<image href="${BRAND.url("wikipedia")}" x="-7" y="-10" width="14" height="14"/>` : ""}</g>
        <g class="cm-board" transform="translate(196,4)"><rect width="118" height="18" rx="3"/><text x="6" y="13">EDGE → CORE  12:04</text></g>
      </svg>`,
    "peak-load": `
      <svg class="cover-art pl-cover" viewBox="0 0 320 180" aria-hidden="true">
        <rect width="320" height="180" fill="#0c121c"/>
        <g stroke="#1b2738" stroke-width="1">${[20, 52, 84, 116, 148].map((y) => `<line x1="0" y1="${y}" x2="320" y2="${y}"/>`).join("")}</g>
        <rect x="10" y="14" width="44" height="156" rx="6" fill="#141d2c" stroke="#2a3a55"/>
        <g>${[["#4dd2ff", "S"], ["#9dff8a", "C"], ["#ff7ad9", "L"], ["#ffb347", "D"], ["#4dd2ff", "S"]].map(([c, l], i) => `<rect x="16" y="${22 + i * 29}" width="32" height="20" rx="4" fill="#151b26" stroke="${c}" stroke-width="1.5"/><circle cx="24" cy="${32 + i * 29}" r="5" fill="${c}"/><text x="24" y="${34.5 + i * 29}" text-anchor="middle" class="pl-l">${l}</text>`).join("")}</g>
        <rect x="150" y="14" width="110" height="54" rx="8" fill="#1a2536" stroke="#4dd2ff" stroke-width="2"/>
        <text x="160" y="30" class="pl-t">GPU 1</text><rect x="160" y="52" width="90" height="6" fill="#0b1018"/><rect x="160" y="52" width="20" height="6" fill="#ff9f43"/><rect x="180" y="52" width="40" height="6" fill="#9dff8a"/>
        <rect x="150" y="80" width="110" height="54" rx="8" fill="#3a1218" stroke="#ff6b6b" stroke-width="2"/>
        <text x="160" y="96" class="pl-t">GPU 2</text><text x="160" y="120" class="pl-oom">CUDA OOM</text>
        <circle cx="105" cy="98" r="10" fill="#1d2635" stroke="#ffd166" stroke-width="3"/>
        <rect x="92" y="70" width="26" height="14" rx="3" fill="#151b26" stroke="#9dff8a"/>
        <circle cx="105" cy="140" r="10" fill="#1d2635" stroke="#c792ff" stroke-width="3"/>
        <g fill="#4dd2ff">${[0, 1, 2, 3].map((i) => `<rect x="${270 + i * 10}" y="38" width="6" height="6" opacity="${1 - i * 0.22}"/>`).join("")}</g>
        <text x="300" y="172" text-anchor="end" class="pl-title">PEAK LOAD</text>
      </svg>`,
    "gradient-travel": `
      <svg class="cover-art gt-cover" viewBox="0 0 320 180" aria-hidden="true">
        <defs><radialGradient id="gt-g" cx="0.72" cy="0.42" r="0.75">
          <stop offset="0" stop-color="#12545c"/><stop offset=".18" stop-color="#227a68"/><stop offset=".38" stop-color="#5c9c58"/>
          <stop offset=".58" stop-color="#b0b462"/><stop offset=".78" stop-color="#d6ba78"/><stop offset="1" stop-color="#8a6270"/></radialGradient></defs>
        <rect width="320" height="180" fill="url(#gt-g)"/>
        <g fill="none" stroke="#1c1430" stroke-opacity=".35">${[18, 34, 52, 72, 96, 124, 156].map((r) => `<ellipse cx="230" cy="76" rx="${r * 1.5}" ry="${r}"/>`).join("")}</g>
        <ellipse cx="230" cy="76" rx="27" ry="18" fill="none" stroke="#fff0b0" stroke-width="2" stroke-dasharray="5 4"/>
        <path class="gt-trail" d="M42,142 L70,118 L58,104 L96,98 L88,84 L128,86 L150,76 L182,80 L204,74 L222,77"/>
        <path d="M30,148 L42,128 L54,148 Z" fill="#ff9f43" stroke="#3b1f0b" stroke-width="2"/>
        <g transform="translate(230,76)"><rect x="-9" y="-6" width="18" height="12" fill="#fff4d6" stroke="#4a2c10" stroke-width="2"/><path d="M-13,-5 L0,-17 L13,-5 Z" fill="#c8432b" stroke="#4a2c10" stroke-width="2"/></g>
        <text x="16" y="28" class="gt-title">GRADIENT TRAVEL</text>
        <text x="16" y="44" class="gt-sub">θ ← θ − η∇L</text>
      </svg>`,
  };

  function genericCover(game) {
    return `<svg class="cover-art" viewBox="0 0 320 180" aria-hidden="true">
        <rect width="320" height="180" class="cover-sky"/>
        <text x="160" y="104" class="cover-letter">${esc(game.title[0])}</text>
      </svg>`;
  }

  function coverArt(game) {
    if (game.image) return `<img src="${esc(game.image)}" alt="" loading="lazy" decoding="async" />`;
    return COVERS[game.cover] || genericCover(game);
  }

  function windowBar(game) {
    return `<div class="win-bar" aria-hidden="true"><i></i><i></i><i></i><span>${esc(game.id)}</span></div>`;
  }

  function progressBlock(progress) {
    if (!progress) return `<div class="progress-empty">Not started yet</div>`;
    return `<div class="progress">
        <div class="progress-bar" role="progressbar" aria-valuenow="${progress.percent}" aria-valuemin="0" aria-valuemax="100" aria-label="Progress">
          <span style="width:${progress.percent}%"></span>
        </div>
        <div class="progress-stats">${progress.stats.map(([value, label]) => `<span><b>${esc(value)}</b> ${esc(label)}</span>`).join("")}<span class="progress-percent">${progress.percent}%</span></div>
      </div>`;
  }

  function gameCard(game) {
    const progress = safeProgress(game);
    return `
      <article class="game-card" style="--accent:${game.accent || "var(--color-progressive)"}">
        <a class="card-cover" href="${esc(game.path)}" data-play="${esc(game.id)}" tabindex="-1" aria-hidden="true">${windowBar(game)}<div class="card-shot">${coverArt(game)}</div></a>
        <div class="card-body">
          <h3><a href="${esc(game.path)}" data-play="${esc(game.id)}">${esc(game.title)}</a></h3>
          <p class="card-tagline">${esc(game.tagline)}</p>
          <p class="card-description">${esc(game.description)}</p>
          <div class="facts">${(game.facts || []).map(([value, label]) => `<span><b>${esc(value)}</b>${esc(label)}</span>`).join("")}</div>
          <ul class="tags">${game.tags.map((tag) => `<li>${esc(tag)}</li>`).join("")}</ul>
          ${progressBlock(progress)}
          <a class="btn play" href="${esc(game.path)}" data-play="${esc(game.id)}">${progress ? "Continue" : "Play"} <span aria-hidden="true">→</span></a>
        </div>
      </article>`;
  }

  function comingSoonCard() {
    return `
      <article class="game-card placeholder">
        <div class="placeholder-body">
          ${ICONS.icon("puzzle", "placeholder-icon")}
          <h3>Your game here</h3>
          <p>Add a folder under <code>games/</code> and one entry in <code>games.js</code>. The README explains how.</p>
        </div>
      </article>`;
  }

  function continueBanner() {
    const lastId = storageGet(LAST_PLAYED_KEY);
    const started = games.filter((g) => safeProgress(g));
    const game = started.find((g) => g.id === lastId) || started[0];
    if (!game) return "";
    const progress = safeProgress(game);
    return `
      <section class="continue" style="--accent:${game.accent || "var(--color-progressive)"}" aria-label="Continue playing">
        <a class="continue-cover" href="${esc(game.path)}" data-play="${esc(game.id)}" tabindex="-1" aria-hidden="true">${coverArt(game)}</a>
        <div class="continue-body">
          <span class="eyebrow">Continue playing</span>
          <h2>${esc(game.title)}</h2>
          ${progressBlock(progress)}
        </div>
        <a class="btn play" href="${esc(game.path)}" data-play="${esc(game.id)}">Continue <span aria-hidden="true">→</span></a>
      </section>`;
  }

  // The hero shows the games as a fanned stack of screens.
  function heroFan() {
    const shown = games.slice(0, 5);
    const mid = (shown.length - 1) / 2;
    return shown
      .map((game, i) => {
        const d = i - mid;
        return `<a class="fan-card" href="${esc(game.path)}" data-play="${esc(game.id)}" style="--d:${d};--z:${10 - Math.abs(Math.round(d * 2))};--accent:${game.accent || "var(--color-progressive)"}" aria-label="${esc(game.title)}">${coverArt(game)}<span class="fan-label">${esc(game.title)}</span></a>`;
      })
      .join("");
  }

  function render() {
    const allTags = ["All", ...new Set(games.flatMap((g) => g.tags))];
    const visible = games.filter((game) => {
      const tagOk = activeTag === "All" || game.tags.includes(activeTag);
      const text = `${game.title} ${game.tagline} ${game.description} ${game.tags.join(" ")}`.toLowerCase();
      return tagOk && (!query || text.includes(query.toLowerCase()));
    });
    root.innerHTML = `
      <div class="bg-glow" aria-hidden="true"></div>
      <header class="lib-header">
        <a class="lib-brand" href="./">
          <img class="lib-logo" src="shared/app/icon.svg" alt="" />
          <span>Inference Arcade</span>
        </a>
        <div class="lib-actions">
          ${PWA.canInstall() ? `<button class="btn ghost" id="install" title="Install every game as one app, for offline play">⤓ Install<span class="wide-only"> app</span></button>` : ""}
          <a class="btn ghost" href="#games">Games</a>
        </div>
      </header>
      <main class="lib-main">
        <section class="lib-hero">
          <div class="hero-text">
            <p class="eyebrow"><span>&gt;_ ml engineering</span> · <b>by playing</b></p>
            <h1>Inference<br /><em>Arcade</em></h1>
            <p class="hero-lede">Browser games about ML theory, LLM serving, MLOps and AI engineering. Debug real incidents, run a GPU floor, and learn the concepts by using them.</p>
            <ul class="pills"><li>no install</li><li>no account</li><li>no tracking</li><li>works offline</li></ul>
            <div class="hero-cta">
              <a class="btn primary" href="#games">Browse the games <span aria-hidden="true">↓</span></a>
            </div>
          </div>
          <div class="hero-fan" aria-label="Games">${heroFan()}</div>
        </section>
        ${continueBanner()}
        <section class="lib-games" id="games">
          <div class="section-head">
            <h2>All games <span>${visible.length} of ${games.length}</span></h2>
            <label class="search">${ICONS.icon("search")}<input id="search" type="search" placeholder="Search games" value="${esc(query)}" aria-label="Search games" /></label>
          </div>
          <div class="chips" role="group" aria-label="Topics">${allTags
            .map((tag) => `<button class="chip-filter ${tag === activeTag ? "on" : ""}" data-tag="${esc(tag)}" aria-pressed="${tag === activeTag}">${esc(tag)}</button>`)
            .join("")}</div>
          <div class="game-grid">
            ${visible.map(gameCard).join("") || `<p class="empty">No game matches. Clear the filter or the search.</p>`}
            ${activeTag === "All" && !query ? comingSoonCard() : ""}
          </div>
        </section>
        <section class="lib-about">
          <p class="eyebrow">Built around real engineering</p>
          <p>Most of the games cover ML and AI engineering in general. Some go deeper into one real stack: Wikimedia's. <b>Loss Landscape</b> ends in Lift Wing, the platform that serves the models behind Wikipedia, and <b>Cache Miss</b> follows a Wikipedia request through the infrastructure that serves it. Their challenges draw on public Wikitech pages and real incident reports, and each one links to its source.</p>
        </section>
      </main>
      <footer class="lib-footer">
        <p>Progress stays in this browser. Nothing is sent anywhere.</p>
        <p>Wikipedia and Wikimedia are trademarks of the Wikimedia Foundation. This is an independent project, not an official Wikimedia product.</p>
        <p>Code: <a href="LICENSE">GPL-3.0-or-later</a> · Content: <a href="LICENSE-CONTENT">CC BY-SA 4.0</a> · Fonts: Bricolage Grotesque and JetBrains Mono (<a href="shared/fonts/OFL-bricolage-grotesque.txt">OFL</a>)</p>
      </footer>`;

    const install = root.querySelector("#install");
    if (install) install.onclick = () => PWA.install();
    root.querySelectorAll("[data-tag]").forEach((el) => {
      el.onclick = () => {
        activeTag = el.dataset.tag;
        render();
      };
    });
    const search = root.querySelector("#search");
    search.oninput = () => {
      query = search.value;
      render();
      const again = root.querySelector("#search");
      again.focus();
      again.setSelectionRange(again.value.length, again.value.length);
    };
    root.querySelectorAll("[data-play]").forEach((el) => {
      el.addEventListener("click", () => storageSet(LAST_PLAYED_KEY, el.dataset.play));
    });
  }

  applyTheme();
  render();
  PWA.onChange(render);
})();
