// Office Hours: the page. It renders the tutor's messages (js/tutor.js) as a
// conversation, offers the next move in the dock, and keeps the skill map in the
// side panel. Progress stays in localStorage ("officehours.v1").
(function () {
  "use strict";

  const T = window.OH_TUTOR;
  const COURSES = window.OH_COURSES || [];
  const ICONS = window.LL_ICONS || { icon: () => "" };
  const STORE = "officehours.v1";
  const root = document.getElementById("app");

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
  const bar = (n, of) => "█".repeat(n) + "░".repeat(of - n);

  let screen = "home";
  let session = null;
  let pending = null; // the option (or typed value) waiting for a confidence
  let refQuery = "";
  let panelOpen = false;

  function openCourse(id) {
    const course = courseById(id);
    if (!course) return;
    store.sessions[id] = store.sessions[id] || T.fresh(course);
    session = T.session(course, store.sessions[id], { courses: COURSES });
    store.started = true;
    store.last = id;
    save();
    screen = "session";
    pending = null;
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
    session = T.session(course, state, { courses: COURSES });
    state.log.push({ t: "map", text: session.mapText() });
    if (state.cur) state.log.push({ t: "q", q: state.cur.q, ctx: state.cur.ctx, skill: session.Q(state.cur.q).skill, again: true });
    openCourse(course.id);
    return true;
  }

  function act(move) {
    if (!session) return;
    pending = null;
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
    pending = null;
    save();
    render();
  }

  // ------------------------------------------------------------ home

  function courseStatus(course) {
    const st = store.sessions[course.id];
    if (!st) return { label: "Not started", pct: 0, st: null };
    const total = course.skills.reduce((n, s) => n + st.levels[s.id], 0);
    const pct = Math.round((total / (course.skills.length * 5)) * 100);
    const labels = { target: "Choosing a target", diag: "Diagnostic", plan: "Ready to start", loop: "In progress", final: "Final assessment", done: "Passed" };
    let label = labels[st.phase] || "In progress";
    if (st.completed) label = `Passed at ${st.completed}/5` + (st.phase !== "done" ? " · practising" : "");
    return { label, pct, st };
  }

  function renderHome() {
    const cards = COURSES.map((course) => {
      const { label, pct, st } = courseStatus(course);
      const rows = course.skills
        .map((s) => {
          const L = st ? st.levels[s.id] : 0;
          return `<li><span>${esc(s.name)}</span><span class="mini-bar" aria-label="${L} of 5">${bar(L, 5)}</span></li>`;
        })
        .join("");
      return `
        <article class="course-card" style="--accent:${esc(course.accent)}">
          <div class="course-head">
            <span class="course-icon">${ICONS.icon(course.icon, "ic")}</span>
            <div><h3>${esc(course.title)}</h3><p class="course-status">${esc(label)} · ${pct}%</p></div>
          </div>
          <p class="course-blurb">${esc(course.blurb)}</p>
          <ul class="course-skills">${rows}</ul>
          <div class="course-actions">
            <button class="btn primary" data-act="open" data-id="${esc(course.id)}">${st ? "Continue" : "Start"} <span aria-hidden="true">→</span></button>
            ${st ? `<button class="btn quiet" data-act="reset" data-id="${esc(course.id)}">Start over</button>` : ""}
          </div>
        </article>`;
    }).join("");

    root.innerHTML = `
      <div class="home">
        <nav class="home-nav"><a href="../../index.html">← Inference Arcade</a></nav>
        <header class="hero">
          <div class="hero-mark" aria-hidden="true">?</div>
          <div>
            <h1>Office Hours</h1>
            <p class="lede">A tutor that teaches by asking. It finds out what you know, asks one question at a time, never hands you the answer while you can still work it out, and only counts what you show it.</p>
          </div>
        </header>

        <section class="guard" aria-labelledby="guard-h">
          <h2 id="guard-h">What do you need right now?</h2>
          <div class="guard-options">
            <a class="guard-btn teach" href="#courses"><b>Teach me properly</b><span>A diagnostic, a skill map, questions until you've mastered it. 20–40 minutes per course, saved as you go.</span></a>
            <button class="guard-btn quick" data-act="reference"><b>Just a quick answer</b><span>Short, direct explanations of every subskill. No questions asked.</span></button>
          </div>
        </section>

        <section id="courses" class="courses" aria-labelledby="courses-h">
          <h2 id="courses-h">Courses</h2>
          <div class="course-grid">${cards}</div>
        </section>

        <section class="how" aria-labelledby="how-h">
          <h2 id="how-h">How these office hours work</h2>
          <ol class="rules">
            <li><b>Diagnostic first.</b> A few questions, easy to hard, with no feedback. They place you on the skill map.</li>
            <li><b>A skill map from 0 to 5</b> for each subskill: unaware, heard of it, can follow along, can do it with help, can do it independently, can teach it.</li>
            <li><b>One question at a time.</b> Predict, explain why, find the flaw, apply it, connect two ideas, compute.</li>
            <li><b>Wrong? No answer, a narrower question.</b> It exposes the contradiction so you fix it yourself. A direct explanation comes only after a few tries, followed straight away by the same idea from another angle.</li>
            <li><b>Right? Maybe a push back.</b> “Are you sure?” comes for right and wrong answers alike. Hold what you can defend.</li>
            <li><b>Say how sure you are.</b> A lucky guess doesn't count, and your calibration is tracked.</li>
            <li><b>Levels are earned.</b> Two separate right answers, at least one without a recent hint. Level 5 needs an edge case and a teach-back.</li>
            <li><b>Reviews come without warning.</b> If an earlier subskill doesn't hold, its level drops and you revisit it.</li>
            <li><b>A final assessment</b> mixes every subskill with an integrative problem. Pass it to finish.</li>
          </ol>
          <p class="fine">Commands any time: <code>show progress</code> · <code>harder</code> · <code>easier</code> · <code>just tell me</code> · <code>save state</code> · <code>resume from:</code></p>
        </section>

        <section class="resume" aria-labelledby="resume-h">
          <details>
            <summary id="resume-h">Resume from a saved state</summary>
            <p>Paste a block from <code>save state</code>, from this or another device.</p>
            <textarea id="resume-text" rows="5" placeholder="OFFICE HOURS · SAVED STATE …"></textarea>
            <div><button class="btn" data-act="resume">Resume</button> <span id="resume-msg" class="fine"></span></div>
          </details>
        </section>
        <p class="fine footer">Part of Inference Arcade. Everything runs in your browser; no data leaves it.</p>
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
          <p class="lede">The quick-answer desk: direct explanations, no questions asked. Reading an answer is not the same as knowing it, though. When you want that, take the course.</p>
          <input id="ref-search" type="search" placeholder="Search: softmax, KV cache, learning rate…" value="${esc(refQuery)}" aria-label="Search quick answers" />
        </header>
        ${groups || `<p class="fine">Nothing matches “${esc(refQuery)}”.</p>`}
      </div>`;
  }

  // ------------------------------------------------------------ session: messages

  function questionBody(q, again) {
    const kind = T.KIND_LABELS[q.kind] || q.kind;
    let body = `<div class="q-head"><span class="kind k-${esc(q.kind)}">${esc(again ? "Back to the question" : kind)}</span>${q.skill ? `<span class="q-skill">${esc(session.name(q.skill))}</span>` : `<span class="q-skill">Integrative</span>`}</div>`;
    body += `<div class="q-text">${md(q.q)}</div>`;
    if (q.code) body += `<pre class="code">${esc(q.code)}</pre>`;
    if (q.kind === "teach") body += `<ol class="teach-lines">${q.lines.map((l) => `<li>${md(l)}</li>`).join("")}</ol>`;
    if (q.kind === "compute" && q.input.unit) body += `<div class="q-unit">Answer in ${esc(q.input.unit)}.</div>`;
    return body;
  }

  function renderMessage(m) {
    const Q = session.Q;
    switch (m.t) {
      case "tutor":
        return `<div class="msg tutor"><div class="avatar" aria-hidden="true">?</div><div class="bubble">${md(m.text)}${m.source ? `<div>${sourceLink(m.source)}</div>` : ""}</div></div>`;
      case "you":
        return `<div class="msg you${m.cmd ? " cmd" : ""}"><div class="bubble">${m.cmd ? "<code>" + esc(m.text) + "</code>" : esc(m.text)}${m.conf ? `<span class="conf c-${esc(m.conf)}">${esc(T.CONF_LABELS[m.conf] || "")}</span>` : ""}</div></div>`;
      case "q": {
        const q = Q(m.q);
        const cls = m.ctx === "diag" ? " diag" : m.ctx === "final" ? " final" : "";
        const label = m.ctx === "diag" ? `<div class="phase-tag">Diagnostic</div>` : m.ctx === "final" ? `<div class="phase-tag">Final assessment</div>` : "";
        return `<div class="msg tutor question${cls}"><div class="avatar" aria-hidden="true">?</div><div class="bubble">${label}${questionBody(q, m.again)}</div></div>`;
      }
      case "probe": {
        const p = Q(m.q).probes[m.p];
        return `<div class="msg tutor probe"><div class="avatar" aria-hidden="true">?</div><div class="bubble"><div class="q-head"><span class="kind k-probe">Narrower question</span></div><div class="q-text">${md(p.q)}</div></div></div>`;
      }
      case "why":
        return `<div class="msg tutor probe"><div class="avatar" aria-hidden="true">?</div><div class="bubble"><div class="q-head"><span class="kind k-why">Why?</span></div><div class="q-text">${md(Q(m.q).why.q)}</div></div></div>`;
      case "fix":
        return `<div class="msg tutor probe"><div class="avatar" aria-hidden="true">?</div><div class="bubble"><div class="q-head"><span class="kind k-teach">The correction</span></div><div class="q-text">${md(Q(m.q).fix.q)}</div></div></div>`;
      case "explain": {
        const q = Q(m.q);
        return `<div class="msg tutor explain"><div class="avatar" aria-hidden="true">!</div><div class="bubble"><div class="q-head"><span class="kind k-explain">Explanation</span></div><p><b>Answer:</b> ${md(T.answerText(q))}</p><p>${md(q.explain)}</p>${sourceLink(q.source)}</div></div>`;
      }
      case "intro": {
        const s = session.course.skills.find((x) => x.id === m.skill);
        return `<div class="msg tutor intro"><div class="avatar" aria-hidden="true">!</div><div class="bubble"><div class="q-head"><span class="kind k-intro">New material</span><span class="q-skill">${esc(s.name)}</span></div><p>${md(s.intro)}</p><p class="fine">That's all the lecture you get. Now a question.</p></div></div>`;
      }
      case "map":
        return `<div class="msg map-msg"><pre class="map" aria-label="Skill map">${esc(m.text)}</pre></div>`;
      case "level": {
        const up = m.to > m.from;
        return `<div class="msg sys ${up ? "up" : "down"}"><span>${up ? "▲" : "▼"} <b>${esc(session.name(m.skill))}</b> ${m.from} → ${m.to}/5 · ${esc(T.LEVEL_NAMES[m.to])}</span></div>`;
      }
      case "final":
        return `<div class="msg tutor scorecard"><div class="avatar" aria-hidden="true">?</div><div class="bubble"><div class="q-head"><span class="kind k-final">Final assessment: ${m.pass ? "passed" : "not yet"}</span></div><ol>${m.res
          .map((r) => {
            const q = Q(r.q);
            const what = q.use === "final" ? "Integrative problem" : session.name(q.skill);
            return `<li class="${r.ok ? "ok" : "bad"}"><span>${r.ok ? "✓" : "✗"}</span> ${esc(what)}${r.ok && r.conf === "guess" ? " <em>(guessed)</em>" : ""}${m.pass && !r.ok ? `<div class="fine">${md(T.answerText(q))}. ${md(q.explain)}</div>` : ""}</li>`;
          })
          .join("")}</ol></div></div>`;
      case "summary":
        return renderSummary(m);
      case "save":
        return `<div class="msg tutor save"><div class="avatar" aria-hidden="true">?</div><div class="bubble"><p>Here's your state. Paste it after <code>resume from:</code> in any session, or on the home screen.</p><pre class="save-block">${esc(m.text)}</pre><button class="btn small" data-act="copy">Copy</button></div></div>`;
      case "quick": {
        const c = courseById(m.course);
        const s = c && c.skills.find((x) => x.id === m.skill);
        if (!s) return "";
        return `<div class="msg tutor quick"><div class="avatar" aria-hidden="true">?</div><div class="bubble"><div class="q-head"><span class="kind k-quick">Quick answer</span><span class="q-skill">${esc(s.name)}</span></div><p class="fine">That's a one-off question, so here's a direct answer rather than a lesson.</p><p>${md(s.intro)}</p></div></div>`;
      }
      default:
        return "";
    }
  }

  function calibrationRows(st) {
    return [
      ["sure", "Sure"],
      ["think", "Fairly sure"],
      ["guess", "Guessing"],
    ]
      .map(([k, label]) => {
        const [n, ok] = st.stats.conf[k];
        const pct = n ? Math.round((ok / n) * 100) : null;
        return `<li><span>${label}</span><span>${n ? `${ok}/${n} right · ${pct}%` : "—"}</span></li>`;
      })
      .join("");
  }

  function calibrationVerdict(st) {
    const [sn, sok] = st.stats.conf.sure;
    const [gn, gok] = st.stats.conf.guess;
    if (sn >= 4 && sok / sn < 0.75) return "When you're sure, you're wrong too often: slow down on those.";
    if (gn >= 4 && gok / gn > 0.7) return "Your guesses are mostly right: you know more than you think.";
    if (sn >= 4) return "Your “sure” answers are reliable.";
    return "";
  }

  function renderSummary(m) {
    const st = session.state;
    const name = session.name;
    return `<div class="msg tutor summary"><div class="avatar" aria-hidden="true">?</div><div class="bubble">
      <div class="q-head"><span class="kind k-final">Summary</span></div>
      <h4>Weakest areas</h4>
      <ul>${m.weakest.map((s) => `<li><b>${esc(name(s))}</b>: ${st.fails[s]} failed attempts in ${st.asks[s]} questions</li>`).join("")}</ul>
      ${m.mis.length ? `<h4>Misconceptions you showed along the way</h4><ul>${m.mis.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      <h4>Calibration</h4><ul class="kv">${calibrationRows(st)}</ul>
      <p class="fine">${esc(calibrationVerdict(st))}</p>
      <p class="fine">${st.stats.asked} questions · ${st.stats.told} direct explanations · ${st.stats.defended} answers held under pressure · ${st.stats.reviews} reviews held, ${st.stats.slipped} slipped.</p>
    </div></div>`;
  }

  // ------------------------------------------------------------ session: dock

  function confRow() {
    return `<div class="conf-row" role="group" aria-label="How sure are you?"><span>How sure are you?</span>
      <button class="btn conf-btn c-sure" data-act="conf" data-conf="sure"><kbd>S</kbd> Sure</button>
      <button class="btn conf-btn c-think" data-act="conf" data-conf="think"><kbd>F</kbd> Fairly sure</button>
      <button class="btn conf-btn c-guess" data-act="conf" data-conf="guess"><kbd>G</kbd> Guessing</button>
      <button class="btn quiet" data-act="unpick">Change answer</button></div>`;
  }

  function renderDock() {
    const v = session.view();
    const st = session.state;
    const course = session.course;
    switch (v.type) {
      case "target":
        return `<div class="dock-row big">
          <button class="btn primary" data-act="target" data-value="4"><b>4/5 · Independent</b><span>Do it on your own. The default.</span></button>
          <button class="btn" data-act="target" data-value="5"><b>5/5 · Full mastery</b><span>Plus edge cases and teaching it back.</span></button></div>`;
      case "plan":
        return `<div class="dock-row"><button class="btn primary" data-act="start">Start with ${esc(session.name(st.focus))} <kbd>Enter</kbd></button><span class="fine">or click any subskill on the map</span></div>`;
      case "done":
        return `<div class="dock-row">
          ${st.target < 5 ? `<button class="btn primary" data-act="mastery">Go for full mastery (5/5)</button>` : ""}
          <button class="btn" data-act="practice">Keep practising</button>
          <button class="btn quiet" data-act="home">Back to courses</button></div>`;
      case "push":
        return `<div class="dock-row"><button class="btn primary" data-act="hold"><kbd>Y</kbd> I stand by it</button><button class="btn" data-act="reconsider"><kbd>N</kbd> Let me reconsider</button></div>`;
      case "input":
        if (pending != null) return `<div class="pending">Your answer: <b>${esc(pending)}</b>${v.unit ? " " + esc(v.unit) : ""}</div>${confRow()}`;
        return `<form class="num-form" data-form="num">
          <input id="num-input" inputmode="decimal" autocomplete="off" placeholder="Your answer${v.unit ? " (" + esc(v.unit) + ")" : ""}" aria-label="Your answer" />
          <button class="btn primary" type="submit">Answer <kbd>Enter</kbd></button>
          <button class="btn quiet" type="button" data-act="idk"><kbd>0</kbd> I don't know</button></form>`;
      case "choice": {
        const opts = v.options
          .map(
            (o, k) =>
              `<button class="opt${pending === o.i ? " picked" : ""}${v.lines ? " line" : ""}" data-act="opt" data-i="${o.i}" ${pending != null && pending !== o.i && v.conf ? "disabled" : ""}><kbd>${k + 1}</kbd><span>${v.lines ? `Sentence ${o.i + 1}: ` : ""}${md(o.text)}</span></button>`,
          )
          .join("");
        const lead = v.lines ? `<div class="dock-lead">Which sentence would you correct?</div>` : "";
        const idk = v.idk && pending == null ? `<button class="opt idk" data-act="idk"><kbd>0</kbd><span>I don't know</span></button>` : "";
        return `${lead}<div class="opts">${opts}${idk}</div>${v.conf && pending != null ? confRow() : ""}`;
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
        const tag = focus ? "← focus" : L >= 5 ? "★★" : L >= st.target ? "★" : "";
        return `<button class="map-row${focus ? " focus" : ""}${L >= st.target ? " done" : ""}" data-act="focus" data-skill="${esc(s.id)}" title="Work on ${esc(s.name)}">
          <span class="mr-name">${esc(s.name)}</span><span class="mr-bar">${bar(L * 2, 10)}</span><span class="mr-lv">${L}/5</span><span class="mr-tag">${tag}</span>
          <span class="mr-sub">${esc(T.LEVEL_NAMES[L])}</span></button>`;
      })
      .join("");
    const total = course.skills.reduce((n, s) => n + st.levels[s.id], 0);
    const pct = Math.round((total / (course.skills.length * 5)) * 100);
    const focusNote = st.phase === "loop" ? `<p class="next-note"><b>${esc(session.name(st.focus))}</b>: ${esc(session.progressNote(st.focus))}</p>` : "";
    const verdict = calibrationVerdict(st);
    return `
      <div class="panel-inner">
        <h2>Skill map <span class="overall">${bar(Math.round(pct / 10), 10)} ${pct}%</span></h2>
        <div class="map-rows">${rows}</div>
        ${focusNote}
        <p class="legend">0 unaware · 1 heard of it · 2 can follow along · 3 can do with help · 4 independent · 5 can teach it. Target: <b>${st.target}/5</b>. Click a subskill to work on it.</p>
        <h3>Calibration</h3>
        <ul class="kv">${calibrationRows(st)}</ul>
        ${verdict ? `<p class="fine">${esc(verdict)}</p>` : ""}
        <h3>This course</h3>
        <ul class="kv">
          <li><span>Questions</span><span>${st.stats.asked}</span></li>
          <li><span>Right first time</span><span>${st.stats.first}</span></li>
          <li><span>Held under pressure</span><span>${st.stats.defended}</span></li>
          <li><span>Changed a right answer</span><span>${st.stats.caved}</span></li>
          <li><span>Told directly</span><span>${st.stats.told}</span></li>
          <li><span>Reviews held / slipped</span><span>${st.stats.reviews} / ${st.stats.slipped}</span></li>
          <li><span>Difficulty</span><span>${["easier", "normal", "harder"][st.diff + 1]}</span></li>
        </ul>
      </div>`;
  }

  const COMMANDS = ["show progress", "harder", "easier", "just tell me", "save state", "help"];

  // The session screen. The first render builds the whole page; later renders append only
  // the new messages (so earlier ones don't replay their animation) and refresh the dock and panel.
  let shell = null; // { course, last }: the course on screen and the last message rendered

  function sessionShell(course, st, chatHtml) {
    return `
      <div class="session" style="--accent:${esc(course.accent)}">
        <header class="topbar">
          <button class="link" data-act="home">← Courses</button>
          <div class="topbar-title">${ICONS.icon(course.icon, "ic")}<span>${esc(course.title)}</span></div>
          <span class="topbar-target">target ${st.target}/5</span>
          <button class="btn small map-toggle" data-act="panel" aria-expanded="${panelOpen}">Skill map</button>
        </header>
        <div class="layout">
          <main class="chat-col">
            <div class="chat" id="chat" aria-live="polite">${chatHtml}</div>
            <div class="dock" id="dock">${renderDock()}</div>
            <form class="cmd" data-form="cmd">
              <input id="cmd-input" autocomplete="off" placeholder="Type a command (show progress, harder, just tell me, save state…) or ask “what is …”" aria-label="Command" />
              <div class="chips">${COMMANDS.map((c) => `<button type="button" class="chip" data-act="cmd" data-cmd="${c}">${c}</button>`).join("")}</div>
            </form>
          </main>
          <aside class="panel${panelOpen ? " open" : ""}" id="panel" aria-label="Skill map and stats">${renderPanel()}</aside>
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
      document.getElementById("dock").innerHTML = renderDock();
      const panel = document.getElementById("panel");
      panel.innerHTML = renderPanel();
      panel.classList.toggle("open", panelOpen);
      const toggle = root.querySelector(".map-toggle");
      if (toggle) toggle.setAttribute("aria-expanded", String(panelOpen));
      const target = root.querySelector(".topbar-target");
      if (target) target.textContent = `target ${st.target}/5`;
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
    const input = document.getElementById("num-input");
    if (input && input.focus) input.focus();
  }

  function render() {
    if (screen !== "session") shell = null;
    if (screen === "session" && session) renderSession();
    else if (screen === "reference") renderReference();
    else renderHome();
  }

  // ------------------------------------------------------------ input

  function chooseOption(i) {
    const v = session.view();
    if (v.type !== "choice") return;
    if (!v.options.some((o) => o.i === i)) return;
    if (!v.conf) return act({ type: "pick", choice: i });
    pending = pending === i ? null : i;
    render();
  }

  function confirm(conf) {
    if (pending == null) return;
    const choice = pending;
    act({ type: "answer", choice, conf });
  }

  root.addEventListener("click", (e) => {
    const el = e.target.closest ? e.target.closest("[data-act]") : null;
    if (!el) return;
    const a = el.dataset.act;
    if (a === "open") return openCourse(el.dataset.id);
    if (a === "reset") {
      const course = courseById(el.dataset.id);
      if (course && (typeof window.confirm !== "function" || window.confirm(`Start ${course.title} over? Your levels for it will be lost.`))) {
        delete store.sessions[course.id];
        save();
        render();
      }
      return;
    }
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
      case "target":
        return act({ type: "target", value: Number(el.dataset.value) });
      case "start":
        return act({ type: "start" });
      case "focus":
        panelOpen = false;
        return act({ type: "focus", skill: el.dataset.skill });
      case "opt":
        return chooseOption(Number(el.dataset.i));
      case "unpick":
        pending = null;
        return render();
      case "conf":
        return confirm(el.dataset.conf);
      case "idk":
        return act({ type: "answer", choice: T.IDK });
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
    if (form.dataset.form === "num") {
      const input = document.getElementById("num-input");
      const value = input ? input.value.trim() : "";
      if (!value) return;
      if (!Number.isFinite(T.parseNumber(value))) {
        input.setCustomValidity && input.setCustomValidity("Enter a number");
        input.reportValidity && input.reportValidity();
        return;
      }
      pending = value;
      render();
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
    if (screen !== "session" || !session) return;
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") {
      if (e.key === "Escape" && document.activeElement.blur) document.activeElement.blur();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const v = session.view();
    const k = e.key.toLowerCase();
    if (v.type === "choice") {
      if (/^[1-9]$/.test(k)) {
        const o = v.options[Number(k) - 1];
        if (o) {
          e.preventDefault();
          chooseOption(o.i);
        }
        return;
      }
      if ((k === "0" || k === "?") && v.idk && pending == null) return act({ type: "answer", choice: T.IDK });
    }
    if ((v.type === "choice" || v.type === "input") && pending != null) {
      const map = { s: "sure", f: "think", g: "guess" };
      if (map[k]) return confirm(map[k]);
      if (k === "escape" || k === "backspace") {
        pending = null;
        return render();
      }
    }
    if (v.type === "input" && (k === "0" || k === "?") && pending == null) return act({ type: "answer", choice: T.IDK });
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

  // Open the course you played last when you come back, if it is in progress.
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
      confirm,
      render,
      restore,
      get session() {
        return session;
      },
      get store() {
        return store;
      },
      get pending() {
        return pending;
      },
      setScreen(s) {
        screen = s;
        render();
      },
    });
  }
})();
