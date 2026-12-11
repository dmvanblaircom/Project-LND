/* Notre Dame - the team this Suite is built around.

   Everything the page knows about the team itself lives here, so that
   app.js contains no Notre Dame: it renders whatever team this file
   describes. A second team is a second file in this folder with the same
   shape; the page's boot script loads the one this browser chose
   (?team=, then the saved choice: decision 0013).

   Seven sections, each owned by a different layer (docs/04_TEAM_CONFIG.md):

     team     the Team domain object. Provider-neutral: nothing in it names
              ESPN or anyone else. app.js gets it through
              TeamOS.createTeam(), which validates and freezes it.
     sources  how each outside feed identifies this team, any patches for
              gaps in a feed, its official sources and its beat feeds. Read
              by the TeamOS adapters and the Action's producers.
     series   trophy, rivalry and event names, matched by opponent name;
              TeamOS.espn puts them on the normalized Game.
     history  the program's official all-time record entering the season,
              as its own game notes give it; TeamOS.milestones adds the
              season's results (the countdown to a round number of wins).
     links    the team's own pages, for the official word.
     identity how the team is presented inside Suite: colours, type and
              labels. Read through TeamOS.identity.
     snapshots
              the team-data files the Action writes for this team, by
              kind. A team that has no source for a kind leaves it out and
              the Suite shows that kind as unavailable rather than reading
              another team's file. Read through TeamOS.snapshots.

   Only what the application actually uses today is here. Add a field when
   the application needs it, not before. */

