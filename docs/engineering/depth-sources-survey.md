# Depth chart sources: survey of all 138 teams (F4a)

David, 2026-12-11: "let's queue up finding a depth chart source for each team". The survey ran on 2026-12-12 from GitHub's network, using `tools/depth_survey.py` through the notes survey workflow with depth = true. School sites and ESPN can't be reached from Claude's sessions.

## Method

For every team in `teams/`, the survey checked three places:

1. **ESPN's core API** depth chart for the team, at three addresses.
2. **The school's own site:** links labelled "depth chart" or "two-deep" on its football page, roster page and game notes page.
3. **The newest game notes PDF:** whether one of its pages is a depth chart. A page counts when it says "depth chart" or "two-deep" and at least 12 of its lines start with a position.
4. **A deeper pass for teams where nothing turned up.** It read the links the page's scripts write into its data, followed the site's own "Game Notes" page from its menu, opened the PDF behind wrapper pages, skipped postgame documents, and checked the newest five pregame candidates. A team whose newest documents had no chart is recorded as unresolved, not as having none.
5. **A platform probe of the 67 schedule pages it couldn't read.** About 51 run on SIDEARM's newer platform and 16 on WMT's.

## Findings

- **ESPN carries no college depth charts.** It answers for every team, but every chart is empty. A single adapter for all teams is ruled out.
- **The common official source is the weekly game notes PDF**, the same family as Notre Dame's chart. In those notes the chart is one page with the offense and defense two-deep.
- **Few schools keep a current depth chart page.** Most "Depth Chart" links point to weekly PDFs.
- **Big programs often publish nothing.** Texas, Michigan, Penn State, Oregon, Miami and others publish notes with no chart in them.

## The list

Counts are of the 138 teams. Notre Dame already has its source (its media index). Ohio State waits on Ourlads.

### A. Chart inside the team's own game notes: 32, confirmed

Air Force, Akron, Alabama, Auburn, Baylor, Central Michigan, Florida Atlantic, FIU, Georgia, Houston, Iowa, Iowa State, Louisiana, Marshall, UMass, Memphis, Missouri State, Navy, Nevada, North Texas, Ohio, Rice, Sam Houston, SMU, Southern Miss, Temple, Texas Tech, Troy, Tulane, UCF, UTSA, West Virginia.

- **Format:** one PDF page per game, offense and defense, a starter and a backup at each spot. Layouts vary by school.
- **Cadence:** weekly in season, posted 2–5 days before kickoff.
- **Note:** for Nevada and UCF, the newest document found was from an earlier season. The layout is confirmed; the current-season link still needs finding.

### B. A separate depth chart PDF or page on the school's site: 9

| Team | What | Cadence |
|---|---|---|
| Arizona | "Depth Chart Game N vs X" PDF per game (seen through game 3). Its page also hosts opponents' charts: the newest "depth chart" there, 2026-11-25, is Arizona State's | weekly |
| Baylor | "Depth Chart" PDF (also in its notes) | weekly |
| Coastal Carolina | "2-Deep" / "Depth Chart" PDF per game (newest 2026-11-24, confirmed) | weekly |
| Iowa State | "Depth Chart - GmN" PDF (also in its notes) | weekly |
| Liberty | game notes "(Depth Chart)" PDF per game | weekly |
| Navy | "2026 Navy FB Depth Chart" PDF (April), plus its notes | spring, then weekly |
| South Carolina | "week-N-depth-chart" PDF | weekly |
| Wyoming | "Wyoming Depth Chart vs. X" PDF | weekly |
| USC | "official depth chart" page on the roster | a page, possibly kept current: to verify |

- **Georgia Tech** has a "game notes and depth charts" page. Its schedule page answered 404 to the survey, so this is to verify.
- **Vanderbilt** has a "game notes and depth charts" archive page. The deeper pass found a chart in archived 2019 notes; current notes are to verify.
- **Virginia Tech** links "Depth Chart" to its media portal, which may need a login.
- **Minnesota** links depth chart PDFs from 2019 only, so it's stale.

### C. Notes mention a depth chart, but its layout wasn't read: 9

Colorado, Liberty, Pittsburgh, San Diego State, South Carolina, UAB, UL Monroe, Wisconsin, Wyoming.

The page says "depth chart" but fewer than 12 lines start with a position; probably a table that extracts in columns. Each needs a look at the page.

### D. Notes read, no chart in them: 30

App State, Arizona (but see B), Boise State, Cincinnati, Coastal Carolina (but see B), Delaware, Fresno State, Georgia State, Jacksonville State, James Madison, Kentucky, Louisiana Tech, Miami, Michigan, Michigan State, Minnesota, Mississippi State, Missouri, Nebraska, Oregon, Penn State, Purdue, South Alabama, South Florida, Texas, Toledo, UTEP, Virginia Tech, Washington State, Western Kentucky.

- **Wrong document:** for some of these the newest document was postgame notes or the conference's notes, not the team's pregame notes. That applies to Arizona, Boise State, Coastal Carolina, South Alabama, UTEP and Western Kentucky.
- **No readable text:** some PDFs came back with no text a reader could use, likely images. That applies to Cincinnati, Michigan, Missouri, Nebraska, Purdue and Washington State.
- A "none" here is likely but not proven.

### E. No notes document reachable: 67

Arizona State, Arkansas, Arkansas State, Army, Ball State, Boston College, Bowling Green, Buffalo, BYU, California, Charlotte, Clemson, Colorado State, Duke, East Carolina, Eastern Michigan, Florida, Florida State, Georgia Southern, Georgia Tech, Hawaii, Illinois, Indiana, Kansas, Kansas State, Kennesaw State, Kent State, Louisville, LSU, Maryland, Miami (OH), Middle Tennessee, NC State, New Mexico, New Mexico State, North Carolina, North Dakota State, Northern Illinois, Northwestern, Notre Dame (has its source), Ohio State (Ourlads), Oklahoma, Oklahoma State, Old Dominion, Ole Miss, Oregon State, Rutgers, Sacramento State, San José State, Stanford, Syracuse, TCU, Tennessee, Texas A&M, Texas State, Tulsa, UCLA, UConn, UNLV, USC (but see B), Utah, Utah State, Vanderbilt (but see B), Virginia, Wake Forest, Washington, Western Michigan.

- **Why:** their schedule pages load each game's documents from a separate data feed after the page opens. Neither the page's links nor its source carry them.
- **Buffalo and Mississippi State** are here because the survey's first hits were their opponents' notes. The deeper pass found a chart in Mississippi State's 2015 notes; current notes are unresolved.
- **The deeper pass settled none of the rest.** With the season over, their schedule pages list postgame notes and box scores, not the pregame notes a chart would be in. Florida, Florida State and Middle Tennessee had early-season pregame notes with no chart in them.
- **To settle them:** look again when weekly notes are current (August), or check each school by hand.

## What it means

- **Coverage:** about 40 teams have a confirmed official chart today, groups A and B combined. Group C could add up to 9 more.
- **Building:** a reader for the "chart page in the notes PDF" family, generalised from Notre Dame's (`tools/producers/twodeep.py`), would cover most of them, one layout family at a time behind a check, as F4 does for the notes.
- **Unknowns:** the 67 teams in group E are unresolved, not "none". The automated survey has done what it can from pages that only list postgame documents. A rerun in August, when weekly notes are current, is the cheapest way to settle them: `tools/depth_survey.py` with `--deep`.
- **Timing:** charts stop after the bowls until August, though a few programs post a spring chart (Navy, April). Readers can be built and checked now on this season's PDFs.
- **Each source is David's call** before anything is read into the app.
