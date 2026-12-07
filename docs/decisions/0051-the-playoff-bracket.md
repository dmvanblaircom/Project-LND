# 0051: The College Football Playoff bracket

**Status:** Decided by David, 2026-12-06.
- His request: "I want to see the playoff bracket somewhere in suite now that CFP seeds have been picked."
- Placement: "Around tab + Home link".

## Decision

- **Around gets a Playoff view: Games | Rankings | Playoff** (`#top25/playoff`).
  - It shows every round: First Round, Quarterfinals, Semifinals and the National Championship.
  - Each matchup shows both seeds, the score once there is one, the winner, then when, where and on which channel.
  - The champion is named once the title game is final.
  - On a phone the rounds stack. In Around's desktop column each round shows two matchups per row. The layout follows the bracket's own width.
- **Home gets a Bracket quick action when the team is in the field**, with its seed ("No. 6 seed"). It opens the Playoff view. A team outside the field gets none, but the bracket is in Around for every fan.
- **Nothing is projected.**
  - The view and the action exist only once the committee has published its seedings (ESPN's "College Football Playoff Seedings", in the rankings payload).
  - Before Selection Day there is no Playoff view, and its address goes to Games.
  - A side not yet decided says which game decides it: "8/9 winner", then the bowl, "Rose Bowl winner". The model never guesses.

## Added 2026-12-06 (David: "make the cards clickable and open up a game info and match up screen", "order the cards by kickoff time")

- **Each round's cards are in kickoff order.** A matchup whose game is not listed yet follows, in the bracket's order.
- **A card with a listed game opens its sheet over the bracket** (`#top25/playoff/<event id>`). It is the same sheet as Around's Games, with two additions for a playoff game:
  - **Game info:** round and bowl, kickoff, TV, line, venue and the town (when the venue's name does not already carry it).
  - **Matchup:** seed, record, CFP ranking, points scored and allowed per game, yards allowed per game and turnover margin, side by side, with the better figure marked (`TeamOS.bracket.matchupRows`).
    - Points per game come from each team's schedule: two requests per team, kept for the session.
    - Yards and turnovers come from the league's season figures file, with no ESPN request.
    - A figure Suite does not have is left out, never shown as 0.
- Live and final games keep the sheet's scoring, score by quarter and leaders, with Game info and Matchup below.
- Closing the sheet returns to the bracket.

## How

| Piece | Where | What |
|---|---|---|
| Seeds | `TeamOS.espn.cfpSeeds` | The committee's 12, from the rankings payload. The seedings no longer count as a poll, so they can never stand in for the committee's top 25 in Rankings. |
| Games | `TeamOS.espn.playoffGames` | The league's postseason board, playoff games only. `LeagueGame` gains `stage` (the round and bowl, from ESPN's note) and `city`. Both are additions. |
| Format | `leagues/college-football.js`, `LEAGUE_PLAYOFF` | League data, not code: the pairings (8-9, 5-12, 7-10, 6-11; seeds 1-4 meet those winners; then 1/8/9 vs 4/5/12 and 2/7/10 vs 3/6/11). A format change is a change here. |
| Model | `TeamOS.bracket.build` | Seeds + games + format → rounds, matchups, winners, champion, the selected team's place. A matchup takes the game its known teams play. A side is known from its seed or from a final score. |
| View | `suite/top25.js` | The Playoff view. |
| Action | `suite/home.js` | The Bracket action. |

**Data reads:**
- The postseason board is read only on the Playoff view: every minute while a playoff game is live, otherwise every 30 minutes.
- From Home, the rankings are read in December and January only, at most hourly, so Home can show the seed.

## Consequences

- **`bracketcheck`:**
  - Builds the 2025-26 playoff from the real payloads and checks every score and winner through to Indiana's title.
  - Builds Selection Day (seeded, nothing played), the board failing, and before Selection Day.
  - In the real app, checks the Playoff tab, the view, the marked matchups and the Home action.
- **`adaptercheck`** checks the seeds, the playoff games and that the seedings never become a poll.
- **Known limit:** reloading the page on `#top25/playoff` lands on Games until the rankings have answered. The tab then appears. Home's Bracket action always opens it with the field known.
- Team marks render as initials in this environment. Real marks load in the app.
