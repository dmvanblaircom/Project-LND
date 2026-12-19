# 0056: One scoreboard on Home and Game

**Status:** Decided by David on 2026-12-19. Because this is a visual change (0039), it ships on his merge.
- **His report** (two screenshots of BYU vs Indiana, live): "These hero layouts are pretty jarringly different. when you click view game it takes you to the game tab but the difference almost feels like a totally different app."
- **His choice**, out of Home's row, Game's stack, or keeping both and aligning the details: "Home's row on both".

## What was there

The two screens drew the same game in two different shapes:
- **Home's stage** (`Suite.scoreboard.stage`) puts the LIVE badge at the top, then the round, then one row: logo, score, clock, score, logo. The names sit under the logos, with "BYU BALL" under the row, then weather and TV pills.
- **Game's header** (its own markup in `suite/game.js`) put the round at the top. Each team was stacked as logo, score, name and record, with the badge and clock in the middle column and a weather and odds panel underneath.

The shared component already had a `game` variant, but Game's header never used it. The two had been patched separately ever since: the badge in 2026-11, the names in 2026-12-06, the football in 2026-12-06, and the shades in 0052.

## Decision

Game's header is Home's stage. `suite/game.js` draws `Suite.scoreboard.stage(..., { variant: "game" })`, so both screens put these in the same places:
- the badge
- the round or bowl
- the scoreboard row
- the down and distance
- whose ball it is
- the trophy line
- the countdown
- the kickoff and venue lines

Tapping View Game leaves the scoreboard where it was. Game adds three things:
- **Records** under the names, live and final. Home leaves them off once there's a score.
- **The conditions strip** under the stage: the weather with its wind, the line before and during the game, and the network while the game is on. Home shows these as small pills.
- **Possession from the game's summary** when the league's live state doesn't say who has the ball. Only Game loads the summary.

Its own lines also stay: "Next game not scheduled" (0053) over the badge, and the weather effects (brief §6.2) over the photograph.

### What changes on Game
- Before kickoff, the opponent's name no longer stands large in the middle, and the day/hour/minute countdown cells are gone. Game shows Home's matchup ("vs" between the two teams) and Home's countdown instead.
- "Home vs" / "Away at" over a pre-game matchup becomes Home's "vs" / "at" between the teams. A Playoff game on campus still reads "vs" (Codex, #318).
- The down and distance is Home's line ("2nd & 10 at PUR 28" with a football), plus "ND BALL" under it.

## Checks

These now read the shared scoreboard on Game rather than Game's old classes:
- `tools/suitecheck.js`
- `tools/namecheck.js`
- `tools/mobilefitcheck.js`
- `tools/teamfontcheck.js`
- `tools/visualcheck.js`
- `tools/sweep.js`

`tools/teamfontcheck.js` also replaces its opponent-title and countdown-cell checks with checks that both names and the countdown fit.

`tools/gameheadcheck.js` measures 30 headers per row instead of 18. Notre Dame's 140 venues ran past the 16,000px capture, and the last rows read as white on white. Any header past the capture now fails the check instead of passing unmeasured.
