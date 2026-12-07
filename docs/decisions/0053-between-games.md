# 0053: Between games: where the season stands

**Status:** Decided by David, 2026-12-07.
- What prompted it: Game showed only "No game to show right now." between ND's last game and its postseason. David: "I don't like this view. Feels very incomplete".
- His follow-up: "Something that doesn't just say 'not scheduled' when they are in the playoff... There are a bunch of mini intermediate states on this period that we need to assess."
- His answers: last game plus a line; "Season complete · 4–8" under the bowl line; name a TBD playoff opponent everywhere; one PR.

## Decision

- **Game never goes blank once the season has started.** When nothing is listed to come on the team's own schedule, Game shows the last game played as it stood after the final: the score on the stadium photo, Box Score, Plays and Stats. One line above the matchup says where the season stands.
- **Home says the same line on its stage** in the one state where its season card steps aside: the team is in the postseason but its own schedule doesn't list the game yet. Home's season card (offseason proposal S2/S4) is unchanged otherwise.
- **The line, by state** (`TeamOS.season.between`, worded by `Suite.game.betweenLine`):

| State | Line |
|---|---|
| Regular season over, selection not made, 6+ wins | Awaiting bowl & Playoff selection · Sun, Dec 6 (the day from the league calendar while it is ahead) |
| Same, under 6 wins (`LEAGUE_PLAYOFF.bowlWins`) | Season complete · 4–8 |
| In the Playoff, next round not listed | CFP Quarterfinal · vs winner of Wake Forest–Miami |
| Same, against a quarterfinal not decided | CFP Semifinal · vs winner of Sugar Bowl (Texas–TBD) |
| Next round listed on the league board | CFP Quarterfinal · Rose Bowl · vs Oregon · Thu, Jan 1 |
| Picked for a bowl, not on our schedule yet | Pinstripe Bowl · vs Rutgers · Sun, Dec 27 |
| In, nothing more known | Next game to be announced |
| Selection made, team in nothing (not picked, or declined) | Season complete · 6–6 |
| Lost in the Playoff | Season over · Lost in the CFP Quarterfinal |
| Bowl played | Season complete · Won the Pinstripe Bowl / Lost the Pinstripe Bowl |
| Title won | National champions |

- **A TBD playoff opponent is named from the bracket everywhere the game shows (Home, Game, Schedule):**
  - first as "Winner of Wake Forest–Miami", with the short name "WF/MIA" and a mark reading TBD;
  - then as the team itself once that game is final.

## The bug this fixes

- `TeamOS.season.phase` read "the league's postseason is set" as "this team was not selected" whenever its own schedule listed no postseason game. A bye seed, or a bowl team whose schedule had not caught up, read "Season complete" on Home.
- The phase now takes `entered`. It is true when the league's board lists the team in a bowl or playoff game still to come, or when the team is a Playoff seed. Such a team is in the postseason, never "not selected".

## Where the facts come from

| Fact | Source |
|---|---|
| Selection, and where the team is headed | The league's postseason board: one request, hourly while waiting. Read for this already; it now keeps every bowl and playoff game (`TeamOS.espn.postseasonGames`). |
| The Playoff field and the next matchup | The committee's seeds and `TeamOS.bracket` (`next`, `opponentFor`). The bracket now keeps the matchup that feeds each side. |
| The bowl line, six wins | League data (`leagues/college-football.js`), not code |

No date, opponent or bowl is ever guessed. What the sources don't say, the line leaves out.

## Proof

- `tools/betweencheck.js`: every state above, the "entered" rule, the next matchup and the TBD naming, on a synthetic 12-team field.
- `tools/seasonovercheck.js`: the real app past the season with the league board answered three ways (not set; ND in a bowl not yet on its schedule; ND in nothing). Game shows the last final with the right line, and Home shows the same line.
