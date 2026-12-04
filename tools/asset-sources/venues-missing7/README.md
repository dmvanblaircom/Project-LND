# Venue photos: the seven missing venues

Second, harder search for the seven teams whose Home screen still falls back to the blurred stand-in. Licences limited to CC0, public domain, CC BY and CC BY-SA. Each team folder holds the downloaded photo (if any) and a `SOURCES.json` with licence, credit line, viewpoint, the pixel rows where the field sits, and the closest misses with the reason each failed.

Nothing here is wired into the app yet.

## Found

| Team | Venue | Day/night | Aerial | Licence | Note |
|---|---|---|---|---|---|
| sam-houston | Elliott T. Bowers Stadium | day | no | CC BY 4.0 | Clear-sky empty bowl from the south-east corner (2014, Larry D. Moore), 1793x1195. Field rows ~740-1015; in a 16:9 crop the field is at 55-82% with the track at the bottom. 2014: check that the bowl hasn't changed. |
| kent-state | Dix Stadium | day | no | CC BY-SA 3.0 | Empty, no people, field-level view of the west stands and press box (2014), 3264x2448. Field rows ~1490-2080; best 16:9 crop puts it at 54-86%, slightly low because it is a field-level photo. |
| arkansas-state | Centennial Bank Stadium | day (golden hour) | no | CC BY-SA 4.0 | 2019 game, 2000x1126; field rows ~405-650 (36-58%). A stair railing covers the right 27%. **The clean crop (x 0-1440) is only 1440 px wide**, below the 1600 floor; nothing larger exists. |
| kansas-state | Bill Snyder Family Stadium | **night only** | yes | CC BY 4.0 | Drone over the full, lit bowl at the Aug 2025 stripe-out game, 2048x1152; field rows ~540-850. No qualifying day photo: the 2025 day shot has the railing across the field. |

### Nothing qualifies (closest misses in each `SOURCES.json`)

| Team | Venue | Why not |
|---|---|---|
| miami-oh | Yager Stadium | Commons has only 2003-2008 shots: an exterior view, a goalpost close-up with the field in the bottom 15%, and a 2003 night photo full of fans' hands. The one recent Flickr lead (Ken Lund, 2022, 5184 px) couldn't be viewed from this network. |
| georgia-state | Center Parc Stadium | The only post-2017 bowl photo is dusk at field level with players in front and the field at 72-90%. Flickr has only Georgia Dome-era and Turner Field baseball photos. |
| fresno-state | Valley Children's Stadium | Commons has a 2017 night team-entrance shot, a 1985 USFL photo, a 720 px panorama and 2008 tailgate photos. Ken Lund's 2017 night-game set on Flickr (4000 px, CC BY-SA 2.0) couldn't be viewed from here. |

## Flickr leads that could not be checked

Flickr search and photo pages load from this network, so each lead's licence and size were confirmed on its page, but `live.staticflickr.com` returns HTTP 403, so none of these could be viewed or downloaded. These are the best next steps:

- **kansas-state (day):** Tony Webster, 23 May 2025, 8587-9504 px, CC BY 2.0 / CC BY 4.0. Photos 54558381009, 54558529165, 54558741364 and 55006276713.
- **fresno-state:** Ken Lund, Fresno State vs BYU, 4 Nov 2017, 4000 px, CC BY-SA 2.0. Photos 26439761709, 26439768709 and 26439967799.
- **miami-oh:** Ken Lund, "Yager Stadium and Millett Hall", Oct 2022, 5184 px, CC BY-SA 2.0. Photo 52413722650.
- **sam-houston (night):** Elizabeth Albert, Sept 2010 night game, 3872 px, CC BY 2.0. Photo 4986484669.

## How this run worked (2026-12-04)

- Images were fetched through `commons.wikimedia.org/w/thumb.php?f=<file>&w=<native width>`. Each output matches the original's pixel size, but it may be re-encoded rather than the byte-identical original, because `upload.wikimedia.org` rate-limits this network.
- The Commons API calls were spaced 2 s apart, with backoff on 429s.
- Searches covered every venue name and each team's football category, including game subcategories, plus licence-filtered Flickr searches (CC BY, CC BY-SA, CC0, PDM, no known copyright, US Gov).
