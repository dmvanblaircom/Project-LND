# Suite Home & Game redesign: final delivery report (2026-12-04)

The report the redesign brief asks for in §11 (`docs/product/suite-home-game-visual-redesign-implementation-brief.md`). It covers everything merged from the brief (#272, 2026-11-19) to #303 (2026-12-04). Its sections follow §11's twelve items.

The pictures in this folder were drawn on 2026-12-04 from `main` at `52674b6` by `tools/stagereview.js`, the real app on the repository's fixtures (`STAGE_STILL=1`: photos and fonts settled before each shot). The earlier stage records are `../2026-11-20-stage2/` and `../2026-11-21-stage2-v2/`.

## 1. Summary of what changed

Home and Game were rebuilt around a **stadium stage**: a photograph of the stadium the game is actually played in, with an editorial scoreboard on it. Team colours lead and the opponent's mark has equal weight. Below the stage the page is the everyday light Suite page.

| PR | What it did |
|---|---|
| #273 | Stage 2: the photo stage and scoreboard on Home and Game, status pills by phase, countdown tiers, Game's desktop two-column layout with a Game Info card, desktop header navigation (0042), the wire on Home (0043), photo credits in More |
| #275–#277 | Syracuse's dome, a softer stand-in, eight postseason venues |
| #278, #279 | Matchup's highlight fixed on dark, then **dark top, light body** (0047) |
| #280, #282, #284 | One badge and one halftime line; Matchup and Availability icons; crisper launch and taps |
| #286–#289, #291 | Home stadium photos for 131 of 138 teams, sharper files, drone views |
| #292, #294 | Availability for **both teams** in the next game (0049), and its switch centred |
| #299 | A stadium photo that fails to load is removed, never a broken image |
| #302 | Rain or snow on Game's header, only when it is falling at an open-air venue now |
| #281, #283, #285, #290, #300 | Checks: quiet CI, before/after sheet per PR, every team in the real app, real-app Home/Game checks, pinned clocks (0048) |
| #303 | SP+ week picker labels weeks CFBD never kept (outside the brief; listed for completeness) |

## 2. Creative direction and significant decisions

- **The place is the atmosphere.** The stage shows the real stadium of *this* game: ours at home, theirs away, a known neutral site's own, else a defocused stand-in no fan could place. One rule covers all three: match the venue the schedule names. It shows day or night by the kickoff's local time. Dusk was tried and dropped as too orange (David).
- **Official marks, not helmets** (0046). Commons has a usable helmet photo for 17 of 138 teams (`docs/design/reference/2026-11-20-nd-osu-boards/helmet-coverage.md`), so the boards' helmets are the one element not built.
- **Dark top, light body** (0047). The header, stage, Game header and bottom nav are dark. Cards are on the light page, which reads better in sunlight and keeps gold from going olive.
- **Say each thing once.** One status pill per phase: Next game, Game day, Live, Halftime, Overtime, Delayed, Suspended, End of game, Final. Down and distance is a pill plus "{ABBR} ball". At halftime the stage says who receives. End of game is its own state before Final.
- **Weather is a fact, not decoration.** Rain or snow shows on Game only when current conditions (not a forecast) at an open-air venue are less than 45 minutes old during a live game. It is off under reduced motion.
- **Availability means both teams**, behind an ND | OPP switch. The opponent's report is shown only when it is stamped with their id and is for this game (0049).

## 3. Original assets created, sourced or adapted

- **Stadium photographs:**
  - 136 venues plus the stand-in, in `assets/venues/`, as 437 WebP files at 800, 1280 and 1920 px (73 MB in the repository).
  - Each is fetched only for the venue and light in use, and kept offline once seen.
  - 46 venues have a night photo; the rest use their day photo at night.
  - All are freely licensed (Wikimedia Commons, CC or public domain), cropped and resized. Each carries author, licence, source and changes in `leagues/college-football-art.js`, and More → About lists them.
- **The stand-in:** two Commons photos, blurred and darkened so the venue cannot be placed.
- **Rain and snow:** pure CSS (masked dashes and scattered radial-gradient flakes), no image files.
- **Quick-action icons:** VS for Matchup and a player-check for Availability (#282), drawn as inline SVG.

## 4. Files and components changed

From the brief to `main` (code only, not data, assets or docs): 75 files, +3,795 / −748.

- **Suite:** `suite/scoreboard.js` (the stage, rewritten), `suite/home.js` (rewritten), `suite/game.js`, `suite/nav.js`, `suite/roster.js`, `suite/schedule.js`, `suite/more.js`, `suite/ui.js`, `suite/top25.js`.
- **TeamOS:**
  - **New:** `teamos/art.js` (venue and light choice).
  - **Additions:** `game.js` (`endOfGame`), `espn.js` and `live.js` (`indoor`), `weather.js` (`observed`, `effect`), `snapshots.js` (`of`, `stampedFor`), `roster.js` (`forGame`, opponent view), `registry.js` (`byProvider`), `wire.js` (on Home).
- **Data:** `leagues/college-football-art.js` (new).
- **App shell:** `app.js`, `app.css`, `index.html`, `sw.js`.
- **Checks:**
  - **New:** `artcheck`, `darkgroundcheck`, `headerfitcheck`, `tapcheck`, `teamcheck`, `changesheet`, `postsheet`, `stagereview`, `tools/lib/stage.js`, `tools/teamsets/extremes.txt`, and `.github/workflows/teams.yml`.
  - **Changed:** 34 existing check files, moved onto the new markup and the real app (0048).

## 5. Existing functionality intentionally preserved

- **Every lifecycle rule TeamOS had:**
  - the hero choice;
  - the recent-final rule (0022 #10);
  - the postgame transition;
  - the quarter-break final;
  - the halftime and possession rules.
- **Home:** the schedule rows, Latest News, Season Outlook, the offseason order (recruiting, draft), the milestone card and the champion banner.
- **Game:** the Drive Tracker, Box Score, Plays and Stats tabs.
- **The five primary destinations.**
- **Platform:**
  - offline-first loading, the cache and freshness semantics;
  - one live region, keyboard focus;
  - both App Styles (Team and Suite);
  - team configuration as data: no shared file names a team.

## 6. Tests and checks executed

See **Test results** at the end. In brief:

- the full local suite run on `main` at `52674b6` today;
- CI on the merged PRs (Checks: unit, browser ×4, visual at 320/375/390/1280, changes); three were merged on local runs while Actions was down;
- All teams on `main` after the last two merges, green.

## 7. Responsive evidence

- **`widths-home.jpg`, `widths-game.jpg`:** Home and Game at 768 and 1280 (pregame, live, final).
- **`lifecycle-*-390.jpg`:** phone at 390.
- **Every PR's CI:**
  - `mobilefitcheck` measures names, venue and halftime fit, and page overflow, at 320, 375, 390, 768 and 1280;
  - `visualcheck` fails any horizontal overflow at its widths (320, 375, 390, 1280);
  - `headerfitcheck` covers the desktop header and its switch back to the bottom nav.

## 8. Lifecycle evidence

- **`lifecycle-home-390.jpg`, `lifecycle-game-390.jpg`:** all 14 states.
  - Pregame: far, eve, game day, near kickoff, night.
  - In game: live at night, live, halftime, overtime, delayed, suspended.
  - After: end of game, final win, final loss.
- The fixture game is at Gillette Stadium, which has no photo, so these show the stand-in. Real venues are in `venues-390.jpg`.

## 9. Team configuration and asset fallbacks

- **`teams-390.jpg`:** Ohio State, Texas Tech, Oregon, UCLA, Navy and UConn in Team Style, and Ohio State in Suite Style.
- **`venues-390.jpg`:** Notre Dame at home by day and live at night, Notre Dame at Ohio Stadium, and the stand-in for an unknown venue.
- **Every PR that touches the app, from #285 on:** 12 colour-extreme teams render Home and Game in the real app (`teamcheck`, `tools/teamsets/extremes.txt`). `tools/select-checks.js` skips it on docs-only PRs such as #301.
- **All 138 teams** run after look-changing merges and on Thursdays in season (`teams.yml`).
- **`herocontrastcheck`:** every word on every stage at WCAG AA for 138 teams, over the real photos by day and night.
- **Fallbacks:**
  - a venue with no photo gets the stand-in;
  - a photo that fails to load is removed (#299), and the stage's own ground remains;
  - a missing team mark shows the team's initials.

## 10. Known limitations and deviations

- **New TeamOS fields and functions.** Brief §9 says no new TeamOS data contracts or fields. The redesign added fields and functions; none changed an existing shape:
  - `Game.indoor` and `Weather.observed`, which weather effects (§6.2) need to know a roof and a real observation;
  - `endOfGame()`, for §4.2's End of Game state;
  - venue choice (`teamos/art.js`);
  - the opponent-availability lookups, which David approved in 0049.
- **Seven home stadiums have no photo** and use the stand-in: Fresno State, Georgia State and Miami (OH) have none on Commons; Sam Houston, Kansas State, Arkansas State and Kent State have only unusable ones (#287, #289).
- **90 venues have no night photo** and use their day photo at night.
- **No helmets** (0046). The reference boards' helmets were not built.
- **Opponent news is not on Home.** The wire shows our team only. Opponent items are on hold until David chooses a section or a toggle (2026-11-27).
- **Conference Standing is absent for independents** such as Notre Dame; nothing is invented.
- **The supporting column is desktop only**, per spec §5.2. On phone, its content is one tap away in Around.
- **Real team marks are not in these pictures.** The logo host is blocked in this environment, so marks render as initials here. CI renders the real ones.
- **Not tested here:**
  - real devices: all pictures and checks are Chromium through Playwright, though David reviewed on his iPhone throughout;
  - a live game in progress: the states are the normalized Game set by the harness;
  - rain or snow during a real game: there has been none since #302 merged.

## 11. Postgame logic and TeamOS contracts

- `TeamOS.game.hero`, `recentFinal`, `lifecycle`, the postgame transition and the ESPN adapter's existing behaviour are unchanged. `gamecheck`, `homegamecheck`, `postseasoncheck` and `livecheck` check this, and all pass.
- The TeamOS additions in §10 are new functions or optional fields. No existing contract changed shape, and `adaptercheck` pins the public API.

## 12. Branch, commits and PRs

- **Merged to `main`:**
  - #273, #275–#292, #294 and #299–#303, as merge commits. `main` was at `52674b6` when this report was written.
  - New visual direction was merged only by David (0039).
- **This report:** branch `docs/redesign-closeout`.

## Test results

- **Full local suite** (`node tools/run-checks.js --all` on `main` at `52674b6`, 2026-12-04, Chromium via Playwright): **87 of 87 passed** in 2,623 s. It includes:
  - `herocontrastcheck`: 138 teams, every stage at WCAG AA;
  - `teamcheck`: Home and Game for every team in the real app;
  - `homegamecheck`, `gamecheck`, `livecheck`, `postseasoncheck`, `adaptercheck`, `artcheck`, `rulescheck` and `weekscheck`.
- **CI on `main` after #302 (`769c971`):** Checks and All teams green.
- **The PRs' own CI:** green on every merged head except #294, #299 and #300. Those were merged on full local runs while GitHub Actions ran nothing (from 2026-11-28, during the account flag), and `main` was green once Actions resumed (`3eada00`). The before/after change sheet ran on every PR from #283 on.
