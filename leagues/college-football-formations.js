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

  // Navy's hybrid Wing-T since 2024 (Drew Cronic), from its own chart
  // (navysports.com, 2026: X-WR, LT, LG, C, RG, RT, TE, Snipe Z, QB, Snipe
  // A, RB): the X split left on the line, the tight end attached right, a
  // "Snipe" wing a yard outside and a yard behind each end of the line
  // (Snipe A left, Snipe Z right), the quarterback in the pistol and the
  // back behind him. PROPOSAL: drawn from the chart's spots, not from film.
  "navy-wing": {
    unit: "offense", label: "Wing-T hybrid", ball: "middle",
    spots: [
      { id: "x",    tag: "X",  fill: ["X-WR#1", "WR#1"], x: -13,  y: -0.5, line: true, elig: true },
      { id: "a",    tag: "A",  fill: ["SNIPE A#1"],      x: -4.6, y: -1.5, elig: true },
      { id: "lt",   tag: "LT", fill: ["LT#1"], x: -3.2, y: -0.5, line: true },
      { id: "lg",   tag: "LG", fill: ["LG#1"], x: -1.6, y: -0.5, line: true },
      { id: "c",    tag: "C",  fill: ["C#1"],  x: 0,    y: -0.5, line: true },
      { id: "rg",   tag: "RG", fill: ["RG#1"], x: 1.6,  y: -0.5, line: true },
      { id: "rt",   tag: "RT", fill: ["RT#1"], x: 3.2,  y: -0.5, line: true },
      { id: "te",   tag: "TE", fill: ["TE#1"], x: 4.8,  y: -0.5, line: true, elig: true },
      { id: "z",    tag: "Z",  fill: ["SNIPE Z#1"],      x: 6.2,  y: -1.5, elig: true },
      { id: "qb",   tag: "QB", fill: ["QB#1"], x: 0,    y: -4,   passer: true },
      { id: "rb",   tag: "RB", fill: ["RB#1"], x: 0,    y: -7,   elig: true }
    ]
  },

  // ---- defense ----

  // 4-3, two high: four down linemen, three linebackers at five yards (the
  // Sam to the tight end's side), a corner over each wide receiver at
  // seven, two safeties at twelve. Iowa State's chart: DE, DT, DT, DE, WLB,
  // MLB, SLB, FS, SS, CB, CB.
  "4-3": {
    unit: "defense", label: "4-3", ball: "middle",
    spots: [
      { id: "de-l", tag: "DE",  fill: ["DE#1"],  x: -4.2, y: 1 },
      { id: "dt-l", tag: "DT",  fill: ["DT#1"],  x: -0.7, y: 1 },
      { id: "dt-r", tag: "DT",  fill: ["DT#2"],  x: 2.1,  y: 1 },
      { id: "de-r", tag: "DE",  fill: ["DE#2"],  x: 4.6,  y: 1 },
      { id: "will", tag: "WLB", fill: ["WLB#1", "WILL#1"], x: -4.5, y: 5 },
      { id: "mike", tag: "MLB", fill: ["MLB#1", "MIKE#1"], x: 0,    y: 5 },
      { id: "sam",  tag: "SLB", fill: ["SLB#1", "SAM#1"],  x: 4.5,  y: 5 },
      { id: "cb-b", tag: "CB",  fill: ["CB#1"],  x: -17,  y: 7 },
      { id: "cb-f", tag: "CB",  fill: ["CB#2"],  x: 17,   y: 7 },
      { id: "s-b",  tag: "S",   fill: ["FS#1"],  x: -8.5, y: 12 },
      { id: "s-f",  tag: "S",   fill: ["SS#1"],  x: 8.5,  y: 12 }
    ]
  },

  // 3-3-5: an end over each tackle and a nose over the center, three
  // linebackers stacked behind them at five yards, a corner over each wide
  // receiver at seven, two safeties at twelve and the third, the rover,
  // between them at eight. UL Monroe's chart: DE, DE, DT, LB, LB, LB, CB,
  // CB, S, S, S.
  "3-3-5": {
    unit: "defense", label: "3-3-5", ball: "middle",
    spots: [
      { id: "de-l", tag: "DE", fill: ["DE#1"], x: -3.2, y: 1 },
      { id: "nt",   tag: "NT", fill: ["DT#1", "NT#1", "NG#1"], x: 0, y: 1 },
      { id: "de-r", tag: "DE", fill: ["DE#2"], x: 3.2, y: 1 },
      { id: "lb-l", tag: "LB", fill: ["LB#1"], x: -4.2, y: 5 },
      { id: "lb-m", tag: "LB", fill: ["LB#2"], x: 0,    y: 5 },
      { id: "lb-r", tag: "LB", fill: ["LB#3"], x: 4.2,  y: 5 },
      { id: "cb-b", tag: "CB", fill: ["CB#1"], x: -17,  y: 7 },
      { id: "cb-f", tag: "CB", fill: ["CB#2"], x: 17,   y: 7 },
      { id: "s-b",  tag: "S",  fill: ["S#1"],  x: -9.5, y: 12 },
      { id: "rov",  tag: "S",  fill: ["S#3"],  x: 0,    y: 8.5 },
      { id: "s-f",  tag: "S",  fill: ["S#2"],  x: 9.5,  y: 12 }
    ]
  },

  // 3-4, two high: a nose over the center and an end over each tackle, an
  // outside linebacker standing on each edge, two inside linebackers at
  // five, corners at seven, safeties at twelve. Navy's chart: DE, NG, DT,
  // OLB, OLB, LB, LB, CB, S, S, CB.
  "3-4": {
    unit: "defense", label: "3-4", ball: "middle",
    spots: [
      { id: "olb-l", tag: "OLB", fill: ["OLB#1"], x: -6.2, y: 1.5 },
      { id: "de-l",  tag: "DE",  fill: ["DE#1"],  x: -3.2, y: 1 },
      { id: "ng",    tag: "NG",  fill: ["NG#1", "NT#1"], x: 0, y: 1 },
      { id: "de-r",  tag: "DE",  fill: ["DT#1", "DE#2"], x: 3.2, y: 1 },
      { id: "olb-r", tag: "OLB", fill: ["OLB#2"], x: 6.2,  y: 1.5 },
      { id: "ilb-l", tag: "LB",  fill: ["LB#1", "ILB#1"], x: -2.2, y: 5 },
      { id: "ilb-r", tag: "LB",  fill: ["LB#2", "ILB#2"], x: 2.2,  y: 5 },
      { id: "cb-b",  tag: "CB",  fill: ["CB#1"],  x: -17,  y: 7 },
      { id: "cb-f",  tag: "CB",  fill: ["CB#2"],  x: 17,   y: 7 },
      { id: "s-b",   tag: "S",   fill: ["S#1", "FS#1"], x: -8.5, y: 12 },
      { id: "s-f",   tag: "S",   fill: ["S#2", "SS#1"], x: 8.5,  y: 12 }
    ]
  },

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
