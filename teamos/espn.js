/* TeamOS - the ESPN adapter.

   Everything the platform knows about how ESPN shapes a college football
   team's schedule, roster, record and news, a game's summary, and the
   league's scoreboard and rankings, lives here and nowhere else. The
   adapter is a pure transformation: it is handed ESPN's JSON (and, for the
   schedule, the Team and the team config) and it returns domain objects. It
   never fetches, never touches the page, never reads application state.
   app.js owns the network, the cache-first paint, staleness and polling;
   this file owns the meaning of ESPN's keys.

     schedule JSON + Team + TEAM_CONFIG  ->  TeamOS.espn.schedule()    ->  Game[]
     roster JSON                         ->  TeamOS.espn.roster()      ->  RosterGroup[] of Player
     team JSON                           ->  TeamOS.espn.teamStatus()  ->  { rank, record }
     scoreboard JSON + TEAM_CONFIG       ->  TeamOS.espn.scoreboard()  ->  LeagueGame[]
     rankings JSON + TEAM_CONFIG         ->  TeamOS.espn.rankings()    ->  Poll[]
     kept weeks + TEAM_CONFIG            ->  TeamOS.espn.rankingsHistory() -> { ap, coaches, cfp: Week[] }
     summary JSON + Team + TEAM_CONFIG   ->  TeamOS.espn.gameDetail()  ->  GameDetail
     season stats JSON                   ->  TeamOS.espn.seasonStats() ->  SeasonStat[]
     news JSON                           ->  TeamOS.espn.news()        ->  NewsItem[]

   All of these are documented in docs/03_DOMAIN_MODEL.md. Game is written
   from the team's point of view - us/them, home/away, won - because that is
   what a team's Suite renders; LeagueGame is a neutral home/away game for
   league-wide views, and the two are deliberately distinct. Nothing in any
   of them names ESPN. */

var TeamOS = TeamOS || {};

