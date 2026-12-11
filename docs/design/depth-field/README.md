# Depth Chart on the field: proposal (2026-12-11)

**Status:** Approved and built for Notre Dame (decision 0054). The prototype and its renders below were the proposal; the app's implementation is `teamos/depthfield.js` and `suite/depthfield.js`.

David's brief (2026-12-11), in short:
- A premium, field-based depth chart in Roster that shows how a team actually lines up. Football accuracy is a requirement.
- No formation selector, no personnel switching. It opens on the team's standard structure, with Offense / Defense as the toggle.
- Starters prominent, backups clear, a synchronized list.
- Structure comes from configuration, never from team conditionals in shared code.
- No new data sources, schema changes or costs without approval.

The design-direction document the brief mentions did not arrive with it. The design follows the attached concept image, which is an example only, and the Suite visual system.

## 1. What exists today

| Piece | Where | What it gives the field view |
|---|---|---|
| Depth chart data | `data/notre-dame/depth.json`, from the official FightingIrish.com PDF (`tools/producers/official_depth.py`) | Units, then slots (label + ordinal), then levels, then players. Co-starters are listed as "or" (decision 0019). |
| Which teams have one | Decision 0032 and the audits | **Notre Dame only.** Other teams get no Depth Chart tab, and nothing is faked. |
| Depth view | `suite/roster.js` `depthView()` / `spotCard()` | One card per position. Each row has number, photo, name, ht/wt/class, hometown, captain C, pronunciation, honors, moved ▲▼, out O. There is week-by-week history, and the source is credited and linked. |
| Model | `teamos/roster.js` `depth()` | Joins the chart to roster photos and bios, availability and movement. Flags open starting jobs. |

The field view keeps all of this. Every row and detail moves into the synchronized list beside or below the field, so nothing is lost.

## 2. What tells us a team's structure

**Only the team's own depth chart, and it says less than a diagram needs.**

- **Notre Dame's offense.** The official PDF lists WR, WR, LT, LG, C, RG, RT, TE, WR, QB, RB. That is the left-to-right order of the line:
  - two receivers to one side and the TE plus a receiver to the other;
  - so 11 personnel, 2x2, with an attached TE.
- **Notre Dame's defense.** DE, DT, DT, DE, WILL, MIKE, NICKEL, CB, BOUND, FIELD, CB is a 4-2-5 nickel with boundary and field safeties.
  - The order is not spatial: the nickel is listed between the safeties and the corners.
- **ESPN rosters.** They give a position per player (WR, TE, OL...), never an alignment. No other source in Suite says how a team lines up.

So a team's structure is **configuration**: one reviewed choice per unit, checked against that team's chart. Football itself, meaning where a slot or a 3-technique stands, is **league data**, written once and checked for legality.

## 3. The model

```text
leagues/college-football-formations.js   LEAGUE_FORMATIONS: the structures, as football
  "spread-11" | "flexbone" | "wing-t" | "4-2-5" | ...
    { unit, label, ball: "middle" | "left-hash",
      spots: [{ id, tag, fill: ["WR#1"], x, y, line, elig, passer }] }
        x  yards across from the ball (+ = the offense's right)
        y  yards from the line of scrimmage (- = the offense's backfield)

teams/<id>.js   TEAM_CONFIG.depthField (proposed)
  { offense: { formation: "spread-11", map: { x: "WR#3", slot: "WR#2", z: "WR#1" } },
    defense: { formation: "4-2-5" } }
  map: which chart slot plays which spot where the chart doesn't say
       (default: each spot's fill, in the chart's own order)

TeamOS   depthField.cast(formation, unit, map) -> [{ spot, slot, starters, backups }]
         (in TeamOS because it joins chart data to the domain)

Suite    the field renderer: draws any formation it is given and names no team
         (prototype: docs/design/depth-field/field.js)
```

