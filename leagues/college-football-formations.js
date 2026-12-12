/* College football's base formations, as football (PROPOSAL, 2026-12-11:
   docs/design/depth-field/README.md). League data, not code: the field
   view of the depth chart (Suite) draws whichever structure a team's
   configuration names, and a new structure is a new entry here.

   Coordinates are yards, measured from the ball:
     x   across the field; + is the offense's right (the camera stands
         behind the offense, looking downfield)
     y   from the line of scrimmage; - is the offense's backfield, + is
         the defense's side
   A spot ON the line of scrimmage has y -0.5 (an offensive player's
   helmet at the center's belt) or +1 (a defensive lineman across from
   him); "off the line" is y -1.5 or deeper. The renderer may space spots
   apart to keep names readable, but never reorders them left to right or
   front to back.

   Each spot:
     id      this formation's own name for the spot
     tag     what the field shows ("LT", "Z", "A-back")
     fill    the depth chart spots that fill it, as "LABEL#ordinal", in the
             order a team's chart usually names them; a team's
             configuration can map its own labels instead
     line    true: on the line of scrimmage (offense only)
     elig    true: an eligible receiver by alignment (offense only)

   ball      where the ball sits: "middle" or "left-hash" (field and
             boundary only exist with the ball on a hash)
   Checked by tools/formationcheck.js: 11 spots; on offense 7 on the
   line, the five interior linemen adjacent and ineligible, an eligible
   end at each end of the line, one passer behind the center. */
