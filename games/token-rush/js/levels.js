// Level pieces for Token Rush. A stage is a row of segments, joined left to right.
// Each segment is 17 rows of text, top to bottom. Rows shorter than the segment are padded.
//   #  solid block          =  one-way platform (jump up through it)
//   ^  bug spikes           o  token
//   e  enemy on the ground  f  flying enemy
//   t  eval terminal        c  checkpoint
//   P  player start         B  boss            G  gate (opens when the boss is beaten)
//   X  finish
// tools/validate-content.js checks every stage: sizes, and that the finish can be reached
// with the player's jump (about 3 tiles up and 4 tiles across).
(function () {
  "use strict";

  const ROWS = 17;

  // Build a segment from its lowest rows. Rows above are empty.
  function seg(width, rows) {
    const blank = " ".repeat(width);
    const padded = rows.map((r) => r.padEnd(width, " "));
    return { width, rows: Array(ROWS - padded.length).fill(blank).concat(padded) };
  }

  const GROUND = "########################";

  const SEGMENTS = {
    start: seg(24, [
      "          ooo           ",
      "         =====          ",
      "                        ",
      " P                      ",
      GROUND,
      GROUND,
    ]),
    gap: seg(24, [
      "           o            ",
      "          o o           ",
      "                        ",
      "     e            e     ",
      "##########   ###########",
      "##########   ###########",
    ]),
    steps: seg(24, [
      "                    oo  ",
      "                  ######",
      "                  ######",
      "            ###   ######",
      "      ###   ###   ######",
      "  e   ###   ###   ######",
      GROUND,
      GROUND,
    ]),
    platforms: seg(24, [
      "              ooo       ",
      "             =====      ",
      "                        ",
      "       ====         f   ",
      "                        ",
      "  ===                   ",
      "                        ",
      "            e           ",
      GROUND,
      GROUND,
    ]),
    spikes: seg(24, [
      "        o   o           ",
      "       ===  ===         ",
      "                        ",
      "  e                  t  ",
      "#####^^^^^^^^^^#########",
      "########################",
    ]),
    pillars: seg(24, [
      "         o        o     ",
      "        ###      ###    ",
      "        ###      ###    ",
      "   e    ###  e   ###  e ",
      GROUND,
      GROUND,
    ]),
    bridge: seg(24, [
      "          ooo           ",
      "        =======         ",
      "                        ",
      "    ==           ==     ",
      "                    f   ",
      "####              ######",
      "####              ######",
    ]),
    rest: seg(24, [
      "     o o o              ",
      "                        ",
      "  c        t        o   ",
      GROUND,
      GROUND,
    ]),
    doublegap: seg(24, [
      "     o       o          ",
      "                        ",
      "  e               e     ",
      "####   ####   ##########",
      "####   ####   ##########",
    ]),
    upper: seg(24, [
      "           ooooo        ",
      "          =======       ",
      "                        ",
      "      ===               ",
      "                        ",
      "               f        ",
      "  ===                   ",
      "                        ",
      "             e     e    ",
      GROUND,
      GROUND,
    ]),
    gauntlet: seg(24, [
      "      f           f     ",
      "                        ",
      "   o   o   o   o   o    ",
      "                        ",
      "  e     e      e    t   ",
      GROUND,
      GROUND,
    ]),
    climb: seg(24, [
      "                 ooo    ",
      "                =====   ",
      "                        ",
      "           ===          ",
      "                        ",
      "      ===          f    ",
      "                        ",
      "  e        e         e  ",
      "####^^^^################",
      "########################",
    ]),
    arena: seg(34, [
      "             ====                 ",
      "                                  ",
      "      ====            ====        ",
      "                                  ",
      "  c                        B  G  X",
      "##################################",
      "##################################",
    ]),
  };

  // Turn a stage's layout into one level grid and a list of things to spawn.
  function build(stage) {
    const layout = stage.layout || [];
    const width = layout.reduce((sum, id) => sum + SEGMENTS[id].width, 0);
    const tiles = [];
    for (let y = 0; y < ROWS; y++) tiles.push(Array(width).fill(" "));
    const level = { width, height: ROWS, tiles, enemies: [], tokens: [], terminals: [], checkpoints: [], player: null, boss: null, gate: null, finish: null, arena: null };
    let x0 = 0;
    for (const id of layout) {
      const segment = SEGMENTS[id];
      segment.rows.forEach((row, y) => {
        [...row].forEach((ch, dx) => {
          const x = x0 + dx;
          switch (ch) {
            case "#":
            case "=":
            case "^":
              tiles[y][x] = ch;
              break;
            case "o":
              level.tokens.push({ x, y });
              break;
            case "e":
            case "f":
              level.enemies.push({ x, y, flies: ch === "f" });
              break;
            case "t":
              level.terminals.push({ x, y });
              break;
            case "c":
              level.checkpoints.push({ x, y });
              break;
            case "P":
              level.player = { x, y };
              break;
            case "B":
              level.boss = { x, y };
              break;
            case "G":
              level.gate = { x, y };
              break;
            case "X":
              level.finish = { x, y };
              break;
            default:
              break;
          }
        });
      });
      if (id === "arena") level.arena = { x0, x1: x0 + segment.width };
      x0 += segment.width;
    }
    // The gate is a column of blocks, taller than any jump, until the boss is beaten.
    if (level.gate) for (let y = 0; y <= level.gate.y; y++) tiles[y][level.gate.x] = "G";
    return level;
  }

  window.TR_LEVELS = { ROWS, SEGMENTS, build };
})();
