# 0057: A way back from every story

**Status:** Decided by David on 2026-12-19. Because this is a visual change (0039), it ships on his merge.
- **His report:** "I've been having issues getting back to Suite after reading an article, especially when that article times out or reloads. How can I make sure there is always a path back to Suite while reading a news article".
- **What he sees:** stories open in iOS's sheet with Done, over the home-screen app.
- **His choice:** both of the fixes below.

## The limit

Suite can't put a button on another site's page. When iOS reloads Suite while a story is open over it, the app used to come back on Home, and the fan's place and story were gone.

## Decision

1. **A story opens in Suite first.** Tapping a story on Home (Latest News, The Wire, either side of the switch) or on News opens a sheet with:
   - the source
   - the photo
   - the headline
   - how long ago it was published
   - the story's own summary
   - **Read on \<source\>**, which opens the original
   - one line: "The story opens over Suite. Close it to come back here."

   Closing the original returns to the sheet, over the place the fan was. Close, the scrim and Escape close the sheet, and focus goes back to the story. A modified click (a new tab) still goes straight to the original.
2. **Suite keeps the fan's place.** When the app is left, Suite saves three things: the screen, the scroll, and the story that's open. A launch at the start address within **30 minutes** opens there again, with the story's sheet back. Three exceptions:
   - A launch after 30 minutes opens on Home as before.
   - Another team's saved place is ignored.
   - A link to somewhere in particular wins over the saved place.

   The scroll and the story are put back once the page can hold them, for up to 8 seconds. Nothing is put back once the fan touches, scrolls or types.

## Data

`NewsItem` gains `summary`:
- From ESPN, it's the article's `description`.
- From the beat feeds, it's the `summary` that `tools/producers/beat_news.py` already wrote.

The check that a NewsItem has exactly its documented fields (`tools/adaptercheck.js`) includes it.

The sheet is not a route. Location.hash stays the one route state (0023), and the saved place carries the open story.

## Checks

`tools/storycheck.js` (new, browser) covers:
- the sheet on Home and on News
- its button
- inert and focus
- Escape and Close
- the modified click
- the saved place
- the restore five minutes later: screen, scroll and story
- no restore after an hour, for another team, or under a deep link
