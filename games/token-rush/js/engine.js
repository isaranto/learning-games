// Token Rush engine: a run-and-gun platformer about AI engineering.
// Enemies are failure modes. Each one is beaten only by the technique that fixes it.
// Content comes from js/stages/*.js (window.TR_STAGES) and js/levels.js (window.TR_LEVELS).
(function () {
  "use strict";

  const STAGES = window.TR_STAGES || [];
  const LEVELS = window.TR_LEVELS;
  const SFX = window.TR_AUDIO || { play() {}, startMusic() {}, stopMusic() {}, setSound() {}, setMusic() {}, unlock() {}, sound: false, music: false };
  const BRAND = window.LL_BRAND || { img: () => "", url: () => "" };
  const STORE = "tokenrush.v1";

  const TILE = 32;
  const VIEW_W = 960;
  const VIEW_H = 544;
  const STEP = 1 / 120;
  const PHYS = { gravity: 2100, jump: 760, run: 270, accel: 2600, airAccel: 1800, friction: 3000, maxFall: 900, coyote: 0.1, buffer: 0.12, cut: 0.45 };
  const PLAYER_W = 22;
  const PLAYER_H = 30;
  const SHOT_SPEED = 720;
  const SHOT_LIFE = 0.8;
  const FIRE_GAP = 0.2;
  const CONTACT_DAMAGE = 22;
  const BULLET_DAMAGE = 14;
  const SPIKE_DAMAGE = 34;
  const START_LIVES = 3;
  const HINT_AFTER = 3;
  const BOSS_HP = 8;
  const PLAYER_COLORS = ["#4dd2ff", "#ffb347"];
  const ENEMY_HUES = ["#ff4f6d", "#ff9f1c", "#b388ff", "#2ec4b6"];
  const POINTS = { kill: 100, token: 10, terminal: 250, phase: 500, boss: 1500, death: -300 };

  // ------------------------------------------------------------ saved state

  function fresh() {
    return { version: 1, started: false, stages: {}, codex: {}, coop: false };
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
  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(save.state));
    } catch (e) {
      /* Storage is not available. */
    }
  }
  let saved = load();
  save.state = saved;

  // ------------------------------------------------------------ DOM

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const hudEl = document.getElementById("hud");
  const bannerEl = document.getElementById("banner");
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
  const reducedMotion = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const sourceLink = (source) => (source ? `<a class="src" href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">📖 ${esc(source.title)} ↗</a>` : "");
  const isCleared = (i) => !!(saved.stages[STAGES[i].id] && saved.stages[STAGES[i].id].stars >= 1);
  const isOpen = (i) => i === 0 || isCleared(i - 1);

  // ------------------------------------------------------------ input

  // Key codes per action. In co-op, player 1 uses the left of the keyboard and player 2 the right.
  const KEYS_SOLO = {
    left: ["ArrowLeft", "KeyA"], right: ["ArrowRight", "KeyD"], jump: ["Space", "ArrowUp", "KeyW", "KeyK"],
    shoot: ["KeyF", "KeyJ", "KeyX"], use: ["ArrowDown", "KeyS"], prev: ["KeyQ"], next: ["KeyE"],
    t0: ["Digit1"], t1: ["Digit2"], t2: ["Digit3"], t3: ["Digit4"],
  };
  const KEYS_COOP = [
    { left: ["KeyA"], right: ["KeyD"], jump: ["KeyW"], shoot: ["KeyF"], use: ["KeyS"], prev: ["KeyQ"], next: ["KeyE"], t0: ["Digit1"], t1: ["Digit2"], t2: ["Digit3"], t3: ["Digit4"] },
    { left: ["ArrowLeft"], right: ["ArrowRight"], jump: ["ArrowUp"], shoot: ["Slash", "ShiftRight", "Numpad0", "KeyL"], use: ["ArrowDown"], prev: ["Comma"], next: ["Period"], t0: ["Numpad1", "Digit7"], t1: ["Numpad2", "Digit8"], t2: ["Numpad3", "Digit9"], t3: ["Numpad4", "Digit0"] },
  ];
  const ACTIONS = ["left", "right", "jump", "shoot", "use", "prev", "next", "t0", "t1", "t2", "t3"];
  const down = new Set();
  const inputs = [makeInput(), makeInput()];
  function makeInput() {
    const i = { held: {}, pressed: {}, was: {} };
    ACTIONS.forEach((a) => {
      i.held[a] = false;
      i.pressed[a] = false;
      i.was[a] = false;
    });
    return i;
  }

  function readInputs() {
    const coop = game && game.coop;
    const pads = typeof navigator !== "undefined" && navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    inputs.forEach((input, index) => {
      const map = coop ? KEYS_COOP[index] : index === 0 ? KEYS_SOLO : null;
      const pad = pads[index];
      ACTIONS.forEach((action) => {
        let on = !!(map && map[action].some((code) => down.has(code)));
        if (pad) {
          const ax = pad.axes[0] || 0;
          const b = (n) => !!(pad.buttons[n] && pad.buttons[n].pressed);
          on = on || ({ left: ax < -0.4 || b(14), right: ax > 0.4 || b(15), jump: b(0), shoot: b(2) || b(7), use: b(3) || b(13), prev: b(4), next: b(5) })[action] || false;
        }
        input.pressed[action] = on && !input.was[action];
        input.held[action] = on;
        input.was[action] = on;
      });
    });
  }

  document.addEventListener("keydown", (event) => {
    SFX.unlock();
    const typing = event.target && /INPUT|TEXTAREA/.test(event.target.tagName);
    if (modal && modal.onKey) {
      if (modal.onKey(event)) event.preventDefault();
      return;
    }
    if (typing) return;
    if (game && game.running) {
      if (event.code === "Escape" || event.code === "KeyP") {
        event.preventDefault();
        return openPause();
      }
      if (event.code === "KeyM") return toggleMusic();
      down.add(event.code);
      if (/^(Arrow|Space)/.test(event.code)) event.preventDefault();
    }
  });
  document.addEventListener("keyup", (event) => down.delete(event.code));
  window.addEventListener("blur", () => {
    down.clear();
    if (game && game.running && !modal) openPause();
  });

  // ------------------------------------------------------------ modals (DOM screens over the canvas)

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
    down.clear();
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

  // ------------------------------------------------------------ the game

  let game = null;

  function startStage(index, coop) {
    const stage = STAGES[index];
    const level = LEVELS.build(stage);
    const tiles = level.tiles.map((row) => row.slice());
    saved.started = true;
    saved.coop = !!coop;
    save();
    game = {
      index, stage, level, tiles, coop: !!coop, running: true, time: 0,
      players: [], enemies: [], shots: [], bullets: [], particles: [], floaters: [],
      tokens: level.tokens.map((t) => ({ x: t.x * TILE + 16, y: t.y * TILE + 16, taken: false })),
      terminals: shuffled(stage.terminals).slice(0, level.terminals.length).map((q, i) => ({ x: level.terminals[i].x * TILE, y: level.terminals[i].y * TILE, q, used: false })),
      checkpoints: level.checkpoints.map((c) => ({ x: c.x * TILE, y: c.y * TILE, on: false })),
      checkpoint: { x: level.player.x * TILE, y: level.player.y * TILE },
      boss: null, arenaLocked: false, gateOpen: false, finished: false,
      cam: { x: 0 }, shake: 0, lives: START_LIVES, met: new Set(),
      stats: { score: 0, tokens: 0, kills: 0, right: 0, wrong: 0, deaths: 0, terminalsAsked: 0, terminalsRight: 0, quizAsked: 0, quizRight: 0 },
      sky: null,
    };
    const count = coop ? 2 : 1;
    for (let i = 0; i < count; i++) game.players.push(makePlayer(i, game.checkpoint.x + i * 30, game.checkpoint.y));
    level.enemies.forEach((spot, i) => {
      // Introduce the four failure modes in order, then mix them.
      const type = i < 4 ? stage.enemies[i] : stage.enemies[(i * 7 + 3) % 4];
      game.enemies.push(makeEnemy(type, stage.enemies.indexOf(type), spot.x * TILE, spot.y * TILE, spot.flies));
    });
    const b = level.boss;
    game.boss = { x: b.x * TILE - 60, y: b.y * TILE - 80, w: 104, h: 110, vx: 0, vy: 0, phase: 0, hp: BOSS_HP, state: "idle", t: 0, attack: 2, wrong: 0, hinted: false, flash: 0, onGround: false };
    closeScreen();
    hudEl.hidden = false;
    bannerEl.hidden = true;
    lastHud = "";
    SFX.startMusic([0, 3, -2, 5, -4, 2][index % 6]);
    updateHelp();
    showBriefing();
  }

  function makePlayer(id, x, y) {
    return { id, x, y: y - 2, vx: 0, vy: 0, w: PLAYER_W, h: PLAYER_H, onGround: false, coyote: 0, buffer: 0, drop: 0, facing: 1, tech: 0, fireCd: 0, context: 0, inv: 1, downed: false, respawn: 0, anim: 0, color: PLAYER_COLORS[id] };
  }

  function makeEnemy(type, hue, x, y, flies) {
    const w = flies ? 30 : 28;
    const h = flies ? 24 : 28;
    return { type, hue: ENEMY_HUES[hue], x: x + (TILE - w) / 2, y: flies ? y : y + TILE - h, baseY: y, w, h, vx: flies ? 0 : -55, vy: 0, flies, dead: false, wrongHits: 0, hinted: false, t: Math.random() * 6, shootCd: 1.5 + Math.random() * 2, flash: 0, onGround: false };
  }

  // ------------------------------------------------------------ tiles and collision

  function tileAt(cx, cy) {
    if (cx < 0 || cx >= game.level.width) return "#";
    if (cy < 0 || cy >= game.level.height) return " ";
    return game.tiles[cy][cx];
  }
  const isSolid = (c) => c === "#" || c === "G" || c === "W";

  // Move a body along x, stopping at solid tiles.
  function moveX(body, dx) {
    body.x += dx;
    const top = Math.floor(body.y / TILE);
    const bottom = Math.floor((body.y + body.h - 1) / TILE);
    if (dx > 0) {
      const cx = Math.floor((body.x + body.w) / TILE);
      for (let cy = top; cy <= bottom; cy++) if (isSolid(tileAt(cx, cy))) {
        body.x = cx * TILE - body.w;
        body.vx = 0;
        return true;
      }
    } else if (dx < 0) {
      const cx = Math.floor(body.x / TILE);
      for (let cy = top; cy <= bottom; cy++) if (isSolid(tileAt(cx, cy))) {
        body.x = (cx + 1) * TILE;
        body.vx = 0;
        return true;
      }
    }
    return false;
  }

  // Move a body along y. One-way platforms stop it only when it falls onto them from above.
  function moveY(body, dy) {
    const oldBottom = body.y + body.h;
    body.y += dy;
    body.onGround = false;
    const left = Math.floor(body.x / TILE);
    const right = Math.floor((body.x + body.w - 1) / TILE);
    if (dy > 0) {
      const cy = Math.floor((body.y + body.h) / TILE);
      for (let cx = left; cx <= right; cx++) {
        const c = tileAt(cx, cy);
        if (isSolid(c) || (c === "=" && oldBottom <= cy * TILE + 1 && !(body.drop > 0))) {
          body.y = cy * TILE - body.h;
          body.vy = 0;
          body.onGround = true;
          return;
        }
      }
    } else if (dy < 0) {
      const cy = Math.floor(body.y / TILE);
      for (let cx = left; cx <= right; cx++) if (isSolid(tileAt(cx, cy))) {
        body.y = (cy + 1) * TILE;
        body.vy = 0;
        return;
      }
    }
  }

  const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  // ------------------------------------------------------------ update

  function update(dt) {
    if (!game || !game.running || modal) return;
    readInputs();
    game.time += dt;
    let remaining = Math.min(dt, 1 / 20);
    while (remaining > 1e-6) {
      const h = Math.min(STEP, remaining);
      step(h);
      remaining -= h;
      if (!game.running || modal) break;
    }
    // Pressed actions are consumed after one frame.
    inputs.forEach((input) => ACTIONS.forEach((a) => (input.pressed[a] = false)));
  }

  function step(dt) {
    game.players.forEach((p) => updatePlayer(p, dt));
    if (!game.running || modal) return;
    game.enemies.forEach((e) => !e.dead && onScreen(e, 160) && updateEnemy(e, dt));
    updateBoss(dt);
    updateShots(dt);
    updateBullets(dt);
    updateEffects(dt);
    updateCamera(dt);
    checkPickups();
    checkEncounters();
  }

  function onScreen(body, margin) {
    return body.x + body.w > game.cam.x - margin && body.x < game.cam.x + VIEW_W + margin;
  }

  function updatePlayer(p, dt) {
    const input = inputs[p.id];
    p.anim += dt;
    if (p.downed) {
      p.respawn -= dt;
      const partner = game.players.find((q) => q !== p && !q.downed);
      if (p.respawn <= 0 && partner) {
        Object.assign(p, makePlayer(p.id, partner.x, partner.y), { tech: p.tech, inv: 2 });
        float(p.x, p.y - 10, "Back online", "#fff");
      }
      return;
    }
    // Technique switching.
    const techCount = game.stage.techniques.length;
    ["t0", "t1", "t2", "t3"].forEach((a, i) => {
      if (input.pressed[a] && p.tech !== i) {
        p.tech = i;
        SFX.play("switch");
      }
    });
    if (input.pressed.next) {
      p.tech = (p.tech + 1) % techCount;
      SFX.play("switch");
    }
    if (input.pressed.prev) {
      p.tech = (p.tech + techCount - 1) % techCount;
      SFX.play("switch");
    }
    // Running.
    const dir = (input.held.right ? 1 : 0) - (input.held.left ? 1 : 0);
    const accel = p.onGround ? PHYS.accel : PHYS.airAccel;
    if (dir) {
      p.vx += dir * accel * dt;
      p.vx = Math.max(-PHYS.run, Math.min(PHYS.run, p.vx));
      p.facing = dir;
    } else if (p.onGround) {
      const f = PHYS.friction * dt;
      p.vx = Math.abs(p.vx) <= f ? 0 : p.vx - Math.sign(p.vx) * f;
    }
    // Jumping, with coyote time, a jump buffer and a short hop when the button is released early.
    p.coyote = p.onGround ? PHYS.coyote : p.coyote - dt;
    p.buffer = input.pressed.jump ? PHYS.buffer : p.buffer - dt;
    p.drop -= dt;
    if (p.buffer > 0 && p.coyote > 0) {
      if (input.held.use && standingOnPlatform(p)) {
        p.drop = 0.25;
      } else {
        p.vy = -PHYS.jump;
        SFX.play("jump");
        dust(p.x + p.w / 2, p.y + p.h, 5);
      }
      p.buffer = 0;
      p.coyote = 0;
    }
    if (!input.held.jump && p.vy < -PHYS.jump * PHYS.cut) p.vy = -PHYS.jump * PHYS.cut;
    p.vy = Math.min(PHYS.maxFall, p.vy + PHYS.gravity * dt);
    moveX(p, p.vx * dt);
    if (game.coop) {
      // Both players stay on one screen.
      p.x = Math.max(game.cam.x + 2, Math.min(game.cam.x + VIEW_W - p.w - 2, p.x));
    }
    moveY(p, p.vy * dt);
    // Shooting.
    p.fireCd -= dt;
    if (input.held.shoot && p.fireCd <= 0) {
      p.fireCd = FIRE_GAP;
      const tech = game.stage.techniques[p.tech];
      game.shots.push({ x: p.x + p.w / 2 + p.facing * 16, y: p.y + 13, vx: p.facing * SHOT_SPEED, tech, life: SHOT_LIFE, owner: p.id });
      SFX.play("shoot", 1 + p.tech * 0.12);
      p.vx -= p.facing * 20;
    }
    p.inv -= dt;
    // Spikes and pits.
    const feetY = Math.floor((p.y + p.h - 4) / TILE);
    const l = Math.floor((p.x + 4) / TILE);
    const r = Math.floor((p.x + p.w - 4) / TILE);
    if (tileAt(l, feetY) === "^" || tileAt(r, feetY) === "^") {
      if (p.inv <= 0) hurt(p, SPIKE_DAMAGE, "Bugs!");
      p.vy = -PHYS.jump * 0.75;
    }
    if (p.y > game.level.height * TILE + 40) return lose(p, "Fell out of context");
    // Terminals.
    if (input.pressed.use) {
      const terminal = game.terminals.find((t) => !t.used && Math.abs(t.x + 16 - (p.x + p.w / 2)) < 34 && Math.abs(t.y - p.y) < 40);
      if (terminal) openTerminal(terminal);
    }
    // The finish.
    const fin = game.level.finish;
    if (game.gateOpen && p.x + p.w > fin.x * TILE + 8) finishStage();
  }

  function standingOnPlatform(p) {
    const cy = Math.floor((p.y + p.h + 1) / TILE);
    return tileAt(Math.floor((p.x + p.w / 2) / TILE), cy) === "=";
  }

  function hurt(p, amount, label) {
    if (p.inv > 0 || p.downed) return;
    p.context = Math.min(100, p.context + amount);
    p.inv = 1.1;
    p.vy = Math.min(p.vy, -380);
    p.vx = -p.facing * 180;
    SFX.play("hurt");
    game.shake = 0.25;
    float(p.x, p.y - 8, label || `+${amount}% context`, "#ff6b6b");
    if (p.context >= 100) lose(p, "Context overflow!");
  }

  // A player loses: in co-op they come back next to their partner; otherwise a life is lost.
  function lose(p, reason) {
    SFX.play("die");
    burst(p.x + p.w / 2, p.y + p.h / 2, p.color, 26);
    game.stats.deaths++;
    game.stats.score += POINTS.death;
    const partner = game.players.find((q) => q !== p && !q.downed);
    if (game.coop && partner && p.y < game.level.height * TILE + 40) {
      p.downed = true;
      p.respawn = 3;
      float(p.x, p.y - 10, reason, "#ff6b6b");
      return;
    }
    if (game.coop && partner) {
      Object.assign(p, makePlayer(p.id, partner.x, partner.y - 4), { tech: p.tech, inv: 2 });
      float(p.x, p.y - 10, reason, "#ff6b6b");
      return;
    }
    game.lives--;
    if (game.lives <= 0) return gameOver(reason);
    flash(reason + ` · ${game.lives} ${game.lives === 1 ? "retry" : "retries"} left`);
    game.players.forEach((q) => Object.assign(q, makePlayer(q.id, game.checkpoint.x + q.id * 30, game.checkpoint.y), { tech: q.tech, inv: 2 }));
    game.bullets = [];
  }

  function updateEnemy(e, dt) {
    e.t += dt;
    e.flash -= dt;
    const target = nearestPlayer(e);
    if (e.flies) {
      e.y = e.baseY + Math.sin(e.t * 2.2) * 26;
      if (target && Math.abs(target.x - e.x) < 360) e.x += Math.sign(target.x - e.x) * 40 * dt;
      e.shootCd -= dt;
      if (target && e.shootCd <= 0 && Math.abs(target.x - e.x) < 120 && target.y > e.y) {
        e.shootCd = 2.6;
        game.bullets.push({ x: e.x + e.w / 2, y: e.y + e.h, vx: 0, vy: 260, life: 3, r: 6 });
      }
    } else {
      e.vy = Math.min(PHYS.maxFall, e.vy + PHYS.gravity * dt);
      const blocked = moveX(e, e.vx * dt);
      moveY(e, e.vy * dt);
      // Turn at walls and at ledges.
      const aheadX = Math.floor((e.vx > 0 ? e.x + e.w + 2 : e.x - 2) / TILE);
      const below = Math.floor((e.y + e.h + 4) / TILE);
      const ground = tileAt(aheadX, below);
      if (blocked || (e.onGround && !isSolid(ground) && ground !== "=")) e.vx = -e.vx || 55;
      e.shootCd -= dt;
      if (game.index > 0 && target && e.shootCd <= 0 && Math.abs(target.x - e.x) < 300 && Math.abs(target.y - e.y) < 50) {
        e.shootCd = 2.8;
        const dir = Math.sign(target.x - e.x) || 1;
        game.bullets.push({ x: e.x + e.w / 2, y: e.y + 10, vx: dir * 240, vy: 0, life: 2.4, r: 6 });
      }
    }
    game.players.forEach((p) => !p.downed && overlap(p, e) && hurt(p, CONTACT_DAMAGE));
  }

  function nearestPlayer(body) {
    let best = null;
    let dist = Infinity;
    game.players.forEach((p) => {
      if (p.downed) return;
      const d = Math.abs(p.x - body.x) + Math.abs(p.y - body.y);
      if (d < dist) {
        dist = d;
        best = p;
      }
    });
    return best;
  }

  function updateShots(dt) {
    game.shots = game.shots.filter((s) => {
      s.x += s.vx * dt;
      s.life -= dt;
      if (s.life <= 0) return false;
      if (isSolid(tileAt(Math.floor(s.x / TILE), Math.floor(s.y / TILE)))) {
        spark(s.x, s.y, s.tech.color);
        return false;
      }
      const box = { x: s.x - 5, y: s.y - 5, w: 10, h: 10 };
      for (const e of game.enemies) {
        if (!e.dead && overlap(box, e)) {
          hitEnemy(e, s.tech);
          return false;
        }
      }
      const b = game.boss;
      if (b && b.state === "fight" && overlap(box, b)) {
        hitBoss(s.tech);
        return false;
      }
      return true;
    });
  }

  // The heart of the game: only the right technique works.
  function hitEnemy(e, tech) {
    if (tech.id === e.type.counter) {
      e.dead = true;
      game.stats.kills++;
      game.stats.right++;
      game.stats.score += POINTS.kill;
      SFX.play("hit");
      burst(e.x + e.w / 2, e.y + e.h / 2, tech.color, 22);
      float(e.x, e.y - 14, `✓ ${tech.name}`, tech.color);
      saved.codex[e.type.id] = Object.assign({ seen: true }, saved.codex[e.type.id], { beaten: true });
      return true;
    }
    e.wrongHits++;
    e.flash = 0.15;
    game.stats.wrong++;
    SFX.play("deflect");
    spark(e.x + e.w / 2, e.y + e.h / 2, "#ffffff");
    if (e.wrongHits >= HINT_AFTER && !e.hinted) {
      e.hinted = true;
      const counter = game.stage.techniques.find((t) => t.id === e.type.counter);
      float(e.x - 20, e.y - 30, `Weak to: ${counter.name}`, counter.color, 2.6);
    } else float(e.x, e.y - 14, `✗ ${tech.name} has no effect`, "#ffffff");
    return false;
  }

  function updateBullets(dt) {
    game.bullets = game.bullets.filter((b) => {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy += (b.gravity || 0) * dt;
      b.life -= dt;
      if (b.life <= 0 || isSolid(tileAt(Math.floor(b.x / TILE), Math.floor(b.y / TILE)))) return false;
      const box = { x: b.x - b.r, y: b.y - b.r, w: b.r * 2, h: b.r * 2 };
      for (const p of game.players) {
        if (!p.downed && overlap(box, p)) {
          hurt(p, BULLET_DAMAGE);
          return false;
        }
      }
      return true;
    });
  }

  // ------------------------------------------------------------ boss

  function updateBoss(dt) {
    const b = game.boss;
    const arena = game.level.arena;
    if (!b || !arena) return;
    if (b.state === "idle") {
      const inside = game.players.some((p) => !p.downed && p.x > (arena.x0 + 4) * TILE);
      if (!inside) return;
      // Close the arena behind the players, and bring a partner along.
      for (let y = 0; y < game.level.height - 2; y++) game.tiles[y][arena.x0] = "W";
      game.players.forEach((p) => {
        if (p.x < (arena.x0 + 1) * TILE) Object.assign(p, { x: (arena.x0 + 2) * TILE, y: (game.level.height - 2) * TILE - p.h - 2, vx: 0, vy: 0 });
      });
      const cp = game.checkpoints.find((c) => c.x >= arena.x0 * TILE);
      if (cp) setCheckpoint(cp);
      game.arenaLocked = true;
      b.state = "fight";
      SFX.play("roar");
      showBossIntro();
      return;
    }
    if (b.state === "dead") return;
    b.t += dt;
    b.flash -= dt;
    const target = nearestPlayer(b);
    if (b.state === "stagger") {
      if (b.t > 1.2) {
        b.state = "fight";
        b.t = 0;
      }
      return;
    }
    // Patrol the arena, faster in later phases.
    const speed = 80 + b.phase * 35;
    if (!b.vx) b.vx = -speed;
    const minX = (arena.x0 + 3) * TILE;
    const maxX = (arena.x1 - 5) * TILE - b.w;
    b.vy = Math.min(PHYS.maxFall, b.vy + PHYS.gravity * dt);
    b.x += Math.sign(b.vx) * speed * dt;
    if (b.x < minX) {
      b.x = minX;
      b.vx = speed;
    }
    if (b.x > maxX) {
      b.x = maxX;
      b.vx = -speed;
    }
    const wasAir = !b.onGround;
    moveY(b, b.vy * dt);
    if (wasAir && b.onGround && b.slam) {
      b.slam = false;
      game.shake = 0.35;
      SFX.play("hit");
      [-1, 1].forEach((d) => game.bullets.push({ x: b.x + b.w / 2 + d * 50, y: b.y + b.h - 10, vx: d * 300, vy: 0, life: 2, r: 9 }));
    }
    b.attack -= dt;
    if (b.attack <= 0 && target) {
      b.attack = 2.1 - b.phase * 0.35;
      const move = Math.floor(b.t * 7) % 3;
      if (move === 0) {
        // A volley of noise towards the nearest player.
        const cx = b.x + b.w / 2;
        const cy = b.y + 40;
        const angle = Math.atan2(target.y - cy, target.x - cx);
        for (let i = -2; i <= 2; i++) {
          const a = angle + i * 0.18;
          game.bullets.push({ x: cx, y: cy, vx: Math.cos(a) * 250, vy: Math.sin(a) * 250, life: 3, r: 7 });
        }
      } else if (move === 1 && b.onGround) {
        b.vy = -720;
        b.slam = true;
      } else if (game.enemies.filter((e) => !e.dead && e.minion).length < 2) {
        // Summon a failure mode from the stage.
        const type = game.stage.enemies[Math.floor(Math.random() * 4)];
        const e = makeEnemy(type, game.stage.enemies.indexOf(type), b.x + b.w / 2 - 15, 5 * TILE, true);
        e.minion = true;
        game.enemies.push(e);
      }
    }
    game.players.forEach((p) => !p.downed && overlap(p, b) && hurt(p, CONTACT_DAMAGE + 6));
  }

  function hitBoss(tech) {
    const b = game.boss;
    if (b.state !== "fight") return false;
    const phase = game.stage.boss.phases[b.phase];
    if (tech.id !== phase.counter) {
      b.wrong++;
      game.stats.wrong++;
      SFX.play("deflect");
      spark(b.x + b.w / 2, b.y + b.h / 2, "#fff");
      if (b.wrong >= HINT_AFTER + 1 && !b.hinted) {
        b.hinted = true;
        updateBanner();
      }
      return false;
    }
    game.stats.right++;
    b.hp--;
    b.flash = 0.12;
    SFX.play("hit");
    spark(b.x + b.w / 2, b.y + b.h / 2, tech.color);
    if (b.hp > 0) {
      updateBanner();
      return true;
    }
    game.stats.score += POINTS.phase;
    burst(b.x + b.w / 2, b.y + b.h / 2, tech.color, 40);
    float(b.x, b.y - 20, `Fixed with ${tech.name}!`, tech.color, 2);
    b.phase++;
    b.wrong = 0;
    b.hinted = false;
    if (b.phase >= game.stage.boss.phases.length) {
      b.state = "dead";
      game.stats.score += POINTS.boss;
      game.shake = 0.6;
      SFX.play("clear");
      for (let i = 0; i < 4; i++) burst(b.x + Math.random() * b.w, b.y + Math.random() * b.h, ["#fff", tech.color, game.stage.palette.accent][i % 3], 30);
      game.enemies.forEach((e) => e.minion && (e.dead = true));
      game.bullets = [];
      openGate();
      bannerEl.innerHTML = `<div class="banner-boss"><b>${esc(game.stage.boss.name)} defeated</b><span>${esc(game.stage.boss.outro)}</span><em>The gate is open. Run to the finish →</em></div>`;
      return true;
    }
    b.hp = BOSS_HP;
    b.state = "stagger";
    b.t = 0;
    SFX.play("phase");
    updateBanner();
    return true;
  }

  function openGate() {
    game.gateOpen = true;
    for (let y = 0; y < game.level.height; y++) for (let x = 0; x < game.level.width; x++) if (game.tiles[y][x] === "G") game.tiles[y][x] = " ";
  }

  function updateBanner() {
    const b = game.boss;
    if (!b || b.state === "idle" || b.state === "dead") return;
    const phase = game.stage.boss.phases[b.phase];
    const hint = b.hinted ? game.stage.techniques.find((t) => t.id === phase.counter) : null;
    bannerEl.hidden = false;
    bannerEl.innerHTML = `<div class="banner-boss">
        <div class="banner-top"><b>${esc(game.stage.boss.name)}</b><span class="phase">Symptom ${b.phase + 1} of ${game.stage.boss.phases.length}</span>
          <span class="hp">${Array.from({ length: BOSS_HP }, (_, i) => `<i class="${i < b.hp ? "on" : ""}"></i>`).join("")}</span></div>
        <p class="symptom">“${esc(phase.symptom)}”</p>
        ${hint ? `<p class="hint">Hint: try <b style="color:${hint.color}">${esc(hint.name)}</b> (key ${game.stage.techniques.indexOf(hint) + 1})</p>` : `<p class="taunt">${esc(phase.taunt)}</p>`}
      </div>`;
  }

  // ------------------------------------------------------------ pickups, checkpoints, encounters

  function checkPickups() {
    game.players.forEach((p) => {
      if (p.downed) return;
      game.tokens.forEach((t) => {
        if (!t.taken && Math.abs(t.x - (p.x + p.w / 2)) < 20 && Math.abs(t.y - (p.y + p.h / 2)) < 24) {
          t.taken = true;
          game.stats.tokens++;
          game.stats.score += POINTS.token;
          SFX.play("token");
          spark(t.x, t.y, game.stage.palette.accent);
          if (game.stats.tokens % 50 === 0) {
            game.lives++;
            float(p.x, p.y - 20, "50 tokens: +1 retry", game.stage.palette.accent, 2);
          }
        }
      });
      game.checkpoints.forEach((c) => {
        if (!c.on && Math.abs(c.x + 16 - (p.x + p.w / 2)) < 26) setCheckpoint(c);
      });
    });
  }

  function setCheckpoint(c) {
    game.checkpoints.forEach((o) => (o.on = false));
    c.on = true;
    game.checkpoint = { x: c.x, y: c.y };
    game.players.forEach((p) => (p.context = Math.max(0, p.context - 30)));
    SFX.play("checkpoint");
    float(c.x - 20, c.y - 30, "Checkpoint · context trimmed", "#9dff8a", 1.6);
  }

  // The first time a failure mode shows up, stop and ask which technique counters it.
  function checkEncounters() {
    for (const e of game.enemies) {
      if (e.dead || e.minion || game.met.has(e.type.id)) continue;
      if (e.x < game.cam.x + VIEW_W - 60 && e.x > game.cam.x) {
        game.met.add(e.type.id);
        if (!(saved.codex[e.type.id] && saved.codex[e.type.id].seen)) return openEncounter(e.type);
      }
    }
  }

  // ------------------------------------------------------------ effects and camera

  function float(x, y, text, color, life) {
    game.floaters.push({ x, y, text, color, life: life || 1.2, max: life || 1.2 });
  }
  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 80 + Math.random() * 260;
      game.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 80, life: 0.5 + Math.random() * 0.5, color, size: 2 + Math.random() * 4 });
    }
  }
  const spark = (x, y, color) => burst(x, y, color, 6);
  function dust(x, y, n) {
    for (let i = 0; i < n; i++) game.particles.push({ x, y, vx: (Math.random() - 0.5) * 120, vy: -Math.random() * 60, life: 0.3, color: "rgba(255,255,255,.6)", size: 3 });
  }
  function updateEffects(dt) {
    game.particles = game.particles.filter((p) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 900 * dt;
      p.life -= dt;
      return p.life > 0;
    });
    game.floaters = game.floaters.filter((f) => {
      f.y -= 28 * dt;
      f.life -= dt;
      return f.life > 0;
    });
    game.shake = Math.max(0, game.shake - dt);
  }

  function updateCamera(dt) {
    const alive = game.players.filter((p) => !p.downed);
    if (!alive.length) return;
    const cx = alive.reduce((s, p) => s + p.x + p.w / 2, 0) / alive.length;
    const lead = game.coop ? 0 : alive[0].facing * 90;
    let target = cx + lead - VIEW_W * 0.42;
    let min = 0;
    let max = game.level.width * TILE - VIEW_W;
    if (game.arenaLocked) {
      min = game.level.arena.x0 * TILE;
      max = game.level.arena.x1 * TILE - VIEW_W;
    }
    target = Math.max(min, Math.min(max, target));
    game.cam.x += (target - game.cam.x) * Math.min(1, dt * 6);
    game.cam.x = Math.max(min, Math.min(max, game.cam.x));
  }

  function flash(text) {
    float(game.cam.x + VIEW_W / 2 - 100, 120, text, "#ffffff", 2.2);
  }

  // ------------------------------------------------------------ rendering

  function render() {
    if (!ctx) return;
    if (!game) return renderAttract();
    const g = game;
    const shake = g.shake > 0 && !reducedMotion() ? (Math.random() - 0.5) * 10 * g.shake : 0;
    ctx.save();
    drawBackground(g.cam.x, g.stage.palette, g.time);
    ctx.translate(-Math.round(g.cam.x) + shake, shake);
    drawTiles();
    g.checkpoints.forEach(drawCheckpoint);
    g.terminals.forEach(drawTerminal);
    g.tokens.forEach((t) => !t.taken && drawToken(t));
    drawFinish();
    g.enemies.forEach((e) => !e.dead && onScreen(e, 40) && drawEnemy(e));
    drawBoss();
    g.shots.forEach(drawShot);
    g.bullets.forEach(drawBullet);
    g.players.forEach(drawPlayer);
    g.particles.forEach((p) => {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    });
    ctx.globalAlpha = 1;
    g.floaters.forEach(drawFloater);
    drawPrompts();
    ctx.restore();
    drawVignette();
    drawHud();
  }

  // Background: a sky, a far layer of network nodes and a mid layer of server towers.
  function drawBackground(camX, pal, time) {
    const sky = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    sky.addColorStop(0, pal.sky[0]);
    sky.addColorStop(1, pal.sky[1]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // Stars of data.
    ctx.fillStyle = "rgba(255,255,255,.5)";
    for (let i = 0; i < 60; i++) {
      const x = ((i * 157.3 - camX * 0.05) % VIEW_W + VIEW_W) % VIEW_W;
      const y = (i * 89.7) % (VIEW_H * 0.6);
      const s = i % 7 === 0 ? 2 : 1;
      ctx.globalAlpha = 0.3 + 0.3 * Math.sin(time * 2 + i);
      ctx.fillRect(x, y, s, s);
    }
    ctx.globalAlpha = 1;
    // Far layer: a neural network drifting by.
    const farShift = camX * 0.15;
    ctx.strokeStyle = pal.far;
    ctx.fillStyle = pal.far;
    ctx.lineWidth = 2;
    const cell = 220;
    const first = Math.floor(farShift / cell) - 1;
    for (let c = first; c < first + VIEW_W / cell + 3; c++) {
      const x = c * cell - farShift;
      const ys = [120, 200, 280].map((y, k) => y + ((c * 37 + k * 53) % 60));
      const next = [120, 200, 280].map((y, k) => y + (((c + 1) * 37 + k * 53) % 60));
      ys.forEach((y) => next.forEach((y2) => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + cell, y2);
        ctx.stroke();
      }));
      ys.forEach((y) => {
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    // Mid layer: towers with lit windows.
    const midShift = camX * 0.4;
    const block = 140;
    const start = Math.floor(midShift / block) - 1;
    for (let c = start; c < start + VIEW_W / block + 3; c++) {
      const seed = Math.abs(Math.sin(c * 12.9898) * 43758.5453) % 1;
      const h = 140 + seed * 200;
      const x = c * block - midShift;
      const w = 70 + seed * 50;
      ctx.fillStyle = pal.mid;
      ctx.fillRect(x, VIEW_H - h - 40, w, h + 40);
      ctx.fillStyle = pal.glow;
      for (let wy = VIEW_H - h - 20; wy < VIEW_H - 60; wy += 22) {
        for (let wx = x + 10; wx < x + w - 10; wx += 16) {
          if (((wx * 7 + wy * 3 + c) | 0) % 5 === 0) {
            ctx.globalAlpha = 0.25 + 0.25 * Math.sin(time * 1.5 + wx + wy);
            ctx.fillRect(wx, wy, 7, 9);
          }
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  function drawTiles() {
    const pal = game.stage.palette;
    const x0 = Math.max(0, Math.floor(game.cam.x / TILE) - 1);
    const x1 = Math.min(game.level.width - 1, x0 + Math.ceil(VIEW_W / TILE) + 2);
    for (let y = 0; y < game.level.height; y++) {
      for (let x = x0; x <= x1; x++) {
        const c = game.tiles[y][x];
        const px = x * TILE;
        const py = y * TILE;
        if (c === "#" || c === "W") {
          ctx.fillStyle = pal.tile;
          ctx.fillRect(px, py, TILE, TILE);
          ctx.fillStyle = "rgba(255,255,255,.05)";
          ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
          if (!isSolid(tileAt(x, y - 1))) {
            ctx.fillStyle = pal.tileTop;
            ctx.fillRect(px, py, TILE, 4);
            ctx.fillStyle = "rgba(255,255,255,.25)";
            if ((x + y) % 3 === 0) ctx.fillRect(px + 12, py + 10, 3, 3);
          }
          if ((x * 3 + y) % 7 === 0) {
            ctx.strokeStyle = "rgba(255,255,255,.08)";
            ctx.beginPath();
            ctx.moveTo(px + 6, py + 16);
            ctx.lineTo(px + 18, py + 16);
            ctx.lineTo(px + 18, py + 26);
            ctx.stroke();
          }
        } else if (c === "=") {
          ctx.fillStyle = pal.tile;
          ctx.fillRect(px, py, TILE, 10);
          ctx.fillStyle = pal.tileTop;
          ctx.fillRect(px, py, TILE, 3);
          ctx.fillStyle = "rgba(255,255,255,.18)";
          ctx.fillRect(px + 4, py + 5, 8, 2);
          ctx.fillRect(px + 18, py + 5, 8, 2);
        } else if (c === "^") {
          ctx.fillStyle = "#ff3b5c";
          for (let i = 0; i < 4; i++) {
            ctx.beginPath();
            ctx.moveTo(px + i * 8, py + TILE);
            ctx.lineTo(px + i * 8 + 4, py + 14);
            ctx.lineTo(px + i * 8 + 8, py + TILE);
            ctx.fill();
          }
          ctx.fillStyle = "#1a0008";
          ctx.fillRect(px + 10, py + 26, 3, 3);
          ctx.fillRect(px + 19, py + 26, 3, 3);
        } else if (c === "G") {
          ctx.fillStyle = "rgba(255,255,255,.08)";
          ctx.fillRect(px, py, TILE, TILE);
          ctx.fillStyle = pal.accent;
          for (let i = 0; i < 3; i++) {
            ctx.globalAlpha = 0.5 + 0.5 * Math.sin(game.time * 6 + i + y);
            ctx.fillRect(px + 6 + i * 9, py, 3, TILE);
          }
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  function drawToken(t) {
    const s = Math.abs(Math.cos(game.time * 3 + t.x * 0.01));
    ctx.save();
    ctx.translate(t.x, t.y + Math.sin(game.time * 4 + t.x) * 2);
    ctx.scale(Math.max(0.15, s), 1);
    ctx.fillStyle = game.stage.palette.accent;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i + Math.PI / 6;
      ctx.lineTo(Math.cos(a) * 9, Math.sin(a) * 9);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(0,0,0,.45)";
    ctx.font = "bold 10px monospace";
    ctx.textAlign = "center";
    ctx.fillText("T", 0, 4);
    ctx.restore();
  }

  function drawTerminal(t) {
    const pal = game.stage.palette;
    ctx.fillStyle = "#1c2030";
    ctx.fillRect(t.x + 4, t.y - 12, 24, 44);
    ctx.fillStyle = t.used ? "#3a4058" : pal.accent;
    ctx.globalAlpha = t.used ? 1 : 0.7 + 0.3 * Math.sin(game.time * 4);
    ctx.fillRect(t.x + 8, t.y - 8, 16, 12);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#0c0f18";
    ctx.font = "bold 8px monospace";
    ctx.textAlign = "center";
    ctx.fillText(t.used ? "OK" : "EVAL", t.x + 16, t.y + 1);
    ctx.fillStyle = "#2a3048";
    ctx.fillRect(t.x + 8, t.y + 10, 16, 3);
    ctx.fillRect(t.x + 8, t.y + 16, 16, 3);
  }

  function drawCheckpoint(c) {
    ctx.fillStyle = "#c8cbe0";
    ctx.fillRect(c.x + 14, c.y - 22, 3, 54);
    ctx.fillStyle = c.on ? "#9dff8a" : "#5a6080";
    ctx.beginPath();
    ctx.moveTo(c.x + 17, c.y - 22);
    ctx.lineTo(c.x + 36, c.y - 14);
    ctx.lineTo(c.x + 17, c.y - 6);
    ctx.fill();
    if (c.on) {
      ctx.globalAlpha = 0.3 + 0.2 * Math.sin(game.time * 5);
      ctx.beginPath();
      ctx.arc(c.x + 16, c.y - 14, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  function drawFinish() {
    const f = game.level.finish;
    const x = f.x * TILE;
    const y = f.y * TILE;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x + 6, y - 60, 4, 92);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      ctx.fillStyle = (i + j) % 2 ? "#111" : "#fff";
      ctx.fillRect(x + 10 + i * 8, y - 60 + j * 8, 8, 8);
    }
    if (game.gateOpen) {
      ctx.fillStyle = game.stage.palette.accent;
      ctx.font = "bold 12px monospace";
      ctx.textAlign = "center";
      ctx.fillText("SHIP IT", x + 22, y - 70);
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawEnemy(e) {
    const t = e.t;
    const target = nearestPlayer(e);
    const look = target ? Math.sign(target.x - e.x) : -1;
    ctx.save();
    ctx.fillStyle = e.flash > 0 ? "#ffffff" : e.hue;
    if (e.flies) {
      const flap = Math.sin(t * 14) * 6;
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(e.x + 4, e.y + 10);
      ctx.lineTo(e.x - 10, e.y + 2 - flap);
      ctx.lineTo(e.x + 8, e.y + 16);
      ctx.moveTo(e.x + e.w - 4, e.y + 10);
      ctx.lineTo(e.x + e.w + 10, e.y + 2 - flap);
      ctx.lineTo(e.x + e.w - 8, e.y + 16);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(e.x + e.w / 2, e.y);
      ctx.lineTo(e.x + e.w, e.y + e.h / 2);
      ctx.lineTo(e.x + e.w / 2, e.y + e.h);
      ctx.lineTo(e.x, e.y + e.h / 2);
      ctx.fill();
    } else {
      // A glitching blob: the body is drawn in slices that jitter.
      for (let i = 0; i < 4; i++) {
        const jitter = Math.sin(t * 9 + i * 2) > 0.85 ? 3 : 0;
        roundRect(e.x + jitter, e.y + i * 7, e.w, 8, i === 0 ? 4 : i === 3 ? 4 : 0);
        ctx.fill();
      }
      ctx.fillStyle = "rgba(0,0,0,.35)";
      const leg = Math.sin(t * 10) * 3;
      ctx.fillRect(e.x + 5, e.y + e.h, 6, 3 + leg);
      ctx.fillRect(e.x + e.w - 11, e.y + e.h, 6, 3 - leg);
    }
    // Eyes.
    ctx.fillStyle = "#fff";
    const ey = e.y + (e.flies ? e.h / 2 - 4 : 8);
    ctx.fillRect(e.x + e.w / 2 - 8, ey, 6, 7);
    ctx.fillRect(e.x + e.w / 2 + 2, ey, 6, 7);
    ctx.fillStyle = "#111";
    ctx.fillRect(e.x + e.w / 2 - 6 + look * 1.5, ey + 2, 3, 4);
    ctx.fillRect(e.x + e.w / 2 + 4 + look * 1.5, ey + 2, 3, 4);
    ctx.restore();
    // Name tag.
    const label = e.type.name;
    ctx.font = "bold 11px system-ui, sans-serif";
    const w = ctx.measureText(label).width + 12;
    const lx = e.x + e.w / 2 - w / 2;
    const ly = e.y - 22;
    ctx.fillStyle = "rgba(10,10,20,.75)";
    roundRect(lx, ly, w, 16, 8);
    ctx.fill();
    ctx.strokeStyle = e.hue;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.fillText(label, e.x + e.w / 2, ly + 12);
  }

  function drawBoss() {
    const b = game.boss;
    if (!b || b.state === "dead") return;
    const pal = game.stage.palette;
    const t = game.time;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    ctx.save();
    // Rotating ring.
    ctx.strokeStyle = pal.glow;
    ctx.lineWidth = 4;
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 66, t * 2, t * 2 + Math.PI * 1.4);
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Body: a hexagon with a screen for a face.
    ctx.fillStyle = b.flash > 0 ? "#ffffff" : b.state === "stagger" ? "#666a80" : "#2b1d3a";
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i;
      ctx.lineTo(cx + Math.cos(a) * 56, cy + Math.sin(a) * 52);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#0b0d18";
    roundRect(cx - 34, cy - 24, 68, 40, 6);
    ctx.fill();
    // The face shows scrolling noise.
    ctx.fillStyle = pal.glow;
    ctx.font = "bold 10px monospace";
    ctx.textAlign = "left";
    const glyphs = "01{}<>#?!~";
    for (let row = 0; row < 3; row++) {
      let s = "";
      for (let i = 0; i < 9; i++) s += glyphs[Math.floor((t * 12 + i * 7 + row * 13) % glyphs.length)];
      ctx.fillText(s, cx - 30, cy - 10 + row * 11);
    }
    // Eyes over the screen.
    ctx.fillStyle = "#ff3b5c";
    ctx.fillRect(cx - 22, cy - 20, 10, 6);
    ctx.fillRect(cx + 12, cy - 20, 10, 6);
    ctx.restore();
    ctx.font = "bold 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff";
    ctx.fillText(game.stage.boss.name, cx, b.y - 22);
  }

  function drawShot(s) {
    ctx.fillStyle = s.tech.color;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(s.x - Math.sign(s.vx) * 18, s.y - 2, 18, 4);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0b0d18";
    ctx.font = "bold 8px monospace";
    ctx.textAlign = "center";
    ctx.fillText(s.tech.glyph.slice(0, 2), s.x, s.y + 3);
  }

  function drawBullet(b) {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(game.time * 8);
    ctx.fillStyle = "#ff3b5c";
    ctx.fillRect(-b.r, -b.r, b.r * 2, b.r * 2);
    ctx.fillStyle = "#ffd0d8";
    ctx.fillRect(-b.r / 2, -b.r / 2, b.r, b.r);
    ctx.restore();
  }

  function drawPlayer(p) {
    if (p.downed) {
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = p.color;
      ctx.strokeRect(p.x, p.y, p.w, p.h);
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#fff";
      ctx.font = "bold 11px system-ui";
      ctx.textAlign = "center";
      ctx.fillText(`rebooting ${Math.ceil(p.respawn)}`, p.x + p.w / 2, p.y - 8);
      return;
    }
    if (p.inv > 0 && Math.floor(p.inv * 14) % 2 === 0) return;
    const tech = game.stage.techniques[p.tech];
    const running = Math.abs(p.vx) > 20 && p.onGround;
    const bob = running ? Math.abs(Math.sin(p.anim * 16)) * 2 : 0;
    const x = p.x;
    const y = p.y - bob;
    ctx.save();
    // Legs.
    ctx.fillStyle = "#1b1f2e";
    const step = running ? Math.sin(p.anim * 16) * 4 : 0;
    ctx.fillRect(x + 4 + step, y + 22, 6, 8 + bob);
    ctx.fillRect(x + p.w - 10 - step, y + 22, 6, 8 + bob);
    // Body and helmet.
    ctx.fillStyle = p.color;
    roundRect(x, y + 8, p.w, 16, 4);
    ctx.fill();
    roundRect(x + 1, y - 4, p.w - 2, 14, 6);
    ctx.fill();
    // Visor glows in the colour of the selected technique.
    ctx.fillStyle = "#0b0d18";
    roundRect(x + (p.facing > 0 ? 7 : 3), y, 12, 7, 3);
    ctx.fill();
    ctx.fillStyle = tech.color;
    ctx.fillRect(x + (p.facing > 0 ? 13 : 5), y + 2, 4, 3);
    // Antenna.
    ctx.fillStyle = "#fff";
    ctx.fillRect(x + p.w / 2 - 1, y - 10, 2, 6);
    ctx.fillStyle = tech.color;
    ctx.fillRect(x + p.w / 2 - 2, y - 12, 4, 3);
    // Blaster.
    ctx.fillStyle = "#2a2f45";
    const gx = p.facing > 0 ? x + p.w - 4 : x - 12;
    ctx.fillRect(gx, y + 12, 16, 6);
    ctx.fillStyle = tech.color;
    ctx.fillRect(p.facing > 0 ? gx + 14 : gx - 2, y + 12, 4, 6);
    // Player number.
    if (game.coop) {
      ctx.fillStyle = p.color;
      ctx.font = "bold 10px system-ui";
      ctx.textAlign = "center";
      ctx.fillText(`P${p.id + 1}`, x + p.w / 2, y - 16);
    }
    ctx.restore();
  }

  function drawFloater(f) {
    ctx.globalAlpha = Math.min(1, f.life / f.max * 2);
    ctx.font = "bold 13px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(0,0,0,.7)";
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
    ctx.globalAlpha = 1;
  }

  // "Press ↓" prompts near terminals.
  function drawPrompts() {
    game.terminals.forEach((t) => {
      if (t.used) return;
      const near = game.players.some((p) => !p.downed && Math.abs(t.x + 16 - (p.x + p.w / 2)) < 34 && Math.abs(t.y - p.y) < 40);
      if (!near) return;
      ctx.font = "bold 12px system-ui";
      ctx.textAlign = "center";
      ctx.fillStyle = "#fff";
      ctx.fillText(game.coop ? "S / ↓  run eval" : "↓  run eval", t.x + 16, t.y - 24);
    });
  }

  function drawVignette() {
    const v = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.45, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.95);
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(1, "rgba(0,0,0,.45)");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  // The title screen shows the first stage scrolling behind the menu.
  let attractX = 0;
  function renderAttract() {
    const stage = STAGES[Math.floor(attractX / 4000) % STAGES.length] || STAGES[0];
    if (!stage) return;
    drawBackground(attractX % 4000, stage.palette, attractX / 200);
    ctx.fillStyle = stage.palette.tile;
    ctx.fillRect(0, VIEW_H - 64, VIEW_W, 64);
    ctx.fillStyle = stage.palette.tileTop;
    ctx.fillRect(0, VIEW_H - 64, VIEW_W, 4);
    drawVignette();
  }

  // ------------------------------------------------------------ HUD (DOM)

  let lastHud = "";
  function drawHud() {
    const g = game;
    const pal = g.stage.palette;
    const players = g.players
      .map((p) => {
        const tech = g.stage.techniques[p.tech];
        const level = Math.round(p.context);
        return `<div class="hud-player" style="--pc:${p.color}">
            <span class="pl">${g.coop ? `P${p.id + 1}` : "YOU"}</span>
            <div class="ctx" title="Context used. At 100% you overflow."><i style="width:${level}%" class="${level > 70 ? "hot" : ""}"></i><span>context ${level}%</span></div>
            <span class="cur" style="--tc:${tech.color}">${esc(tech.glyph)} ${esc(tech.name)}</span>
          </div>`;
      })
      .join("");
    const loadout = g.stage.techniques
      .map((t, i) => {
        const owners = g.players.filter((p) => p.tech === i).map((p) => `<b style="background:${p.color}"></b>`).join("");
        return `<li class="${g.players.some((p) => p.tech === i) ? "on" : ""}" style="--tc:${t.color}"><kbd>${i + 1}</kbd><span class="g">${esc(t.glyph)}</span><span class="n">${esc(t.name)}</span><span class="own">${owners}</span></li>`;
      })
      .join("");
    const html = `<div class="hud-left">${players}</div>
      <div class="hud-mid" style="--acc:${pal.accent}"><b>${esc(g.stage.name)}</b><span>⬡ ${g.stats.tokens} · ★ ${g.stats.score} · ↻ ${g.lives}</span></div>
      <ol class="loadout">${loadout}</ol>`;
    if (html !== lastHud) {
      hudEl.innerHTML = html;
      lastHud = html;
    }
  }

  function updateHelp() {
    if (!helpEl) return;
    helpEl.innerHTML = game && game.coop
      ? `<b>P1</b> A/D move · W jump · F fire · S use · 1–4 or Q/E technique &nbsp;|&nbsp; <b>P2</b> ←/→ move · ↑ jump · / or L fire · ↓ use · 7–0 or ,/. technique &nbsp;|&nbsp; Gamepads work too · Esc pause · M music`
      : `←/→ or A/D move · Space/↑ jump · F/J/X fire · ↓ use a terminal · 1–4 or Q/E switch technique · ↓+jump drops through platforms · Esc pause · M music · Gamepad works too`;
  }

  // ------------------------------------------------------------ screens

  function renderTitle() {
    game = null;
    hudEl.hidden = true;
    bannerEl.hidden = true;
    SFX.stopMusic();
    const cleared = STAGES.filter((_, i) => isCleared(i)).length;
    showScreen(`
      <div class="title">
        <a class="back" href="../../index.html">← All games</a>
        <p class="kicker">A run-and-gun about AI engineering</p>
        <h1 class="logo" aria-label="Token Rush"><span>TOKEN</span><span>RUSH</span></h1>
        <p class="pitch">Every bug in an AI product has a fix. Out here, bugs have legs. Each failure mode can only be beaten with the technique that fixes it, so choose your weapon well.</p>
        <div class="menu">
          <button class="btn primary" data-go="solo">▶ ${saved.started ? "Continue" : "Start"} · 1 player</button>
          <button class="btn" data-go="coop">👥 Co-op · 2 players</button>
          <button class="btn" data-go="codex">📖 Codex <small>${Object.keys(saved.codex).length}/${STAGES.length * 4}</small></button>
          <button class="btn" data-go="how">? How to play</button>
        </div>
        <p class="meta">${STAGES.length} stages · ${cleared} cleared · prompting, RAG, agents, evals, security, serving</p>
        <div class="toggles"><button class="chip" data-go="sound">${SFX.sound ? "🔊 Sound on" : "🔇 Sound off"}</button><button class="chip" data-go="music">${SFX.music ? "♫ Music on" : "♫ Music off"}</button></div>
        <p class="fine">${BRAND.img ? BRAND.img("wikimedia", "fine-logo", "") : ""} Part of the learning games. Original characters and art; no data leaves your browser.</p>
      </div>`, { kind: "title-screen", onKey: menuKeys() });
    bindGo();
  }

  function bindGo() {
    screenEl.querySelectorAll("[data-go]").forEach((el) => {
      el.onclick = () => {
        SFX.unlock();
        const go = el.dataset.go;
        if (go === "solo") renderStages(false);
        else if (go === "coop") renderStages(true);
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

  function renderStages(coop) {
    game = null;
    hudEl.hidden = true;
    bannerEl.hidden = true;
    const first = STAGES.findIndex((_, i) => isOpen(i) && !isCleared(i));
    showScreen(`
      <div class="stages">
        <header><button class="btn ghost" data-go="title">← Title</button><h2>${coop ? "Co-op: choose a stage" : "Choose a stage"}</h2><span class="mode">${coop ? "👥 2 players" : "1 player"}</span></header>
        <ol class="stage-list">${STAGES.map((s, i) => {
          const r = saved.stages[s.id];
          const open = isOpen(i);
          return `<li><button class="stage-card ${open ? "" : "locked"}" data-stage="${i}" ${open ? "" : "disabled"} style="--a:${s.palette.accent};--s0:${s.palette.sky[0]};--s1:${s.palette.sky[1]}" ${i === first ? "autofocus" : ""}>
              <span class="num">${i + 1}</span>
              <span class="nm">${esc(s.name)}</span>
              <span class="sub">${esc(s.subtitle)}</span>
              <span class="techs">${s.techniques.map((t) => `<em style="--tc:${t.color}">${esc(t.glyph)}</em>`).join("")}</span>
              <span class="stars">${open ? stars(r ? r.stars : 0) : `🔒 Clear ${esc(STAGES[i - 1].name)} first`}</span>
              ${r ? `<span class="best">Best ${r.best} pts</span>` : ""}
            </button></li>`;
        }).join("")}</ol>
        ${coop ? `<p class="coop-note">Player 1: A/D, W, F, S, 1–4 · Player 2: arrows, / or L, 7–0 · or two gamepads. Share the screen; a downed player reboots next to their partner.</p>` : ""}
      </div>`, { kind: "stages-screen", onKey: menuKeys() });
    bindGo();
    screenEl.querySelectorAll("[data-stage]").forEach((el) => (el.onclick = () => startStage(Number(el.dataset.stage), coop)));
  }

  function renderHow() {
    showScreen(`
      <div class="panel how">
        <h2>How to play</h2>
        <ol class="how-list">
          <li><b>Enemies are failure modes.</b> Each one has a name: Hallucination, Runaway Loop, Prompt Injector…</li>
          <li><b>Your weapons are techniques.</b> Each stage gives you four. Switch with <kbd>1</kbd>–<kbd>4</kbd> or <kbd>Q</kbd>/<kbd>E</kbd>.</li>
          <li><b>Only the right fix works.</b> A wrong technique bounces off. After three misses, the enemy shows its weakness.</li>
          <li><b>First meeting is a quiz.</b> The first time you meet a failure mode, choose its fix. It goes into your Codex either way.</li>
          <li><b>Eval terminals</b> ask a question. A right answer trims your context and scores points.</li>
          <li><b>Context</b> is your health. Hits fill it; at 100% you overflow. Checkpoints trim it.</li>
          <li><b>Bosses</b> show a production symptom. Diagnose it, switch to the fix, and repeat for each of three symptoms.</li>
          <li><b>Stars</b>: clear the stage; use the right technique on at least 75% of hits; answer most terminals right.</li>
        </ol>
        <p class="keys">Keyboard: ←/→ or A/D move · Space jump · F fire · ↓ use · Esc pause. Co-op and gamepads are supported.</p>
        <button class="btn primary" data-go="title">Back</button>
      </div>`, { kind: "panel-screen", onKey: menuKeys() });
    bindGo();
  }

  function renderCodex() {
    const entries = STAGES.map((s) => `
      <section class="codex-stage" style="--a:${s.palette.accent}">
        <h3>${esc(s.name)} <small>${esc(s.subtitle)}</small></h3>
        <div class="codex-grid">${s.enemies.map((e, i) => {
          const known = saved.codex[e.id];
          const counter = s.techniques.find((t) => t.id === e.counter);
          return known
            ? `<article class="codex-card" style="--h:${ENEMY_HUES[i]}"><h4>${esc(e.name)}</h4><p class="sym">“${esc(e.symptom)}”</p>
                <p class="fix">Fix: <b style="color:${counter.color}">${esc(counter.glyph)} ${esc(counter.name)}</b></p><p>${esc(e.note)}</p>${sourceLink(e.source)}</article>`
            : `<article class="codex-card unknown"><h4>???</h4><p>Meet it in ${esc(s.name)}.</p></article>`;
        }).join("")}</div>
        <details><summary>Techniques in this stage</summary><ul class="tech-list">${s.techniques.map((t) => `<li><b style="color:${t.color}">${esc(t.glyph)} ${esc(t.name)}</b> ${esc(t.desc)}</li>`).join("")}</ul></details>
      </section>`).join("");
    showScreen(`
      <div class="panel codex">
        <header><button class="btn ghost" data-go="title">← Title</button><h2>Codex</h2><span>${Object.keys(saved.codex).length} of ${STAGES.length * 4} failure modes recorded</span></header>
        ${entries}
      </div>`, { kind: "panel-screen", onKey: menuKeys() });
    bindGo();
  }

  // Before a stage: the story and the loadout.
  function showBriefing() {
    const s = game.stage;
    showScreen(`
      <div class="panel briefing" style="--a:${s.palette.accent}">
        <p class="kicker">Stage ${game.index + 1} · ${esc(s.subtitle)}</p>
        <h2>${esc(s.name)}</h2>
        <p>${esc(s.intro)}</p>
        <h3>Your loadout</h3>
        <ol class="brief-tech">${s.techniques.map((t, i) => `<li style="--tc:${t.color}"><kbd>${i + 1}</kbd><span class="g">${esc(t.glyph)}</span><div><b>${esc(t.name)}</b><p>${esc(t.desc)}</p></div></li>`).join("")}</ol>
        <button class="btn primary" id="go">Start <kbd>Enter</kbd></button>
      </div>`, { kind: "panel-screen", onKey: (e) => (e.key === "Enter" || e.key === " " ? (closeScreen(), true) : false) });
    screenEl.querySelector("#go").onclick = closeScreen;
  }

  // First meeting with a failure mode: which technique fixes it?
  function openEncounter(type) {
    const s = game.stage;
    game.stats.quizAsked++;
    SFX.play("open");
    const answer = (index) => {
      const tech = s.techniques[index];
      const right = tech.id === type.counter;
      const counter = s.techniques.find((t) => t.id === type.counter);
      if (right) game.stats.quizRight++;
      saved.codex[type.id] = Object.assign({ seen: true }, saved.codex[type.id], { quiz: right });
      save();
      SFX.play(right ? "correct" : "wrong");
      showScreen(`
        <div class="panel encounter ${right ? "good" : "bad"}">
          <p class="kicker">${right ? "✓ Right fix" : "✗ Not quite"}</p>
          <h2>${esc(type.name)} → <span style="color:${counter.color}">${esc(counter.glyph)} ${esc(counter.name)}</span></h2>
          <p>${esc(type.note)}</p>
          ${sourceLink(type.source)}
          <p class="small">Recorded in your Codex. Only ${esc(counter.name)} hurts a ${esc(type.name)}.</p>
          <button class="btn primary" id="go">Back to the fight <kbd>Enter</kbd></button>
        </div>`, { kind: "panel-screen", onKey: (e) => (e.key === "Enter" || e.key === " " ? (closeScreen(), true) : false) });
      screenEl.querySelector("#go").onclick = closeScreen;
    };
    showScreen(`
      <div class="panel encounter">
        <p class="kicker">New failure mode</p>
        <h2>${esc(type.name)}</h2>
        <p class="sym">Symptom: “${esc(type.symptom)}”</p>
        <h3>Which technique fixes it?</h3>
        <div class="choices">${s.techniques.map((t, i) => `<button class="choice" data-i="${i}" style="--tc:${t.color}"><kbd>${i + 1}</kbd><b>${esc(t.glyph)} ${esc(t.name)}</b><small>${esc(t.desc)}</small></button>`).join("")}</div>
      </div>`, { kind: "panel-screen", onKey: (e) => {
        const n = Number(e.key);
        if (n >= 1 && n <= 4) {
          answer(n - 1);
          return true;
        }
        return menuKeys()(e);
      } });
    screenEl.querySelectorAll(".choice").forEach((el) => (el.onclick = () => answer(Number(el.dataset.i))));
  }

  // An eval terminal: a question about the stage's topic.
  function openTerminal(terminal) {
    terminal.used = true;
    game.stats.terminalsAsked++;
    SFX.play("open");
    const q = terminal.q;
    const order = shuffled([0, 1, 2, 3]);
    const answer = (shown) => {
      const right = order[shown] === q.answer;
      if (right) {
        game.stats.terminalsRight++;
        game.stats.score += POINTS.terminal;
        game.players.forEach((p) => (p.context = Math.max(0, p.context - 40)));
      }
      SFX.play(right ? "correct" : "wrong");
      showScreen(`
        <div class="panel terminal ${right ? "good" : "bad"}">
          <p class="kicker">${right ? "✓ Eval passed · context trimmed" : "✗ Eval failed"}</p>
          <h2>${esc(q.q)}</h2>
          <p class="answer">Answer: <b>${esc(q.options[q.answer])}</b></p>
          <p>${esc(q.explain)}</p>
          ${sourceLink(q.source)}
          <button class="btn primary" id="go">Continue <kbd>Enter</kbd></button>
        </div>`, { kind: "panel-screen", onKey: (e) => (e.key === "Enter" || e.key === " " ? (closeScreen(), true) : false) });
      screenEl.querySelector("#go").onclick = closeScreen;
    };
    terminal.answer = answer;
    terminal.order = order;
    showScreen(`
      <div class="panel terminal">
        <p class="kicker">$ eval --stage ${esc(game.stage.id)}</p>
        <h2>${esc(q.q)}</h2>
        <div class="choices">${order.map((o, i) => `<button class="choice" data-i="${i}"><kbd>${i + 1}</kbd><b>${esc(q.options[o])}</b></button>`).join("")}</div>
      </div>`, { kind: "panel-screen", onKey: (e) => {
        const n = Number(e.key);
        if (n >= 1 && n <= 4) {
          answer(n - 1);
          return true;
        }
        return menuKeys()(e);
      } });
    screenEl.querySelectorAll(".choice").forEach((el) => (el.onclick = () => answer(Number(el.dataset.i))));
  }

  function showBossIntro() {
    const s = game.stage;
    showScreen(`
      <div class="panel boss-intro" style="--a:${s.palette.accent}">
        <p class="kicker">⚠ Production incident</p>
        <h2>${esc(s.boss.name)}</h2>
        <p>${esc(s.boss.intro)}</p>
        <p class="small">The banner shows the current symptom. Switch to the technique that fixes it. Three symptoms, three fixes.</p>
        <button class="btn primary" id="go">Fight <kbd>Enter</kbd></button>
      </div>`, { kind: "panel-screen", onKey: (e) => (e.key === "Enter" || e.key === " " ? (closeScreen(), updateBanner(), true) : false) });
    screenEl.querySelector("#go").onclick = () => {
      closeScreen();
      updateBanner();
    };
  }

  function openPause() {
    if (!game || modal) return;
    showScreen(`
      <div class="panel pause">
        <h2>Paused</h2>
        <div class="menu">
          <button class="btn primary" data-p="resume">Resume</button>
          <button class="btn" data-p="restart">Restart stage</button>
          <button class="btn" data-p="stages">Stage select</button>
          <button class="btn" data-p="music">${SFX.music ? "Music off" : "Music on"}</button>
          <button class="btn" data-p="sound">${SFX.sound ? "Sound off" : "Sound on"}</button>
        </div>
        <p class="keys" id="pause-help"></p>
      </div>`, { kind: "panel-screen", onKey: menuKeys((e) => (e.key === "Escape" ? (closeScreen(), true) : false)) });
    screenEl.querySelector("#pause-help").innerHTML = helpEl ? helpEl.innerHTML : "";
    screenEl.querySelectorAll("[data-p]").forEach((el) => {
      el.onclick = () => {
        const p = el.dataset.p;
        if (p === "resume") closeScreen();
        else if (p === "restart") startStage(game.index, game.coop);
        else if (p === "stages") renderStages(game.coop);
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

  function gameOver(reason) {
    game.running = false;
    SFX.stopMusic();
    showScreen(`
      <div class="panel over">
        <p class="kicker">${esc(reason)}</p>
        <h2>Out of retries</h2>
        <p>Every failure is an eval case you did not have yet. Try again: the stage is the same, and you know more now.</p>
        <div class="menu"><button class="btn primary" data-p="retry">Retry stage</button><button class="btn" data-p="stages">Stage select</button></div>
      </div>`, { kind: "panel-screen", onKey: menuKeys() });
    screenEl.querySelector('[data-p="retry"]').onclick = () => startStage(game.index, game.coop);
    screenEl.querySelector('[data-p="stages"]').onclick = () => renderStages(game.coop);
  }

  function finishStage() {
    if (game.finished) return;
    game.finished = true;
    game.running = false;
    SFX.stopMusic();
    SFX.play("clear");
    const st = game.stats;
    const hits = st.right + st.wrong;
    const accuracy = hits ? st.right / hits : 1;
    const evalRate = st.terminalsAsked ? st.terminalsRight / st.terminalsAsked : 0;
    const timeBonus = Math.max(0, Math.round(3000 - game.time * 10));
    st.score += timeBonus;
    const earned = 1 + (accuracy >= 0.75 ? 1 : 0) + (st.terminalsAsked >= 2 && evalRate >= 0.66 ? 1 : 0);
    const prev = saved.stages[game.stage.id] || { stars: 0, best: 0, clears: 0 };
    saved.stages[game.stage.id] = { stars: Math.max(prev.stars, earned), best: Math.max(prev.best, st.score), clears: (prev.clears || 0) + 1, accuracy: Math.max(prev.accuracy || 0, accuracy) };
    save();
    const next = game.index + 1 < STAGES.length ? game.index + 1 : null;
    const s = game.stage;
    showScreen(`
      <div class="panel results" style="--a:${s.palette.accent}">
        <p class="kicker">Stage ${game.index + 1} shipped</p>
        <h2>${esc(s.name)} cleared</h2>
        <div class="big-stars">${stars(earned)}</div>
        <table class="score"><tbody>
          <tr><th>Score</th><td>${st.score} <small>(time bonus ${timeBonus})</small></td></tr>
          <tr><th>Right technique</th><td>${Math.round(accuracy * 100)}% of ${hits} hits ${accuracy >= 0.75 ? "★" : "<small>(75% for a star)</small>"}</td></tr>
          <tr><th>Eval terminals</th><td>${st.terminalsRight}/${st.terminalsAsked} ${st.terminalsAsked >= 2 && evalRate >= 0.66 ? "★" : "<small>(2 of 3 right for a star)</small>"}</td></tr>
          <tr><th>Tokens · failures fixed · retries used</th><td>${st.tokens} · ${st.kills} · ${st.deaths}</td></tr>
        </tbody></table>
        <h3>Debrief: what fixes what</h3>
        <ul class="debrief">${s.enemies.map((e) => {
          const t = s.techniques.find((x) => x.id === e.counter);
          return `<li><b>${esc(e.name)}</b> <span>“${esc(e.symptom)}”</span> → <b style="color:${t.color}">${esc(t.name)}</b></li>`;
        }).join("")}</ul>
        <div class="menu row">
          ${next !== null ? `<button class="btn primary" data-p="next">Next: ${esc(STAGES[next].name)} <kbd>Enter</kbd></button>` : `<button class="btn primary" data-p="title">All stages shipped! <kbd>Enter</kbd></button>`}
          <button class="btn" data-p="replay">Replay</button><button class="btn" data-p="stages">Stage select</button><button class="btn" data-p="codex">Codex</button>
        </div>
      </div>`, { kind: "panel-screen", onKey: menuKeys() });
    const coop = game.coop;
    const index = game.index;
    const on = (sel, fn) => {
      const el = screenEl.querySelector(sel);
      if (el) el.onclick = fn;
    };
    on('[data-p="next"]', () => startStage(next, coop));
    on('[data-p="title"]', renderTitle);
    on('[data-p="replay"]', () => startStage(index, coop));
    on('[data-p="stages"]', () => renderStages(coop));
    on('[data-p="codex"]', renderCodex);
    hudEl.hidden = true;
    bannerEl.hidden = true;
  }

  // ------------------------------------------------------------ loop

  let lastTime = 0;
  function frame(now) {
    const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
    lastTime = now;
    if (game && game.running) update(dt);
    else attractX += dt * 60;
    render();
    window.requestAnimationFrame(frame);
  }

  function fitCanvas() {
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== VIEW_W * ratio) {
      canvas.width = VIEW_W * ratio;
      canvas.height = VIEW_H * ratio;
    }
    if (ctx && ctx.setTransform) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  // With ?debug in the address, expose the running game for inspection in the console.
  if (typeof location !== "undefined" && /[?&]debug\b/.test(location.search || "")) window.TR_DEBUG = { get game() { return game; }, step(seconds) { for (let i = 0; i < seconds * 60; i++) update(1 / 60); render(); }, key(code, on) { if (on) down.add(code); else down.delete(code); } };

  function boot() {
    if (!STAGES.length || !LEVELS || !ctx) {
      screenEl.innerHTML = '<p class="fatal">The game could not start. Check the script tags in index.html.</p>';
      return;
    }
    fitCanvas();
    renderTitle();
    updateHelp();
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(frame);
  }

  boot();
})();
