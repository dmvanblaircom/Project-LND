# 0054: The depth chart on the field

**Status:** Decided by David, 2026-12-11.
- His brief: a premium, field-based depth chart that shows how a team actually lines up. "Football accuracy is a requirement, not a visual detail."
- The full proposal, the football review and the mockups are in `docs/design/depth-field/README.md`.

## Decision

- **Roster → Depth Chart opens on the field.**
  - Offense | Defense is the only toggle.
  - There is no formation, personnel or package selector: each unit appears in the one structure its team lines up in.
  - Starters are on the field; the second team is under each name on desktop.
  - Every spot's full depth stays in its card. The cards are the field's synchronized list: beside the field on desktop, below it on a phone.
  - A tap on a player finds his card, and a tap on a card finds his player.
- **Special teams are a list under the field.** They have no single formation (David's choice).
- **Structures are data.**
  - Football lives in `leagues/college-football-formations.js`: positions in yards from the ball, checked for legal alignments by `tools/formationcheck.js`.
  - Each team's configuration names its structure per unit (`TEAM_CONFIG.depthField`).
  - The renderer (`suite/depthfield.js`) names no team.
- **A unit is drawn only where its chart fits its structure** (`TeamOS.depthField.check`): every spot has its player, and every first-team spot has a place. Otherwise the unit keeps today's cards, and a wrong picture is never drawn.
- **Notre Dame:**
  - Offense: 11 personnel, 2x2 shotgun, with the TE attached. This follows the official chart's own order.
  - Receivers: in the order ND's chart lists them, left to right, labelled "WR" as the chart labels them. WR 1 (Faison) is outside left on the line, WR 2 (Graham) is in the slot, and WR 3 (Gilbert) is outside right.
    - David (2026-12-11), revising his first choice of beat reporting: "just stick to what ND publishes".
    - No X, Z or slot role is claimed for anyone.
  - Defense: 4-2-5 nickel, two high, with the ball in the middle as on offense.
    - It was first drawn on the left hash, which read lopsided. David (2026-12-11): "centre the ball like the offense".
- **Navy waits for its own chart.** Navy runs an option-based hybrid Wing-T, not the flexbone. Its structure will be drawn once its official depth chart is an approved source and confirms the alignment (David's choice).
- **Only Notre Dame has a depth chart source today.** A source for every team is queued as backlog F4a (David, 2026-12-11).

## Drawing rules

- Depth is to scale.
- Across the field, players are spread only enough for their names, and never reordered.
- The five linemen keep even splits.
- A split of 4 yards or more draws at least twice a line split. Where a phone cannot hold that, the split is drawn short with a break and its true yardage. The football review found that a squeezed Z read as a wingback.
- Names stagger on two levels before anything shrinks. The field scrolls sideways only as a last resort.
- Every word sits on a dark plate and reads at WCAG AA over grass and lines.
- Each player is a focusable button whose accessible name gives the spot, every starter and every backup.

## Proof

- `tools/formationcheck.js`: every structure is legal and recognizable (49 checks).
- `tools/depthfieldcheck.js`, on ND's committed chart:
  - both units fit their structures;
  - the receivers sit where the configuration puts them;
  - a chart without its TE, or with an added FB, falls back to the cards.
- `tools/depthviewcheck.js`, the real app at 320, 375, 390 and 1280, for both units:
  - eleven players and eleven cards;
  - no marker or name on another;
  - everything inside the field, and the page no wider than the screen;
  - special teams listed;
  - tap and keyboard sync;
  - every word on the field at AA.

## Revision, 2026-12-12: every game's chart, and last season's in one row

David: "are we saving depth charts so a fan could go back to say the ND Miami game and see who the starters were?" Then, on the chart after the season: "guys will transfer in/out, graduate, go to the nfl, medically retire, etc in the offseason so the depth chart will get stale fast. I think seeing last seasons depth chart is helpful but should take considerably less real estate."

- **Past games:** every row of Week by week links to that game's whole chart, at `#roster/depth/<unit>/game-<n>` (the season's n-th chart). It's drawn the same way as the latest chart, on the field and in cards, and compared with the game before it. A header line says "Game n of N" and links back to the latest chart. No availability marks appear on it, because the report was that week's.
- **Each season kept:** the producer also writes `data/<team>/depth-history-<season>.json`. The current history starts over each season, but past seasons stay. The data refresh works out the season from the date instead of a fixed 2026.
- **After the season:** once the team's season is complete, the chart folds to one row: "2026 final depth chart · at Syracuse · Show". Under it is one line: "Transfers, graduation and the draft will change this chart before next season." Show opens it at `#roster/depth/<unit>/full`, with a link to fold it away. Week by week stays under the row.
- **Check:** `tools/depthpastcheck.js`.
- **Not yet:** a past season can't be opened in the app. Its file is kept, but there's no season picker yet; that's a product call for David (Codex, #320).

## Revision, 2026-12-12: seven more programs on the field

David approved the first seven sources the survey confirmed (`docs/engineering/depth-sources-survey.md`): Alabama, Auburn, Georgia, Iowa State, Navy, SMU and Texas Tech. Each source is the program's own weekly game notes.

- **Reading:** `tools/producers/notes_depth.py`, called through `official_depth.py`, reads the declared notes page. It takes the page that is the team's chart and reads it with `twodeep.parse_chart`, which handles four layouts. It names the game from the page's heading or the schedule, the postseason included.
- **Opponents' charts:** a school's site carries its opponents' notes too. A chart is kept only when at least a quarter of its players are on the team's ESPN roster. Opponents' charts share none.
- **History:** the first run read the season back, so the week by week list starts complete: Alabama 12, Auburn 11, Georgia 11, Navy 12 and Texas Tech 13. Iowa State and SMU list only their latest notes, so they start with one chart and grow from there.
- **On the field:** each team's configuration places its own spot names (BANDIT, WOLF, STINGER, HUSKY; DOG, STAR; WRX, WRF, WRZ). All 61 charts fit.
- **New formations:**
  - **Navy's hybrid Wing-T** (`navy-wing`), drawn from its own chart: the X on the line left, a Snipe wing outside each end, the QB in the pistol, the back behind. This settles the question parked on 2026-12-11; the flexbone stays for Army and Air Force.
  - **A 4-3** (Iowa State).
  - **A 3-4** (Navy).
- **Off the field:** a team can leave a chart spot off the field (`map.offField`) where its chart lists more starters than the formation has spots. That's Alabama's second tight end, Iowa State's F and Auburn's third linebacker. Those players keep their cards.

## Revision, 2026-12-12: Colorado, Liberty, UL Monroe and Wyoming

David approved these four the same day, once the reader could read them.

- **Layouts:** their charts put the spot as a heading over its rows. That's words ("QUARTERBACK HT WT YR", "Middle (MIKE) Linebacker") or a short name on its own line (Liberty's JACK, MLB, WLB, SLB). OR can also sit in the middle of a row, before the measurements.
- **Broken names:** Liberty's PDF breaks names apart with letter spacing ("J on Monteiro"). The producer puts each one back in the ESPN roster's spelling where its letters match a name there exactly. Where they don't (a walk-on ESPN lacks), it joins a capital and a letter split off the rest of its word ("Z eke" becomes "Zeke").
- **Seasons read:** Liberty 12 games, UL Monroe 12, Wyoming 7 and Colorado 1 (its site lists only the latest notes).
- **On the field:**
  - Colorado and Liberty: a 4-3.
  - UL Monroe: a new 3-3-5. An end over each tackle and a nose; three linebackers at five yards; two safeties deep with the rover between them.
  - Wyoming: the 4-2-5.
- **Left off the field:** Colorado's fullback, Liberty's B back and third safety. Those players keep their cards.
- **Fit:** all 64 units fit.
