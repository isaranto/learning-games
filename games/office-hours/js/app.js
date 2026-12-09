// Office Hours: the page. It renders the tutor's messages (js/tutor.js) as a
// conversation, offers the next move in the dock, and keeps the skill map in the
// side panel. With the AI tutor (js/ai.js) you answer in your own words.
// Progress stays in localStorage ("officehours.v1").
(function () {
  "use strict";

  const T = window.OH_TUTOR;
  const AI = window.OH_AI || null;
  const COURSES = window.OH_COURSES || [];
  const ICONS = window.LL_ICONS || { icon: () => "" };
  const STORE = "officehours.v1";
  const root = document.getElementById("app");
  // The tutor uses the AI when it's on, online and within the hourly limit; otherwise choices.
  const aiOn = () => !!(AI && AI.ready());
  const aiWanted = () => !!(AI && AI.enabled());

  // ------------------------------------------------------------ saved state

  function fresh() {
    return { version: 1, started: false, last: null, sessions: {} };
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
  let store = load();
  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(store));
    } catch (e) {
      /* Storage is not available. The game still works. */
    }
  }

  try {
    const theme = localStorage.getItem("mlgames.theme");
    if (theme === "light" || theme === "dark") document.documentElement.setAttribute("data-theme", theme);
  } catch (e) {
    /* No storage. */
  }

  // ------------------------------------------------------------ helpers

  function esc(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }
  // A small subset of Markdown: **bold**, `code`, line breaks.
  function md(text) {
    return esc(text)
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\n/g, "<br>");
  }
  const sourceLink = (s) => (s ? `<a class="src" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)} ↗</a>` : "");
  const courseById = (id) => COURSES.find((c) => c.id === id);
  const pctOf = (course, st) => Math.round((course.skills.reduce((n, s) => n + st.levels[s.id], 0) / (course.skills.length * 5)) * 100);
  const aiTag = `<span class="ai-tag" title="Written by Qwen3.8 on Wikimedia's LiftWing">AI</span>`;

  let screen = "home";
  let session = null;
  let guessing = false; // "I'm guessing" for the next answer
  let refQuery = "";
  let panelOpen = false;

  function openCourse(id) {
    const course = courseById(id);
    if (!course) return;
    store.sessions[id] = store.sessions[id] || T.fresh(course);
    session = T.session(course, store.sessions[id], { courses: COURSES, ai: aiOn });
    store.started = true;
    store.last = id;
    save();
    screen = "session";
    guessing = false;
    shell = null;
    render();
  }

  function restore(state) {
    const course = courseById(state.course);
    if (!course) return false;
    // Fill in anything a newer course added since the block was saved.
    const base = T.fresh(course);
    for (const key of ["levels", "ev", "fails", "asks"]) state[key] = Object.assign(base[key], state[key]);
    state.log = [{ t: "tutor", text: "Resumed from your saved state. Here's where you are:" }];
    store.sessions[course.id] = state;
    session = T.session(course, state, { courses: COURSES, ai: aiOn });
    state.log.push({ t: "map", text: session.mapText() });
    if (state.cur) state.log.push({ t: "q", q: state.cur.q, ctx: state.cur.ctx, skill: session.Q(state.cur.q).skill, again: true });
    openCourse(course.id);
    return true;
  }

  function act(move) {
    if (!session) return;
    session.act(move);
    save();
    render();
  }

  function runCommand(text) {
    if (!session) return;
    const result = session.command(text);
    if (result.resume) {
      if (!restore(result.resume)) {
        session.state.log.push({ t: "tutor", text: "That saved state is for a course this version doesn't have." });
        render();
      }
      return;
    }
    save();
    render();
  }

  function toggleAI() {
    if (!AI) return;
    AI.setEnabled(!AI.enabled());
    shell = null;
    render();
  }

  // ------------------------------------------------------------ home

  function courseStatus(course) {
    const st = store.sessions[course.id];
    if (!st) return { label: "Not started", pct: 0, st: null };
    const labels = { target: "Not started", diag: "Diagnostic", plan: "Ready to start", loop: "In progress", final: "Final assessment", done: "Passed" };
    let label = labels[st.phase] || "In progress";
    if (st.completed) label = `Passed at ${st.completed}/5`;
    return { label, pct: pctOf(course, st), st };
  }

  function aiLine() {
    if (!AI) return "";
    const on = AI.enabled();
    return `<div class="ai-line${on ? " on" : ""}">
      <button class="switch" role="switch" aria-checked="${on}" aria-label="AI tutor" data-act="ai"><span class="knob"></span></button>
      <p>${
        on
          ? `<b>AI tutor on.</b> You answer in your own words; Qwen3.8 on Wikimedia's <a href="https://wikitech.wikimedia.org/wiki/Machine_Learning/LiftWing/Large_Language_Models" target="_blank" rel="noopener noreferrer">LiftWing</a> grades it and asks back. What you type is sent there, and nothing else.`
          : "<b>AI tutor off.</b> Multiple choice only, and nothing leaves your browser."
      }</p></div>`;
  }

  function renderHome() {
    const cards = COURSES.map((course) => {
      const { label, pct, st } = courseStatus(course);
      return `
        <article class="course-card" style="--accent:${esc(course.accent)}" data-act="open" data-id="${esc(course.id)}" tabindex="0" role="button" aria-label="${esc((st ? "Continue " : "Start ") + course.title)}">
          <span class="course-icon">${ICONS.icon(course.icon, "ic")}</span>
          <div class="course-main">
            <h3>${esc(course.title)}</h3>
            <p class="course-blurb">${esc(course.blurb)}</p>
            <div class="course-meta"><span class="meter"><i style="width:${pct}%"></i></span><span>${esc(label)}</span>
              ${st ? `<button class="link quiet" data-act="reset" data-id="${esc(course.id)}">start over</button>` : ""}</div>
          </div>
          <span class="course-go" aria-hidden="true">${st ? "Continue" : "Start"} →</span>
        </article>`;
    }).join("");

    root.innerHTML = `
      <div class="home">
        <nav class="home-nav"><a href="../../index.html">← Inference Arcade</a></nav>
        <header class="hero">
          <div class="hero-mark" aria-hidden="true">?</div>
          <div>
            <h1>Office Hours</h1>
            <p class="lede">A tutor that teaches by asking. It finds out what you know, asks one question at a time, and doesn't hand you the answer while you can still work it out.</p>
          </div>
        </header>
        ${aiLine()}
        <section class="course-list" aria-label="Courses">${cards}</section>
        <footer class="home-foot">
          <button class="link" data-act="reference">Quick answers</button>
          <details>
            <summary>How it works</summary>
            <ul>
              <li>A short diagnostic places you on a skill map from 0 to 5.</li>
              <li>Then one question at a time. A wrong answer gets a narrower question, not the answer.</li>
              <li>Levels rise only on evidence: two right answers, one without a recent hint. Guesses don't count.</li>
              <li>Earlier topics come back without warning. A final assessment closes the course.</li>
              <li>Type <code>help</code> in a session for commands, such as <code>save</code>, which gives a code to resume elsewhere.</li>
            </ul>
          </details>
          <details>
            <summary>Resume from a code</summary>
            <textarea id="resume-text" rows="4" placeholder="Paste the block from “save”"></textarea>
            <div><button class="btn small" data-act="resume">Resume</button> <span id="resume-msg" class="fine"></span></div>
          </details>
        </footer>
      </div>`;
  }

  // ------------------------------------------------------------ quick answers

  function renderReference() {
    const q = refQuery.toLowerCase();
    const groups = COURSES.map((course) => {
      const items = course.skills.filter((s) => !q || `${s.name} ${(s.keywords || []).join(" ")} ${s.intro}`.toLowerCase().includes(q));
      if (!items.length) return "";
      return `<section class="ref-group" style="--accent:${esc(course.accent)}"><h2>${esc(course.title)}</h2>
        ${items.map((s) => `<article class="ref-item"><h3>${esc(s.name)}</h3><p>${md(s.intro)}</p></article>`).join("")}
        <button class="btn quiet" data-act="open" data-id="${esc(course.id)}">Learn this properly →</button></section>`;
    }).join("");
    root.innerHTML = `
      <div class="home reference">
        <nav class="home-nav"><button class="link" data-act="home">← Office Hours</button></nav>
        <header class="ref-head">
          <h1>Quick answers</h1>
          <p class="lede">Direct explanations, no questions asked. Reading one isn't the same as knowing it: for that, take the course.</p>
          <input id="ref-search" type="search" placeholder="Search: softmax, KV cache, learning rate…" value="${esc(refQuery)}" aria-label="Search quick answers" />
        </header>
        ${groups || `<p class="fine">Nothing matches “${esc(refQuery)}”.</p>`}
      </div>`;
  }

  // ------------------------------------------------------------ session: messages

  const tutorMsg = (cls, inner, mark) => `<div class="msg tutor ${cls}"><div class="avatar" aria-hidden="true">${mark || "?"}</div><div class="bubble">${inner}</div></div>`;
  const head = (kind, label, extra) => `<div class="q-head"><span class="kind k-${esc(kind)}">${esc(label)}</span>${extra || ""}</div>`;

  function questionBody(q, again) {
    const kind = T.KIND_LABELS[q.kind] || q.kind;
    let body = head(q.kind, again ? "Back to the question" : kind, `<span class="q-skill">${esc(q.skill ? session.name(q.skill) : "Integrative")}</span>`);
    body += `<div class="q-text">${md(q.q)}</div>`;
    if (q.code) body += `<pre class="code">${esc(q.code)}</pre>`;
    if (q.kind === "teach") body += `<ol class="teach-lines">${q.lines.map((l) => `<li>${md(l)}</li>`).join("")}</ol>`;
    return body;
  }

  function renderMessage(m) {
    const Q = session.Q;
    switch (m.t) {
      case "tutor":
        return tutorMsg(m.ai ? "ai" : "", `${m.ai ? aiTag + " " : ""}${md(m.text)}${m.source ? `<div>${sourceLink(m.source)}</div>` : ""}`);
      case "you":
        return `<div class="msg you${m.cmd ? " cmd" : ""}"><div class="bubble">${m.cmd ? "<code>" + esc(m.text) + "</code>" : esc(m.text)}${m.conf === "guess" ? `<span class="conf">guessing</span>` : ""}</div></div>`;
      case "q": {
        const cls = m.ctx === "diag" ? " diag" : m.ctx === "final" ? " final" : "";
        const label = m.ctx === "diag" ? `<div class="phase-tag">Diagnostic</div>` : m.ctx === "final" ? `<div class="phase-tag">Final assessment</div>` : "";
        return tutorMsg(`question${cls}`, label + questionBody(Q(m.q), m.again));
      }
      case "probe":
        return tutorMsg("probe", head("probe", "Narrower question") + `<div class="q-text">${md(Q(m.q).probes[m.p].q)}</div>`);
      case "why":
        return tutorMsg("probe", head("why", "Why?") + `<div class="q-text">${md(Q(m.q).why.q)}</div>`);
      case "fix":
        return tutorMsg("probe", head("teach", "The correction") + `<div class="q-text">${md(Q(m.q).fix.q)}</div>`);
      case "say": {
        const teach = m.k === "teach";
        const text = m.again ? "Try again, in your own words." : teach ? "Write the corrected sentence, in your own words." : "In a sentence or two: why is that the answer?";
        return tutorMsg("probe", head(teach ? "teach" : "why", teach ? "Your correction" : "Why?") + `<div class="q-text">${md(text)}</div>`);
      }
      case "explain": {
        const q = Q(m.q);
        return tutorMsg("explain", head("explain", "Explanation") + `<p><b>Answer:</b> ${md(T.answerText(q))}</p><p>${md(q.explain)}</p>${sourceLink(q.source)}`, "!");
      }
      case "intro": {
        const s = session.course.skills.find((x) => x.id === m.skill);
        return tutorMsg("intro", head("intro", "New material", `<span class="q-skill">${esc(s.name)}</span>`) + `<p>${md(s.intro)}</p>`, "!");
      }
      case "map":
        return `<div class="msg map-msg"><pre class="map" aria-label="Skill map">${esc(m.text)}</pre></div>`;
      case "level": {
        const up = m.to > m.from;
        return `<div class="msg sys ${up ? "up" : "down"}"><span>${up ? "▲" : "▼"} <b>${esc(session.name(m.skill))}</b> ${m.from} → ${m.to}/5 · ${esc(T.LEVEL_NAMES[m.to])}</span></div>`;
      }
      case "final":
        return tutorMsg(
          "scorecard",
          head("final", `Final assessment: ${m.pass ? "passed" : "not yet"}`) +
            `<ol>${m.res
              .map((r) => {
                const q = Q(r.q);
                const what = q.use === "final" ? "Integrative problem" : session.name(q.skill);
                return `<li class="${r.ok ? "ok" : "bad"}"><span>${r.ok ? "✓" : "✗"}</span> ${esc(what)}${r.ok && r.conf === "guess" ? " <em>(guessed)</em>" : ""}${m.pass && !r.ok ? `<div class="fine">${md(T.answerText(q))}. ${md(q.explain)}</div>` : ""}</li>`;
              })
              .join("")}</ol>`,
        );
      case "summary":
        return renderSummary(m);
      case "save":
        return tutorMsg("save", `<p>Paste this after <code>resume from:</code>, here or on another device.</p><pre class="save-block">${esc(m.text)}</pre><button class="btn small" data-act="copy">Copy</button>`);
      case "quick": {
        const c = courseById(m.course);
        const s = c && c.skills.find((x) => x.id === m.skill);
        if (!s) return "";
        return tutorMsg("quick", head("quick", "Quick answer", `<span class="q-skill">${esc(s.name)}</span>`) + `<p>${md(s.intro)}</p>`);
      }
      case "aiquick":
        return tutorMsg("quick ai", `${aiTag} ${md(m.text)}`);
      default:
        return "";
    }
  }

  function renderSummary(m) {
    const st = session.state;
    const name = session.name;
    const row = (k) => {
      const [n, ok] = st.stats.conf[k];
      return n ? `${ok}/${n} right` : "none";
    };
    return tutorMsg(
      "summary",
      `${head("final", "Summary")}
      <h4>Weakest areas</h4>
      <ul>${m.weakest.map((s) => `<li><b>${esc(name(s))}</b>: ${st.fails[s]} misses in ${st.asks[s]} questions</li>`).join("")}</ul>
      ${m.mis.length ? `<h4>Misconceptions you showed</h4><ul>${m.mis.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      <p class="fine">${st.stats.asked} questions · ${st.stats.told} explained directly · answers ${row("think")}, guesses ${row("guess")} · ${st.stats.reviews} reviews held, ${st.stats.slipped} slipped.</p>`,
    );
  }

  // ------------------------------------------------------------ session: dock

  const guessBox = () =>
    `<label class="guess${guessing ? " on" : ""}"><input type="checkbox" data-act="guess" ${guessing ? "checked" : ""} /> I'm guessing <kbd>G</kbd></label>`;
  const idkBtn = () => `<button class="btn quiet" type="button" data-act="idk">I don't know <kbd>0</kbd></button>`;
  const dots = (text) => `<div class="dock-wait" role="status"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span> ${esc(text)}</div>`;

  function textForm(form, placeholder, buttons) {
    return `<form class="answer-form" data-form="${form}">
      <textarea id="say-input" rows="2" maxlength="2000" placeholder="${esc(placeholder)}" aria-label="Your answer"></textarea>
      <div class="answer-actions"><button class="btn primary" type="submit">Send <kbd>Enter</kbd></button>${buttons}</div></form>`;
  }

  function renderDock() {
    return (session.state.aiq ? dots("The tutor is thinking about your question…") : "") + dockBody();
  }

  function dockBody() {
    const v = session.view();
    const st = session.state;
    switch (v.type) {
      case "plan":
        return `<div class="dock-row"><button class="btn primary" data-act="start">Start with ${esc(session.name(st.focus))} <kbd>Enter</kbd></button><span class="fine">or pick a subskill on the map</span></div>`;
      case "done":
        return `<div class="dock-row">
          ${st.target < 5 ? `<button class="btn primary" data-act="mastery">Go for full mastery (5/5)</button>` : ""}
          <button class="btn" data-act="practice">Keep practising</button>
          <button class="btn quiet" data-act="home">Back to courses</button></div>`;
      case "push":
        return `<div class="dock-row"><button class="btn primary" data-act="hold"><kbd>Y</kbd> I stand by it</button><button class="btn" data-act="reconsider"><kbd>N</kbd> Let me reconsider</button></div>`;
      case "wait":
        return dots("Reading your answer…");
      case "open":
        return textForm(
          "write",
          v.followup ? "Your reply…" : "Your answer, in your own words…",
          `<button class="btn quiet" type="button" data-act="choices">Show choices</button>${idkBtn()}${guessBox()}`,
        );
      case "text":
        return textForm("say", v.kind === "teach" ? "The sentence, corrected…" : "Because…", `<button class="btn quiet" type="button" data-act="cmd" data-cmd="just tell me">Just tell me</button>`);
      case "input":
        return `<form class="num-form" data-form="num">
          <input id="num-input" inputmode="decimal" autocomplete="off" placeholder="Your answer${v.unit ? " (" + esc(v.unit) + ")" : ""}" aria-label="Your answer" />
          <button class="btn primary" type="submit">Answer <kbd>Enter</kbd></button>${idkBtn()}${guessBox()}</form>`;
      case "choice": {
        const opts = v.options
          .map((o, k) => `<button class="opt${v.lines ? " line" : ""}" data-act="opt" data-i="${o.i}"><kbd>${k + 1}</kbd><span>${v.lines ? `Sentence ${o.i + 1}: ` : ""}${md(o.text)}</span></button>`)
          .join("");
        const lead = v.lines ? `<div class="dock-lead">Which sentence would you correct?</div>` : "";
        const foot = v.conf ? `<div class="dock-foot">${v.idk ? idkBtn() : ""}${guessBox()}</div>` : "";
        return `${lead}<div class="opts">${opts}</div>${foot}`;
      }
      default:
        return "";
    }
  }

  // ------------------------------------------------------------ session: panel

  function renderPanel() {
    const st = session.state;
    const course = session.course;
    const rows = course.skills
      .map((s) => {
        const L = st.levels[s.id];
        const focus = st.phase === "loop" && st.focus === s.id;
        return `<button class="map-row${focus ? " focus" : ""}${L >= st.target ? " done" : ""}" data-act="focus" data-skill="${esc(s.id)}" title="Work on ${esc(s.name)}">
          <span class="mr-name">${esc(s.name)}</span><span class="mr-bar"><i style="width:${L * 20}%"></i></span><span class="mr-lv">${L}/5</span>
          <span class="mr-sub">${esc(T.LEVEL_NAMES[L])}${focus ? " · now" : ""}</span></button>`;
      })
      .join("");
    const note = st.phase === "loop" ? `<p class="next-note">${esc(session.progressNote(st.focus))}</p>` : "";
    return `<div class="panel-inner"><h2>Skill map <span class="overall">${pctOf(course, st)}%</span></h2><div class="map-rows">${rows}</div>${note}
      <p class="fine">Target ${st.target}/5. Click a subskill to work on it.</p></div>`;
  }

  // The session screen. The first render builds the whole page; later renders append only
  // the new messages (so earlier ones don't replay their animation) and refresh the dock and panel.
  let shell = null; // { course, last }: the course on screen and the last message rendered

  function sessionShell(course, st, chatHtml) {
    const ai = aiWanted();
    return `
      <div class="session" style="--accent:${esc(course.accent)}">
        <header class="topbar">
          <button class="link" data-act="home" aria-label="Back to courses">←</button>
          <div class="topbar-title">${ICONS.icon(course.icon, "ic")}<span>${esc(course.title)}</span></div>
          ${AI ? `<button class="ai-chip${ai ? " on" : ""}" data-act="ai" title="${ai ? "Answers in your own words, graded by Qwen3.8 on LiftWing. Click to turn off." : "Multiple choice, offline. Click to answer in your own words."}">AI ${ai ? "on" : "off"}</button>` : ""}
          <button class="btn small map-toggle" data-act="panel" aria-expanded="${panelOpen}">Map <span class="overall">${pctOf(course, st)}%</span></button>
        </header>
        <div class="layout">
          <main class="chat-col">
            <div class="chat" id="chat" aria-live="polite">${chatHtml}</div>
            <div class="dock" id="dock">${renderDock()}</div>
            <form class="cmd" data-form="cmd">
              <input id="cmd-input" autocomplete="off" placeholder="${ai ? "Ask the tutor anything, or type help" : "Type a command: progress, harder, easier, just tell me, save, help"}" aria-label="${ai ? "Ask the tutor" : "Command"}" />
            </form>
          </main>
          <aside class="panel${panelOpen ? " open" : ""}" id="panel" aria-label="Skill map">${renderPanel()}</aside>
        </div>
      </div>`;
  }

  function renderSession() {
    const st = session.state;
    const course = session.course;
    let chat = document.getElementById("chat");
    const live = shell && shell.course === course.id && chat && typeof chat.insertAdjacentHTML === "function" && chat.isConnected !== false;
    let firstNew = null;
    if (live) {
      const from = shell.last ? st.log.indexOf(shell.last) + 1 : 0;
      if (shell.last && from === 0) chat.innerHTML = st.log.map((m) => renderMessage(m)).join("");
      else if (from < st.log.length) {
        const before = chat.children.length;
        const fresh = st.log.slice(from).map((m) => renderMessage(m).replace('class="msg', 'class="msg fresh')).join("");
        chat.insertAdjacentHTML("beforeend", fresh);
        firstNew = chat.children[before] || null;
      }
      const draftBox = document.getElementById("say-input");
      const draft = draftBox ? draftBox.value : "";
      document.getElementById("dock").innerHTML = renderDock();
      const newBox = document.getElementById("say-input");
      if (newBox && draft) newBox.value = draft;
      const panel = document.getElementById("panel");
      panel.innerHTML = renderPanel();
      panel.classList.toggle("open", panelOpen);
      const toggle = root.querySelector(".map-toggle");
      if (toggle) {
        toggle.setAttribute("aria-expanded", String(panelOpen));
        toggle.innerHTML = `Map <span class="overall">${pctOf(course, st)}%</span>`;
      }
    } else {
      root.innerHTML = sessionShell(course, st, st.log.map((m) => renderMessage(m)).join(""));
      chat = document.getElementById("chat");
    }
    shell = { course: course.id, last: st.log[st.log.length - 1] || null };
    if (chat) {
      // Show the new messages from the top if they don't all fit; otherwise go to the end.
      const end = chat.scrollHeight - (chat.clientHeight || 0);
      const top = firstNew && typeof firstNew.offsetTop === "number" ? Math.min(end, firstNew.offsetTop - 12) : end;
      if (firstNew && typeof chat.scrollTo === "function") chat.scrollTo({ top, behavior: "smooth" });
      else chat.scrollTop = chat.scrollHeight;
    }
    // Put the cursor in the answer box, unless the player is typing in the ask bar.
    const active = document.activeElement;
    if (!(active && active.id === "cmd-input")) {
      const input = document.getElementById("say-input") || document.getElementById("num-input");
      if (input && input.focus) input.focus();
    }
  }

  function render() {
    if (screen !== "session") shell = null;
    if (screen === "session" && session) {
      renderSession();
      pump();
    } else if (screen === "reference") renderReference();
    else renderHome();
  }

  // ------------------------------------------------------------ the AI tutor's requests
  // The tutor marks what it is waiting for (an answer or explanation to grade, a question);
  // this sends it, and hands the result back. One request at a time.
  let inflight = null; // the session a request is for

  function pump() {
    if (!session || inflight) return;
    const s = session;
    const st = s.state;
    const c = st.cur;
    if (c && c.mode === "grading") {
      const kind = c.gradeKind === "answer" ? "answer" : "grade";
      if (!aiOn()) return finish(s, { type: "graded", failed: "The AI tutor isn't available right now." });
      inflight = s;
      const ctx = { course: s.course, q: s.Q(c.q), kind: c.sayKind, history: c.hist || [], text: c.said };
      const still = () => s.state.cur === c && c.mode === "grading";
      AI[kind](ctx).then(
        (r) => finish(s, Object.assign({ type: "graded" }, r), still),
        (e) => finish(s, { type: "graded", failed: e.message }, still),
      );
      return;
    }
    if (st.aiq) {
      if (!aiOn()) return finish(s, { type: "aiquick", failed: "The AI tutor isn't available right now." });
      inflight = s;
      const asked = st.aiq;
      const still = () => s.state.aiq === asked;
      AI.quick({ text: asked.text, open: asked.open ? s.Q(asked.open) : null }).then(
        (r) => finish(s, { type: "aiquick", answer: r.answer }, still),
        (e) => finish(s, { type: "aiquick", failed: e.message }, still),
      );
    }
  }

  // Apply a result, unless the session has moved on since it was asked (then it is dropped).
  function finish(s, move, still) {
    if (inflight === s) inflight = null;
    if (!still || still()) s.act(move);
    save();
    if (session === s && screen === "session") render();
    else pump();
  }

  // ------------------------------------------------------------ input

  // "I'm guessing" applies to one answer.
  function takeConf() {
    const c = guessing ? "guess" : "think";
    guessing = false;
    return c;
  }

  function chooseOption(i) {
    const v = session.view();
    if (v.type !== "choice" || !v.options.some((o) => o.i === i)) return;
    if (!v.conf) return act({ type: "pick", choice: i });
    act({ type: "answer", choice: i, conf: takeConf() });
  }

  function submitText() {
    const box = document.getElementById("say-input");
    const text = box ? box.value.trim() : "";
    if (!text) return;
    const v = session.view();
    if (v.type === "open") act({ type: "write", text, conf: takeConf() });
    else if (v.type === "text") act({ type: "say", text });
  }

  function idk() {
    guessing = false;
    act({ type: "answer", choice: T.IDK });
  }

  root.addEventListener("click", (e) => {
    const el = e.target.closest ? e.target.closest("[data-act]") : null;
    if (!el) return;
    const a = el.dataset.act;
    if (a === "ai") return toggleAI();
    if (a === "reset") {
      if (e.stopPropagation) e.stopPropagation();
      const course = courseById(el.dataset.id);
      if (course && (typeof window.confirm !== "function" || window.confirm(`Start ${course.title} over? Your levels for it will be lost.`))) {
        delete store.sessions[course.id];
        save();
        render();
      }
      return;
    }
    if (a === "open") return openCourse(el.dataset.id);
    if (a === "reference") {
      screen = "reference";
      return render();
    }
    if (a === "home") {
      screen = "home";
      session = null;
      return render();
    }
    if (a === "resume") {
      const box = document.getElementById("resume-text");
      const st = T.decode(box ? box.value : "");
      if (!st || !restore(st)) {
        const msg = document.getElementById("resume-msg");
        if (msg) msg.textContent = "I couldn't read that. Paste the whole block, including the “code: OH1.” line.";
      }
      return;
    }
    if (!session) return;
    switch (a) {
      case "panel":
        panelOpen = !panelOpen;
        return render();
      case "start":
        return act({ type: "start" });
      case "focus":
        panelOpen = false;
        return act({ type: "focus", skill: el.dataset.skill });
      case "opt":
        return chooseOption(Number(el.dataset.i));
      case "guess":
        guessing = !!el.checked;
        return render();
      case "choices":
        return act({ type: "choices" });
      case "idk":
        return idk();
      case "hold":
        return act({ type: "push", hold: true });
      case "reconsider":
        return act({ type: "push", hold: false });
      case "mastery":
        return act({ type: "mastery" });
      case "practice":
        return act({ type: "practice" });
      case "cmd":
        return runCommand(el.dataset.cmd);
      case "copy": {
        const pre = el.parentNode && el.parentNode.querySelector ? el.parentNode.querySelector(".save-block") : null;
        const text = pre ? pre.textContent : "";
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => (el.textContent = "Copied"), () => {});
        return;
      }
    }
  });

  root.addEventListener("submit", (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.dataset.form === "cmd") {
      const input = document.getElementById("cmd-input");
      const text = input ? input.value : "";
      if (input) input.value = "";
      if (text.trim()) runCommand(text);
      return;
    }
    if (form.dataset.form === "write" || form.dataset.form === "say") return submitText();
    if (form.dataset.form === "num") {
      const input = document.getElementById("num-input");
      const value = input ? input.value.trim() : "";
      if (!value) return;
      if (!Number.isFinite(T.parseNumber(value))) {
        input.setCustomValidity && input.setCustomValidity("Enter a number");
        input.reportValidity && input.reportValidity();
        return;
      }
      act({ type: "answer", choice: value, conf: takeConf() });
    }
  });

  root.addEventListener("input", (e) => {
    if (e.target && e.target.id === "ref-search") {
      refQuery = e.target.value;
      const pos = e.target.selectionStart;
      renderReference();
      const box = document.getElementById("ref-search");
      if (box) {
        box.focus();
        try {
          box.setSelectionRange(pos, pos);
        } catch (err) {
          /* Not a text input. */
        }
      }
    }
    if (e.target && e.target.setCustomValidity) e.target.setCustomValidity("");
  });

  document.addEventListener("keydown", (e) => {
    // A course card is a button: Enter or Space opens it.
    const active = document.activeElement;
    if (screen === "home" && active && active.classList && active.classList.contains("course-card") && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      return openCourse(active.dataset.id);
    }
    if (screen !== "session" || !session) return;
    if (active && active.id === "say-input" && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      return submitText();
    }
    const tag = (active && active.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") {
      if (e.key === "Escape" && active.blur) active.blur();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const v = session.view();
    const k = e.key.toLowerCase();
    if (v.type === "choice" && /^[1-9]$/.test(k)) {
      const o = v.options[Number(k) - 1];
      if (o) {
        e.preventDefault();
        chooseOption(o.i);
      }
      return;
    }
    if ((k === "0" || k === "?") && v.idk) return idk();
    if (k === "g" && v.conf) {
      guessing = !guessing;
      return render();
    }
    if (v.type === "push") {
      if (k === "y") return act({ type: "push", hold: true });
      if (k === "n") return act({ type: "push", hold: false });
    }
    if (v.type === "plan" && k === "enter") return act({ type: "start" });
    if (k === "/" || k === ":") {
      const input = document.getElementById("cmd-input");
      if (input) {
        e.preventDefault();
        input.focus();
      }
    }
  });

  // ?course=<id> opens a course directly.
  const params = typeof location !== "undefined" && location.search ? new URLSearchParams(location.search) : null;
  const wanted = params && params.get("course");
  if (wanted && courseById(wanted)) openCourse(wanted);
  else render();

  if (typeof window.OH_TEST_HOOK === "function") {
    window.OH_TEST_HOOK({
      openCourse,
      act,
      runCommand,
      chooseOption,
      submitText,
      toggleAI,
      render,
      restore,
      get session() {
        return session;
      },
      get store() {
        return store;
      },
      get inflight() {
        return inflight;
      },
      setScreen(s) {
        screen = s;
        render();
      },
    });
  }
})();
