/* Wyoming - Phase 4a, the American, the Mountain West and the Pac-12 (David,
   2026-10-29). Same shape as teams/indiana.js; nothing else changed.

   From GitHub's network on 2026-10-29: ESPN team 2751, its home field as
   ESPN's schedule spells it (War Memorial Stadium), and the beat feeds below
   (probe-feeds.yml). Approved with the phase's review sheet. */

var TEAM_CONFIG = {

  team: {
    id:           "wyoming",
    name:         "Wyoming",
    abbreviation: "WYO",
    sport:        "football",
    league:       "college-football",
    timeZone:     "America/Denver",

    venue: {
      name: "War Memorial Stadium",
      lat:  41.3117,
      lon: -105.5683
    }
  },

  sources: {
    official: {
      // The weekly depth chart: a page of the program's own game notes
      // (F4a survey, 2026-12-12; approved by David the same day). Read by
      // tools/producers/notes_depth.py through official_depth.py.
      depthNotes: "https://gowyo.com/sports/2023/8/28/2023-wyoming-football-game-notes",
      depthChartLabel: "gowyo.com"
    },
    espn: {
      teamId: "2751",
      broadcastFallback: []
    },

    // The Mountain West publishes no availability reports that HD
    // Intelligence carries or that could be found on themw.com (2026-10-29),
    // so none are shown.

    // Beat writers, read by the Action server-side; each answered from
    // GitHub's network on 2026-10-29.
    // The Branding Iron is the student paper; its feed is every topic, so only
    // stories that say football stay (2026-10-29). Not used: On SI has no
    // Wyoming site (404), On3's feed carries only national stories, 7220
    // Sports mixes in Buffalo Bills news no filter can tell apart, and
    // WyoSports is mostly high school.
    beatFeeds: [
      { name: "Wyoming Athletics", feed: "https://gowyo.com/rss?path=football", site: "https://gowyo.com/sports/football", logo: "https://gowyo.com/favicon.ico" },
      { name: "The Branding Iron", feed: "https://www.uwbrandingiron.com/?feed=rss2", site: "https://www.uwbrandingiron.com/", sportsSection: true }
    ]
  },

  series: [
    { match: /^colorado state( rams)?$/i, name: "Bronze Boot", kind: "trophy" },
    { match: /^hawai'?i( rainbow warriors)?$/i, name: "Paniolo Trophy", kind: "trophy" }
  ],

  links: {
    // Where the program posts its game notes (Game links to it; David,
    // 2026-10-30): its notes page, which carries this season's notes
    // (checked from GitHub's network that day).
    gameNotes: { url: "https://gowyo.com/sports/2023/8/28/2023-wyoming-football-game-notes", label: "gowyo.com", kind: "index" },
    // The Mountain West's availability reports, which Suite cannot read (its
    // viewer answers only a browser): Roster links the page instead
    // (David, 2026-10-30).
    availability: { url: "https://themw.com/sports/2026/8/21/football_reports.aspx", label: "TheMW.com", conference: "Mountain West" },
    roster: { url: "https://gowyo.com/sports/football/roster", label: "gowyo.com" }
  },

  // Wyoming inside Suite: Brown, Gold (ESPN's), every text pair checked at
  // 4.5:1 (tools/teamidentitycheck.js).
  identity: {
    programLabel: "WYOMING FOOTBALL",

    colors: {
      accent:         "#FFC425",
      accentText:     "#FFC425",
      accentOnLight:  "#492F24",
      accentInk:      "#492F24",
      accentSoft:     "#FFDF87",
      accentTint:     "#FFF4D8",
      accentTintSoft: "#FFFAEE",
      focus:          "#FFFFFF",
      surface:        "#492F24",
      surfaceDeep:    "#35221A",
      surfaceAbyss:   "#1F140F",
      surfaceRaise:   "#5B443A"
    },

    // The Group of Five read in Suite's own faces (David's plan for the FBS
    // build-out); the school's colours carry its identity.
    fonts: {
      ui:       "'Instrument Sans',system-ui,-apple-system,sans-serif",
      display:  "'Instrument Display',sans-serif"
    }
  },

  // What .github/workflows/odds.yml commits for Wyoming, each because a
  // source exists for it.
  // The depth chart on the field (TeamOS.depthField): the structure each
  // unit lines up in, and where its chart's own spot names go (F4a, 2026-12-12).
  depthField: {
    offense: { formation: "spread-11", map: { te: "Y#1" } },
    defense: { formation: "4-2-5", map: { "dt-l": "NT#1", "dt-r": "DT#1", nb: "NB#1", "s-b": "S#1", "s-f": "S#2" } }
  },

  snapshots: {
    depth:        { file: "data/wyoming/depth.json", history: "data/wyoming/depth-history.json", label: "gowyo.com" },
    beatNews:     { file: "data/wyoming/news.json" },
    recruits:     { file: "data/wyoming/recruits.json", label: "ESPN recruiting" }
  }
};