**Checks:**
- **`tools/formationcheck.js`** (written, 49 checks pass) checks every formation is legal, recognizable football:
  - eleven players;
  - seven on the line;
  - LT LG C RG RT adjacent and ineligible;
  - an eligible end at each end of the line;
  - one passer behind the center;
  - realistic line splits;
  - nobody stacked on another;
  - everyone on the field.
- **A team check (proposed).** Every spot of the team's formation finds a slot on its chart, and every first-team slot lands on the field. A chart that adds an FB or drops the TE then fails loudly instead of drawing the wrong picture.

**Drawing rules** (prototype, `field.js`):
- **Depth is drawn to scale.** Width is spread just enough for names, and nobody is ever reordered left to right or front to back. Hashes and yard lines are drawn through the same mapping.
- **The five linemen keep even splits.**
- **A gap of 4 yards or more draws at least twice a line split.** This came from the football review: a squeezed Z read as a wingback.
  - If a phone can't hold that, the gap gets a break mark on the line with its true yardage.
  - If it still can't fit, the field scrolls sideways.
  - Names never shrink.
- **When names collide, they stagger onto two levels,** the way printed depth charts do.
- **Phone:** starters' last names in the condensed display face. Tapping a marker highlights its row in the list, and tapping a row highlights its marker.
- **Desktop:** the second team under each name, and the full depth list in a column beside the field.
- **Co-starters ("or")** get an OR chip on the marker. The field shows the first listed, and the list names them all.

## 4. Mockups (renders of the prototype)

Every alignment was reviewed by an independent football review before these were shown; its findings are in §5.

| Mockup | Phone | Desktop |
|---|---|---|
| **1. Notre Dame offense:** 11 personnel, 2x2 shotgun. Gilbert X, Graham slot, Flanagan TE attached, Faison Z, Carr at 5 yards, James beside him. | [field](mockups/field-nd-offense-phone.jpg) · [page](mockups/page-nd-offense-phone.jpg) · [tapped](mockups/page-nd-offense-phone-tapped.jpg) | [field](mockups/field-nd-offense-desktop.jpg) · [page](mockups/page-nd-offense-desktop.jpg) |
| **2. Flexbone:** QB under center, FB behind him, slotbacks a yard outside and a yard off each tackle, two split ends. This is Army and Air Force; see §5 for why not Navy. | [field](mockups/field-flexbone-phone.jpg) · [page](mockups/page-flexbone-phone.jpg) | [field](mockups/field-flexbone-desktop.jpg) · [page](mockups/page-flexbone-desktop.jpg) |
| **3. Wing-T** (Delaware base, wing right): SE left, TE right, wingback outside him, QB under center, FB behind, HB behind the left tackle | [field](mockups/field-wing-t-phone.jpg) · [page](mockups/page-wing-t-phone.jpg) | [field](mockups/field-wing-t-desktop.jpg) · [page](mockups/page-wing-t-desktop.jpg) |
| **4. Notre Dame defense:** 4-2-5 nickel, two high, ball on the left hash. 5-tech, shade, 3-tech, 5-tech; WILL and MIKE at 5; nickel to the field; corners at 7; boundary and field safeties at 12. | [field](mockups/field-nd-defense-phone.jpg) · [page](mockups/page-nd-defense-phone.jpg) | [field](mockups/field-nd-defense-desktop.jpg) · [page](mockups/page-nd-defense-desktop.jpg) |

- Notre Dame's names and numbers are real, from the Game 12 chart at Syracuse.
- The flexbone and Wing-T mockups use **placeholders** ("Starter", "Backup"), because those teams have no depth chart source.

To run the prototype, serve the repository and open `docs/design/depth-field/prototype.html?f=spread-11&team=nd`. Other values: `f=4-2-5`, `f=flexbone&team=navy`, `f=wing-t&team=demo`; `&mode=phone|desktop`; `&sel=<spot>`.

## 5. Football review (2026-12-11)

An independent reviewer checked the coordinates and the renders.

