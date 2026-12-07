# 0052: The stage shades the words, not the photograph

**Status:** Proposed 2026-12-07, for David's decision (a visual change: 0039).
- His request: "I want to be able to see more of the hero image. The tint over it makes it hard to tell which stadium is actually being shown.. how can we do that but not degrade the visibility of the other info presented. It needs to work across all 138 teams, neutral sites, night and day games, etc"

## What was there

The stadium photograph sat under tints that covered the whole frame. They kept every word at WCAG AA (0041), but also hid the stadium:
- **Home's stage:** the photo was dimmed to 86% by day. From a quarter of the way down it darkened toward 86% of the team's abyss colour, and a 76% plate sat behind the scoreboard.
- **Game's header:** an even veil of 62% at the top, rising to 80% at the bottom, over the whole photograph.

## Decision

- **The photograph stays clear.**
  - Photos are no longer dimmed, by day or night.
  - Home has a light veil: 40% under the header, falling to 12% within 4rem. Its fade into the abyss starts just past halfway down the photo, not at a quarter.
  - Game's veil is 12%, rising to 50% toward the tabs.
- **Each group of words carries its own shade.** Every group that sits on the photograph has a soft shade, feathered 3rem past its box and following that box. The shade is the team's abyss at 50% over a 30% layer of black, so a team with a light, warm abyss such as Texas gets as dark a ground as everyone else:
  - the names, the scores, the clock, the series line, the possession line, the trophy line, the kickoff, the venue and the countdown;
  - on Game, each team column, the centre column and the weather and line.

  The stadium shows around and between the words.
- **Marks keep the photograph behind them.**
  - Each team's shade starts under its mark.
  - The initials shown before a logo loads get their own 74% ground.
- **Pills keep their solid grounds** (0041). Game's down and distance and its countdown get the same 88% ground.
- **On Game's photo header, small words take the header's ink:** the rank and the trophy line. This matches the fix Home's board got on 2026-11-26.
  - In the team's accent colour they fell below AA over bright stands for Notre Dame, Memphis and Suite Style.
  - This was already true on main, under the old veil: `gameheadcheck` found 239 failures there.
- **Same rules for every team and venue.**
  - The colour is each team's own abyss, so Team Style and Suite Style both work with no conditional.
  - Home, away, neutral site, the stand-in, day and night all follow the same rules.

## Proof

- `tools/herocontrastcheck.js`: every word on every stage at AA for all 138 teams, in both styles.
  - It covers day and night, pregame, live and final, and the desktop width.
  - The 12 colour-extreme teams and Suite Style are drawn over every venue photograph.
- `tools/gameheadcheck.js` (new): Game's real header over every venue photo by day, pregame and live with down and distance, for Texas, Notre Dame, Alabama, Memphis and Suite Style. Every word is at AA.
  - The existing check drew only the scoreboard's Game variant, never this header.
- The auditor removes text shadows before it measures. The shade is a real ground behind the words, not a glow on the letters.
- Before and after pictures are on the PR.

## Rejected

- **A glow (text-shadow) on the letters alone:** it can't be measured as a ground, and it reads as a halo over bright day photos.
- **One large plate behind the whole scoreboard:** that is what hid the stadium.