var LEAGUE_FORMATIONS = {
  league: "college-football",

  // ---- offense ----

  // 11 personnel (1 RB, 1 TE, 3 WR), 2x2 from the shotgun: two receivers
  // left (X on the line, a slot off it), the tight end attached right with
  // the Z off the line outside him, the back beside the quarterback.
  // Notre Dame's official chart lists offense in this order: WR, WR, LT,
  // LG, C, RG, RT, TE, WR, QB, RB.
  "spread-11": {
    unit: "offense", label: "11 personnel", ball: "middle",
    spots: [
      { id: "x",    tag: "WR",  fill: ["WR#1"], x: -17,  y: -0.5, line: true,  elig: true },
      { id: "slot", tag: "WR",  fill: ["WR#2"], x: -10,  y: -1.5, elig: true },
      { id: "lt",   tag: "LT",  fill: ["LT#1"], x: -3.2, y: -0.5, line: true },
      { id: "lg",   tag: "LG",  fill: ["LG#1"], x: -1.6, y: -0.5, line: true },
      { id: "c",    tag: "C",   fill: ["C#1"],  x: 0,    y: -0.5, line: true },
      { id: "rg",   tag: "RG",  fill: ["RG#1"], x: 1.6,  y: -0.5, line: true },
      { id: "rt",   tag: "RT",  fill: ["RT#1"], x: 3.2,  y: -0.5, line: true },
      { id: "te",   tag: "TE",  fill: ["TE#1"], x: 4.9,  y: -0.5, line: true,  elig: true },
      { id: "z",    tag: "WR",  fill: ["WR#3"], x: 17,   y: -1.5, elig: true },
      { id: "qb",   tag: "QB",  fill: ["QB#1"], x: 0,    y: -5,   elig: false, passer: true },
      { id: "rb",   tag: "RB",  fill: ["RB#1"], x: -1.8, y: -5,   elig: true }
    ]
  },

  // The flexbone (the under-center triple option of Army and Air Force; Navy
  // left it for a hybrid Wing-T under Drew Cronic in 2024 - see README):
  // the quarterback under center, the
  // fullback (B-back) directly behind him, two slotbacks (A-backs) a yard
  // outside and a yard behind each tackle, two split ends on the line, and
  // wider line splits than a spread team's.
  "flexbone": {
    unit: "offense", label: "Flexbone", ball: "middle",
    spots: [
      { id: "wr-l", tag: "WR", fill: ["WR#1"], x: -14,  y: -0.5, line: true, elig: true },
      { id: "ab-l", tag: "SB", fill: ["SB#1"], x: -5.2, y: -1.5, elig: true },
      { id: "lt",   tag: "LT", fill: ["LT#1"], x: -3.6, y: -0.5, line: true },
      { id: "lg",   tag: "LG", fill: ["LG#1"], x: -1.8, y: -0.5, line: true },
      { id: "c",    tag: "C",  fill: ["C#1"],  x: 0,    y: -0.5, line: true },
      { id: "rg",   tag: "RG", fill: ["RG#1"], x: 1.8,  y: -0.5, line: true },
      { id: "rt",   tag: "RT", fill: ["RT#1"], x: 3.6,  y: -0.5, line: true },
      { id: "ab-r", tag: "SB", fill: ["SB#2"], x: 5.2,  y: -1.5, elig: true },
      { id: "wr-r", tag: "WR", fill: ["WR#2"], x: 14,   y: -0.5, line: true, elig: true },
      { id: "qb",   tag: "QB", fill: ["QB#1"], x: 0,    y: -1.2, passer: true },
      { id: "fb",   tag: "FB", fill: ["FB#1"], x: 0,    y: -4.5, elig: true }
    ]
  },

  // The Wing-T, its base formation (Delaware's "Red", wing right): a split
  // end left on the line, the tight end attached right with the wingback a
  // yard outside and a yard behind him, the quarterback under center, the
  // fullback directly behind him, the halfback behind the left tackle.
  "wing-t": {
    unit: "offense", label: "Wing-T", ball: "middle",
    spots: [
      { id: "se",   tag: "SE", fill: ["SE#1", "WR#1"], x: -12,  y: -0.5, line: true, elig: true },
      { id: "lt",   tag: "LT", fill: ["LT#1"], x: -3.2, y: -0.5, line: true },
      { id: "lg",   tag: "LG", fill: ["LG#1"], x: -1.6, y: -0.5, line: true },
      { id: "c",    tag: "C",  fill: ["C#1"],  x: 0,    y: -0.5, line: true },
      { id: "rg",   tag: "RG", fill: ["RG#1"], x: 1.6,  y: -0.5, line: true },
      { id: "rt",   tag: "RT", fill: ["RT#1"], x: 3.2,  y: -0.5, line: true },
      { id: "te",   tag: "TE", fill: ["TE#1"], x: 4.8,  y: -0.5, line: true, elig: true },
      { id: "wb",   tag: "WB", fill: ["WB#1"], x: 6.0,  y: -1.5, elig: true },
      { id: "qb",   tag: "QB", fill: ["QB#1"], x: 0,    y: -1.2, passer: true },
      { id: "fb",   tag: "FB", fill: ["FB#1"], x: 0,    y: -4.5, elig: true },
      { id: "hb",   tag: "HB", fill: ["HB#1", "RB#1"], x: -3.2, y: -4.5, elig: true }
    ]
  },

  // ---- defense ----

  // 4-2-5 nickel, two high, the ball in the middle as the offense's is
  // (David, 2026-12-11: on the hash it read lopsided): four down linemen,
  // two linebackers at five yards, the nickel over the slot, a corner over
  // each wide receiver at seven, and two safeties at twelve, each just
  // outside a hash. Notre Dame's official chart: DE, DT, DT, DE, WILL,
  // MIKE, NICKEL, CB, BOUND, FIELD, CB.
  "4-2-5": {
    unit: "defense", label: "4-2-5 nickel", ball: "middle",
    spots: [
      { id: "de-l",  tag: "DE",     fill: ["DE#1"],     x: -4.2, y: 1 },
      { id: "dt-l",  tag: "DT",     fill: ["DT#1"],     x: -0.7, y: 1 },
      { id: "dt-r",  tag: "DT",     fill: ["DT#2"],     x: 2.1,  y: 1 },
      { id: "de-r",  tag: "DE",     fill: ["DE#2"],     x: 4.6,  y: 1 },
      { id: "will",  tag: "WILL",   fill: ["WILL#1"],   x: -2.2, y: 5 },
      { id: "mike",  tag: "MIKE",   fill: ["MIKE#1"],   x: 2.2,  y: 5 },
      { id: "nb",    tag: "NICKEL", fill: ["NICKEL#1", "STAR#1"], x: 10, y: 5 },
      { id: "cb-b",  tag: "CB",     fill: ["CB#1"],     x: -17,  y: 7 },
      { id: "cb-f",  tag: "CB",     fill: ["CB#2"],     x: 17,   y: 7 },
      { id: "s-b",   tag: "S",      fill: ["BOUND#1", "FS#1"],  x: -8.5, y: 12 },
      { id: "s-f",   tag: "S",      fill: ["FIELD#1", "SS#1"],  x: 8.5, y: 12 }
    ]
  }
};