var TEAM_CONFIG = {

  team: {
    id:           "notre-dame",
    name:         "Notre Dame",
    abbreviation: "ND",
    sport:        "football",
    league:       "college-football",
    timeZone:     "America/New_York",   // the local calendar for team policies

    // The home field, as ESPN spells it, with its coordinates. app.js
    // matches the name case-insensitively to decide when a listed home game
    // is really a neutral site, and uses the coordinates directly for the
    // kickoff forecast because Open-Meteo's geocoder does not know zip 46556.
    venue: {
      name: "Notre Dame Stadium",
      lat:  41.6984,
      lon: -86.2339
    }
  },

  sources: {
    espn: {
      // ESPN's id for the team. Kept as a string: ESPN's payloads carry the
      // id as either, and app.js compares with String().
      teamId: "87",

      // Broadcasts ESPN has not published yet, by opponent. Consulted ONLY
      // when ESPN returns nothing for that game, so an entry can never
      // contradict the feed and disappears on its own once the feed
      // catches up.
      broadcastFallback: [
        [/purdue/i, "Peacock"]        // 2026-09-26, announced 9/14, absent from ESPN
      ]
    },

    // Official athletics source for the weekly two-deep. The producer reads
    // this declaration rather than owning a separate hard-coded source.
    official: {
      depthChartIndex: "https://fightingirish.com/news/2022/08/29/ndfbmedia",
      depthChartLabel: "FightingIrish.com",
      availabilityReportIndex: "https://fightingirish.com/news/2022/08/29/ndfbmedia",
      availabilityReportLabel: "FightingIrish.com",

      // Notre Dame's own policy (game notes, "AVAILABILITY UPDATES"): a
      // report Monday, an update Thursday, a final update about 60 minutes
      // before kickoff. tools/producers/freshness.py checks each game that
      // the update we hold is as new as this says one should be.
      // The final pregame update is posted on X only (David, 2026-09-30),
      // never in the game notes this source reads, so it is not expected
      // here: declaring it only raised an alert every game (issue #15).
      // publishWindow is when, Eastern, they are posted on those days: seen
      // between about 12:30 and 3 PM this season. The refresh checks on every
      // run inside it rather than every two hours (tools/producers/cadence.py),
      // so a report reaches Suite within half an hour (David, 2026-11-02).
      availabilityUpdates: {
        timeZone:           "America/New_York",
        daysBeforeKickoff:  [5, 2],  // Monday's report and Thursday's update, for a Saturday game
        publishWindow:      ["11:00", "18:00"]
      }
    },

    // Beat writers' RSS. Read server-side by the Action
    // (tools/producers/beat_news.py), because RSS sites send no CORS header.
    // `site` is where the producer looks for the feed when `feed` stops
    // answering, so a moved feed is found and named in the run's log.
    // Stories about another sport are left out by the producer; `paths` keeps
    // only the stories filed under this team's section of a site whose feed
    // also carries its national stories (On3; David, 2026-10-20).
    beatFeeds: [
      { name: "One Foot Down",       feed: "https://www.onefootdown.com/rss/current.xml",   site: "https://www.onefootdown.com/", logo: "https://platform.sbnation.com/wp-content/uploads/sites/2/team-logos/logo-onefootdown.png?w=180" },
      { name: "Slap the Sign",       feed: "https://slapthesign.com/feed/",                 site: "https://slapthesign.com/", logo: "https://images2.minutemediacdn.com/image/upload/c_fill,w_1440,ar_1:1,f_auto,q_auto,g_auto/shape/cover/sport/favicon_2-7584840191d9f13dce826391650b7201.ico" },
      { name: "UHND",                feed: "https://www.uhnd.com/feed/",                    site: "https://www.uhnd.com/" },
      { name: "NDNation",            feed: "https://ndnation.com/feed",                     site: "https://ndnation.com/", logo: "https://ndnation.com/wp-content/uploads/2018/05/cropped-ndn-192x192.png" },
      { name: "Blue & Gold",         feed: "https://www.on3.com/teams/notre-dame-fighting-irish/feed/", site: "https://www.on3.com/teams/notre-dame-fighting-irish/", paths: ["/teams/notre-dame-fighting-irish/"], logo: "https://on3static.com/static/on3/touch-icons/apple-touch-icon-180x180.png" },
      { name: "Notre Dame On SI",    feed: "https://www.si.com/college/notredame/feed",     site: "https://www.si.com/college/notredame", logo: "https://images2.minutemediacdn.com/image/upload/v1720431406/SI/ON_SI-Favicon_B_96x96_3.ico" }
    ]
  },

  // Trophy, rivalry and series names for the season's opponents, matched on
  // the opponent name because no public feed carries this. Sourced from the
  // team's own schedule release; the USC entry is dormant while that series
  // is paused. kind: "trophy" is played for, "rivalry" is a name with
  // nothing to win, "event" is a branded game (W21) - only a trophy gets the
  // trophy mark.
  series: [
    { match: /wisconsin/i,                  name: "Shamrock Series",           kind: "event" },
    { match: /michigan st/i,                name: "Megaphone Trophy",          kind: "trophy" },
    { match: /purdue/i,                     name: "Shillelagh Trophy",         kind: "trophy" },
    { match: /stanford/i,                   name: "Legends Trophy",            kind: "trophy" },
    { match: /navy|midshipmen/i,            name: "Rip Miller Trophy",         kind: "trophy" },
    { match: /boston college/i,            name: "Frank Leahy Memorial Bowl", kind: "trophy" },
    { match: /^usc$|southern cal|trojans/i, name: "Jeweled Shillelagh",        kind: "trophy" },
    { match: /northwestern/i,               name: "Lost Shillelagh",           kind: "trophy" }
  ],

  // The all-time record ENTERING this season, as the program's own game
  // notes count it. The Navy notes (Oct. 26, 2026) give 999-344-42 after a
  // 6-1 start, so 993-343-42 entering 2026. (The Oct. 5 and Oct. 15 notes
  // printed 342 losses in that line while their home, road and neutral
  // splits add to one more; the Navy notes' line and splits agree.) The
  // notes asterisk the record without saying why in their text: the NCAA
  // vacated 21 wins from 2012-13, and the program's count - the one that
  // makes Navy its 1,000th - appears to include them, so the card says whose
  // count it is rather than calling it official (David, 2026-10-26). Replace
  // it with next season's entering record when that season's first notes
  // publish; until then the countdown shows nothing (TeamOS.milestones).
  history: {
    record: { season: 2026, wins: 993, losses: 343, ties: 42,
              source: "Notre Dame’s game notes", asOf: "2026-10-26" }
  },

  // The team's own pages, where the app points readers for the official word.
  links: {
    // Where the program posts its game notes (Game links to it; David,
    // 2026-10-30): its schedule, where each game's notes are posted.
    gameNotes: { url: "https://fightingirish.com/sports/football/schedule", label: "fightingirish.com", kind: "schedule" },
    roster: { url: "https://fightingirish.com/sports/football/roster", label: "fightingirish.com" }
  },

  // How this team is presented inside Suite: its colours, type and labels. Read through TeamOS.identity, applied by paintIdentity() in
  // app.js. The installed product - its name, icons, manifest and share
  // card - is Suite's and is not declared here (decision 0024 §11).
  identity: {
    programLabel: "NOTRE DAME FOOTBALL",

    // Notre Dame Athletics navy and gold - the values fightingirish.com
    // uses. accent is the fill; accentText is the same gold because it
    // clears 6.65:1 on surfaceDeep, which a darker team colour would not.
    // The surface scale is the page itself: abyss at the gradient ends,
    // deep as the foundation, surface for cards and the header, raise for
    // hovers and insets.
    colors: {
      accent:         "#C99700",
      accentText:     "#C99700",
      accentOnLight:  "#876500",   // the gold as text on ivory/white: 4.91:1 / 5.40:1
      accentInk:      "#07192F",
      accentSoft:     "#D8B84F",
      accentTint:     "#FFE38A",
      accentTintSoft: "#FFF7D6",
      focus:          "#FFD966",

      surface:        "#0C2340",
      surfaceDeep:    "#07192F",
      surfaceAbyss:   "#061525",
      surfaceRaise:   "#143865"
    },

    // ui carries body copy, display the condensed athletic voice - the
    // Suite's own Instrument Sans family. Editorial type is the Suite's, not a team's.
    fonts: {
      ui:       "'Instrument Sans',system-ui,-apple-system,sans-serif",
      display:  "'Instrument Display',sans-serif"
    },
  },

  // The snapshots .github/workflows/odds.yml commits for this team. Each
  // is a capability the team has because a source exists for it: the
  // two-deep comes from Notre Dame's official FightingIrish.com media page,
  // the beat stories from the RSS feeds in sources.beatFeeds.
  // Every file lives in data/<team id>/, so a second team's can never collide
  // with these, and each is stamped with the team it belongs to
  // (docs/decisions/0008-snapshots-are-owned-by-declaration.md).
  snapshots: {
    depth:       { file: "data/notre-dame/depth.json", history: "data/notre-dame/depth-history.json", label: "FightingIrish.com" },
    // Its own snapshot, not a field of the depth chart: a different official
    // document, published on its own schedule, with its own date
    // (docs/decisions/0019).
    availability: { file: "data/notre-dame/availability.json", history: "data/notre-dame/availability-history.json", label: "FightingIrish.com" },
    // This week's facts from the same game notes: pronunciations, captains,
    // honors, the series and By the Numbers (tools/producers/gamenotes.py).
    notes:       { file: "data/notre-dame/notes.json", label: "FightingIrish.com" },
    beatNews:    { file: "data/notre-dame/news.json" },
    // The team's recruiting class, from ESPN (tools/producers/prospects.py;
    // David chose ESPN, 2026-10-03), refreshed once a day.
    recruits:    { file: "data/notre-dame/recruits.json", label: "ESPN recruiting" }
  },

  // The depth chart on the field (TeamOS.depthField; David, 2026-12-11):
  // each unit's standard structure, as the official chart's own order
  // describes it (WR, WR, LT..RT, TE, WR, QB, RB: 11 personnel, 2x2 with
  // the tight end attached; DE, DT, DT, DE, WILL, MIKE, NICKEL, two CB,
  // BOUND, FIELD: a 4-2-5 nickel). The chart says "WR" three times; who
  // plays X, the slot and Z is from beat reporting, not the school - David
  // chose it (2026-12-11; docs/design/depth-field/README.md, A1).
  depthField: {
    offense: { formation: "spread-11", map: { x: "WR#3", slot: "WR#2", z: "WR#1" } },
    defense: { formation: "4-2-5" }
  }
};
