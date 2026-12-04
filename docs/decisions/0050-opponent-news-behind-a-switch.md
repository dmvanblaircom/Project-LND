# 0050: The opponent's news is behind a switch in Latest News

**Status:** Decided by David, 2026-12-04 ("make it within the same section but make a toggle to view their articles"). Earlier, on 2026-11-27, he had held it: "it needs its own section or maybe a toggle but not mixed in with your teams".

## Decision

- **Home's Latest News gets a switch** in game week. It reads, for example, ND | MSU.
  - Ours shows by default.
  - The opponent's stories show on a tap.
  - The two lists are never mixed.
- **The opponent is this week's.** It follows the same game-week rule as Availability, Matchup and Stats (`gameWeekGame`). Outside game week there is no switch.
- **Their stories come from two sources:**
  - their ESPN feed, read by their own ESPN id;
  - their beat-news snapshot (`data/<id>/news.json`), only when the file is stamped with their id. This is decision 0049's rule: a team never shows another's file as its own.
  - An opponent outside the registry (FCS) gets its ESPN feed alone.
- **Read only on a tap.** Fans who never use the switch cost nothing. Their side then re-reads at most every 30 minutes, like ours.
- **The wire stays ours.** View All is ours too, and their side keeps the link's room hidden so the switch does not move under the finger.
- **When their stories fail to load, their side says so.** Ours are untouched.

## Consequences

- `tools/oppnewscheck.js` covers, in the real app:
  - the switch and its default;
  - no request before the tap;
  - their stories with none of ours;
  - their ESPN feed alone;
  - the failure message;
  - focus and position held across the redraw.
- `tools/lib/stage.js` takes `opts.now`, to open the fixtures in another week.
