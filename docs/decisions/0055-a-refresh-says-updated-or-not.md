# 0055 — A refresh says updated or not

Date: 2026-12-14. Decided by David.

## Decision

David: "The app should just say updated or not updated and make the decision for what's needed to be updated behind the scenes. Partly updated reads as something broke, not that everything happened as intended and necessary items were updated."

A refresh (pull to refresh, or Settings' Refresh Data) reports one of two outcomes:

- **Updated:** everything the screen the fan is on is about came back fresh. On a pull, the gap just closes. Screen readers hear "Data refreshed." Settings shows "Refreshed at 5:53 PM."
- **Not updated:** something that screen shows is still the last copy. On a pull, the gap says "Couldn't update" for a moment. Screen readers and Settings get "Couldn't refresh. Showing the last data this device saw."

There is no "partly updated."

## What each screen is about (`REFRESH_NEEDS` in `app.js`)

| Screen | Must come back fresh |
|---|---|
| Home | team status, schedule, scores |
| Game | schedule, the game's summary, scores |
| Schedule | schedule, the open game's summary |
| Around | scores, rankings |
| Season Outlook | ratings, schedule |
| Roster | roster, depth chart, availability |
| News | news |
| Stats | team and player stats |
| anything else (Settings, More) | team status, schedule |

A source that only feeds another screen still refreshes, quietly. If it misses, that screen's own "may be outdated" line says so when the fan gets there.

## Replaces

The partial outcome of the October refresh design ("Some data refreshed. N sources couldn't be reached"), and the "Partly updated" label added in #321.

## Checks

- `tools/pullcheck.js`: on Game, a failed summary reads "Couldn't update"; failed news reads "Updated."
- `tools/moreflowcheck.js`: on Settings, other sources missing still reads "Data refreshed."
- `tools/notescheck.js`: reads each source's outcome from `window.__refreshOutcomes`, which the words no longer carry.
- `tools/appreviewcheck.js`: a refresh that throws still ends, and says it could not refresh.