TeamOS.espn = (function () {
  "use strict";

  var SITE = "https://site.api.espn.com/apis/site/v2/sports/football/college-football";

  // ESPN flags a placeholder kickoff with timeValid:false and files it at
  // midnight Eastern, which is 04:00Z or 05:00Z - so a midnight-UTC check
  // misses it and would also misread a real 8pm ET kickoff. Trust the flag
  // when it is there; the heuristic is only a fallback for feeds that omit it.
  function timeIsSet(iso, comp){
    if(comp && typeof comp.timeValid==="boolean") return comp.timeValid;
    var d=new Date(iso); return !(d.getUTCHours()===0&&d.getUTCMinutes()===0);
  }

  // ESPN files broadcasts inconsistently: TV networks usually land in
  // competition.broadcasts, but streaming-only outlets such as Peacock often
  // appear only in geoBroadcasts, or as a bare `broadcast` string. Read every
  // shape and merge them, rather than treating geoBroadcasts as a fallback -
  // a Peacock-exclusive game has nothing in broadcasts at all.
  function broadcast(comp){
    var out=[];
    function add(v){
      if(!v) return;
      v=String(v).trim();
      if(v && out.indexOf(v)===-1) out.push(v);
    }
    function scan(x){
      if(!x) return;
      // where to watch: a radio call sign ("ERADM") is not a place to watch
      if(/radio/i.test((x.type&&x.type.shortName)||"")) return;
      if(x.media){ add(x.media.shortName); add(x.media.callLetters); add(x.media.name); }
      if(Array.isArray(x.names)) x.names.forEach(add);
      add(x.shortName); add(x.callLetters); add(x.station); add(x.name);
    }
    (comp.broadcasts||[]).forEach(scan);
    (comp.geoBroadcasts||[]).forEach(scan);
    // ESPN's one-line summary ("ESPN/Disney+") repeats networks listed above;
    // it adds only a network nothing else named
    if(typeof comp.broadcast==="string"){
      var parts=comp.broadcast.split("/").map(function(p){ return p.trim(); }).filter(Boolean);
      if(!parts.every(function(p){ return out.indexOf(p)>-1; })) add(comp.broadcast);
    }
    // a couple of feeds hang it off the event's status block instead
    if(comp.status && typeof comp.status.broadcast==="string") add(comp.status.broadcast);
    return out.join(", ");
  }

  // The line and total, from whichever block ESPN put them in.
  // Odds are compact game metadata - the spread and the total - never a
  // betting product (decision 0025). Whoever set them is kept as provenance,
  // `provider`, exactly as the feed names it: ESPN's odds source has
  // changed before (ESPN BET, then DraftKings from December 2025), so no
  // sportsbook name is ever assumed in code. Null when the feed names none.
  function oddsOf(o){
    if(!o) return null;
    var line=o.details||(o.spread!=null?String(o.spread):null), total=o.overUnder!=null?o.overUnder:null;
    if(line==null && total==null) return null;
    var p=o.provider && (o.provider.displayName||o.provider.name);
    return { line:line, total:total, provider: p ? str(p) : null };
  }
  function odds(comp){
    return oddsOf((comp.odds&&comp.odds[0])||(comp.pickcenter&&comp.pickcenter[0]));
  }

  // ESPN does not always set neutralSite. A game where the team is the listed
  // home side but the venue is not its home field is a neutral site in
  // practice - Lambeau, Gillette, the Shamrock Series and so on.
  // Venues that are never a college team's home field. A stadium a college
  // team does play its home games in (Hard Rock - Miami, Raymond James -
  // USF, the Alamodome - UTSA, Allegiant - UNLV) is not on it: a road game
  // there is a road game, and ESPN marks the bowls played there neutral.
  var NEUTRAL_VENUES = /lambeau|gillette|metlife|m&t bank|soldier field|yankee stadium|aviva|at&t stadium|mercedes-benz|caesars superdome|camping world/i;

  // Case-insensitive match on the home field's name, the way ESPN spells it:
  // the venue starts with it, and an unqualified name is not another city's
  // stadium of that name. Missouri's "Memorial Stadium" is not "DKR-Texas
  // Memorial Stadium" or "Memorial Stadium (Norman, OK)"; Indiana's
  // "Memorial Stadium (Bloomington" is still "Memorial Stadium (Bloomington,
  // IN)" (Phase 2, 2026-10-28: no other team's match changed across 350
  // venue names in the fixtures).
  function homeField(name, venueName){
    var v=String(venueName||"").toLowerCase().trim(), n=String(name||"").toLowerCase().trim();
    if(!n || v.indexOf(n)!==0) return false;
    return v===n || n.indexOf("(")>-1 || v.slice(n.length).trim().charAt(0)!=="(";
  }
  function isHomeField(team, venueName){ return homeField(team.venue.name, venueName); }
  function isNeutral(team, comp, us){
    if(comp.neutralSite===true) return true;
    var v = comp.venue && comp.venue.fullName ? comp.venue.fullName : "";
    if(v === "") return false;
    // A pro or event venue is neutral no matter which side is listed as home.
    if(NEUTRAL_VENUES.test(v)) return true;
    // Listed at home but not actually at the home field.
    var listedHome = us ? us.homeAway==="home" : false;
    return listedHome && !isHomeField(team, v);
  }

  // Trophy, rivalry and series names, matched on the opponent's name against
  // the team config's `series` table. No public feed carries this. Each entry
  // says what it is (W21, David 2026-10-01): "trophy" (played for: the
  // Shillelagh), "rivalry" (a name, nothing to win: The Game) or "event" (a
  // branded game: the Shamrock Series). An older [pattern, name] entry reads
  // as a trophy.
  var SERIES_KINDS={ trophy:1, rivalry:1, event:1 };
  function seriesEntry(e){
    if(Array.isArray(e)) return { match:e[0], name:e[1], kind:"trophy" };
    return e && e.match ? { match:e.match, name:e.name, kind:SERIES_KINDS[e.kind] ? e.kind : null } : null;
  }
  function seriesOf(series, name){
    for(var i=0;i<(series||[]).length;i++){
      var e=seriesEntry(series[i]);
      if(e && e.match.test(name||"")) return e;
    }
    return null;
  }
  function seriesFor(series, name){
    var e=seriesOf(series, name); return e ? e.name : null;
  }

  // ESPN publishes kickoff times and broadcasts separately, and is slow on
  // streaming-only games because Peacock is not a TV network in their data
  // model. The config's fallback is consulted ONLY when ESPN returns nothing
  // for that game, so it can never contradict the feed and disappears on its
  // own once the feed catches up.
  function fallbackBroadcast(fallback, oppName){
    fallback = fallback || [];      // a team that declares none has none, not a crash (code review, 2026-11-09)
    for(var i=0;i<fallback.length;i++){
      if(fallback[i][0].test(oppName||"")) return fallback[i][1];
    }
    return "";
  }

  // One ESPN schedule event -> one Game, from the team's point of view.
  // ESPN writes a competitor's score as an object, a string or a number
  // depending on the endpoint. null only when there is genuinely none.
  function scoreOf(c){
    var s = c ? c.score : null;
    if (s == null) return null;
    if (typeof s === "object") {
      if (s.displayValue != null) return str(s.displayValue);
      if (s.value != null) return str(s.value);
      return null;
    }
    return str(s);
  }

  /* ---------- game status ----------
     ESPN's status -> the Suite's normalized one (decisions 0022 #5, 0024
     §14). ESPN's `state` alone cannot carry it: a postponed game and a final
     one are both "post", and a delay before kickoff and a lightning delay in
     the third quarter are both named DELAYED. So the type's NAME decides the
     status, and `hasStarted` records whether play has begun - which is what
     tells those two delays apart.

       status      scheduled | live | delayed | suspended | final |
                   postponed | canceled
       hasStarted  true once there has been play; never true for a game that
                   has only been scheduled, postponed or canceled before it
                   began
       period      the quarter, 0 before kickoff
       clock       the game clock as ESPN displays it, or ""

     The names are ESPN's documented STATUS_* values; anything unknown falls
     back to what `state` says, so a new ESPN name degrades to the old
     pre/in/post behaviour rather than to nonsense. */
  function gameStatus(stat){
    stat = stat || {};
    var t = stat.type || {};
    var name = String(t.name || "").toUpperCase(), state = t.state || "pre";
    var period = Number(stat.period) || 0;
    var status =
      /CANCEL/.test(name)   ? "canceled"  :
      /POSTPONE/.test(name) ? "postponed" :
      /SUSPEND/.test(name)  ? "suspended" :
      /DELAY/.test(name)    ? "delayed"   :
      (state === "post" || t.completed === true) ? "final" :
      state === "in"        ? "live"      : "scheduled";
    var started = status === "live" || status === "final" ||
                  ((status === "delayed" || status === "suspended") && (state === "in" || period > 0)) ||
                  ((status === "postponed" || status === "canceled") && period > 0);
    return { status: status, hasStarted: started, period: period, clock: str(stat.displayClock) };
  }

  // A quarter that has ended, as the fan should read it until the next
  // play (David, Oct 9-10, Iowa State-BYU: ESPN kept "15:00 - 1st" after
  // "End of 1st quarter."):
  //   end of the 1st -> "15:00 - 2nd";  end of the 3rd -> "15:00 - 4th";
  //   end of the 2nd -> "Halftime" until the 3rd starts;
  //   end of the 4th -> "Final", when the score is not tied (a tie is
  //   overtime: left as ESPN says).
  // A quarter has ended when ESPN's status says so (END_PERIOD) or its last
  // play is the quarter's end. A real start of a quarter ("15:00 - 1st" at
  // kickoff) has neither, and is left as it is.
  var ORD = ["", "1st", "2nd", "3rd", "4th"];
  function quarterBreak(stat, lastText, a, b){
    var t = (stat && stat.type) || {}, p = Number(stat && stat.period) || 0;
    if (t.state !== "in" || p < 1 || p > 4 || /HALFTIME/i.test(String(t.name || ""))) return null;
    var ended = /END_PERIOD/i.test(String(t.name || "")) ||
                new RegExp("^\\s*end of (the )?" + ORD[p] + " quarter", "i").test(String(lastText || ""));
    if (!ended) return null;
    if (p === 1 || p === 3) return { period: p + 1, clock: "15:00", detail: "15:00 - " + ORD[p + 1] };
    if (p === 2) return { period: 2, clock: "0:00", detail: "Halftime" };
    var x = Number(a), y = Number(b);
    if (a == null || b == null || a === "" || b === "" || isNaN(x) || isNaN(y) || x === y) return null;
    return { period: 4, clock: "0:00", detail: "Final", state: "post", status: "final" };
  }

  // A competitor's overall record, "3-0", from whichever shape the endpoint
  // uses: the schedule's record[] or the scoreboard's records[]. Absent is
  // null - an optional field the Suite leaves out (0022 #3).
  function recordOf(c){
    var list = c && (c.records || c.record);
    if (!Array.isArray(list) || !list.length) return null;
    var r = list.filter(function(x){ return /^(total|overall)$/i.test(x.type||x.name||""); })[0] || list[0];
    var v = r && (r.summary || r.displayValue);
    return v ? str(v) : null;
  }
  function idOf(t){ var id = t && t.id != null ? String(t.id) : ""; return /^[0-9]+$/.test(id) ? id : null; }

  // A game's stage, from ESPN's note on the competition - the only place a
  // bowl's or a playoff round's name is carried (real payloads, 2026-10-02,
  // tools/fixtures/espn-*-post-notes.json): "College Football Playoff
  // Quarterfinal at the Allstate Sugar Bowl - Rescheduled from Jan 1",
  // "Art of Sport LA Bowl". A sponsor's "Presented by ..." and a scheduling
  // aside are dropped; a bowl's own name is kept as published, sponsor and
  // all, because which words are the sponsor's is not ours to guess.
  //   kind      playoff | bowl | other (a conference title game, a series)
  //   round     First Round | Quarterfinal | Semifinal | National Championship
  //   bowl      the bowl it is played in or as, when there is one
  //   last      no game can follow it this season: a bowl, or the title game
  // null when ESPN carries no note.
  // ESPN wrote 2025's first round as "College Football Playoff First Round Game"
  // (tools/fixtures/espn-scoreboard-postboard-2025.json).
  var PLAYOFF_ROUND=/^College Football Playoff (First Round|Quarterfinal|Semifinal|National Championship)(?: Game)?(?: at the (.+))?$/i;
  var ROUND_NAME={ "first round":"First Round", quarterfinal:"Quarterfinal", semifinal:"Semifinal", "national championship":"National Championship" };
  function stageOf(comp){
    var h=((comp&&comp.notes)||[]).map(function(n){ return n && n.headline ? String(n.headline) : ""; }).filter(Boolean)[0];
    if(!h) return null;
    var t=h.replace(/\s+-\s+Rescheduled\b.*$/i,"").replace(/\s+Presented by\b.*$/i,"").trim();
    var m=PLAYOFF_ROUND.exec(t);
    if(m){
      var round=ROUND_NAME[m[1].toLowerCase()];
      return { kind:"playoff", round:round, bowl:m[2]||null, last:round==="National Championship", text:h };
    }
    if(/\bBowl\b/i.test(t)) return { kind:"bowl", round:null, bowl:t, last:true, text:h };
    return { kind:"other", round:null, bowl:null, last:false, text:h };
  }
  // ESPN's season type for one event: the schedule says it as seasonType,
  // the scoreboard as season.type.
  function isPostseason(ev){
    var t=(ev.seasonType&&ev.seasonType.type)!=null ? ev.seasonType.type : (ev.season&&ev.season.type);
    return Number(t)===POSTSEASON;
  }

  function game(ev, team, config){
    var teamId = config.sources.espn.teamId;
    var comp=(ev.competitions&&ev.competitions[0])||{}, cs=comp.competitors||[];
    var us=null,them=null;
    cs.forEach(function(c){ var id=c.id||(c.team&&c.team.id);
      if(String(id)===teamId) us=c; else them=c; });
    var st=(comp.status&&comp.status.type)||(ev.status&&ev.status.type)||{};
    var gs=gameStatus(comp.status||ev.status);
    var qb=quarterBreak(comp.status||ev.status, "", us&&us.score!=null?(us.score.value!=null?us.score.value:us.score):null,
                        them&&them.score!=null?(them.score.value!=null?them.score.value:them.score):null);
    var oppLong = them&&them.team ? (them.team.displayName||them.team.shortDisplayName) : "";
    return {
      id:ev.id, date:ev.date, timeSet:timeIsSet(ev.date, comp),
      home: us?us.homeAway==="home":true,
      neutral: isNeutral(team, comp, us),
      oppName: them&&them.team?programName(them.team):"opponent to be announced",
      oppRank: them&&them.curatedRank&&them.curatedRank.current<26?them.curatedRank.current:null,
      // For the opponent's mark (TeamOS.espn.mark) and its initials fallback.
      oppProviderId: them ? idOf(them.team) : null,
      oppAbbr: them&&them.team ? str(them.team.abbreviation) : "",
      usRank: rankOf(us), usRecord: recordOf(us), oppRecord: recordOf(them),
      venue: comp.venue?(comp.venue.fullName||""):"",
      city: comp.venue&&comp.venue.address?comp.venue.address.city:"",
      venueState: comp.venue&&comp.venue.address?(comp.venue.address.state||""):"",
      zip: comp.venue&&comp.venue.address?(comp.venue.address.zipCode||""):"",
      net: broadcast(comp) || fallbackBroadcast(config.sources.espn.broadcastFallback, oppLong),
      odds: odds(comp),
      series: seriesFor(config.series, oppLong),
      seriesKind: (seriesOf(config.series, oppLong)||{}).kind||null,
      state: (qb && qb.state) || st.state||"pre", detail: (qb && qb.detail) || st.shortDetail||"",
      status: (qb && qb.status) || gs.status, hasStarted: gs.hasStarted, period: qb ? qb.period : gs.period, clock: qb ? qb.clock : gs.clock,
      // A postponed game's replacement date, { date, timeSet }, only when a
      // source states one trustworthily (decision 0022 #5). ESPN does not:
      // a postponed event keeps a date that may be the original or the new
      // one, with nothing saying which. So this adapter never guesses - it
      // is null, the Suite says "New date to be announced", and when ESPN
      // reschedules the game it returns as scheduled on its new date.
      newDate: null,
      // A score of 0 is a score. The old truthiness test turned a real 0
      // into null, which the view then printed as 0 by coincidence and
      // which left the model unable to tell "0-0 in progress" from "no
      // score yet".
      us: scoreOf(us), them: scoreOf(them),
      // a final read from the end of the 4th (quarterBreak) comes before
      // ESPN sets a winner: the score says who won (Codex, #117)
      won: us ? (qb && qb.state==="post" ? Number(scoreOf(us)) > Number(scoreOf(them)) : us.winner===true) : null,
      // The postseason (W16): a bowl or playoff game, and its stage.
      postseason: isPostseason(ev),
      stage: stageOf(comp)
    };
  }

  /* ---------- roster ---------- */
  // ESPN labels its groups with raw camelCase keys like "specialTeam". Map the
  // ones college football actually uses; title-case anything unexpected.
  var GROUP_LABEL={ offense:"Offense", defense:"Defense", specialteam:"Special Teams",
                    specialteams:"Special Teams", injuredreserve:"Injured",
                    practicesquad:"Practice", suspended:"Suspended" };
  function groupLabel(key, fallback){
    var k=String(key||"").toLowerCase();
    if(GROUP_LABEL[k]) return GROUP_LABEL[k];
    var s=String(fallback||key||"Squad").replace(/([a-z])([A-Z])/g,"$1 $2");
    return s.charAt(0).toUpperCase()+s.slice(1);
  }
  function str(v){ return v==null ? "" : String(v); }

  // A program's name as a fan says it. ESPN's short form clips the school
  // ("N Illinois", "Michigan St", "Coastal", "Miami OH"); where it does, the
  // school's own name (its location) reads in full (David, 2026-10-30). The
  // short forms fans use themselves stay: initialisms (FIU, MTSU) and the
  // names schools go by (UMass, Pitt, Jax State). Where a full name does not
  // fit, the screen falls back to the abbreviation.
  var GOES_BY = { "UMass":1, "Pitt":1, "Jax State":1 };
  function programName(t){
    t = t || {};
    var short = str(t.shortDisplayName), school = str(t.location);
    if(!short) return str(t.displayName||t.name||school);
    if(!school || school===short || GOES_BY[short] || /^[A-Z&]{2,6}$/.test(short)) return short;
    return school;
  }

  // One ESPN athlete -> one Player. Only what the roster view shows and
  // searches; position is the abbreviation with the full name as a fallback,
  // and positionName keeps the full name so a search for "quarterback" works.
  function player(p){
    var pos=p.position||{}, xp=p.experience||{}, bp=p.birthPlace||{};
    return {
      // the provider's athlete id: the one key that joins a player across
      // feeds (season leaders, box scores) and, later, across seasons (W27)
      id:           idOf(p),
      name:         str(p.displayName||p.fullName),
      jersey:       str(p.jersey),
      position:     str(pos.abbreviation||pos.name),
      positionName: str(pos.name),
      height:       str(p.displayHeight),
      weight:       str(p.displayWeight),
      classYear:    str(xp.abbreviation||xp.displayValue),
      hometown:     { city: str(bp.city), state: str(bp.state) },
      // the provider's headshot, loaded from where it is hosted (never
      // copied); null when the feed has none - Suite draws its fallback
      photo:        p.headshot && p.headshot.href ? str(p.headshot.href) : null
    };
  }

  /* ---------- league: scoreboard and rankings ---------- */
  var TOP25 = 26;
  var LEAGUE_GROUP = 80;                 // ESPN's group id for FBS

  function rankOf(c){
    return c && c.curatedRank && c.curatedRank.current<TOP25 ? c.curatedRank.current : null;
  }
  function leagueSide(c){
    var t=(c&&c.team)||{};
    var recs=(c&&c.records)||[];
    var rec=recs.filter(function(r){ return r && r.type==="total"; })[0];
    return {
      name:       c && c.team ? programName(t) : "opponent to be announced",
      abbr:       t.abbreviation ? str(t.abbreviation) : null,
      // opaque: Suite hands it back to ask for the program's mark
      providerId: t.id!=null ? str(t.id) : null,
      rank:       rankOf(c),
      record:     rec && rec.summary ? str(rec.summary) : null,
      score:      c && c.score!=null ? str(c.score) : null
    };
  }

  // One ESPN scoreboard event -> one LeagueGame: neutral home/away, with a
  // flag for the team's own game. `live` carries what the scoreboard already
  // knows about the ball while the game is on.
  function leagueGame(ev, config){
    var teamId=config.sources.espn.teamId;
    var comp=(ev.competitions&&ev.competitions[0])||{}, cs=comp.competitors||[];
    var home=cs.filter(function(c){return c.homeAway==="home";})[0]||cs[0];
    var away=cs.filter(function(c){return c.homeAway==="away";})[0]||cs[1];
    var st=(comp.status&&comp.status.type)||{};
    var gs=gameStatus(comp.status);
    var sit=comp.situation||{};
    var state=st.state||"pre";
    var qb=quarterBreak(comp.status, pick(sit,["lastPlay","text"],""), home&&home.score, away&&away.score);
    if(qb && qb.state) state=qb.state;
    return {
      id:      str(ev.id),
      date:    ev.date,
      timeSet: timeIsSet(ev.date, comp),
      state:   state,
      status:  (qb && qb.status) || gs.status, hasStarted: gs.hasStarted, period: qb ? qb.period : gs.period, clock: qb ? qb.clock : gs.clock,
      detail:  qb ? qb.detail : str(st.shortDetail),
      venue:   comp.venue ? str(comp.venue.fullName) : "",
      // where the venue is: "Norman, OK", or "" when ESPN gives no address
      city:    comp.venue && comp.venue.address ? [str(comp.venue.address.city), str(comp.venue.address.state)].filter(Boolean).join(", ") : "",
      // under a roof: true, false, or null when ESPN does not say
      indoor:  comp.venue && typeof comp.venue.indoor === "boolean" ? comp.venue.indoor : null,
      // a bowl or playoff round, from ESPN's note (stageOf), or null
      stage:   stageOf(comp),
      net:     broadcast(comp),
      odds:    odds(comp),
      home:    leagueSide(home),
      away:    leagueSide(away),
      mine:    cs.some(function(c){ return String(c.id)===teamId; }),
      live:    state==="in"
                 ? { downDistance: str(sit.downDistanceText||sit.shortDownDistanceText),
                     short:        str(sit.shortDownDistanceText),
                     spot:         str(sit.possessionText),
                     // which side has the ball, as "home" / "away" - never a provider id
                     possession:   sit.possession==null ? null
                                   : String(sit.possession)===String(home&&home.id||home&&home.team&&home.team.id) ? "home"
                                   : String(sit.possession)===String(away&&away.id||away&&away.team&&away.team.id) ? "away" : null,
                     lastPlay:     playText(sit.lastPlay).text,
                     lastPlayAt:   playText(sit.lastPlay).at,
                     // what the last play was, as far as who has the ball next
                     // depends on it, and whose it was ("home" / "away")
                     lastPlayKind: playKind(sit.lastPlay),
                     lastPlaySide: sideOfTeam(pick(sit,["lastPlay","team","id"],null), home, away) }
                 : null
    };
  }

  // Which poll leads. Once the committee starts releasing CFP rankings those
  // are the only ones that decide anything, so they sort to the top.
  function pollOrder(r){
    var n=((r.shortName||"")+" "+(r.name||"")+" "+(r.type||"")).toLowerCase();
    if(/cfp|playoff/.test(n))               return 0;
    if(/\bap\b|associated press/.test(n))   return 1;
    if(/coach|afca|usa today/.test(n))      return 2;
    return 3;
  }
  // ESPN's rankings endpoint returns FCS, Division II and Division III polls
  // alongside the FBS ones. Keep only the three that bear on an FBS team.
  // The committee's seeding of the playoff field (from Selection Day): ESPN
  // publishes it beside the polls as "College Football Playoff Seedings",
  // type "tournament", 12 entries. It is the bracket's, not a ranking.
  function isSeedings(r){
    var n=((r&&r.shortName||"")+" "+(r&&r.name||"")).toLowerCase();
    return !!r && (String(r.type||"").toLowerCase()==="tournament" || /\bseed/.test(n));
  }
  function isFBS(r){
    if(isSeedings(r)) return false;
    var n=((r.shortName||"")+" "+(r.name||"")+" "+(r.type||"")+" "+
           (r.headline||"")).toLowerCase();
    if(/\bfcs\b|division\s*(ii|iii|2|3)\b|\bd-?ii+\b|\bd-?[23]\b|naia|juco|junior college/.test(n))
      return false;
    return pollOrder(r)<3;          // CFP, AP or FBS coaches only
  }
  function pollLabel(r){
    var n=((r.shortName||"")+" "+(r.name||"")).toLowerCase();
    if(/cfp|playoff/.test(n))             return "CFP";
    if(/\bap\b|associated press/.test(n)) return "AP";
    if(/coach|afca|usa today/.test(n))    return "Coaches";
    return (r.shortName||r.name||"Poll").slice(0,10);
  }
  function poll(r, config){
    var teamId=config.sources.espn.teamId, label=pollLabel(r);
    return {
      key:   label.replace(/[^A-Za-z0-9]/g,""),
      label: label,
      name:  str(r.name||"Poll"),
      asOf:  r.occurrence ? str(r.occurrence.displayValue) : "",
      // when the poll was last published, ISO; null when the feed has no date
      updated: r.lastUpdated||r.date ? str(r.lastUpdated||r.date) : null,
      // the week it was released for, ISO: how a kept week is matched to it
      released: r.date ? str(r.date) : null,
      // ESPN's own mark on a poll's last edition of the season (the AP's
      // "Final Rankings", after the title game)
      last: !!(r.occurrence && r.occurrence.last===true),
      ranks: (r.ranks||[]).map(function(x){
        var t=x.team||{};
        return {
          rank:       x.current,
          team:       str(t.nickname||t.name||t.location||t.shortDisplayName),
          abbr:       t.abbreviation ? str(t.abbreviation) : null,
          providerId: t.id!=null ? str(t.id) : null,
          record:     str(x.recordSummary),
          // ESPN's `previous` is a rank, 0 for a team new to the poll, or absent
          previous:   x.previous>0 ? x.previous : null,
          isNew:      x.previous===0,
          // places moved since the last poll, up positive; null when there
          // is no earlier rank to measure from (new, or no history)
          change:     x.previous>0 && typeof x.current==="number" ? x.previous-x.current : null,
          mine:       String(t.id)===teamId
        };
      })
    };
  }

  /* ---------- game center: the summary ---------- */
  var CORE = "https://sports.core.api.espn.com/v2/sports/football/leagues/college-football";

  function pick(o, path, dflt){
    var cur=o;
    for(var i=0;i<path.length;i++){
      if(cur==null) return dflt;
      cur=cur[path[i]];
    }
    return cur==null ? dflt : cur;
  }
  function numOf(v){ var n=parseFloat(String(v).replace(/[^0-9.\-]/g,"")); return isNaN(n)?null:n; }
  // "5-13" is a made/attempted pair, not the number 5. Compare the rate.
  // "28:24" is a clock, not 2824. Compare the seconds.
  function cmpVal(v){
    var s=String(v==null?"":v).trim();
    var m=s.match(/^(\d+)\s*[-/]\s*(\d+)$/);
    if(m) return parseInt(m[2],10)===0 ? 0 : parseInt(m[1],10)/parseInt(m[2],10);
    var t=s.match(/^(\d+):(\d{2})$/);
    if(t) return parseInt(t[1],10)*60+parseInt(t[2],10);
    return numOf(s);
  }
  // A team's stat by any of the names ESPN has filed it under.
  function statVal(team, keys){
    var st=(team&&team.statistics)||[];
    for(var i=0;i<st.length;i++){
      var n=String(st[i].name||"").toLowerCase(), l=String(st[i].label||"").toLowerCase();
      for(var k=0;k<keys.length;k++){
        var want=keys[k].toLowerCase();
        if(n===want||l===want) return st[i].displayValue!=null?st[i].displayValue:st[i].value;
      }
    }
    return null;
  }
  // The team-stat rows the Game Center shows, and the ESPN stat names each
  // might be filed under. Turnovers and penalties are the two where fewer
  // is better; penalties compare as a count ("6-43" -> 6), not a rate.
  var TEAM_STAT_ROWS=[
    ["Total yards",["totalYards"]],
    ["Passing",["netPassingYards","passingYards"]],
    ["Rushing",["rushingYards"]],
    ["First downs",["firstDowns"]],
    ["3rd down",["thirdDownEff"]],
    ["Turnovers",["turnovers"]],
    ["Penalties",["totalPenaltiesYards"]],
    ["Possession",["possessionTime"]]
  ];
  // Stats where fewer is better. A share-of-total bar would read backwards
  // for these, so each row says which way it runs.
  function LOWER_WINS(label){ return label==="Turnovers"||label==="Penalties"; }
  function betterSide(label, av, hv){
    var an=cmpVal(av), hn=cmpVal(hv);
    if(label==="Penalties"){ an=numOf(av); hn=numOf(hv); }
    if(an==null||hn==null||an===hn) return null;
    var lowerWins = LOWER_WINS(label);
    return (lowerWins ? an<hn : an>hn) ? "away" : "home";
  }
  // ESPN names leader categories "passingYards", "totalTackles" and so on.
  function leaderCategory(cat){
    var n=String(cat.name||"").toLowerCase();
    if(n.indexOf("passing")===0)   return "Passing";
    if(n.indexOf("rushing")===0)   return "Rushing";
    if(n.indexOf("receiving")===0) return "Receiving";
    if(n.indexOf("sack")>-1)       return "Sacks";
    if(n.indexOf("tackle")>-1)     return "Tackles";
    if(n.indexOf("intercept")>-1)  return "Int";
    return str(cat.shortDisplayName||cat.displayName);
  }
  function leaderRows(tl){
    var out=[];
    (tl.leaders||[]).forEach(function(cat){
      var top=(cat.leaders||[])[0];
      if(!top) return;
      var nm=pick(top,["athlete","shortName"],null)||pick(top,["athlete","displayName"],"");
      if(!nm) return;
      var c=leaderCategory(cat), line=str(top.displayValue);
      out.push(Object.assign({ category:c, name:nm, line:line }, leaderYards(c, top.value, line)));
    });
    return out;
  }
  // A passer's, runner's or receiver's yards, apart from the rest of ESPN's
  // line ("21/27, 272 YDS, 3 TD" -> 272 and "21/27, 3 TD"; a season's
  // "1,024 YDS" -> 1024, Codex on #169), so a view can
  // lead with the number. The yards are the line's own "N YDS"; where ESPN
  // also sends its value and the two disagree, yards is null and rest is the
  // line as ESPN wrote it.
  function leaderYards(category, value, line){
    var m=/(^|,\s*)(-?\d{1,3}(?:,\d{3})+|-?\d+) YDS\b(,\s*)?/i.exec(line);
    if(!m || !/^(Passing|Rushing|Receiving)$/.test(category)) return { yards:null, rest:line };
    var y=+m[2].replace(/,/g,"");
    if(typeof value==="number" && isFinite(value) && Math.round(value)!==y) return { yards:null, rest:line };
    return { yards:y, rest:(line.slice(0, m.index) + (m[1] && m[3] ? ", " : "") + line.slice(m.index + m[0].length)).replace(/^,\s*|,\s*$/g,"") };
  }
  // ESPN's boxscore.players holds the complete per-player lines that
  // `leaders` only samples. Each category carries its own labels.
  function boxTables(d, teamId){
    var groups=pick(d,["boxscore","players"],[])||[];
    var tm=groups.filter(function(g){ return String(pick(g,["team","id"],""))===String(teamId); })[0];
    if(!tm) return [];
    var out=[];
    (tm.statistics||[]).forEach(function(cat){
      var labels=cat.labels||cat.keys||[];
      var rows=cat.athletes||[];
      if(!labels.length||!rows.length) return;
      var title=str(cat.text||cat.name);
      // key: the category as a stable id ("passing", "kickReturns");
      // label: it in words, without the team name ESPN puts in `text`.
      var key=str(cat.name||title).replace(/[^A-Za-z0-9]/g,"");
      var label=key.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/^./,function(c){ return c.toUpperCase(); })
                   .replace(/^Defensive$/,"Defense");
      out.push({
        key: key, label: label,
        title: title.charAt(0).toUpperCase()+title.slice(1),
        labels: labels.map(str),
        rows: rows.map(function(a){
          return { name: str(pick(a,["athlete","shortName"],null)||pick(a,["athlete","displayName"],"")),
                   jersey: str(pick(a,["athlete","jersey"],"")),
                   stats: (a.stats||[]).map(str) };
        })
      });
    });
    return out;
  }
  function detailSide(c, teamId){
    var t=c.team||{};
    return {
      key:          str(t.id),
      name:         t.shortDisplayName||t.displayName||t.name ? programName(t) : "TBA",
      // the school as ESPN lists it ("North Carolina")
      school:       str(t.location||""),
      abbreviation: str(t.abbreviation||t.shortDisplayName),
      record:       str(c.records&&c.records[0]&&c.records[0].summary),
      score:        c.score!=null ? c.score : null,
      mine:         String(t.id)===teamId,
      // Whether this side has the ball, as the game summary says while it
      // is live; false otherwise.
      possession:   c.possession===true,
      // The program's colours as the provider publishes them, "#rrggbb" or
      // null - so a view can tell the two teams apart (whose drive it is).
      colors:       { primary: hexColor(t.color), alt: hexColor(t.alternateColor) }
    };
  }
  // A web address a page may link to or load: http(s) only, else null.
  function webUrl(v){ var u=str(v).trim(); return /^https?:\/\/[^\s]+$/i.test(u) ? u : null; }
  function hexColor(v){ var h=String(v||"").replace(/^#/,""); return /^[0-9a-f]{6}$/i.test(h) ? "#"+h.toUpperCase() : null; }
  function linescoreOf(c){
    return (c.linescores||[]).map(function(v){ return v ? str(v.displayValue!=null?v.displayValue:v.value) : ""; });
  }

  // ---- between plays ----
  // ESPN names no side with the ball between a score and the next snap, but
  // its last play says what happened and whose it was: a kickoff is tagged
  // with the team that received it, a score with the team that scored.
  // Checked on every live scoreboard captured on 2026-09-26: 18 kickoffs,
  // 45 extra points, touchdowns, field goals and two-point tries.
  // "kickoff" | "score" | null. A safety is not a "score" here: the team
  // scored on kicks next, and TeamOS.live.withBall gets that from the side
  // it last knew had the ball, not from the play's tag.
  function playKind(p){
    var t=String(pick(p,["type","text"],"")||"");
    if(/^kickoff$/i.test(t)) return "kickoff";
    if(/safety/i.test(t)) return null;
    if(/touchdown|extra point|field goal good|two[- ]point/i.test(t)) return "score";
    return null;
  }
  function sideOfTeam(id, home, away){
    if(id==null) return null;
    var h=home&&(home.id||home.team&&home.team.id), a=away&&(away.id||away.team&&away.team.id);
    return String(id)===String(h) ? "home" : String(id)===String(a) ? "away" : null;
  }

  // ---- play text ----
  // ESPN's play text opens with the snap's game clock, "(04:07) ...". That
  // is a time, not part of what happened: it is lifted out whole into `at`
  // ("4:07") for the page to show as a time, and the words are left exactly
  // as ESPN wrote them. No other rewording - a play says what ESPN says.
  function splitAt(text){
    var t=str(text), m=/^\((\d{1,2}):(\d{2})\)\s+/.exec(t);
    return m ? { at: String(+m[1])+":"+m[2], text: t.slice(m[0].length) } : { at: "", text: t };
  }

  /* ---- play words, for a fan (David, 2026-10-01: "no one needs who the
     holder and long snapper were... 'to the WIS00' reads as clunky data").

     ESPN's play-by-play is the stats crew's: jersey numbers, formation,
     the clock twice, spots as internal codes ("UND29", "Illini00"),
     tacklers, holder and long snapper, shouted results. cleanPlay() keeps
     what happened - who, what, how far, how it ended - and nothing else:
       text   the play, e.g. "C. Carr pass complete deep middle to
              M. Gilbert for 61 yards"
       tags   how it ended, from the play's own words or type: "Touchdown",
              "1st down", "Turnover", "Turnover on downs", "No play"
       notes  what happened around it, each its own line: a penalty ("on the
              try" when it came after the touchdown), the extra point, a
              replay review's outcome
     Where the ball went is left to the next snap's down-and-distance line,
     which says it from structured data. It only removes and rewords: every
     name and number it shows is ESPN's (tools/adaptercheck.js replays every
     real play and fails if one is not). A team code is named only where a
     play's structured end spot confirms it (spotCodes); one that cannot be
     confirmed is shown in capitals. */
  function playerNames(s){ return s.replace(/#\d+\s+/g,"").replace(/\b([A-Z])\.(?=[A-Z])/g,"$1. "); }
  // A spot as the stats crew writes it: "UND29", "Mizzou05", "A&M41", or
  // with a space, "SC 29" (South Carolina, live scan 2026-10-10).
  var SPOT="(?:[A-Za-z][A-Za-z&]*\\d\\d|[A-Z][A-Z&]* \\d\\d)\\b";
  function spotRe(src, flags){ return new RegExp(src.split("SPOT").join(SPOT), flags||""); }
  // ESPN's spot code for each team ("UND" -> "ND"), learned from plays whose
  // text and structured end spot agree: "to the UND29" ending at "ND 29".
  function spotCodes(plays){
    var map={};
    (plays||[]).forEach(function(p){
      var re=/to the ([A-Za-z][A-Za-z&]*|[A-Z][A-Z&]*(?= )) ?(\d\d)\b/g, m, last=null;
      while((m=re.exec(String(p&&p.text||"")))) last=m;
      var em=/^([A-Z]+) (\d+)$/.exec(str(pick(p,["end","possessionText"],"")));
      if(last && em && +last[2]===+em[2] && +em[2]!==50) map[last[1]]=em[1];
    });
    return map;
  }
  function cleanPlay(text, type, codes){
      var t=String(text||""), tags=[], notes=[];
    codes=codes||{};
    function team(c){ return codes[c]||c.toUpperCase(); }
    // the clock prefix, and the clock repeated after a score
    t=t.replace(/^\(\d\d?:\d\d\)\s*/,"").replace(/,? clock \d\d?:\d\d/g,"").replace(/\s{2,}/g," ");
    // An overturned call carries the play as first ruled: "(Original Play:
    // ... TOUCHDOWN)". That play did not happen - its words, and any score
    // or first down in them, go (live scan 2026-10-10).
    t=t.replace(/\.?\s*\(Original Play:[\s\S]*$/,"");
    // A score the officials took back is not a score.
    t=t.replace(/,?\s*TOUCHDOWN nullified by penalty/g,"");
    // replay review -> a note
    t=t.replace(/\.?\s*The previous play is under (?:automatic )?review\s*-\s*"([^"]*)"\.?\s*CALL (UPHELD|REVERSED|CONFIRMED|OVERTURNED|STANDS)/i, function(_, why, call){
      notes.push((/UPHELD|CONFIRMED|STANDS/i.test(call) ? "Upheld after review" : "Overturned after review") + (why ? ": " + why.charAt(0).toLowerCase()+why.slice(1) : ""));
      return "";
    });
    // the try after a touchdown -> a note
    // ESPN sometimes repeats the kick, a stray PENALTY between the copies
    // (Tennessee-Arkansas 2026): one note.
    t=t.replace(/\s*(#\d+\s+[A-Z]\.[^#(]*?) kick attempt (good|failed|no good|blocked)(?:\s*\(H:[^)]*\))?/gi, function(_, who, res){
      var n=playerNames(who).trim()+" extra point "+res.toLowerCase();
      if(notes.indexOf(n)<0) notes.push(n); return "";
    });
    t=t.replace(/\bPENALTY(?:\s+PENALTY\b)+/g,"PENALTY");
    t=t.replace(/\s*\(H:[^)]*\)/g,"");
    // penalties -> a note. One after a touchdown is on the try, not the play.
    var tdAt=t.search(/\bTOUCHDOWN\b/);
    // Two fouls on one snap ("PENALTY OhioSt Pass Interference Illini UNS:
    // Unsportsmanlike Conduct 28 yards ...", Illinois-Ohio State 2026) are two
    // notes; the yardage is not given to either, since the feed does not say
    // whose it is.
    t=t.replace(spotRe("\\s*PENALTY ([A-Za-z][A-Za-z&]*) (?:[A-Z]{3}: )?([^(#\\d]+?)(?:\\s*\\([^)]*\\))?(?:\\s+([A-Za-z][A-Za-z&]*) [A-Z]{3}: ([^(#\\d]+?)(?:\\s*\\([^)]*\\))?)?(?:\\s+(\\d+) yards? from SPOT to SPOT)?( declined)?(,? 1ST DOWN)?(\\.? NO PLAY)?(?=$|\\s*#|\\s*\\.|,)"), function(m, tm, foul, tm2, foul2, yds, dec, fd, np, at){
      var onTry=tdAt>=0 && at>tdAt;
      var tail=(dec?", declined":"")+(onTry?" (on the try)":"");
      if(tm2){
        notes.push("Penalty on "+team(tm)+": "+foul.trim().toLowerCase()+tail);
        notes.push("Penalty on "+team(tm2)+": "+foul2.trim().toLowerCase()+tail);
      } else notes.push("Penalty on "+team(tm)+": "+foul.trim().toLowerCase()+(yds?", "+yds+" yards":"")+tail);
      if(np && !onTry) tags.push("No play"); if(fd && !onTry) tags.push("1st down"); return "";
    });
    // formation and filler
    t=t.replace(/\b(No Huddle-Shotgun|No Huddle|Shotgun)\s+/g,"");
    t=t.replace(/,?\s*End Of Play\.?/g,"").replace(/\s*QB hurried by #\d+ [A-Z]\.[A-Za-z'.-]+(?: (?:Jr\.|III|II|IV))?/g,"");
    // tacklers "(#8 A.Shuler; #4 J.Ausberry)"
    t=t.replace(/\s*\((?:#\d+ [^()]+)\)/g,"");
    // where it was caught / thrown / went out / recovered: the next snap's spot says it
    t=t.replace(spotRe("\\s*caught at SPOT,?","g"),"").replace(spotRe("\\s*thrown to SPOT","g"),"")
       .replace(spotRe("(out of bounds) at SPOT","g"),"$1").replace(spotRe(" at SPOT","g"),"");
    t=t.replace(/(recovered by) ([A-Za-z]+) (?=#)/g, function(_, r, c){ return r+" "+team(c)+" "; });
    // results
    if(/\bTOUCHDOWN\b/.test(t)) tags.unshift("Touchdown");
    if(/TURNOVER ON DOWNS/.test(t)) tags.push("Turnover on downs");
    if(/1ST DOWN/.test(t) && tags.indexOf("1st down")<0 && tags.indexOf("Touchdown")<0) tags.push("1st down");
    if(/Interception|Fumble Recovery \(Opponent\)/.test(type||"")) tags.push("Turnover");
    t=t.replace(/,?\s*TOUCHDOWN/g,"").replace(/,?\s*TURNOVER ON DOWNS/g,"").replace(/,?\s*1ST DOWN/g,"");
    t=t.replace(spotRe(" to the SPOT","g"),"").replace(/ gain\b/g,"");
    t=t.replace(/\bGOOD\b/g,"good").replace(/\bNO good\b/g,"no good").replace(/, Touchback/g,", touchback").replace(/\bmuffed\b/,"muffed");
    t=playerNames(t);
    t=t.replace(/field goal attempt from (\d+) yards (no good|good|blocked)/, function(_, y, r){ return y+"-yard field goal "+(r==="blocked"?"blocked":"is "+r); });
    t=t.replace(/ for 0 yards\b/g," for no gain");
    t=t.replace(/ for (\d+) yards? loss\b/g, function(_, y){ return " for a loss of "+y+(y==="1"?" yard":" yards"); });
    t=t.replace(/ for loss of (\d+) yards?/g, function(_, y){ return " for a loss of "+y+(y==="1"?" yard":" yards"); });
    t=t.replace(/ fumbled by ([A-Z]\. [A-Za-z'.-]+(?: (?:Jr\.|III|II|IV))?)/g, ", fumble by $1");
    t=t.replace(/([^,]) (recovered by|broken up by)/g, "$1, $2");
    t=t.replace(/ (fair catch by|blocked by|muffed by)/g,", $1");
    t=t.replace(/,? fumble by ([^,]+?) recovered by ([A-Z]{2,4}) ([A-Z]\. [A-Za-z'.-]+(?: (?:Jr\.|III|II|IV))?)/, ", fumble by $1, recovered by $3 ($2)");
    t=t.replace(/ recovered by ([A-Z]{2,4}) ([A-Z]\. [A-Za-z'.-]+(?: (?:Jr\.|III|II|IV))?)/, " recovered by $2 ($1)");
    t=t.replace(/\s+([,.])/g,"$1").replace(/\s{2,}/g," ").replace(/,(\s*,)+/g,",").replace(/^[,\s]+|[,\s]+$/g,"");
    // a return reads as its own clause; after a pick, the same player's
    t=t.replace(/(intercepted by ([A-Z]\. [A-Za-z'.-]+(?: (?:Jr\.|III|II|IV))?))(?:,)? \2 return (\d+) yards?/, function(_, pick, who, y){ return pick+", returned "+(y==="0"?"for no gain":y+" yards"); });
    // a catch with no receiver in ESPN's text ("pass complete short middle to  caught at ...")
    t=t.replace(/ to (for -?\d+ yards?\b)/g," $1");
    t=t.replace(/,? ([A-Z]\. [A-Za-z'.-]+(?: (?:Jr\.|III|II|IV))?) return (\d+) yards?/g, function(_, who, y){ return ", returned "+(y==="0"?"for no gain":y+(y==="1"?" yard":" yards"))+" by "+who; });
    t=t.replace(/,? ([A-Z]\. [A-Za-z'.-]+(?: (?:Jr\.|III|II|IV))?) return for (?:a )?loss of (\d+) yards?/g, function(_, who, y){ return ", returned for a loss of "+y+(y==="1"?" yard":" yards")+" by "+who; });
    // ESPN's scoring-summary form, which a drive sometimes carries for a
    // score: "DJ McKinney 55 Yd Interception Return (Spencer Porath Kick)".
    // The same words, read the same way as the long form: "DJ McKinney
    // 55-yard interception return", the conversion on its own line.
    var cm=/^(.+?) (\d+) Yd (.+?)(?:\s*\(([^()]*)\))?$/.exec(t);
    if(cm){
      var what=cm[3].split(" from "), conv=cm[4]||"", k=/^(.+?) Kick$/i.exec(conv);
      what[0]=what[0].toLowerCase();
      t=cm[1]+" "+cm[2]+"-yard "+what.join(" from ");
      if(k) notes.push(k[1]+" extra point good");
      else if(/kick (failed|blocked|no good)/i.test(conv)) notes.push("Extra point "+(/blocked/i.test(conv)?"blocked":"failed"));
      else if(conv) notes.push(conv);
    }
    // the play's own type says it scored, whatever form the words took
    if(/Touchdown/i.test(type||"") && tags.indexOf("Touchdown")<0) tags.unshift("Touchdown");
    if(!t && notes.length && /^Penalty/.test(notes[0])){ t=notes.shift(); }
    return { text:t, tags:tags, notes:notes };
  }

  // A play's words for a last-play line: splitAt, and one more reading.
  // Right after an extra point ESPN's text is only the conversion's tail,
  // "(C. Talty KICK)" - a bare, shouted fragment (live scan #11). Where the
  // play's own type says the kick was good and the text is exactly that
  // shape, it reads "Extra point good (C. Talty)": the words from the type,
  // the kicker from the text. Any other shape stays as ESPN wrote it.
  function playText(p, codes){
    var sp=splitAt(p&&p.text);
    var type=String(pick(p,["type","text"],"")||"");
    var m=/^\(([^()]+?) KICK\)$/.exec(sp.text);
    if(m && /^extra point good$/i.test(type)){ sp.text="Extra point good ("+m[1]+")"; sp.tags=[]; sp.notes=[]; return sp; }
    var c=cleanPlay(sp.text, type, codes||{});
    sp.text=c.text; sp.tags=c.tags; sp.notes=c.notes;
    return sp;
  }
  // Scoring text shouts its conversion: "... for a TD (S. Porath KICK)",
  // "... 47 yd FG GOOD". Only the case changes, and only where the score
  // itself confirms the word: a touchdown worth 7 (the kick was good), a
  // field goal worth 3.
  function quietScoring(text, points){
    var t=str(text);
    if(points===7) t=t.replace(/\(([^()]*) KICK\)$/, "($1 kick)");
    if(points===3) t=t.replace(/ FG GOOD$/, " FG good");
    return t;
  }

  // ---- drives and plays ----
  // A spot on the field from the OFFENSE's side: fromOwn is yards from its
  // own goal line (100 - ESPN's yardsToEndzone), so a drive always runs
  // 0 -> 100 whichever end it is at. down/distance are the snap's.
  function spotOf(s){
    if(!s || typeof s!=="object") return null;
    var yte = typeof s.yardsToEndzone==="number" ? s.yardsToEndzone : null;
    return { fromOwn: yte==null ? null : 100-yte,
             down: typeof s.down==="number" ? s.down : null,
             distance: typeof s.distance==="number" ? s.distance : null,
             short: str(s.shortDownDistanceText), spot: str(s.possessionText),
             teamId: str(pick(s,["team","id"],"")) };
  }
  function playOf(p, codes){
    var w=playText(p, codes);
    var type=str(pick(p,["type","text"],""));
    // A timeout or the end of a period happens between snaps: no down,
    // no distance, no spot of its own. ESPN sometimes sends one without a
    // type ("Timeout Notre Dame", "End of 4th quarter."): then its words say.
    var snap=type ? !/^(timeout|end period|end of (half|game|regulation))/i.test(type)
                  : !/^(timeout\b|end of (the )?(\d(st|nd|rd|th) quarter|half|game|regulation|period)\b)/i.test(w.text);
    return { id: str(p.id), text: w.text, at: w.at, tags: w.tags, notes: w.notes, snap: snap, period: pick(p,["period","number"],null),
             clock: str(pick(p,["clock","displayValue"],"")), type: str(pick(p,["type","text"],"")),
             yards: typeof p.statYardage==="number" ? p.statYardage : null,
             scoring: !!p.scoringPlay, start: spotOf(p.start), end: spotOf(p.end) };
  }
  // A drive from the team's side: whose it is as home/away and mine, the
  // provider's own one-line summary ("11 plays, 48 yards, 4:56"), how it
  // ended, and its plays. A play the OTHER team ran inside it - the kickoff
  // that opens it - keeps its spot but says whose it was (offense: false),
  // so a field drawn from the offense's side can leave it out.
  // How a drive ended, in a fan's words: ESPN's own label, except where its
  // code says more than its label ("DOWNS" is a turnover on downs) or the
  // label is in title case ("End Of Quarter"). Empty while the drive goes on.
  var DRIVE_RESULT={ "DOWNS":"Turnover on downs", "END OF QUARTER":"End of quarter",
                     "END OF HALF":"End of half", "END OF GAME":"End of game" };
  function driveResult(d){
    var code=String(d.result||"").toUpperCase();
    return DRIVE_RESULT[code] || str(d.displayResult||d.result);
  }
  // A drive's time. While a drive goes on, ESPN often reports "0:00" until
  // its stats crew catches up ("3 plays, 24 yards, 0:00", Ohio State-
  // Maryland, live scan 2026-10-10 #6) - even its plays' clocks stand
  // still. A drive with no result yet, an offensive play run and no time
  // has an unknown time, not a zero one: null, and its summary leaves the
  // time out. A finished drive keeps ESPN's time, zero included. Nothing
  // here makes a time up.
  // A time ESPN did not send, or sent in another shape, is null too, and
  // the summary is left as ESPN wrote it.
  function unfilledTime(d){
    var plays=typeof d.offensivePlays==="number" ? d.offensivePlays : +((/^(\d+) plays?\b/.exec(str(d.description))||[])[1]||0);
    return /^0?0:00$/.test(str(pick(d,["timeElapsed","displayValue"],""))) && !d.result && !d.displayResult && plays>0;
  }
  function driveOf(d, teamId, home, away, codes){
    var tid=str(pick(d,["team","id"],"")), unfilled=unfilledTime(d), t=str(pick(d,["timeElapsed","displayValue"],""));
    var time=!unfilled && /^\d{1,2}:\d\d$/.test(t) ? t : null, summary=str(d.description);
    if(unfilled) summary=summary.replace(/,\s*0?0:00$/,"");
    return { id: str(d.id), side: tid===home.key ? "home" : tid===away.key ? "away" : null,
             mine: tid===teamId, summary: summary, time: time, result: driveResult(d),
             plays: (d.plays||[]).map(function(p){
               var pl=playOf(p, codes);
               pl.offense = !pl.start || !pl.start.teamId || pl.start.teamId===tid;
               return pl;
             }) };
  }

  function rawPlays(d){
    var dr=d.drives||{}, all=[];
    (dr.previous||[]).concat(dr.current?[dr.current]:[]).forEach(function(x){ all=all.concat(x.plays||[]); });
    return all;
  }
  function drivesOf(d, teamId, home, away, codes){
    var dr=d.drives;
    if(!dr || (!dr.previous && !dr.current)) return null;
    var list=(dr.previous||[]).map(function(x){ return driveOf(x, teamId, home, away, codes); });
    var current=dr.current ? driveOf(dr.current, teamId, home, away, codes) : null;
    if(current && !list.some(function(x){ return x.id && x.id===current.id; })) list.push(current);
    return list.length || current ? { current: current, list: list } : null;
  }

  // ESPN's game summary -> GameDetail: the sections the Game Center renders,
  // each null when the payload has nothing for it. Field names vary by game
  // state, so every read is defensive; a missing section drops out rather
  // than blanking the tab.
  // ESPN's lists can carry a null where an entry should be (a feed glitch).
  // Each adapter below drops those before reading, so one bad entry costs
  // that entry, never the whole screen's "didn't load" (W10, bug hunt
  // 2026-10-02). In place, on the payload just parsed or cached. Lists of
  // plain values keep their nulls - there the position is the meaning (a
  // stat's column) - and so do linescores: a missing quarter reads blank,
  // it does not slide the next one into its place.
  function clean(o, key){
    if(Array.isArray(o)){
      if(key!=="linescores" && o.every(function(v){ return v==null || typeof v==="object"; })){
        for(var i=o.length-1; i>=0; i--) if(o[i]==null) o.splice(i, 1);
      }
      for(var j=0; j<o.length; j++) clean(o[j], key);
    } else if(o && typeof o==="object"){
      for(var k in o) if(Object.prototype.hasOwnProperty.call(o, k)) clean(o[k], k);
    }
    return o;
  }

  function gameDetail(d, team, config){
    var teamId=config.sources.espn.teamId;
    var comp=pick(d,["header","competitions",0],{})||{};
    var cs=comp.competitors||[];
    var homeC=cs.filter(function(c){return c.homeAway==="home";})[0]||cs[0]||{};
    var awayC=cs.filter(function(c){return c.homeAway==="away";})[0]||cs[1]||{};
    var st=pick(comp,["status","type"],{})||{};
    var home=detailSide(homeC, teamId), away=detailSide(awayC, teamId);

    // last play: the live situation, else the current drive, else the last drive
    var sit=d.situation||comp.situation||{};
    var lastObj=pick(sit,["lastPlay","text"],null) ? sit.lastPlay : null;
    if(!lastObj){
      var cur=pick(d,["drives","current","plays"],null);
      if(cur&&cur.length&&cur[cur.length-1].text) lastObj=cur[cur.length-1];
    }
    if(!lastObj){
      var prev=pick(d,["drives","previous"],null);
      if(prev&&prev.length){
        var pl=prev[prev.length-1].plays;
        if(pl&&pl.length&&pl[pl.length-1].text) lastObj=pl[pl.length-1];
      }
    }
    var codes=spotCodes(rawPlays(d));
    var lastText=lastObj&&lastObj.text;
    var lastSplit = playText(lastObj, codes);
    var lastPlay = lastText ? {
      text:         lastSplit.text,
      at:           lastSplit.at,
      tags:         lastSplit.tags,
      notes:        lastSplit.notes,
      possession:   str(pick(sit,["lastPlay","team","abbreviation"],"")),
      downDistance: str(sit.downDistanceText||sit.shortDownDistanceText)
    } : null;

    var wp=d.winprobability, hp=wp&&wp.length ? wp[wp.length-1].homeWinPercentage : null;
    var winProb = typeof hp==="number" ? { homePct: hp } : null;

    var al=linescoreOf(awayC), hl=linescoreOf(homeC);
    var linescore = (al.length||hl.length) ? { away:al, home:hl } : null;

    // team stats: home always on the right, matched by team id; if ESPN ever
    // omits the id, fall back to its own ordering rather than guessing
    var teamStats=null;
    var bt=pick(d,["boxscore","teams"],[])||[];
    if(bt.length>=2){
      var bh=bt.filter(function(t){return String(pick(t,["team","id"],""))===home.key;})[0];
      var ba=bt.filter(function(t){return String(pick(t,["team","id"],""))===away.key;})[0];
      if(!bh||!ba){ ba=bt[0]; bh=bt[1]; }
      var rows=[];
      TEAM_STAT_ROWS.forEach(function(r){
        var av=statVal(ba,r[1]), hv=statVal(bh,r[1]);
        if(av==null&&hv==null) return;
        rows.push({ label:r[0], away:av==null?null:str(av), home:hv==null?null:str(hv), better:betterSide(r[0],av,hv),
                    lowerWins:LOWER_WINS(r[0]) });
      });
      if(rows.length) teamStats=rows;
    }

    var lead=d.leaders||[];
    var la=lead.filter(function(t){return String(pick(t,["team","id"],""))===away.key;})[0];
    var lh=lead.filter(function(t){return String(pick(t,["team","id"],""))===home.key;})[0];
    if(!la&&!lh){ la=lead[0]; lh=lead[1]; }
    var leaders = lead.length ? { away: la?leaderRows(la):[], home: lh?leaderRows(lh):[] } : null;

    var boxA=boxTables(d, away.key), boxH=boxTables(d, home.key);
    var box = (boxA.length||boxH.length) ? { away:boxA, home:boxH } : null;

    var sp=d.scoringPlays||[], scoring=null, before=0;
    if(sp.length){
      scoring=sp.map(function(p){
        // what this score was worth: the running total's step
        var total=(+p.awayScore||0)+(+p.homeScore||0), points=total-before;
        before=total;
        // who scored: match on team id, fall back to abbreviation
        var pid=String(pick(p,["team","id"],""));
        var pab=pick(p,["team","abbreviation"],null);
        var scoredAway = pid ? pid===away.key : (pab ? pab===away.abbreviation : false);
        var ab = pab || (scoredAway?away.abbreviation:home.abbreviation);
        return {
          id:        str(p.id),
          period:    pick(p,["period","number"],null),
          clock:     str(pick(p,["clock","displayValue"],"")),
          teamAbbr:  str(ab),
          mine:      pid ? pid===teamId : ab===team.abbreviation,
          text:      quietScoring(p.text, points),
          awayScore: p.awayScore==null ? null : p.awayScore,
          homeScore: p.homeScore==null ? null : p.homeScore
        };
      });
    }
    // Which drive each score ended (David, 2026-10-01: a scoring play opens
    // its drive): the drive holding a play with the score's own id, or null
    // when the payload carries no such drive.
    var drives=drivesOf(d, teamId, home, away, codes);
    if(scoring) scoring.forEach(function(p){
      var hit=p.id && drives ? drives.list.filter(function(x){
        return x.plays.some(function(q){ return q.id===p.id; });
      })[0] : null;
      p.driveId = hit ? hit.id : null;
    });

    return {
      state:     str(st.state||"post"),
      detail:    str(st.detail||st.shortDetail||st.description),
      home:      home,
      away:      away,
      lastPlay:  lastPlay,
      winProb:   winProb,
      linescore: linescore,
      teamStats: teamStats,
      leaders:   leaders,
      box:       box,
      scoring:   scoring,
      // { current: Drive | null, list: Drive[] } - every drive in order, the
      // one in progress last and also as `current`; null with no drives.
      drives:    drives
    };
  }

  /* ---------- matchup preview: season stats ---------- */
  // key, label, then the provider's stat names for it; whichever is present
  // wins. A name may be qualified with its category ("defensive.sacks") when
  // the bare name is ambiguous - ESPN files "sacks" under BOTH passing (sacks
  // this offence gave up) and defensive (sacks this defence made), and an
  // unqualified lookup picks whichever category the feed happens to list last.
  //
  // NOT mapped, deliberately: ESPN publishes `defensive.pointsAllowed` and
  // `defensive.yardsAllowed` on this endpoint and both are always 0 with rank
  // "Tied-1st" - unpopulated stubs, not data (decision 0011). The points a
  // team has allowed is derived from its own results instead, by
  // TeamOS.season, and arrives here as the `pointsAllowed` row's value.
  var PREVIEW_ROWS=[
    ["pointsFor",     "Points per game",  ["scoring.totalpointspergame","totalpointspergame","pointspergame"]],
    ["pointsAllowed", "Points allowed",   []],
    ["totalOffense",  "Total offense",    ["yardspergame","netyardspergame","totalyardspergame"]],
    ["rushOffense",   "Rushing offense",  ["rushing.rushingyardspergame","rushingyardspergame"]],
    // Unranked: ESPN ranks it across all of Division I ("258th"; 2026-10-27).
    ["passOffense",   "Passing offense",  ["passing.netpassingyardspergame","netpassingyardspergame","passingyardspergame"], { unranked:true }],
    // Yards allowed per game: ESPN's yardsAllowed is an unpopulated stub
    // (above), so these are added up from its box scores (TeamOS.fbs; W15,
    // 2026-11-11). They replace Yards per play and Tackles for
    // loss (David, 2026-10-01): the card stays nine rows.
    ["rushDefense",   "Rushing defense",  []],
    ["passDefense",   "Passing defense",  []],
    ["sacks",         "Sacks",            ["defensive.sacks"]],
    // Not ESPN's to answer: its margin matched the NCAA's own table for 10%
    // of FBS teams, and its rank for it does not follow the margin (Notre
    // Dame +8 "Tied-60th", Ohio State +8 "44th"; 2026-10-27). It comes from
    // ESPN's box scores, added up (TeamOS.fbs.turnovers: 99% agreement).
    ["turnoverMargin","Turnover margin",  []]
  ];
  // Flatten every category into one map so lookups do not care where ESPN
  // filed a stat this year. Each stat is keyed twice: qualified by its
  // category, and bare. Bare names collide across categories and the last one
  // listed wins - which is why anything ambiguous is looked up qualified.
  // The Stats screen's Team view (W27; docs/product/season-stats-proposal.md).
  // ESPN's season payload carries about 285 figures, many of them stubs: a
  // 0 "Tied-1st" for every red-zone, big-play and kickoff-average field,
  // pointsAllowed/yardsAllowed always 0, firstDownsPerGame "2075.00". And
  // its ranks order the raw value, so the fewest penalties reads "137th".
  // So this is an allowlist, checked against real payloads for Notre Dame
  // and Ohio State (2024-2026): each row names its source, and a rank shows
  // only where more of it is better. Points and yards allowed come from the
  // site API's `opponent` section, which carries real figures; its ranks
  // count beyond the FBS ("252nd") and are not shown.
  //   [key, label, how]  how: "core:cat.name" | "opp:cat.name" | a function
  //   of (core, opp) -> display string; "+rank" shows the core rank
  var TEAM_GROUPS=[
    ["offense", "Offense", [
      ["pointsPerGame", "Points per game",        "core:scoring.totalpointspergame+rank"],
      ["yardsPerGame",  "Total yards per game",   "core:passing.yardspergame+rank"],
      // no rank: ESPN ranks it across all of Division I ("258th"; 2026-10-27)
      ["passYards",     "Passing yards per game", "core:passing.netpassingyardspergame"],
      ["rushYards",     "Rushing yards per game", "core:rushing.rushingyardspergame+rank"],
      ["completionPct", "Completion percentage",  "core:passing.completionpct+rank", null, "%"],
      ["yardsPerPass",  "Yards per pass",         "core:passing.yardsperpassattempt+rank"],
      ["yardsPerRush",  "Yards per rush",         "core:rushing.yardsperrushattempt+rank"],
      ["passTds",       "Passing touchdowns",     "core:passing.passingtouchdowns+rank"],
      ["rushTds",       "Rushing touchdowns",     "core:rushing.rushingtouchdowns+rank"],
      ["thirdDowns",    "Third-down conversions", function(c){ return ofTotal(c, "miscellaneous.thirddownconvs", "miscellaneous.thirddownattempts"); }],
      ["fourthDowns",   "Fourth-down conversions",function(c){ return ofTotal(c, "miscellaneous.fourthdownconvs", "miscellaneous.fourthdownattempts"); }],
      ["possession",    "Time of possession per game", function(c){ return possession(c); }]
    ]],
    ["defense", "Defense", [
      ["pointsAllowed", "Points allowed per game",        "opp:scoring.totalpointspergame"],
      ["yardsAllowed",  "Yards allowed per game",         "opp:passing.yardspergame"],
      ["rushAllowed",   "Rushing yards allowed per game", "opp:rushing.rushingyardspergame"],
      ["passAllowed",   "Passing yards allowed per game", "opp:passing.netpassingyardspergame"],
      ["sacks",         "Sacks",                          "core:defensive.sacks+rank"],
      ["tacklesForLoss","Tackles for loss",               "core:defensive.tacklesforloss+rank"],
      ["interceptions", "Interceptions",                  "core:defensiveinterceptions.interceptions+rank"],
      ["forcedFumbles", "Forced fumbles",                 "core:general.fumblesforced+rank"]
    ]],
    ["special", "Special teams", [
      ["fieldGoals",    "Field goals",          function(c){ return ofTotal(c, "kicking.fieldgoalsmade", "kicking.fieldgoalattempts"); }],
      ["longFieldGoal", "Longest field goal",   "core:kicking.longfieldgoalmade", null, " yards"],
      ["extraPoints",   "Extra points",         function(c){ return ofTotal(c, "kicking.extrapointsmade", "kicking.extrapointattempts"); }],
      ["puntAverage",   "Punting average",      "core:punting.grossavgpuntyards"],
      ["kickReturns",   "Kick return average",  "core:returning.yardsperkickreturn"],
      ["puntReturns",   "Punt return average",  "core:returning.yardsperpuntreturn"]
    ]],
    // Turnover margin, takeaways and giveaways are not ESPN's: its fumble
    // counts are short (Notre Dame 2026: 10 takeaways to the NCAA's 16), so
    // they are added up from its box scores (TeamOS.fbs.withTurnovers).
    ["turnovers", "Turnovers and penalties", [
      ["penalties",     "Penalties per game",   function(c){ return perGame(c, "miscellaneous.totalpenalties", "miscellaneous.totalpenaltyyards"); }]
    ]]
  ];
  function rawOf(map, k){ return map && map[k] ? map[k] : null; }
  function num(map, k){ var v=rawOf(map, k); return v && typeof v.value==="number" && isFinite(v.value) ? v.value : null; }
  function gamesOf(map){ return num(map, "general.gamesplayed") || num(map, "passing.teamgamesplayed"); }
  // "17 of 41 (41.5%)"; nothing when there were no attempts to count
  function ofTotal(map, made, att){
    var m=num(map, made), a=num(map, att);
    if(m==null || !a) return null;
    return m+" of "+a+" ("+(Math.round(m/a*1000)/10).toFixed(1)+"%)";
  }
  function possession(map){
    var t=num(map, "miscellaneous.possessiontimeseconds"), g=gamesOf(map);
    if(!t || !g) return null;
    var per=Math.round(t/g), m=Math.floor(per/60), sec=per%60;
    return m+":"+(sec<10?"0":"")+sec;
  }
  function perGame(map, count, yards){
    var n=num(map, count), y=num(map, yards), g=gamesOf(map);
    if(n==null || !g) return null;
    return (n/g).toFixed(1)+(y!=null ? " for "+(y/g).toFixed(1)+" yards" : "");
  }
  function flattenStats(d){
    var out={};
    var cats=pick(d,["splits","categories"],[])||[];
    cats.forEach(function(c){
      var cat=String((c&&c.name)||"").toLowerCase();
      (c.stats||[]).forEach(function(s){
        if(!s||!s.name) return;
        var v={
          value: typeof s.value==="number" ? s.value : null,
          display: s.displayValue!=null?s.displayValue:s.value,
          rank: typeof s.rank==="number" ? s.rank : null,
          rankText: s.rankDisplayValue||null
        };
        var n=String(s.name).toLowerCase();
        if(cat) out[cat+"."+n]=v;
        out[n]=v;
      });
    });
    return out;
  }

  /* ---------- season leaders: the Players view (W27 Phase 2) ----------
     ESPN's core API lists a team's season leaders by category, each up to
     25 deep: an athlete id and a summary line ("67/95, 963 YDS, 9 TD,
     1 INT"). The line is the provider's own; it is split into columns by its
     own labels, never re-derived. Names are not in it: they are joined by
     athlete id from what the app already has (the roster, and the season's
     box scores, which carry everyone who played - ESPN's roster leaves some
     out). A row with no name is left out and counted, never shown as an id.
     Kicking and punting have no leaders; their season figures are the Team
     view's. */
  var LEADER_TABLES=[
    { key:"passing",   label:"Passing",   line:"passingLeader",   extra:[["quarterbackRating","RTG"]] },
    { key:"rushing",   label:"Rushing",   line:"rushingLeader" },
    { key:"receiving", label:"Receiving", line:"receivingLeader" },
    { key:"defense",   label:"Defense",   cols:[["totalTackles","TCK"],["sacks","SACK"],["interceptions","INT"]] }
  ];
  function athleteId(l){
    var m=/\/athletes\/(\d+)/.exec(str(pick(l,["athlete","$ref"],"")));
    return m ? m[1] : null;
  }
  // "67/95, 963 YDS, 9 TD, 1 INT" -> [["C/ATT","67/95"],["YDS","963"],["TD","9"],["INT","1"]]
  function lineCells(line){
    var out=[];
    str(line).split(/,\s*/).forEach(function(t){
      var m;
      if((m=/^(\d+)\/(\d+)$/.exec(t))) out.push(["C/ATT", t]);
      else if((m=/^(-?[\d.]+)\s+([A-Z]+)$/.exec(t))) out.push([m[2], m[1]]);
    });
    return out;
  }
  function seasonLeaders(json){
    var cats={};
    (pick(json,["categories"],[])||[]).forEach(function(c){ if(c && c.name) cats[c.name]=c.leaders||[]; });
    function byId(name){
      var m={};
      (cats[name]||[]).forEach(function(l){ var id=athleteId(l); if(id && !(id in m)) m[id]=str(l.displayValue); });
      return m;
    }
    return LEADER_TABLES.map(function(t){
      var order=[], cells={}, labels=[];
      function add(id, label, value){
        if(!cells[id]){ cells[id]={}; order.push(id); }
        cells[id][label]=value;
        if(labels.indexOf(label)<0) labels.push(label);
      }
      if(t.line){
        (cats[t.line]||[]).forEach(function(l){
          var id=athleteId(l); if(!id || cells[id]) return;
          lineCells(l.displayValue).forEach(function(c){ add(id, c[0], c[1]); });
        });
        (t.extra||[]).forEach(function(x){
          var v=byId(x[0]);
          order.forEach(function(id){ if(v[id]!=null) add(id, x[1], v[id]); });
        });
      } else {
        t.cols.forEach(function(x){
          var v=byId(x[0]);
          (cats[x[0]]||[]).forEach(function(l){ var id=athleteId(l); if(id) add(id, x[1], v[id]); });
        });
        labels=t.cols.map(function(x){ return x[1]; }).filter(function(l){ return order.some(function(id){ return cells[id][l]!=null; }); });
      }
      return { key:t.key, label:t.label, labels:labels,
               rows: order.map(function(id){ return { id:id, stats: labels.map(function(l){ return cells[id][l]!=null ? cells[id][l] : "\u2013"; }) }; }) };
    }).filter(function(t){ return t.rows.length; });
  }
  // Everyone a game's box score names, by athlete id: the Players view's
  // second source of names.
  function boxNames(d){
    var out={};
    (pick(d,["boxscore","players"],[])||[]).forEach(function(g){
      (g.statistics||[]).forEach(function(c){
        (c.athletes||[]).forEach(function(a){
          var id=idOf(a.athlete), n=str(pick(a,["athlete","displayName"],""));
          if(id && n && !out[id]) out[id]=n;
        });
      });
    });
    return out;
  }

  /* ---------- team ---------- */

  // One season type per request. Asked for without one, ESPN returns the
  // season type it considers current: the regular season through November,
  // and - by the same rule - presumably only the postseason once bowls
  // begin. Bowl and CFP games never arrive with the regular season
  // (real payloads, 2026-09-25), so a season is two requests, joined below.
  var REGULAR=2, POSTSEASON=3;
  function teamSchedule(teamId, type, season){ return SITE+"/teams/"+teamId+"/schedule?seasontype="+type+(season==null?"":"&season="+encodeURIComponent(season)); }

  return {
    // The URLs app.js fetches. The service worker's data cache and the
    // page's cache-first paint are keyed on them, so a change of shape costs
    // every fan their offline copy once (app.js bridges the last change).
    scheduleUrl: function(config, season){
      return teamSchedule(config.sources.espn.teamId, REGULAR, season);
    },
    postseasonUrl: function(config){
      return teamSchedule(config.sources.espn.teamId, POSTSEASON);
    },
    // The same URLs for a team we have no config for - the preview needs the
    // opponent's results to work out what they have allowed.
    teamScheduleUrl: function(teamId){
      return teamSchedule(teamId, REGULAR);
    },
    teamPostseasonUrl: function(teamId){
      return teamSchedule(teamId, POSTSEASON);
    },
    // A regular-season payload and a postseason one -> one season, in the
    // same shape, for schedule() and scoreLines(). Either may be missing: no
    // postseason is the normal case until bowls are set. An event both
    // carry is kept once.
    joinSeason: function(regular, postseason){
      var seen={}, events=[];
      [regular, postseason].forEach(function(d){
        ((d&&d.events)||[]).forEach(function(ev){
          if(!ev || seen[ev.id]) return;
          seen[ev.id]=1; events.push(ev);
        });
      });
      return { events: events };
    },
    // ESPN's site roster stops at 100 athletes, alphabetically, unless asked
    // for more: Notre Dame's ran out at Viliamu-Asa (2026-10-10, a fan in the
    // stadium: Mark Zackery IV on the depth chart, not on the roster).
    // 200 covers any FBS roster (Notre Dame 111, Ohio State 119 that day).
    rosterUrl: function(config){
      return SITE+"/teams/"+config.sources.espn.teamId+"/roster?limit=200";
    },
    teamUrl: function(config){
      return SITE+"/teams/"+config.sources.espn.teamId;
    },
    scoreboardUrl: function(){
      return SITE+"/scoreboard?groups="+LEAGUE_GROUP+"&limit=400";
    },
    // The league's whole postseason for a season - every bowl and playoff
    // game - for postseasonSelected(). ESPN answers this as season type 3,
    // week 1; it refuses a date range (capture-fixture.yml, 2026-10-21).
    postseasonBoardUrl: function(season){
      return SITE+"/scoreboard?groups="+LEAGUE_GROUP+"&limit=400&seasontype="+POSTSEASON+"&week=1&dates="+season;
    },
    summaryUrl: function(gameId){
      return SITE+"/summary?event="+gameId;
    },
    newsUrl: function(config){
      return SITE+"/news?team="+config.sources.espn.teamId+"&limit=30";
    },
    // National ranks are not in the site API; they live in ESPN's core API.
    // `key` is a GameDetail side's opaque key; `season` the season year.
    // `type` 2 is the regular season, 3 the season with its postseason.
    seasonStatsUrl: function(key, season, type){
      return CORE+"/seasons/"+season+"/types/"+(type||2)+"/teams/"+key+"/statistics";
    },
    // The site API's team statistics: the team's own figures and, under
    // `opponent`, what it allowed (the Stats screen's defense rows).
    // A team's season leaders (the Players view): core API, by season type.
    leadersUrl: function(key, season, type){
      return CORE+"/seasons/"+season+"/types/"+(type||2)+"/teams/"+key+"/leaders";
    },
    seasonLeaders: function(json){ return seasonLeaders(clean(json)); },
    boxNames: function(d){ return boxNames(clean(d)); },
    // Leader tables with names joined from `names` ({ id: name }). A row
    // without a name is left out and counted.
    namedLeaders: function(tables, names){
      var unnamed={};
      var out=(tables||[]).map(function(t){
        return { key:t.key, label:t.label, labels:t.labels,
                 rows: t.rows.filter(function(r){ if(names && names[r.id]) return true; unnamed[r.id]=1; return false; })
                             .map(function(r){ return { id:r.id, name:names[r.id], stats:r.stats }; }) };
      }).filter(function(t){ return t.rows.length; });
      return { tables: out, unnamed: Object.keys(unnamed).length };
    },
    homeField: homeField,
    teamStatsUrl: function(key){
      return SITE+"/teams/"+key+"/statistics";
    },
    // The school the site API's team statistics are for ("Notre Dame"); ""
    // when it says none.
    teamSchool: function(site){
      return str((site && site.team && site.team.location) || "");
    },
    rankingsUrl: function(){
      return SITE+"/rankings";
    },

    // A program's mark (logo), hosted by the provider. The Suite asks for a
    // team's mark and never learns how the provider builds the address - the
    // same URL ESPN's own payloads carry as team.logo. `dark` is the variant
    // drawn for dark backgrounds. No id, no mark: the view shows its own
    // fallback (the program's initials), never a broken image.
    // A mark is drawn at 3.5rem at most, so it is asked for at 180 pixels -
    // ESPN's own resizer, 3 to 8 KB rather than the 20 to 43 KB of its 500;
    // `full` is the 500, for Home's watermark, drawn up to 25rem (2026-10-27).
    mark: function(providerId, dark, full){
      var id=String(providerId==null?"":providerId);
      if(!/^[0-9]+$/.test(id)) return null;
      var path="/i/teamlogos/ncaa/"+(dark?"500-dark":"500")+"/"+id+".png";
      return full ? "https://a.espncdn.com"+path : "https://a.espncdn.com/combiner/i?img="+path+"&w=180&h=180";
    },

    // ESPN's roster payload -> RosterGroup[]: { key, label, players }. Either a
    // flat athletes array or one grouped by unit; empty units (IR, practice
    // squad) are dropped, and a flat list becomes one group called "Roster".
    roster: function(json){
      json=clean(json);
      var groups=[];
      var a=(json&&json.athletes)||[];
      if(a.length && a[0] && Array.isArray(a[0].items)){
        a.forEach(function(g){
          var items=g.items||[];
          if(!items.length) return;
          var key=String(g.position||g.name||"squad").toLowerCase();
          groups.push({ key:key, label:groupLabel(key, g.text||g.name), players:items.map(player) });
        });
      }
      if(!groups.length) groups.push({ key:"all", label:"Roster", players:a.map(player) });
      return groups;
    },

    // ESPN's team payload -> TeamStatus: { rank, record }. rank is null
    // outside the top 25; record is the overall summary ("2-0") or null when
    // ESPN sends none.
    teamStatus: function(json){
      var t=(json&&json.team)||{};
      // The overall record, by name rather than by position: ESPN usually
      // sends one item but is free to send home/away/conference beside it,
      // and reading whichever happened to be first is how a header ends up
      // showing a 0-0 split record during a season.
      var items=(t.record&&t.record.items)||[];
      var r=items.filter(function(x){ return x && x.type==="total"; })[0] || items[0];
      return {
        rank:   (t.rank && t.rank<TOP25) ? t.rank : null,
        record: r ? str(r.summary) : null
      };
    },

    // ESPN's schedule payload -> Game[], oldest first.
    schedule: function(json, team, config){
      return ((clean(json)&&json.events)||[]).map(function(ev){ return game(ev, team, config); })
        .sort(function(a,b){ return new Date(a.date)-new Date(b.date); });
    },

    // The pregame line and total from ESPN's game summary, for a Game the
    // schedule payload gave no odds for. null when ESPN has none either.
    gameOdds: function(summary){
      return oddsOf(summary&&summary.pickcenter&&summary.pickcenter[0]);
    },

    // ESPN's scoreboard payload (every game the league is showing this week) ->
    // LeagueGame[], oldest first. Ranked games are the ones with a side rank.
    scoreboard: function(json, config){
      return ((clean(json)&&json.events)||[]).map(function(ev){ return leagueGame(ev, config); })
        .sort(function(a,b){ return new Date(a.date)-new Date(b.date); });
    },

    // ESPN's rankings payload -> Poll[]: only the polls that bear on an FBS
    // team, CFP first, one per label when ESPN publishes a poll twice.
    rankings: function(json, config){
      var seen={};
      clean(json);
      return ((json&&json.rankings)||[])
        .filter(function(r){ return (r.ranks||[]).length && isFBS(r); })
        .sort(function(a,b){ return pollOrder(a)-pollOrder(b); })
        .filter(function(r){ var k=pollLabel(r); if(seen[k]) return false; seen[k]=1; return true; })
        .map(function(r){ return poll(r, config); });
    },

    // This season's polls, week by week (data/league/rankings-<season>.json,
    // kept by tools/producers/rankings_history.py from ESPN's core API) ->
    // { ap, coaches, cfp: Week[] }, oldest first. A Week is { id, label,
    // date, poll }: id is the route's ("pre", "w8", "final") and poll is the
    // same Poll the current feed gives, so one table draws either. Null for
    // a file that is not a kept season.
    rankingsHistory: function(json, config){
      if(!json || typeof json.polls!=="object" || !json.polls) return null;
      var teamId=config.sources.espn.teamId, teams=json.teams||{}, out={};
      [["ap","AP"],["coaches","Coaches"],["cfp","CFP"]].forEach(function(k){
        out[k[0]]=(json.polls[k[0]]||[]).filter(function(w){ return w && w.id && Array.isArray(w.ranks) && w.ranks.length; }).map(function(w){
          return { id: str(w.id), label: str(w.label), date: w.date ? str(w.date) : null, poll: {
            key: k[1], label: k[1], name: str(w.name||k[1]), asOf: str(w.label),
            updated: w.updated||w.date ? str(w.updated||w.date) : null, released: w.date ? str(w.date) : null,
            last: w.id==="final",
            ranks: w.ranks.map(function(r){
              var t=teams[r.id]||{}, prev=typeof r.previous==="number" ? r.previous : null;
              return { rank: r.rank, team: str(t.name||""), abbr: t.abbr ? str(t.abbr) : null, providerId: str(r.id),
                       record: str(r.record), previous: prev>0 ? prev : null, isNew: prev===0,
                       change: prev>0 ? prev-r.rank : null, mine: String(r.id)===teamId };
            }) } };
        });
      });
      return out;
    },

    // ESPN's game summary -> GameDetail (docs/03_DOMAIN_MODEL.md).
    gameDetail: function(d, team, config){ return gameDetail(clean(d), team, config); },

    // Whether a game summary is itself a finished game's: ESPN's own
    // completed flag. A summary fetched while the schedule already says
    // "final" can still be a mid-game copy - the worker's offline copy, or
    // ESPN's summary lagging its scoreboard - and must never be kept as the
    // final one.
    summaryFinal: function(json){
      var st=pick(json,["header","competitions",0,"status","type"],null);
      return !!st && st.completed===true;
    },

    // ESPN's team news -> NewsItem[] { title, summary, link, image, source,
    // publishedAt }, in the feed's own order (ESPN does not sort it; the
    // view does). Articles with no headline or no web link are
    // dropped here - nothing could be shown for them. A link or image that
    // is not plain http(s) is no link at all: it is written into an href or
    // src, and a javascript: address there would run on a tap.
    news: function(json){
      return ((clean(json)&&json.articles)||[]).map(function(a){
        var t=a.published ? Date.parse(a.published) : NaN;
        return {
          title:       str(a.headline),
          // the story's own one-line summary, for Suite's preview of it
          summary:     str(a.description),
          link:        webUrl(a.links&&a.links.web&&a.links.web.href),
          image:       webUrl(a.images&&a.images[0]&&a.images[0].url) || "",
          source:      "ESPN",
          publishedAt: isNaN(t) ? null : t
        };
      }).filter(function(n){ return n.link && n.title; });
    },

    // ESPN's core-API season statistics for one team -> SeasonStat[]: the
    // nine matchup-preview rows in a fixed order, value null where the feed
    // has nothing under any of the names that row is filed under. A row with
    // no names at all is one this provider cannot answer; it comes back null
    // for TeamOS.season to fill, and the view skips it if nothing does.
    seasonStats: function(json){
      var map=flattenStats(json);
      return PREVIEW_ROWS.map(function(r){
        var names=r[2], hit=null;
        for(var i=0;i<names.length&&!hit;i++) hit=map[names[i]]||null;
        var ranked=hit && !(r[3] && r[3].unranked);
        return { key:r[0], label:r[1],
                 value: hit ? str(hit.display) : null,
                 rank: ranked ? hit.rank : null,
                 rankText: ranked ? hit.rankText : null };
      });
    },

    // The better displayed matchup value, including rows without national
    // ranks. Lower points/yards allowed is better; the other nine-row
    // matchup metrics reward more. A tie or an incomplete pair has no edge.
    matchupBetter: function(a, b){
      if(!a || !b || a.key!==b.key || !PREVIEW_ROWS.some(function(r){ return r[0]===a.key; })) return null;
      function value(v){
        if(v==null || String(v).trim()==="") return null;
        var n=Number(String(v).replace(/,/g,""));
        return isFinite(n) ? n : null;
      }
      var x=value(a.value), y=value(b.value);
      if(x==null || y==null || x===y) return null;
      var lower=a.key==="pointsAllowed" || a.key==="rushDefense" || a.key==="passDefense";
      return (lower ? x<y : x>y) ? "us" : "them";
    },

    // A team's season, for the Stats screen's Team view (W27). `core` is the
    // core API's season statistics (seasonStatsUrl), `site` the site API's
    // team statistics (teamStatsUrl), whose `opponent` section is what the
    // team allowed. Either may be missing: its rows are simply left out.
    // -> { games, groups: [{ id, label, rows: [{ key, label, value, rank }] }] }
    // value is the display string; rank the provider's rank text or null.
    teamSeason: function(core, site){
      var c=core ? flattenStats(core) : null;
      var oppCats=site && site.results && site.results.opponent;
      var o=oppCats ? flattenStats({ splits:{ categories: oppCats } }) : null;
      var groups=TEAM_GROUPS.map(function(g){
        var rows=[];
        g[2].forEach(function(r){
          var value=null, rank=null, how=r[2];
          if(typeof how==="function"){ value=c ? how(c) : null; }
          else {
            var m=/^(core|opp):([a-z.]+)(\+rank)?$/.exec(how), map=m[1]==="core" ? c : o, hit=rawOf(map, m[2]);
            if(hit && hit.display!=null && hit.display!==""){ value=str(hit.display); if(m[3] && hit.rankText) rank=str(hit.rankText); }
          }
          if(r[3] && c && rawOf(c, r[3]) && rawOf(c, r[3]).rankText) rank=str(rawOf(c, r[3]).rankText);
          if(value!=null && r[4]) value+=r[4];
          if(value!=null) rows.push({ key:r[0], label:r[1], value:value, rank:rank });
        });
        return { id:g[0], label:g[1], rows:rows };
      }).filter(function(g){ return g.rows.length; });
      return { games: c ? gamesOf(c) : null, groups: groups };
    },
    // Which season type holds the whole season so far: the postseason one
    // (3) once a postseason game has been played - its figures are
    // cumulative, regular season included (Notre Dame 2024: 16 games) -
    // otherwise the regular season (2).
    // The league's postseason payload (the scoreboard asked for season type
    // 3) -> whether selection has happened: a playoff First Round game lists
    // two real teams. Bowls and the bracket are announced together, so from
    // then on a team with no postseason game has none (TeamOS.season.phase).
    // A game listed before selection names a placeholder, not a team, and
    // does not count. null when the payload says nothing either way.
    // ESPN's rankings payload -> the playoff field as seeded by the
    // committee: [{ seed, providerId, name, abbr, record }], seed 1 first;
    // null until the seedings are published (Selection Day). Nothing is
    // projected: no seedings, no field.
    cfpSeeds: function(json){
      var r=((json&&json.rankings)||[]).filter(isSeedings)[0];
      if(!r || !(r.ranks||[]).length) return null;
      var out=r.ranks.map(function(x){
        var t=x.team||{}, seed=Number(x.current);
        // named as Rankings names the same entry: the rankings payload's
        // team has nickname/location ("Indiana"), not a display name
        return { seed:seed, providerId:idOf(t), name:str(t.nickname||t.location||t.name||t.shortDisplayName), abbr:t.abbreviation ? str(t.abbreviation) : null,
                 record:x.recordSummary ? str(x.recordSummary) : null };
      }).filter(function(x){ return Number.isInteger(x.seed) && x.seed>0 && x.providerId; });
      out.sort(function(a,b){ return a.seed-b.seed; });
      return out.length ? out : null;
    },
    // The league's postseason board (postseasonBoardUrl) -> its playoff
    // games as LeagueGames, each with its stage (round, bowl). Bowls and
    // other games are left out.
    // ... and every bowl and playoff game on it, for where a team is headed
    // before its own schedule lists the game (TeamOS.season.between).
    postseasonGames: function(json, config){
      return ((json&&json.events)||[]).map(function(ev){ return leagueGame(ev, config); })
        .filter(function(g){ return g.stage && (g.stage.kind==="playoff" || g.stage.kind==="bowl"); });
    },
    playoffGames: function(json, config){
      return ((json&&json.events)||[]).map(function(ev){ return leagueGame(ev, config); })
        .filter(function(g){ return g.stage && g.stage.kind==="playoff"; });
    },

    postseasonSelected: function(payload){
      var evs=(payload&&payload.events)||null;
      if(!evs) return null;
      return evs.some(function(ev){
        var comp=(ev.competitions&&ev.competitions[0])||{}, st=stageOf(comp), cs=comp.competitors||[];
        return !!st && st.round==="First Round" && cs.length===2 && cs.every(function(c){
          var tm=c.team||{};
          return !!idOf(tm) && !/\bTBD\b|to be (determined|announced)/i.test(tm.displayName||tm.name||"");
        });
      });
    },

    seasonTypeFor: function(postseason){
      var played=((postseason&&postseason.events)||[]).some(function(ev){
        var c=(ev.competitions&&ev.competitions[0])||{}, st=(c.status&&c.status.type)||{};
        return st.completed===true || st.state==="post";
      });
      return played ? POSTSEASON : REGULAR;
    },

    // A team's own schedule payload -> the score line of every game on it,
    // from that team's point of view: { state, us, them }. The same three
    // fields a Game carries, so TeamOS.season reads either. This exists
    // because the preview needs the OPPONENT's results, and Game requires a
    // team config that only the configured team has.
    scoreLines: function(json, teamId){
      var id=str(teamId);
      return ((json&&json.events)||[]).map(function(ev){
        var comp=(ev.competitions&&ev.competitions[0])||{}, cs=comp.competitors||[];
        var us=null, them=null;
        cs.forEach(function(c){
          var cid=c.id||(c.team&&c.team.id);
          if(str(cid)===id) us=c; else them=c;
        });
        var stat=comp.status||ev.status||{}, st=stat.type||{};
        // the status too, so a canceled or postponed game (ESPN's state
        // "post") is never averaged as played (Codex, #248)
        return { state: st.state||"pre", status: gameStatus(stat).status, us: scoreOf(us), them: scoreOf(them) };
      });
    }
  };
})();