| Diagram | Verdict |
|---|---|
| ND offense | Legal, right shape. **Accurate with assumptions** (A1–A2). The first render squeezed the receivers' splits so 2x2 read as a wing set; fixed by the wide-split rule. |
| Flexbone | **Accurate as a flexbone. Inaccurate as "Navy".** |
| Wing-T | **Accurate.** The wingback moved to 6.0 yards. |
| ND defense | Legal, a sound over front. **Accurate with assumptions** (A3–A6). The 3-technique moved to the guard's outside shoulder (2.1) and the field safety to the field hash (13.5). |

**Navy isn't a flexbone team anymore.**
- Since 2024, Navy has run OC Drew Cronic's option-based hybrid Wing-T: under center and shotgun, with a TE and motion.
- Third-party charts list one WR, a TE, two slotbacks and a fullback-type back. Two split ends don't appear. ([navysports.com](https://navysports.com/news/2025/8/21/football-navy-offensive-coordinator-drew-cronic-the-trust-in-him-among-the-players-is-unwavering.aspx), [SI](https://www.si.com/college/group-five/aac/new-navy-oc-drew-cronic-talks-annapolis-move-wing-t-concepts); Navy's official chart could not be reached from here.)
- Army and Air Force still run the under-center flexbone ([tripleoptionfootball.com](https://tripleoptionfootball.com/2025/10/06/army-air-force-have-run-369-under-center-flexbone-plays-through-10-4-25/)).
- Navy's real base should come from Navy's official chart before it is drawn.

**Georgia Tech** hasn't run the flexbone since 2018. In 2026 it runs a pro-style, play-action offense under George Godsey ([SI](https://www.si.com/college/georgiatech/football/what-will-george-godsey-s-offense-look-like-for-georgia-tech-01kh4h011pw3)). It would use a spread or pro formation, not an option one.

## 6. Limitations and open decisions

1. **Only Notre Dame can have this view today.** It is the only team with a depth chart source, and any other team needs a new official source, which needs your approval per team. The other mockups prove the model, not live data.
2. **Receiver roles (A1).**
   - ND's chart says "WR" three times. Reading its list order would put Faison at X and Gilbert at Z.
   - Beat reporting (not official) has Gilbert at X (boundary), Faison at Z (field) and Graham in the slot. The mockup used that, through the team `map`.
   - **Decided (David, 2026-12-11): stick to what ND publishes.** The receivers stand in the chart's own order with no `map`, labelled "WR", and no X/Z/slot role is claimed.
   - **Decision:** confirm the mapping, or keep a generic "WR" with the placement marked as unsourced.
3. **Other placements the chart doesn't state.** The mockups make a reasonable choice for each; a team map changes any of them.
   - A2: the TE on the right and the RB on the left.
   - A3: DE 1 to the boundary.
   - A4: Mukam at the shade and Gray at the 3-technique.
   - A5: WILL to the boundary, Moore the boundary corner, the nickel to the field.
   - A6: a two-high shell, and the ball on the hash for defense only (boundary and field only exist on a hash).
4. **Co-starters.** RB lists three co-starters and TE and DT two each. The field shows the first listed with an OR chip; the list shows all.
5. **Special teams.** It isn't on the field. **Decision:** keep it as a list under the field (proposed), or add a small third option beside Offense / Defense.
6. **Proportions.** Depth is to scale. Width is schematic in the middle and true in order and sides. On desktop, safeties look a little deeper than they are.
7. **When a chart changes structure** (for example ND lists an FB), the team check fails and the view falls back to today's card list until the configuration is updated. A wrong picture is never drawn.

## 7. If approved: build in blocks

1. **TeamOS.** `depthField.cast`, the team check, and the ND configuration. Unit tests on the real chart.
2. **Suite field.** The renderer and CSS in the Depth view, the Offense / Defense toggle, the existing cards becoming the synchronized list, tap sync, and keyboard and screen-reader access. Every marker is focusable and labelled; the list is the text equivalent.
3. **Checks.** Contrast on the field, phone fit at 320/375/390, before-and-after sheets, and offline and freshness (the same `depth.json` and cache, so no new fetch).

There are no new data sources, schema changes or costs: the field reads the same `depth.json`.
