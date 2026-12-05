// Latent Space: rules and board generation. No DOM here, so the tests can run it in Node.
//
// A match code (6 characters) says which packs are in play and seeds the boards. The
// host screen and every Prompter's phone build the same board from the same code and
// round number, so the game needs no server: the code is the only thing to share.
(function (root) {
  "use strict";

  // 32 characters, without 0/O and 1/I, so codes are easy to read aloud.
  const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const BOARD_SIZE = 25;
  const UNLIMITED = 99;

  function packs() { return root.LS_PACKS || []; }
  function words() { return root.LS_WORDS || []; }

  // xmur3 string hash, then the mulberry32 generator.
  function hashString(text) {
    let h = 1779033703 ^ text.length;
    for (let i = 0; i < text.length; i++) {
      h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  }

  function rngFrom(seedText) {
    let a = hashString(seedText);
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(list, rng) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  // ---------- match codes
  function packMask(packIds) {
    return packs().reduce((mask, pack, i) => (packIds.includes(pack.id) ? mask | (1 << i) : mask), 0);
  }

  function packsFromMask(mask) {
    return packs().filter((pack, i) => mask & (1 << i)).map((pack) => pack.id);
  }

  function wordsFor(packIds) {
    return words().filter((w) => packIds.includes(w[1])).map(([word, pack, def]) => ({ word, pack, def }));
  }

  function makeCode(packIds, random) {
    const rand = random || Math.random;
    const mask = packMask(packIds);
    let code = ALPHABET[(mask >> 5) & 31] + ALPHABET[mask & 31];
    for (let i = 0; i < 4; i++) code += ALPHABET[Math.floor(rand() * 32) % 32];
    return code;
  }

  // Clean what a person typed: "abc-d2f" → "ABCD2F". Returns null when it is not a valid code.
  function normalizeCode(text) {
    const clean = String(text || "")
      .toUpperCase()
      .split("")
      .filter((c) => ALPHABET.includes(c))
      .join("");
    if (clean.length !== 6) return null;
    const info = decodeCode(clean);
    return info ? clean : null;
  }

  function decodeCode(code) {
    if (typeof code !== "string" || code.length !== 6) return null;
    const hi = ALPHABET.indexOf(code[0]);
    const lo = ALPHABET.indexOf(code[1]);
    if (hi < 0 || lo < 0) return null;
    const mask = (hi << 5) | lo;
    const packIds = packsFromMask(mask);
    if (!packIds.length || packMask(packIds) !== mask) return null;
    if (wordsFor(packIds).length < BOARD_SIZE) return null;
    return { code, mask, packs: packIds };
  }

  function formatCode(code) {
    return code ? `${code.slice(0, 3)}-${code.slice(3)}` : "";
  }

  // ---------- boards
  // The starting team has 9 cards, the other 8. Then 7 padding tokens and 1 rogue AI.
  function buildBoard(code, round) {
    const info = decodeCode(code);
    if (!info) throw new Error(`invalid match code: ${code}`);
    const rng = rngFrom(`${code}#${round}`);
    const pool = shuffle(wordsFor(info.packs), rng).slice(0, BOARD_SIZE);
    const starter = rng() < 0.5 ? "a" : "b";
    const second = starter === "a" ? "b" : "a";
    const key = shuffle([...Array(9).fill(starter), ...Array(8).fill(second), ...Array(7).fill("n"), "x"], rng);
    return { code, round, starter, cards: pool.map((w, i) => ({ word: w.word, pack: w.pack, def: w.def, key: key[i] })) };
  }

  // ---------- rules
  function other(team) {
    return team === "a" ? "b" : "a";
  }

  function newRound(code, round) {
    const board = buildBoard(code, round);
    return {
      code,
      round,
      starter: board.starter,
      turn: board.starter,
      phase: "clue", // clue → guess → (clue …) → over
      cards: board.cards.map((c) => ({ ...c, revealed: false, by: null })),
      clue: null,
      guessesLeft: 0,
      clues: [],
      turnNumber: 1,
      winner: null,
      reason: null,
    };
  }

  function remaining(round, team) {
    return round.cards.filter((c) => c.key === team && !c.revealed).length;
  }

  function total(round, team) {
    return round.cards.filter((c) => c.key === team).length;
  }

  // Returns a warning for a clue that breaks the usual rules, or null when it looks fine.
  function clueProblem(round, word) {
    const clue = String(word || "").trim().toUpperCase();
    if (!clue) return "Type the clue first.";
    const flat = (s) => s.replace(/[^A-Z0-9]/g, "");
    const c = flat(clue);
    for (const card of round.cards) {
      if (card.revealed) continue;
      const w = flat(card.word);
      if (c === w) return `"${clue}" is a word on the board.`;
      if (c.length >= 3 && w.length >= 3 && (c.includes(w) || w.includes(c))) return `"${clue}" overlaps with ${card.word}, which is still on the board.`;
    }
    if (/\s/.test(clue)) return "Clues should be one word (a well-known compound like \"KV CACHE\" is fine if both teams agree).";
    return null;
  }

  // number: 0–9, or UNLIMITED. 0 and unlimited both allow unlimited guesses (the classic rule).
  function giveClue(round, word, number) {
    if (round.phase !== "clue") throw new Error("not in the clue phase");
    const n = Number(number);
    round.clue = { team: round.turn, word: String(word).trim().toUpperCase(), number: n, hits: [], misses: [], turn: round.turnNumber };
    round.clues.push(round.clue);
    round.guessesLeft = n === 0 || n >= UNLIMITED ? UNLIMITED : n + 1;
    round.phase = "guess";
    return round.clue;
  }

  function endTurn(round) {
    if (round.phase === "over") return;
    round.turn = other(round.turn);
    round.phase = "clue";
    round.clue = null;
    round.guessesLeft = 0;
    round.turnNumber += 1;
  }

  // Reveal one card for the team whose turn it is.
  // Returns { kind: own|opponent|neutral|assassin, card, turnEnded, winner, streak }.
  function reveal(round, index) {
    if (round.phase !== "guess") throw new Error("not in the guess phase");
    const card = round.cards[index];
    if (!card || card.revealed) throw new Error("card already revealed");
    const team = round.turn;
    card.revealed = true;
    card.by = team;
    const clue = round.clue;
    const result = { card, index, team, kind: "neutral", turnEnded: false, winner: null, streak: 0 };
    if (card.key === "x") {
      result.kind = "assassin";
      if (clue) clue.misses.push(card.word);
      finish(round, other(team), "assassin");
    } else if (card.key === team) {
      result.kind = "own";
      if (clue) clue.hits.push(card.word);
      result.streak = clue ? clue.hits.length : 1;
      if (remaining(round, team) === 0) finish(round, team, "cleared");
      else if (round.guessesLeft < UNLIMITED) {
        round.guessesLeft -= 1;
        if (round.guessesLeft <= 0) {
          endTurn(round);
          result.turnEnded = true;
        }
      }
    } else {
      result.kind = card.key === "n" ? "neutral" : "opponent";
      if (clue) clue.misses.push(card.word);
      if (card.key !== "n" && remaining(round, card.key) === 0) finish(round, card.key, "gifted");
      else {
        endTurn(round);
        result.turnEnded = true;
      }
    }
    result.winner = round.winner;
    return result;
  }

  function finish(round, winner, reason) {
    round.phase = "over";
    round.winner = winner;
    round.reason = reason;
    round.clue = null;
    round.guessesLeft = 0;
  }

  // The best clue of a round: most cards found, ties go to the earlier clue.
  function bestClue(round) {
    return round.clues.reduce((best, c) => (c.hits.length > (best ? best.hits.length : 0) ? c : best), null);
  }

  // ---------- lightning round
  function maskWord(def, word) {
    const parts = word.split(/[\s/-]+/).filter((p) => p.length >= 3);
    let text = def;
    const variants = [word, ...parts].sort((x, y) => y.length - x.length);
    for (const v of variants) {
      const pattern = v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[\s-]+/g, "[\\s-]?");
      text = text.replace(new RegExp(`\\b${pattern}\\w*`, "gi"), "_____");
    }
    return text;
  }

  // Questions from the cards of a finished board: a masked definition and 4 words to choose from.
  function lightningQuestions(cards, count, seedText) {
    const rng = rngFrom(`lightning:${seedText}`);
    const picks = shuffle(cards.slice(), rng).slice(0, count);
    return picks.map((card) => {
      const distractors = shuffle(cards.filter((c) => c.word !== card.word && c.pack === card.pack), rng);
      const others = shuffle(cards.filter((c) => c.word !== card.word && c.pack !== card.pack), rng);
      const options = shuffle([card, ...[...distractors, ...others].slice(0, 3)].map((c) => c.word), rng);
      return { answer: card.word, pack: card.pack, def: card.def, prompt: maskWord(card.def, card.word), options };
    });
  }

  const api = {
    ALPHABET, BOARD_SIZE, UNLIMITED,
    hashString, rngFrom, shuffle, packMask, packsFromMask, wordsFor, makeCode, normalizeCode, decodeCode, formatCode,
    buildBoard, newRound, remaining, total, clueProblem, giveClue, endTurn, reveal, bestClue, other, maskWord, lightningQuestions,
  };
  root.LS_CORE = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
