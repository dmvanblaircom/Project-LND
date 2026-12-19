#!/usr/bin/env node
/* Check the TeamOS ESPN adapter against a fixture.

   Loads the same four files the page loads - the team config, the Team
   model, snapshot ownership, the ESPN adapter - into a bare Node scope with
   no window, no document and no fetch, so the adapter cannot quietly depend
   on any of them. Then runs the fixtures in tools/fixtures/ through it and
   checks what comes out: Games (shape, the team's point of view, neutral
   sites, broadcasts and the fallback, series), roster groups and Players,
   the team's rank and record - and that nothing ESPN-shaped leaks through.
   A second context loads the Ohio State config and checks that the two
   teams get different answers from TeamOS.snapshots down the same code.

   Usage:  node tools/adaptercheck.js
   Exit status is 1 if anything fails, so it can gate a push. */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");

var root = path.join(__dirname, "..");
function read(p) { return fs.readFileSync(path.join(root, p), "utf8"); }

// A context with nothing but the two globals the scripts define.
function load(teamFile) {
  var c = vm.createContext({});
  [teamFile, "teamos/team.js", "teamos/snapshots.js", "teamos/identity.js", "teamos/live.js", "teamos/season.js", "teamos/espn.js", "teamos/fbs.js"].forEach(function (f) {
    vm.runInContext(read(f), c, { filename: f });
  });
  return c;
}
var ctx = load("teams/notre-dame.js");
var TEAM_CONFIG = ctx.TEAM_CONFIG, TeamOS = ctx.TeamOS;
var fixture = JSON.parse(read("tools/fixtures/espn-schedule.json"));

var failures = 0;
function ok(cond, what) {
  if (cond) { console.log("  ok   " + what); return; }
  failures++; console.log("  FAIL " + what);
}
function eq(a, b, what) { ok(JSON.stringify(a) === JSON.stringify(b), what + " = " + JSON.stringify(b)); }

// ---- source hygiene ----
var src = read("teamos/espn.js");
console.log("teamos/espn.js");
ok(!/\bfetch\s*\(/.test(src),                          "does not call fetch()");
ok(!/\b(document|window|navigator|localStorage|caches)\b/.test(src), "does not touch the DOM or browser storage");
ok(!/\bTEAM_ID\b|\bS\.\w|\bTEAM\b(?!_CONFIG)/.test(src), "does not read application globals (TEAM, TEAM_ID, S)");
ok(typeof ctx.window === "undefined" && typeof ctx.fetch === "undefined", "ran with no window and no fetch");

// ---- URL ----
console.log("scheduleUrl");
eq(TeamOS.espn.scheduleUrl(TEAM_CONFIG),
   "https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/87/schedule?seasontype=2",
   "the regular season, asked for by type (the SW cache key; app.js bridges the old, typeless one)");
eq(TeamOS.espn.postseasonUrl(TEAM_CONFIG),
   "https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/87/schedule?seasontype=3",
   "the postseason is its own request: ESPN never sends bowls with the regular season");

// ---- schedule ----
var team = TeamOS.createTeam(TEAM_CONFIG.team);
var games = TeamOS.espn.schedule(fixture, team, TEAM_CONFIG);
var byId = {}; games.forEach(function (g) { byId[g.id] = g; });
var SHAPE = ["id","date","timeSet","home","neutral","oppName","oppRank",
             "oppProviderId","oppAbbr","usRank","usRecord","oppRecord","venue","city","venueState","zip",
             "net","odds","series","seriesKind","state","detail","status","hasStarted","period","clock","newDate","us","them","won","postseason","stage"];
var LEAK = /competitions|competitors|curatedRank|pickcenter|neutralSite|geoBroadcasts|timeValid|shortDetail|displayValue|zipCode|homeAway|espn/i;

console.log("schedule()");
eq(games.length, 4, "one Game per event");
ok(games.every(function (g) { return g.oppProviderId === null || /^[0-9]+$/.test(g.oppProviderId); }),
   "the opponent's provider id is digits or null - it only ever feeds TeamOS.espn.mark");
ok(games.some(function (g) { return g.oppProviderId; }), "and the fixture's opponents have one");
ok(games.every(function (g) { return g.usRecord === null || /^\d+-\d+/.test(g.usRecord); }), "a record is 'W-L' or absent, never invented");
eq(games.map(function (g) { return g.id; }), ["401858438","401858453","401858460","401858471"], "sorted oldest first");
games.forEach(function (g) {
  eq(Object.keys(g), SHAPE, g.id + " has exactly the documented Game fields");
  ok(!LEAK.test(JSON.stringify(g)), g.id + " carries no ESPN keys or names");
  ok(!("state" in g) || ["pre","in","post"].indexOf(g.state) > -1, g.id + " state is a game status (" + g.state + ")");
});

var msu = byId["401858453"], wis = byId["401858438"], navy = byId["401858471"], pur = byId["401858460"];

console.log("home game, future (Michigan St)");
eq([msu.home, msu.neutral, msu.state, msu.timeSet], [true, false, "pre", true], "home, not neutral, pre, time set");
eq([msu.oppName, msu.oppRank], ["Michigan St", null], "opponent by short name; unranked -> null");
eq([msu.venue, msu.city, msu.venueState, msu.zip], ["Notre Dame Stadium","Notre Dame","IN","46556"], "venue fields; venueState is the U.S. state");
eq(msu.net, "NBC", "broadcast from competition.broadcasts");
eq(msu.series, "Megaphone Trophy", "series from config");
// won is `winner===true` whenever our side is present, so a future game reads false, not null - as it always has
eq([msu.us, msu.them, msu.won, msu.odds], [null, null, false, null], "no score, not won, no odds before kickoff");

console.log("final at a neutral pro venue, listed home (Wisconsin at Lambeau)");
eq([wis.home, wis.neutral, wis.state, wis.detail], [true, true, "post", "Final"], "listed home but neutral; post; detail");
eq([wis.us, wis.them, wis.won], ["41","13", true], "score from our side and theirs; won");
eq(wis.series, "Shamrock Series", "series from config");
eq(wis.venueState, "WI", "venueState");

console.log("away at a neutral venue (Navy at Gillette)");
eq([navy.home, navy.neutral, navy.oppName, navy.series], [false, true, "Navy", "Rip Miller Trophy"], "away, neutral, series");
eq(navy.net, "CBS", "broadcast found in geoBroadcasts only");

console.log("away, placeholder kickoff, no broadcast (Purdue)");
eq([pur.home, pur.neutral, pur.timeSet], [false, false, false], "away, real home field, time not set");
eq(pur.net, "Peacock", "broadcast fallback from config.sources.espn.broadcastFallback");
eq(pur.series, "Shillelagh Trophy", "series from config");

// Code review, 2026-10-01: a college team's own stadium is never "neutral" by
// name. Miami plays at Hard Rock; a road game there is a road game.
console.log("away at a college home field that also hosts bowls (Miami at Hard Rock)");
function venueGame(name, neutralSite) {
  var e = JSON.parse(JSON.stringify(fixture.events.filter(function (x) { return x.id === "401858460"; })[0]));
  e.competitions[0].venue.fullName = name;
  if (neutralSite === undefined) delete e.competitions[0].neutralSite; else e.competitions[0].neutralSite = neutralSite;
  return TeamOS.espn.schedule({ events: [e] }, team, TEAM_CONFIG)[0];
}
eq([venueGame("Hard Rock Stadium", false).home, venueGame("Hard Rock Stadium", false).neutral], [false, false], "away, not neutral");
eq(venueGame("Hard Rock Stadium", true).neutral, true, "the Orange Bowl there, which ESPN marks neutral, still is");
[["Raymond James Stadium", "USF"], ["Alamodome", "UTSA"], ["Allegiant Stadium", "UNLV"]].forEach(function (v) {
  eq(venueGame(v[0], false).neutral, false, "nor at " + v[0] + " (" + v[1] + ")");
});
eq(venueGame("Gillette Stadium", false).neutral, true, "a pro venue no college calls home stays neutral whatever ESPN says");

// W21 (David, 2026-10-01): each series entry says what it is, and only a
// trophy gets the trophy mark on Game.
console.log("series kinds: trophy, rivalry, event");
eq([msu.seriesKind, pur.seriesKind, navy.seriesKind], ["trophy", "trophy", "trophy"], "a trophy game is a trophy");
eq(wis.seriesKind, "event", "the Shamrock Series is an event, not a trophy");
["teams/notre-dame.js", "teams/ohio-state.js"].forEach(function (f) {
  var sr = load(f).TEAM_CONFIG.series || [];
  ok(sr.every(function (e) { return !Array.isArray(e) && e.match && typeof e.match.test === "function" && e.name && /^(trophy|rivalry|event)$/.test(e.kind); }),
     f + ": every series entry has a pattern, a name and a kind (" + sr.length + ")");
});
var osuSeries = load("teams/ohio-state.js").TEAM_CONFIG.series;
function osuMatch(name) { var e = osuSeries.filter(function (x) { return x.match.test(name); })[0]; return e ? e.name + "/" + e.kind : null; }
eq(osuMatch("Michigan Wolverines"), "The Game/rivalry", "Ohio State-Michigan is The Game, a rivalry");
eq(osuMatch("Michigan State Spartans"), null, "and Michigan State is not The Game");
eq(osuMatch("Illinois Fighting Illini"), "Illibuck Trophy/trophy", "the Illibuck stays a trophy");

// ---- gameOdds ----
console.log("gameOdds()");
eq(TeamOS.espn.gameOdds({ pickcenter: [{ details: "ND -29.5", overUnder: 52.5 }] }), { line: "ND -29.5", total: 52.5, provider: null }, "line and total from pickcenter; no provider named, none assumed");
eq(TeamOS.espn.gameOdds({ pickcenter: [{ overUnder: 50 }] }), { line: null, total: 50, provider: null }, "missing line -> null, total kept");
eq(TeamOS.espn.gameOdds({ pickcenter: [{ details: "ND -7", overUnder: 51, provider: { name: "Any Book" } }] }).provider, "Any Book",
   "the provider the feed names is kept as provenance, whoever it is (decision 0025)");
eq(TeamOS.espn.gameOdds({ pickcenter: [{ provider: { name: "Any Book" } }] }), null, "a provider with no numbers is not odds");
eq(TeamOS.espn.gameOdds({}), null, "no pickcenter -> null");
eq(TeamOS.espn.gameOdds(null), null, "no summary -> null");

// ---- roster ----
var rosterFixture = JSON.parse(read("tools/fixtures/espn-roster.json"));
var PLAYER = ["id","name","jersey","position","positionName","height","weight","classYear","hometown","photo"];
var PLEAK = /displayName|fullName|displayHeight|displayWeight|experience|birthPlace|abbreviation|athletes|espn/i;

console.log("rosterUrl / teamUrl");
eq(TeamOS.espn.rosterUrl(TEAM_CONFIG),
   "https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/87/roster?limit=200",
   "roster URL: every athlete (ESPN stops at 100 without a limit); the worker's cache matches it across the query (ignoreSearch)");
eq(TeamOS.espn.teamUrl(TEAM_CONFIG),
   "https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/87",
   "team URL unchanged (SW cache key)");

console.log("roster()");
var groups = TeamOS.espn.roster(rosterFixture);
eq(groups.map(function (g) { return g.key + ":" + g.label + ":" + g.players.length; }),
   ["offense:Offense:2", "defense:Defense:1", "specialteam:Special Teams:2"],
   "groups keyed on ESPN's unit key, labelled, empty units dropped");
groups.forEach(function (g) {
  eq(Object.keys(g), ["key","label","players"], g.key + " group has exactly key/label/players");
  g.players.forEach(function (p) {
    eq(Object.keys(p), PLAYER, p.name + " has exactly the documented Player fields");
    eq(Object.keys(p.hometown), ["city","state"], p.name + " hometown is {city, state}");
    ok(!PLEAK.test(JSON.stringify(p)), p.name + " carries no ESPN keys or names");
    ok(typeof p.jersey === "string", p.name + " jersey is a string (the sort parses it)");
  });
});
var absher = groups[0].players[0], scaife = groups[2].players[0], walkon = groups[2].players[1];
eq(absher, { id:"4917976", name:"Sullivan Absher", jersey:"75", position:"OL", positionName:"Offensive Lineman",
             height:"6' 7\"", weight:"320 lbs", classYear:"SR", hometown:{ city:"Belmont", state:"NC" }, photo:null },
   "full player: abbreviation shown, full position name kept for search, class abbreviation");
eq([scaife.hometown.city, scaife.hometown.state], ["West Perth", ""], "missing state -> empty string, not undefined");
eq(walkon, { id:"0000001", name:"Walk On", jersey:"", position:"Long Snapper", positionName:"Long Snapper",
             height:"", weight:"", classYear:"", hometown:{ city:"", state:"" }, photo:null },
   "sparse athlete: no jersey/height/weight/class/hometown -> empty strings; position falls back to name");
eq(TeamOS.espn.roster({ athletes: [absherRaw(), absherRaw()] }).map(function (g) { return g.key + ":" + g.label + ":" + g.players.length; }),
   ["all:Roster:2"], "a flat athletes array becomes one group called Roster");
eq(TeamOS.espn.roster({}).map(function (g) { return g.key + ":" + g.players.length; }), ["all:0"], "no athletes -> one empty group");
var realRoster = TeamOS.espn.roster(JSON.parse(read("tools/fixtures/espn-roster-nd-sep24.json")));
var carr = realRoster.reduce(function (a, g) { return a.concat(g.players); }, []).filter(function (p) { return p.name === "CJ Carr"; })[0];
ok(carr && /^https:\/\/a\.espncdn\.com\/i\/headshots\/college-football\/players\/full\/\d+\.png$/.test(carr.photo),
   "a real roster player carries the provider's headshot URL as photo");
// the key is lowercased before the camelCase split, so an unknown unit gets a plain capital - as it always has
eq(TeamOS.espn.roster({ athletes: [{ position: "someNewUnit", items: [absherRaw()] }] })[0].label, "Somenewunit", "unknown unit key is capitalised, not in the label map");
function absherRaw() { return rosterFixture.athletes[0].items[0]; }

// ---- team status ----
var teamFixture = JSON.parse(read("tools/fixtures/espn-team.json"));
console.log("teamStatus()");
eq(TeamOS.espn.teamStatus(teamFixture), { rank: 3, record: "2-0" }, "rank and overall record");
eq(TeamOS.espn.teamStatus({ team: { rank: 40, record: { items: [{ summary: "1-1" }] } } }), { rank: null, record: "1-1" }, "rank outside the top 25 -> null");
eq(TeamOS.espn.teamStatus({ team: { rank: 3 } }), { rank: 3, record: null }, "no record -> null");
eq(TeamOS.espn.teamStatus({}), { rank: null, record: null }, "empty payload");
eq(Object.keys(TeamOS.espn.teamStatus(teamFixture)), ["rank","record"], "exactly rank and record");

// ---- scoreboard ----
var sbFixture = JSON.parse(read("tools/fixtures/espn-scoreboard.json"));
var LG = ["id","date","timeSet","state","status","hasStarted","period","clock","detail","venue","city","indoor","stage","net","odds","home","away","mine","live"];
var SIDE_LG = ["name","abbr","providerId","rank","record","score"];
var LGLEAK = /competitions|competitors|curatedRank|homeAway|shortDetail|situation|downDistanceText|geoBroadcasts|displayName|espn/i;

console.log("scoreboardUrl / rankingsUrl");
eq(TeamOS.espn.scoreboardUrl(),
   "https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?groups=80&limit=400",
   "scoreboard URL unchanged (SW cache key)");
eq(TeamOS.espn.rankingsUrl(),
   "https://site.api.espn.com/apis/site/v2/sports/football/college-football/rankings",
   "rankings URL unchanged (SW cache key)");

console.log("scoreboard()");
var lgs = TeamOS.espn.scoreboard(sbFixture, TEAM_CONFIG);
var lgById = {}; lgs.forEach(function (g) { lgById[g.id] = g; });
eq(lgs.length, 4, "one LeagueGame per event, including unranked ones");
eq(lgs.map(function (g) { return g.id; }), ["401858100","401858225","401858226","401858460"], "sorted oldest first");
lgs.forEach(function (g) {
  eq(Object.keys(g), LG, g.id + " has exactly the documented LeagueGame fields");
  eq(Object.keys(g.home), SIDE_LG, g.id + " home side has exactly the documented fields");
  eq(Object.keys(g.away), SIDE_LG, g.id + " away side has exactly the documented fields");
  // `net` is the broadcaster's own name and can legitimately be "ESPN"; test everything else
  ok(!LGLEAK.test(JSON.stringify(Object.assign({}, g, { net: "" }))), g.id + " carries no ESPN keys or names (outside the broadcaster's name)");
  ok(typeof g.id === "string", g.id + " id is a string (rows are keyed on it)");
});
var mia = lgById["401858226"], pitt = lgById["401858225"], uga = lgById["401858100"], pur = lgById["401858460"];
eq([mia.state, mia.timeSet, mia.detail, mia.venue], ["pre", true, "9/18 - 7:30 PM EDT", "Allegacy Federal Credit Union Stadium"], "future game: state, time, detail, venue");
eq([mia.away, mia.home], [{ name:"Miami", abbr:null, providerId:"2390", rank:5, record:null, score:"0" },
                         { name:"Wake Forest", abbr:null, providerId:"154", rank:null, record:null, score:"0" }],
   "sides: ranked away, unranked home, scores as strings; no abbreviation or record in the payload -> null");
eq([mia.net, mia.odds, mia.mine, mia.live], ["ESPN", { line:"MIA -20.5", total:56.5, provider:null }, false, null], "broadcast from names[], odds, not ours, not live");
eq([pitt.state, pitt.live], ["in", { downDistance:"1st & 10 at PITT 20", short:"1st & 10", spot:"", possession:null, lastPlay:"T. Woody kickoff 65 yards, returned 20 yards by T. Robinson", lastPlayAt:"3:28", lastPlayKind:null, lastPlaySide:null }], "live game carries down/distance and last play, the snap's clock lifted out of the words");

// Between plays: what the last play was, and whose (for TeamOS.live.withBall).
// The shapes are today's real ones (2026-09-26 scoreboards): a kickoff tagged
// with the team that received it, a score with the team that scored.
function withLast(type, teamId, possession) {
  var ev = JSON.parse(JSON.stringify(sbFixture.events.filter(function (e) { return e.id === "401858225"; })[0]));
  var c = ev.competitions[0]; c.situation = c.situation || {};
  c.situation.possession = possession || null;
  c.situation.lastPlay = { type: { text: type }, team: teamId ? { id: teamId } : undefined, text: "x" };
  return TeamOS.espn.scoreboard({ events: [ev] }, TEAM_CONFIG)[0].live;
}
eq([withLast("Kickoff", "221").lastPlayKind, withLast("Kickoff", "221").lastPlaySide], ["kickoff", "home"], "a kickoff, and the side that received it");
eq([withLast("Extra Point Good", "183").lastPlayKind, withLast("Extra Point Good", "183").lastPlaySide], ["score", "away"], "an extra point, and the side that scored");
eq(["Passing Touchdown", "Field Goal Good", "Two Point Pass", "Interception Return Touchdown"].map(function (t) { return withLast(t, "221").lastPlayKind; }),
   ["score", "score", "score", "score"], "touchdowns, field goals and two-point tries are scores");
eq(["Safety", "Timeout", "End Period", "Rush", "Kickoff Return (Offense)"].map(function (t) { return withLast(t, "221").lastPlayKind; }),
   [null, null, null, null, null], "a safety, a timeout, the end of a period, a snap or a return are not");
eq(withLast("Kickoff", null).lastPlaySide, null, "no team on the play: no side");

// Live scan #11: right after an extra point ESPN's last play is only
// "(C. Talty KICK)" (South Carolina-Alabama, 2026-09-26 8:15 PM ET).
function lastText(type, text) {
  var ev = JSON.parse(JSON.stringify(sbFixture.events.filter(function (e) { return e.id === "401858225"; })[0]));
  var c = ev.competitions[0]; c.situation = c.situation || {};
  c.situation.lastPlay = { type: { text: type }, team: { id: "221" }, text: text };
  return TeamOS.espn.scoreboard({ events: [ev] }, TEAM_CONFIG)[0].live.lastPlay;
}
eq(lastText("Extra Point Good", "(C. Talty KICK)"), "Extra point good (C. Talty)",
   "a bare good extra point reads as one: the words from the play's type, the kicker from its text");
eq([lastText("Extra Point Missed", "(C. Talty KICK)"), lastText("Extra Point Good", "C. Talty extra point is good"),
    lastText("Kickoff", "(C. Talty KICK)")],
   ["(C. Talty KICK)", "C. Talty extra point is good", "(C. Talty KICK)"],
   "any other type or shape stays exactly as ESPN wrote it");
var patSum = JSON.parse(read("tools/fixtures/espn-summary-pur-downs.json"));
patSum.drives.current.plays.push({ text: "(S. Porath KICK)", type: { text: "Extra Point Good" }, clock: { displayValue: "4:05" } });
eq(TeamOS.espn.gameDetail(patSum, team, TEAM_CONFIG).lastPlay.text, "Extra point good (S. Porath)",
   "and the Game screen's last play, from the drive, reads the same");
eq([pitt.home.rank, pitt.away.rank], [null, null], "unranked on both sides (drives live-anywhere but not the ranked list)");
eq([uga.state, uga.home.score, uga.away.score, uga.home.rank, uga.away.rank], ["post", "31", "24", 2, 9], "final: scores and both ranks");
eq([pur.mine, pur.timeSet, pur.net, pur.away.rank], [true, false, "Peacock", 3], "the team's own game: mine, placeholder time, streaming-only broadcast");
eq(lgs.some(function (g) { return g.state === "in"; }), true, "live-anywhere is derivable from LeagueGame[]");
eq(lgs.filter(function (g) { return g.home.rank || g.away.rank; }).map(function (g) { return g.id; }),
   ["401858100","401858226","401858460"], "ranked games are the ones with a side rank");
eq(TeamOS.espn.scoreboard(null, TEAM_CONFIG), [], "no payload -> empty list");

console.log(" between quarters, as the fan reads them (David, Oct 9-10, Iowa State-BYU)");
(function () {
  function one(status, last, scores) {
    var ev = JSON.parse(JSON.stringify(sbFixture.events.filter(function (e) {
      return ((e.competitions[0].status || {}).type || {}).state === "in"; })[0] || sbFixture.events[0]));
    ev.competitions[0].status = status;
    ev.competitions[0].situation = last ? { lastPlay: { text: last } } : {};
    if (scores) ev.competitions[0].competitors.forEach(function (c, i) { c.score = String(scores[i]); });
    var g = TeamOS.espn.scoreboard({ events: [ev] }, TEAM_CONFIG)[0];
    return [g.detail, g.period, g.clock, g.state];
  }
  var t = function (name, d) { return { state: "in", name: name, shortDetail: d }; };
  eq(one({ period: 1, displayClock: "15:00", type: t("STATUS_IN_PROGRESS", "15:00 - 1st") }, "End of 1st quarter."), ["15:00 - 2nd", 2, "15:00", "in"],
     "end of the 1st (ESPN's \"15:00 - 1st\"): 15:00 - 2nd");
  eq(one({ period: 1, displayClock: "0:00", type: t("STATUS_END_PERIOD", "End of 1st") }, ""), ["15:00 - 2nd", 2, "15:00", "in"],
     "end of the 1st (ESPN's end-of-period status): the same");
  eq(one({ period: 2, displayClock: "0:00", type: t("STATUS_HALFTIME", "Halftime") }, "End of 2nd quarter."), ["Halftime", 2, "0:00", "in"],
     "end of the 2nd: Halftime");
  eq(one({ period: 2, displayClock: "15:00", type: t("STATUS_IN_PROGRESS", "15:00 - 2nd") }, "End of 2nd quarter."), ["Halftime", 2, "0:00", "in"],
     "end of the 2nd with ESPN's clock reset: still Halftime, until the 3rd starts");
  eq(one({ period: 3, displayClock: "15:00", type: t("STATUS_IN_PROGRESS", "15:00 - 3rd") }, "Kickoff to start the second half"), ["15:00 - 3rd", 3, "15:00", "in"],
     "the 3rd under way: 15:00 - 3rd");
  eq(one({ period: 3, displayClock: "15:00", type: t("STATUS_IN_PROGRESS", "15:00 - 3rd") }, "End of 3rd Quarter"), ["15:00 - 4th", 4, "15:00", "in"],
     "end of the 3rd: 15:00 - 4th");
  eq(one({ period: 4, displayClock: "0:00", type: t("STATUS_END_PERIOD", "End of 4th") }, "End of 4th quarter.", [24, 17]), ["Final", 4, "0:00", "post"],
     "end of the 4th, 24-17: Final");
  eq(one({ period: 4, displayClock: "0:00", type: t("STATUS_END_PERIOD", "End of 4th") }, "End of 4th quarter.", [17, 17]), ["End of 4th", 4, "0:00", "in"],
     "end of the 4th, tied: not Final - overtime is next");
  eq(one({ period: 1, displayClock: "15:00", type: t("STATUS_IN_PROGRESS", "15:00 - 1st") }, "J. Smith kickoff for 65 yds"), ["15:00 - 1st", 1, "15:00", "in"],
     "the real start of the game stays 15:00 - 1st");
  // The team's own game (schedule), ended at the 4th before ESPN calls it.
  var sch = JSON.parse(read("tools/fixtures/espn-schedule-nd-oct08.json")), ev = sch.events[0];
  var c0 = ev.competitions[0];
  c0.status = { period: 4, displayClock: "0:00", type: { state: "in", name: "STATUS_END_PERIOD", shortDetail: "End of 4th" } };
  c0.competitors.forEach(function (c) { c.score = { value: String(c.team.id) === "87" ? 31 : 20 }; delete c.winner; });
  var fin = TeamOS.espn.schedule({ events: [ev] }, TeamOS.createTeam(TEAM_CONFIG.team), TEAM_CONFIG)[0];
  eq([fin.state, fin.status, fin.detail, fin.won], ["post", "final", "Final", true], "the team's game ended 31-20 before ESPN sets a winner: Final, won (Codex, #117)");
})();

console.log("scoreboard(), a real week");
var wk = TeamOS.espn.scoreboard(JSON.parse(read("tools/fixtures/espn-scoreboard-sep26.json")), TEAM_CONFIG);
var rankedWk = wk.filter(function (g) { return g.home.rank || g.away.rank; });
eq(rankedWk.length, 17, "17 games with a ranked side on the real Sep 26 slate");
var ours = wk.filter(function (g) { return g.mine; });
eq(ours.map(function (g) { return [g.away.name, g.away.abbr, g.away.providerId, g.away.rank, g.away.record, g.home.name, g.home.rank, g.net]; }),
   [["Notre Dame", "ND", "87", 3, "3-0", "Purdue", null, "Peacock"]], "the team's game: names, abbreviations, marks, rank, record, network");
eq(ours[0].odds, { line: "ND -27.5", total: 58.5, provider: "Draft Kings" }, "odds as values, the provider kept as data (0025)");
var wkId = {}; wk.forEach(function (g) { wkId[g.id] = g; });
eq([wkId["401858243"].net, wkId["401858466"].net, wkId["401856702"].net], ["ESPN, Disney+", "Peacock", "ABC"],
   "where to watch: no radio call signs, and ESPN's \"ESPN/Disney+\" summary does not repeat what is listed");
wk.forEach(function (g) { ok(!LGLEAK.test(JSON.stringify(Object.assign({}, g, { net: "", odds: null }))), "real " + g.id + " carries no ESPN keys"); });

// ---- rankings ----
var rkFixture = JSON.parse(read("tools/fixtures/espn-rankings.json"));
var POLL = ["key","label","name","asOf","updated","released","last","ranks"], RANK = ["rank","team","abbr","providerId","record","previous","isNew","change","mine"];
var POLLLEAK = /rankings|occurrence|recordSummary|shortName|headline|nickname|location|current|espn/i;

console.log("rankings()");
var polls = TeamOS.espn.rankings(rkFixture, TEAM_CONFIG);
eq(polls.map(function (p) { return p.key + ":" + p.label + ":" + p.ranks.length; }), ["AP:AP:5", "Coaches:Coaches:2"],
   "AP before Coaches; FCS, the duplicate AP and the empty CFP dropped");
polls.forEach(function (p) {
  eq(Object.keys(p), POLL, p.key + " has exactly the documented Poll fields");
  p.ranks.forEach(function (r) { eq(Object.keys(r), RANK, p.key + " #" + r.rank + " has exactly the documented rank fields"); });
  ok(!POLLLEAK.test(JSON.stringify(p)), p.key + " carries no ESPN keys or names");
});
var ap = polls[0];
eq([ap.name, ap.asOf], ["AP Top 25", "Week 3"], "poll name and as-of");
eq(ap.ranks[0], { rank:1, team:"Texas", abbr:null, providerId:"251", record:"2-0", previous:4, isNew:false, change:3, mine:false }, "moved up: previous kept, change +3");
eq(ap.ranks[2], { rank:3, team:"Notre Dame", abbr:null, providerId:"87", record:"2-0", previous:1, isNew:false, change:-2, mine:true }, "the team's own entry: mine; moved down: change -2");
eq([ap.ranks[3].previous, ap.ranks[3].isNew, ap.ranks[3].change], [null, true, null], "previous 0 -> new to the poll, no change to measure");
eq([ap.ranks[4].previous, ap.ranks[4].isNew, ap.ranks[4].team], [null, false, "Volunteers"], "no previous -> null and not new; team name falls back through nickname/name/location");
eq(polls.some(function (p) { return p.label === "CFP"; }), false, "no CFP poll yet (the tab shows its note)");
eq(TeamOS.espn.rankings({}, TEAM_CONFIG), [], "no payload -> empty list");

// The real polls, captured on the runner (capture-fixture.yml): what Top 25 draws.
console.log("rankings(), a real payload");
var real = TeamOS.espn.rankings(JSON.parse(read("tools/fixtures/espn-rankings-sep20.json")), TEAM_CONFIG);
eq(real.map(function (p) { return p.label + ":" + p.ranks.length; }), ["AP:25", "Coaches:25"],
   "AP and Coaches, all 25 each; the FCS and Division II/III polls dropped; no CFP before the committee publishes");
var rap = real[0];
eq([rap.name, rap.asOf, rap.updated], ["AP Top 25", "Week 4", "2026-09-20T21:19Z"], "name, week and when it was published");
eq(rap.ranks.map(function (r) { return r.rank; }), Array.from({ length: 25 }, function (_, i) { return i + 1; }), "ranks 1 to 25 in order");
eq(rap.ranks.filter(function (r) { return r.mine; }).map(function (r) { return [r.rank, r.team, r.abbr, r.providerId, r.change]; }),
   [[3, "Notre Dame", "ND", "87", 0]], "the team, once: #3, unchanged");
var fla = rap.ranks.filter(function (r) { return r.team === "Florida"; })[0];
eq([fla.previous, fla.isNew, fla.change], [null, true, null], "new this week: no change is invented from ESPN's own trend text");
eq(rap.ranks.filter(function (r) { return r.abbr === "MSST"; })[0].team, "Mississippi St", "the feed's short name, not the long one");
real.forEach(function (p) { ok(!POLLLEAK.test(JSON.stringify(p)), "real " + p.key + " carries no ESPN keys"); });

// Kept weeks (David, 2026-10-20): data/league/rankings-<season>.json, made of
// the real preseason and week 2 AP polls, read as the same Poll the feed gives.
console.log("rankingsHistory(), kept weeks");
var hist = TeamOS.espn.rankingsHistory(JSON.parse(read("tools/fixtures/rankings-2026-sample.json")), TEAM_CONFIG);
eq(Object.keys(hist), ["ap", "coaches", "cfp"], "one list per poll");
eq(hist.ap.map(function (w) { return [w.id, w.label]; }), [["pre", "Preseason"], ["w2", "Week 2"]], "AP: preseason then week 2, oldest first, by the route's ids");
hist.ap.forEach(function (w) {
  eq(Object.keys(w), ["id", "label", "date", "poll"], w.id + " is a Week");
  eq(Object.keys(w.poll), POLL, w.id + " has exactly the documented Poll fields");
  w.poll.ranks.forEach(function (r) { eq(Object.keys(r), RANK, w.id + " #" + r.rank + " has exactly the documented rank fields"); });
  ok(!POLLLEAK.test(JSON.stringify(w)), w.id + " carries no ESPN keys");
});
var hw2 = hist.ap[1].poll;
eq([hw2.key, hw2.label, hw2.asOf, hw2.ranks.length], ["AP", "AP", "Week 2", 25], "week 2: the AP poll, 25 ranked");
eq(hw2.ranks.filter(function (r) { return r.mine; }).map(function (r) { return [r.rank, r.team, r.providerId, r.previous, r.change]; }),
   [[3, "Notre Dame", "87", 4, 1]], "the team, once: #3, up one from #4");
eq(hist.ap[0].poll.ranks.some(function (r) { return r.isNew || r.change != null; }), false, "the preseason poll: nothing new, nothing moved");
eq([hist.coaches, TeamOS.espn.rankingsHistory({}, TEAM_CONFIG), TeamOS.espn.rankingsHistory(null, TEAM_CONFIG)], [[], null, null],
   "a poll with no kept week is empty; a file that is not a kept season is null");

// ---- game center ----
var GD = ["state","detail","home","away","lastPlay","winProb","linescore","teamStats","leaders","box","scoring","drives"];
var SIDE = ["key","name","school","abbreviation","record","score","mine","possession","colors"];
// "drives" is the domain's own word now; ESPN's drive keys are what must not leak.
var GDLEAK = /competitions|competitors|homeAway|shortDetail|situation|yardsToEndzone|possessionText|statYardage|scoringPlay\b|displayResult|winprobability|homeWinPercentage|linescores|boxscore|scoringPlays|athlete|displayValue|shortDisplayName|pickcenter|espn/i;
var sumPre = JSON.parse(read("tools/fixtures/espn-summary-pre.json"));
var sumLive = JSON.parse(read("tools/fixtures/espn-summary-live.json"));
var sumPost = JSON.parse(read("tools/fixtures/espn-summary-post.json"));

console.log("summaryUrl / seasonStatsUrl");
eq(TeamOS.espn.summaryUrl("401858438"),
   "https://site.api.espn.com/apis/site/v2/sports/football/college-football/summary?event=401858438",
   "summary URL unchanged (SW cache key and the final-summaries Cache API key)");
eq(TeamOS.espn.seasonStatsUrl("87", 2026),
   "https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/seasons/2026/types/2/teams/87/statistics",
   "season-stats URL unchanged");

console.log("gameDetail() - shape");
var gdPre = TeamOS.espn.gameDetail(sumPre, team, TEAM_CONFIG), gdLive = TeamOS.espn.gameDetail(sumLive, team, TEAM_CONFIG), gdPost = TeamOS.espn.gameDetail(sumPost, team, TEAM_CONFIG);
[["pre", gdPre], ["live", gdLive], ["post", gdPost]].forEach(function (pair) {
  var g = pair[1], n = pair[0];
  eq(Object.keys(g), GD, n + " has exactly the documented GameDetail sections");
  eq(Object.keys(g.home), SIDE, n + " home side is a Side");
  eq(Object.keys(g.away), SIDE, n + " away side is a Side");
  ok(!GDLEAK.test(JSON.stringify(g)), n + " carries no ESPN keys or names");
  ok(["pre","in","post"].indexOf(g.state) > -1, n + " state is a game status (" + g.state + ")");
});

console.log("gameDetail() - drives, from a real captured game (Wisconsin, final)");
var sumWis = JSON.parse(read("tools/fixtures/espn-summary-wis-final.json"));
var gdWis = TeamOS.espn.gameDetail(sumWis, team, TEAM_CONFIG);
ok(!GDLEAK.test(JSON.stringify(gdWis)), "a real summary carries no ESPN keys through");
ok(gdWis.drives && gdWis.drives.list.length === sumWis.drives.previous.length, "every drive, in order (" + (gdWis.drives && gdWis.drives.list.length) + ")");
eq(gdWis.drives.current, null, "a final game has no drive in progress");
var d4 = gdWis.drives.list[3];
eq([d4.mine, d4.side === "home" || d4.side === "away", d4.summary, d4.result], [true, true, "11 plays, 48 yards, 4:56", "Field Goal"],
   "a drive: whose, which side, the provider's summary, how it ended");

// A drive's time (live scan 2026-10-10 #6, real captures from that day).
console.log("a drive's time: unknown while ESPN has not filled it, never invented");
var unf = TeamOS.espn.gameDetail(JSON.parse(read("tools/fixtures/espn-summary-drive-unfilled-oct10.json")), team, TEAM_CONFIG).drives;
eq([unf.current.summary, unf.current.time, unf.current.result], ["3 plays, 24 yards", null, ""],
   "Ohio State's drive in progress, sent as \"3 plays, 24 yards, 0:00\": plays and yards kept, the unfilled time left out");
ok(unf.current.plays.length === 5 && unf.list.filter(function (x) { return x.id === unf.current.id; }).every(function (x) { return x.summary === "3 plays, 24 yards"; }),
   "its plays stay, and the same drive in the list reads the same");
var fil = TeamOS.espn.gameDetail(JSON.parse(read("tools/fixtures/espn-summary-drive-filled-oct10.json")), team, TEAM_CONFIG).drives;
eq([fil.current.summary, fil.current.time], ["4 plays, 26 yards, 1:09", "1:09"], "a drive in progress whose time ESPN has filled keeps it");
ok(unf.list.concat(fil.list).filter(function (x) { return x.result; }).every(function (x) { return /, \d{1,2}:\d\d$/.test(x.summary) && x.time; }),
   "every finished drive keeps its time");
function oneDrive(d) {
  var s = JSON.parse(read("tools/fixtures/espn-summary-drive-filled-oct10.json"));
  s.drives = { previous: [], current: Object.assign({ id: "9", team: s.drives.current.team, plays: [] }, d) };
  return TeamOS.espn.gameDetail(s, team, TEAM_CONFIG).drives.current;
}
eq((function (x) { return [x.summary, x.time]; })(oneDrive({ description: "1 play, 0 yards, 0:00", timeElapsed: { displayValue: "0:00" }, offensivePlays: 1, result: "FUMBLE", displayResult: "Fumble" })),
   ["1 play, 0 yards, 0:00", "0:00"], "a finished drive's zero is a real zero, kept");
eq((function (x) { return [x.summary, x.time]; })(oneDrive({ description: "0 plays, 0 yards, 0:00", timeElapsed: { displayValue: "0:00" }, offensivePlays: 0 })),
   ["0 plays, 0 yards, 0:00", "0:00"], "a drive just begun, no snap yet: its zero is real too");
eq((function (x) { return [x.summary, x.time]; })(oneDrive({ description: "8 plays, 67 yards, 3:43" })),
   ["8 plays, 67 yards, 3:43", null], "no time field: the summary as ESPN wrote it, and no time made up from it");
eq((function (x) { return [x.summary, x.time]; })(oneDrive({ description: "3 plays, 24 yards, 0:00", timeElapsed: { displayValue: "soon" }, offensivePlays: 3 })),
   ["3 plays, 24 yards, 0:00", null], "a malformed time is not a time, and does not trigger the rule");
var p1 = d4.plays[1];
eq([p1.start.fromOwn, p1.end.fromOwn, p1.start.short, p1.start.spot, p1.yards, p1.offense],
   [18, 33, "1st & 10", "ND 18", 15, true], "a play: spots from the offense's own goal line, down and distance, yards");
ok(gdWis.drives.list.every(function (d) {
  return d.plays.every(function (p) { return !p.offense || !p.start || p.start.fromOwn == null || (p.start.fromOwn >= 0 && p.start.fromOwn <= 100); });
}), "every offensive spot is on the field (0-100 from the offense's goal)");
ok(gdWis.drives.list.some(function (d) { return d.plays.some(function (p) { return p.offense === false; }); }),
   "a play the other team ran inside a drive (the kickoff) is marked, so the field can leave it out");
eq(gdPre.drives, null, "no drives before kickoff");

console.log("gameDetail() - play text and drive results, from today's real Notre Dame at Purdue (live scan items #2-#4)");
var gdDowns = TeamOS.espn.gameDetail(JSON.parse(read("tools/fixtures/espn-summary-pur-downs.json")), team, TEAM_CONFIG);
eq([gdDowns.drives.current.mine, gdDowns.drives.current.result], [false, "Turnover on downs"],
   "a finished drive says how it ended, in a fan's words (ESPN's code DOWNS)");
eq([gdDowns.lastPlay.at, gdDowns.lastPlay.text, gdDowns.lastPlay.tags], ["9:56", "R. Browne pass incomplete short right", ["Turnover on downs"]],
   "the last play's snap clock is lifted out as a time; the words are the play's, for a fan (formation, jersey, pressure and shouting gone)");
var gdFinal = TeamOS.espn.gameDetail(JSON.parse(read("tools/fixtures/espn-summary-pur-final.json")), team, TEAM_CONFIG);
// David, 2026-10-01: a scoring play opens the drive that made it.
ok(gdFinal.scoring.every(function (p) {
  var d = gdFinal.drives.list.filter(function (x) { return x.id === p.driveId; })[0];
  return d && d.plays.some(function (q) { return q.id === p.id; });
}), "every scoring play names the drive that holds it, matched on the play's own id (" + gdFinal.scoring.length + " of " + gdFinal.scoring.length + ")");
var pick6 = gdFinal.scoring.filter(function (p) { return /fumble/i.test(p.text); })[0];
ok(pick6 && (gdFinal.drives.list.filter(function (x) { return x.id === pick6.driveId; })[0] || {}).mine === !pick6.mine,
   "a defensive score belongs to the drive it ended - the other team's");
var tds = gdFinal.scoring.filter(function (p) { return /for a TD/.test(p.text); });
ok(tds.length === 8 && tds.every(function (p) { return /\([^()]+ kick\)$/.test(p.text); }),
   "a touchdown worth 7 says its kick quietly: \"(S. Porath kick)\" - both teams' (" + tds.length + " TDs)");
ok(gdFinal.scoring.some(function (p) { return / FG good$/.test(p.text); }) && !gdFinal.scoring.some(function (p) { return /KICK\)|FG GOOD/.test(p.text); }),
   "a field goal worth 3 says GOOD quietly, and nothing still shouts");
eq(gdFinal.scoring.map(function (p) { return p.text.replace(/ kick\)$/, " KICK)").replace(/ FG good$/, " FG GOOD"); }),
   JSON.parse(read("tools/fixtures/espn-summary-pur-final.json")).scoringPlays.map(function (p) { return p.text; }),
   "and case is the only change: every scoring play's words are ESPN's");

// David, 2026-10-01: plays a fan can read. Every real play in every captured
// game, through the adapter: nothing of the stats crew's shorthand left,
// and every name and number shown is one ESPN sent.
console.log("plays, for a fan: every real play replayed");
var everyPlay = [], seenPlay = {};
fs.readdirSync(path.join(root, "tools/fixtures")).filter(function (f) { return /^espn-summary/.test(f); }).forEach(function (f) {
  var raw = JSON.parse(read("tools/fixtures/" + f)), gd = TeamOS.espn.gameDetail(raw, team, TEAM_CONFIG);
  var src = {}; ((raw.drives || {}).previous || []).concat(raw.drives && raw.drives.current ? [raw.drives.current] : []).forEach(function (d) {
    (d.plays || []).forEach(function (p) { src[p.id] = p.text; });
  });
  (gd.drives ? gd.drives.list : []).forEach(function (d) { d.plays.forEach(function (p) {
    // the same play in a live and a final capture is two real texts: ESPN
    // rewrites some after the game, so both are replayed
    var k = p.id + "|" + (src[p.id] || "");
    if (seenPlay[k]) return; seenPlay[k] = 1; everyPlay.push({ shown: p, espn: src[p.id] || "" });
  }); });
});
function wordsOf(p) { return [p.text].concat(p.notes || []).join(" "); }
var leftovers = everyPlay.filter(function (x) {
  return /#\d|\(H:|LS:|\b[A-Za-z]+\d\d\b|\b(?:the|at|from|to) [A-Z][A-Z&]* \d\d\b|^\(\d|clock \d|Shotgun|No Huddle|TOUCHDOWN|1ST DOWN|NO PLAY|PENALTY|End Of Play|QB hurried|\bYd\b|Original Play|nullified|\bto for\b/.test(wordsOf(x.shown));
});
ok(everyPlay.length > 500 && leftovers.length === 0, everyPlay.length + " real plays: no jersey number, spot code, holder or snapper, formation, repeated clock or shouting left" +
   (leftovers.length ? " - e.g. " + wordsOf(leftovers[0].shown) : ""));
var invented = everyPlay.filter(function (x) {
  var espn = x.espn.replace(/#\d+\s+/g, "").replace(/\b([A-Z])\.(?=[A-Z])/g, "$1. ");
  var nums = (x.espn.replace(/\(\d\d?:\d\d\)|clock \d\d?:\d\d|#\d+|[A-Za-z]+\d\d\b/g, "").match(/\b\d+\b/g) || []);
  var w = wordsOf(x.shown);
  return (w.match(/\b[A-Z]\. [A-Z][A-Za-z'-]+/g) || []).some(function (n) { return espn.indexOf(n) < 0; }) ||
         (w.match(/\b\d+\b/g) || []).some(function (n) { return nums.indexOf(n) < 0; });
});
ok(invented.length === 0, "every name and every number shown is one ESPN sent" + (invented.length ? " - not: " + wordsOf(invented[0].shown) : ""));
ok(everyPlay.every(function (x) { return x.shown.text; }), "and no play is left without words");
function shownFor(re) { var x = everyPlay.filter(function (y) { return re.test(y.espn); })[0]; return x ? x.shown : null; }
// Live scan, 2026-10-10 (tools/fixtures/espn-summary-live-scan-oct10-plays.json,
// real plays from that Saturday): what the stats crew writes on an
// overturned call, a score taken back, spots with a space or an ampersand.
function said(x) { return x ? [x.text, x.tags, x.notes] : null; }
eq(said(shownFor(/Original Play: \(01:27\).*TOUCHDOWN/)), ["L. Sellers rush right for 2 yards", [], ["Overturned after review: runner was down by contact"]],
   "an overturned touchdown: the play as it stands, no Touchdown tag, none of the original ruling's words");
eq(said(shownFor(/Original Play: \(00:19\)/)), ["J. Mateer pass complete short left to I. Sategna III for 13 yards, out of bounds", ["1st down"], ["Overturned after review: pass completion"]],
   "an overturned incompletion: the catch, its first down, the review on its own line");
eq(said(shownFor(/TOUCHDOWN nullified by penalty, clock 05:17/)), ["D. Phillips Jr. rush left for 17 yards", ["No play"], ["Penalty on UGA: holding, 9 yards"]],
   "a touchdown taken back by a penalty is not a touchdown");
eq(said(shownFor(/from SC 29 to SC 34/)), ["Penalty on FLA: offside, 5 yards", ["No play"], []],
   "a penalty whose spots have a space (\"SC 29\") reads as a penalty");
eq(said(shownFor(/SC  UNS: Unsportsmanlike/)), ["T. Jones Jr. pass intercepted by J. Okoronkwo, returned for no gain", ["Turnover"], ["Penalty on SC: unsportsmanlike conduct, 15 yards"]],
   "an interception returned for 0 yards, then a foul, double-spaced by the feed");
eq(said(shownFor(/PENALTY A&M False Start \(#79 L\.Rogers\) 5 yards from Mizzou05/)), ["Penalty on A&M: false start, 5 yards", ["No play"], []],
   "a team code with an ampersand");
eq(said(shownFor(/A&M Personal Foul declined, TURNOVER/)), ["M. Reed pass incomplete deep middle to A. Bethel-Roman", ["Turnover on downs"], ["Penalty on A&M: personal foul, declined"]],
   "a declined foul, then a turnover on downs");
eq(said(shownFor(/PENALTY #30 M\.Gilbert kick attempt good/)), ["B. Russell rush middle for 9 yards", ["Touchdown"], ["M. Gilbert extra point good", "Penalty on TEN: offside, declined (on the try)"]],
   "the extra point ESPN wrote three times is one note");
eq(said(shownFor(/middle to  caught at Mizzou03/)), ["M. Reed pass complete short middle for 11 yards", ["No play"], ["Penalty on A&M: illegal touch-pass"]],
   "a catch ESPN sent with no receiver reads without a gap, and its taken-back score is not one");
var td = shownFor(/rush middle for 2 yards gain to the MSU00 TOUCHDOWN/);
eq([td.text, td.tags, td.notes], ["N. James Jr. rush middle for 2 yards", ["Touchdown"], ["S. Porath extra point good"]],
   "a touchdown: the run, Touchdown, and the extra point on its own line - no holder, no long snapper");
var pi = shownFor(/thrown to MSU00 broken up by #3 T.Bell PENALTY MSU Pass Interference/);
eq([pi.text, pi.tags, pi.notes], ["C. Carr pass incomplete short right to J. Faison, broken up by T. Bell", ["No play", "1st down"], ["Penalty on MSU: pass interference, 15 yards"]],
   "a penalty is its own line, the team by its own abbreviation, and the play says it did not count");
var onTry = shownFor(/rush left for 7 yards gain to the Illini00 TOUCHDOWN, clock 00:15 PENALTY/);
eq([onTry.tags, onTry.notes[1]], [["Touchdown"], "Penalty on OSU: false start, 5 yards (on the try)"],
   "a penalty after the touchdown is on the try: the touchdown stands");
var fg = shownFor(/field goal attempt from 39 yards NO GOOD/);
eq(fg.text, "S. Porath 39-yard field goal is no good", "a missed field goal");
var pick = shownFor(/intercepted by #8 A.Shuler at MSU36 QB hurried/);
eq([pick.text, pick.tags], ["A. Milivojevic pass intercepted by A. Shuler, returned 9 yards", ["Turnover"]], "an interception and its return");
var six = shownFor(/DJ McKinney 55 Yd Interception Return/);
eq([six.text, six.tags, six.notes], ["DJ McKinney 55-yard interception return", ["Touchdown", "Turnover"], ["Spencer Porath extra point good"]],
   "a score in ESPN's short form reads the same way: Touchdown from the play's type, the kick on its own line");
eq([shownFor(/^Timeout Notre Dame/).snap, shownFor(/^End of 4th quarter/).snap], [false, false],
   "a timeout or a period's end that ESPN sent without a type is still not a snap: its words say what it is");
var rev = shownFor(/Runner broke the plane/);
ok(rev.notes.indexOf("Upheld after review: runner broke the plane") > -1, "a replay review is one quiet line");
var fum = shownFor(/fumble by #11 A.Milivojevic recovered by MSU #75 B.Murawski/);
eq(fum.text, "A. Milivojevic sacked for a loss of 12 yards, fumble by A. Milivojevic, recovered by B. Murawski (MSU)", "a fumble and who recovered it");
ok(/^1[0-5]?:\d\d$|^\d:\d\d$/.test(everyPlay.filter(function (x) { return /^\(\d/.test(x.espn); })[0].shown.at), "the snap's clock is kept as the play's time");

console.log("gameDetail() - pregame");
eq([gdPre.state, gdPre.detail], ["pre", "Sat, September 19th at 7:30 PM EDT"], "scheduled, long status text");
eq(gdPre.home, { key:"87", name:"Notre Dame Fighting Irish", school:"", abbreviation:"ND", record:"", score:null, mine:true, possession:false, colors:{ primary:null, alt:null } },
   "home side: name falls back to displayName, no record or score yet, mine; no colours in the trimmed capture");
eq(gdPre.away.mine, false, "away side is not ours");
var purPre = TeamOS.espn.gameDetail(JSON.parse(read("tools/fixtures/espn-summary-pur-pre.json")), team, TEAM_CONFIG);
eq([purPre.home.school, purPre.away.school].sort(), ["Notre Dame", "Purdue"],
   "each side's school, as ESPN lists it, for the CollegeFootballData lookup (a capture without it says \"\", never a guess)");
eq([gdPre.lastPlay, gdPre.winProb, gdPre.linescore, gdPre.box, gdPre.scoring], [null, null, null, null, null], "no play, win prob, linescore, box or scoring before kickoff");
eq(gdPre.teamStats, null, "pregame per-game stat names match no Team-stats row -> null");
eq(gdPre.leaders.home[0], { category:"Passing", name:"C. Carr", line:"35/49, 492 YDS, 6 TD", yards:492, rest:"35/49, 6 TD" },
   "season leaders still render pregame, the line's yards apart from the rest of it");
eq(gdPre.leaders.away.length, 5, "five leader categories per side");

console.log("gameDetail() - live");
eq([gdLive.state, gdLive.detail, gdLive.home.score, gdLive.away.score], ["in", "3:23 - 2nd", "13", "10"], "in progress, clock, scores");
eq(gdLive.lastPlay, { text:"Timeout Notre Dame", at:"", tags:[], notes:[], possession:"ND", downDistance:"2nd & 7 at WIS 34" }, "last play from the live situation, with possession and down/distance");
eq(gdLive.winProb, { homePct:0.78 }, "win probability is the latest point");
eq(gdLive.linescore, { away:["3","7"], home:["10","3"] }, "two periods of linescores");
eq(gdLive.teamStats.map(function (r) { return r.label; }), ["Total yards","Passing","Rushing","First downs","3rd down","Turnovers","Penalties","Possession"], "the eight Team-stats rows in order");
eq(gdLive.teamStats[0], { label:"Total yards", away:"148", home:"211", better:"home", lowerWins:false }, "more yards is better");
eq(gdLive.teamStats[5], { label:"Turnovers", away:"0", home:"1", better:"away", lowerWins:true }, "fewer turnovers is better, and the row says so");
eq(gdLive.teamStats[4].better, "away", "3rd down compares the rate: 5-13 beats 3-9");
eq(gdLive.teamStats[6].better, "home", "penalties compare the count: 4 beats 6");
eq(gdLive.teamStats[7].better, "home", "possession compares seconds: 31:36 beats 28:24");
eq(gdLive.scoring.length, 4, "four scoring plays so far");
eq(gdLive.scoring[1], { id: gdLive.scoring[1].id, period:1, clock:"1:31", teamAbbr:"ND", mine:true, text:"Spencer Porath 52 Yd Field Goal  ", awayScore:3, homeScore:3,
                       driveId: null }, "a scoring play, ours (this trimmed capture carries no drive for it: driveId null)");
ok(/^\d+$/.test(gdLive.scoring[1].id), "a scoring play keeps the play's own id");
eq(gdLive.scoring[0].mine, false, "a scoring play, theirs");

console.log("gameDetail() - final");
eq([gdPost.state, gdPost.detail, gdPost.home.score, gdPost.away.score], ["post", "Final", "41", "13"], "final score");
eq(gdPost.lastPlay, { text:"End of 4th quarter.", at:"", tags:[], notes:[], possession:"", downDistance:"" }, "last play falls back to the last drive when there is no live situation");
eq(gdPost.winProb, { homePct:1 }, "final win probability point kept (the view only shows it live)");
eq(gdPost.linescore, { away:["3","7","3","0"], home:["10","3","14","14"] }, "four periods");
eq(gdPost.box.home.map(function (t) { return t.title + ":" + t.labels.length + ":" + t.rows.length; }), ["Notre Dame Passing:6:1","Notre Dame Rushing:5:3","Notre Dame Receiving:5:3"], "box tables per side: title, column labels, rows");
eq(gdPost.box.home[0].rows[0], { name:"CJ Carr", jersey:"13", stats:["19/29","239","8.2","2","0","70.2"] }, "a box row");
eq(gdPost.box.home.map(function (t) { return t.key + "=" + t.label; }), ["passing=Passing","rushing=Rushing","receiving=Receiving"],
   "each box table has a stable category key and a label without the team name");
var wisBox = TeamOS.espn.gameDetail(JSON.parse(read("tools/fixtures/espn-summary-wis-final.json")), team, TEAM_CONFIG).box;
ok(wisBox.home.concat(wisBox.away).some(function (t) { return t.key === "kickReturns" && t.label === "Kick Returns"; }) &&
   wisBox.home.concat(wisBox.away).some(function (t) { return t.key === "defensive" && t.label === "Defense"; }),
   "a real game's categories read as words: Kick Returns, Defense");
eq(gdPost.leaders.away[4], { category:"Tackles", name:"M. Posa", line:"15", yards:null, rest:"15" }, "leader category names are mapped, not ESPN's; tackles have no yards");
(function () {
  var osu = TeamOS.espn.gameDetail(JSON.parse(read("tools/fixtures/espn-summary-osu-ill-live.json")), team, TEAM_CONFIG).leaders;
  var p = (osu.home || []).concat(osu.away || []).filter(function (r) { return r.category === "Passing" && r.name === "J. Sayin"; })[0];
  eq(p && [p.yards, p.rest], [272, "21/27, 3 TD"], "where ESPN also sends its value (272), it agrees with the line's yards");
  var pur = TeamOS.espn.gameDetail(JSON.parse(read("tools/fixtures/espn-summary-pur-pre.json")), team, TEAM_CONFIG).leaders;
  var b = (pur.home || []).concat(pur.away || []).filter(function (r) { return r.category === "Passing" && r.name === "R. Browne"; })[0];
  eq(b && [b.yards, b.rest], [1024, "74/101, 7 TD, 1 INT"], "a season's \"1,024 YDS\" is 1024, not 24 (Codex, #169)");
})();
(function () {
  var all = [gdPre, gdLive, gdPost].map(function (g) { return (g.leaders.home || []).concat(g.leaders.away || []); }).reduce(function (a, b) { return a.concat(b); }, []);
  var yardage = all.filter(function (r) { return /^(Passing|Rushing|Receiving)$/.test(r.category); });
  ok(yardage.length && yardage.every(function (r) { return r.yards == null ? r.rest === r.line : new RegExp("\\b" + r.yards + " YDS\\b", "i").test(r.line) && !new RegExp("\\b" + r.yards + " YDS\\b", "i").test(r.rest); }) &&
     yardage.every(function (r) { return r.yards != null; }),
     "every yardage leader's yards are ESPN's own number from its line, and the rest is the line without it (" + yardage.length + " leaders)");
})();
eq(TeamOS.espn.gameDetail({}, team, TEAM_CONFIG).state, "post", "an empty payload is treated as final (no polling)");
eq(TeamOS.espn.gameDetail({}, team, TEAM_CONFIG).home, { key:"", name:"TBA", school:"", abbreviation:"", record:"", score:null, mine:false, possession:false, colors:{ primary:null, alt:null } }, "an empty side");

console.log("seasonStats()");
var stats = JSON.parse(read("tools/fixtures/espn-season-stats.json"));
var nd = TeamOS.espn.seasonStats(stats.teams["87"]);
var op = TeamOS.espn.seasonStats(stats.teams["127"]);
eq(nd.map(function (r) { return r.key; }),
   ["pointsFor","pointsAllowed","totalOffense","rushOffense","passOffense",
    "rushDefense","passDefense","sacks","turnoverMargin"],
   "the nine preview rows in order");
nd.forEach(function (r) { eq(Object.keys(r), ["key","label","value","rank","rankText"], r.key + " is a SeasonStat"); });
eq(nd[0], { key:"pointsFor", label:"Points per game", value:"40.0", rank:28, rankText:"Tied-28th" },
   "value, rank and ESPN's rank text from the first name it files the stat under");
function row(rows, key) { return rows.filter(function (r) { return r.key === key; })[0]; }
eq([row(nd, "totalOffense").value, row(nd, "rushOffense").value, row(nd, "passOffense").value], ["407.7","130.0","277.7"],
   "the yardage rows");
eq([row(nd, "rushDefense").value, row(nd, "passDefense").value, row(nd, "rushDefense").rank], [null, null, null],
   "yards allowed is not ESPN's season feed's to answer (its yardsAllowed is a stub): null, for TeamOS.fbs to fill");
eq([nd[8].value, nd[8].rank, nd[8].rankText, op[8].value], [null, null, null, null],
   "turnover margin is not ESPN's to answer (its margin matched the NCAA's for 10% of FBS teams; its rank, +8 \"Tied-60th\" and \"44th\"): null, for TeamOS.fbs to fill");
eq([row(nd, "passOffense").value, row(nd, "passOffense").rank, row(nd, "passOffense").rankText], ["277.7", null, null],
   "passing offense keeps its figure and drops ESPN's rank, which counts all of Division I (\"258th\")");
eq([row(nd, "rushOffense").rank !== null, row(nd, "totalOffense").rank !== null], [true, true], "while the ranks that are FBS ranks stay");
ok(!/splits|categories|rankDisplayValue|espn/i.test(JSON.stringify(nd)), "carries no ESPN keys or names");

console.log(" the sacks collision");
// ESPN files "sacks" under passing (given up by this offence) AND defensive
// (made by this defence). A bare lookup takes whichever category the feed
// lists last, which is luck, not a decision. The rows name the category.
eq(row(nd, "sacks"), { key:"sacks", label:"Sacks", value:"7", rank:36, rankText:"Tied-36th" },
   "Sacks is the defence's 7, not the offence's 2 from the passing category");
eq(row(op, "sacks").value, "3", "and the same for the other side");

// The fixture lists passing before defensive, as ESPN does today, so a bare
// "sacks" lookup would land on the right value by luck. Feed the SAME two
// categories in the opposite order: a qualified lookup is unmoved, a bare one
// flips to the offence's number. This is the check that has teeth.
function sacksFrom(order) {
  var cat = {
    passing:   { name:"passing",   stats:[{ name:"sacks", displayValue:"2", value:2, rank:108, rankDisplayValue:"Tied-108th" }] },
    defensive: { name:"defensive", stats:[{ name:"sacks", displayValue:"7", value:7, rank:36,  rankDisplayValue:"Tied-36th" }] }
  };
  return row(TeamOS.espn.seasonStats({ splits: { categories: order.map(function (k) { return cat[k]; }) } }), "sacks");
}
eq(sacksFrom(["passing","defensive"]).value, "7", "defence's sacks with the feed in today's order");
eq(sacksFrom(["defensive","passing"]).value, "7", "and still the defence's with the categories swapped");
eq(sacksFrom(["defensive"]).value, "7", "and with the passing category absent entirely");
eq(sacksFrom(["passing"]).value, null, "a payload with only the offence's sacks answers nothing");

console.log(" the fields ESPN publishes but never fills");
// pointsAllowed and yardsAllowed are in every payload, always 0, always
// ranked "Tied-1st". Mapping them would print a confident 0.0 #1.
var rawNd = JSON.stringify(stats.teams["87"]);
ok(/pointsAllowed/.test(rawNd) && /yardsAllowed/.test(rawNd), "the fixture still carries both stubs");
eq(nd[1], { key:"pointsAllowed", label:"Points allowed", value:null, rank:null, rankText:null },
   "the points-allowed row comes back empty for TeamOS.season to fill");

// Behavioural, not a grep: a payload of NOTHING BUT the stubs must produce a
// card with no values at all. If any row ever learns to read pointsAllowed or
// yardsAllowed, this is what catches it.
var stubsOnly = TeamOS.espn.seasonStats({ splits: { categories: [ { name: "defensive", stats: [
  { name:"pointsAllowed", displayValue:"0", value:0, rank:1, rankDisplayValue:"Tied-1st" },
  { name:"yardsAllowed",  displayValue:"0", value:0, rank:1, rankDisplayValue:"Tied-1st" } ] } ] } });
eq(stubsOnly.map(function (r) { return r.value; }), [null,null,null,null,null,null,null,null,null],
   "a payload of nothing but ESPN's zero stubs yields nine empty rows");
eq(stubsOnly.map(function (r) { return r.rank; }), [null,null,null,null,null,null,null,null,null],
   "and never ESPN's phantom Tied-1st rank");

console.log("scoreLines()");
var lines = TeamOS.espn.scoreLines(fixture, "87");
eq(lines.length, 4, "one line per event on the schedule");
eq(lines[1], { state:"post", status:"final", us:"41", them:"13" }, "a finished game, from this team's point of view");
eq(lines[0], { state:"pre", status:"scheduled", us:null, them:null }, "an unplayed one carries no score");
eq(TeamOS.espn.scoreLines(fixture, "275")[1], { state:"post", status:"final", us:"13", them:"41" },
   "the same game read for the other team is the mirror");
eq(TeamOS.espn.scoreLines(fixture, "999")[1], { state:"post", status:"final", us:null, them:"13" },
   "a team not in the game has no score of its own");
eq(TeamOS.espn.scoreLines(null, "87"), [], "no payload -> no lines");
ok(!/competitions|competitors|displayValue|homeAway/.test(JSON.stringify(lines)), "carries no ESPN keys");

console.log("teamScheduleUrl");
eq(TeamOS.espn.teamScheduleUrl("194"),
   "https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/194/schedule?seasontype=2",
   "the same URL shape as the configured team's, for a team with no config");
eq(TeamOS.espn.teamScheduleUrl(TEAM_CONFIG.sources.espn.teamId), TeamOS.espn.scheduleUrl(TEAM_CONFIG),
   "and it agrees with scheduleUrl for the configured team (SW cache key)");
eq(TeamOS.espn.teamPostseasonUrl(TEAM_CONFIG.sources.espn.teamId), TeamOS.espn.postseasonUrl(TEAM_CONFIG),
   "so does the postseason");

// ---- joinSeason: one season from two requests (real 2024 payloads) ----
console.log("joinSeason");
var reg24 = JSON.parse(read("tools/fixtures/espn-schedule-nd-2024-default.json"));
var post24 = JSON.parse(read("tools/fixtures/espn-schedule-nd-2024-post.json"));
var post25 = JSON.parse(read("tools/fixtures/espn-schedule-nd-2025-post.json"));
ok(reg24.events.every(function (e) { return e.seasonType.type === 2; }) &&
   post24.events.every(function (e) { return e.seasonType.type === 3; }),
   "the captures agree: the regular season carries no bowls, the postseason nothing else");
var season24 = TeamOS.espn.schedule(TeamOS.espn.joinSeason(reg24, post24), team, TEAM_CONFIG);
eq(season24.length, 16, "2024: 12 regular-season games and 4 in the CFP");
eq(season24.slice(-4).map(function (g) { return g.oppName; }), ["Indiana", "Georgia", "Penn State", "Ohio State"],
   "the CFP games close the season, in date order");
ok(season24.every(function (g, i) { return !i || Date.parse(season24[i - 1].date) <= Date.parse(g.date); }), "the whole season is in date order");
eq(season24[15].state, "post", "the title game is a final like any other");
eq(TeamOS.espn.joinSeason(reg24, post25).events.length, 12, "a season with no postseason (2025: ND played no bowl) is the regular season");
eq(TeamOS.espn.joinSeason(reg24, null).events.length, 12, "a postseason that did not load is the regular season");
eq(TeamOS.espn.joinSeason(null, post24).events.length, 4, "and the other way round");
eq(TeamOS.espn.joinSeason(reg24, reg24).events.length, 12, "an event both payloads carry is kept once");
eq(TeamOS.espn.joinSeason(null, null), { events: [] }, "nothing -> an empty season, not an error");
eq(TeamOS.season.pointsAllowedPerGame(TeamOS.espn.scoreLines(TeamOS.espn.joinSeason(reg24, post24), "87")),
   TeamOS.season.pointsAllowedPerGame(season24), "points allowed counts the postseason, for us and for an opponent alike");

// ---- teamos/season.js: what a team's own results already answer ----
console.log("teamos/season.js");
var seasonSrc = read("teamos/season.js");
ok(!/\bfetch\s*\(/.test(seasonSrc), "does not call fetch()");
ok(!/\b(document|window|navigator|localStorage|caches)\b/.test(seasonSrc), "does not touch the DOM or browser storage");
ok(!/espn|kalshi|open-meteo/i.test(uncomment(seasonSrc)), "names no provider");
ok(!/notre|irish|ohio|buckeye/i.test(uncomment(seasonSrc)), "names no team");
eq(Object.keys(TeamOS.season).sort(), ["between","calendar","gamesCounted","offseason","onBoard","phase","pointsAllowedPerGame","pointsPerGame","standingPolls"],
   "exactly the documented functions");

var season = [ { state:"post", us:"56", them:"13" },
               { state:"post", us:"32", them:"0"  },
               { state:"in",   us:"7",  them:"21" },
               { state:"pre",  us:null, them:null } ];
eq(TeamOS.season.pointsAllowedPerGame(season), 6.5, "points allowed averages the finished games only");
eq(TeamOS.season.pointsPerGame(season), 44, "and so does points scored");
eq(TeamOS.season.gamesCounted(season), 2, "two games have finished");
eq(TeamOS.season.pointsAllowedPerGame([{ state:"post", us:"3", them:"0" }]), 0,
   "a shutout is 0 allowed, not no answer");
eq(TeamOS.season.pointsAllowedPerGame([{ state:"pre", us:null, them:null }]), null,
   "nothing finished -> null, and the view drops the row");
eq(TeamOS.season.pointsAllowedPerGame([]), null, "no games -> null");
eq(TeamOS.season.pointsAllowedPerGame(null), null, "no list at all -> null");
eq(TeamOS.season.pointsAllowedPerGame([{ state:"post", us:"10", them:null }]), null,
   "a finished game with no score cannot answer");
eq(TeamOS.season.pointsAllowedPerGame([{ state:"post", us:"1", them:"1,223" }]), 1223,
   "a score the provider printed with a comma still parses");
eq(TeamOS.season.pointsAllowedPerGame(TeamOS.espn.scoreLines(fixture, "87")), 13,
   "it reads score lines and Games the same way");

// The whole point, end to end: the one row ESPN cannot answer, answered.
console.log(" the derived row, end to end");
var filled = nd.map(function (r) {
  return r.key === "pointsAllowed"
    ? { key:r.key, label:r.label, value:(13).toFixed(1), rank:r.rank, rankText:r.rankText }
    : r;
});
eq(filled[1], { key:"pointsAllowed", label:"Points allowed", value:"13.0", rank:null, rankText:null },
   "filled from results, with no national rank because none exists");

// ---- news ----
var newsFixture = JSON.parse(read("tools/fixtures/espn-news.json"));
// summary: the story's own line, for Suite's preview of it (David, 2026-12-19)
var NEWS = ["title","summary","link","image","source","publishedAt"];
var NEWSLEAK = /articles|headline|links|href|images|published\b|categories|description|byline|espncdn|api\.espn/i;

console.log("newsUrl");
eq(TeamOS.espn.newsUrl(TEAM_CONFIG),
   "https://site.api.espn.com/apis/site/v2/sports/football/college-football/news?team=87&limit=30",
   "news URL unchanged (SW cache key)");

console.log("news()");
var items = TeamOS.espn.news(newsFixture);
eq(items.length, 4, "one NewsItem per article");
items.forEach(function (n, i) {
  eq(Object.keys(n), NEWS, "item " + i + " has exactly the documented NewsItem fields");
  // `link` and `image` are ESPN URLs and `source` is the outlet's name; test the keys and the rest
  ok(!NEWSLEAK.test(JSON.stringify({ title: n.title, source: n.source, publishedAt: n.publishedAt })), "item " + i + " carries no ESPN keys or names outside its URLs");
  ok(typeof n.publishedAt === "number", "item " + i + " publishedAt is epoch milliseconds");
});
eq(items.map(function (n) { return new Date(n.publishedAt).toISOString(); }),
   ["2026-09-15T10:40:51.000Z","2026-09-18T10:11:31.000Z","2026-09-07T04:18:07.000Z","2026-09-17T13:51:53.000Z"],
   "kept in the feed's own order - the view sorts, the adapter does not");
eq(items[1], { title:"College football Week 3 preview: Can Ole Miss take down LSU?",
               summary:"This weekend's schedule has plenty of intriguing matchups beyond the little tuss",
               link:"https://www.espn.com/college-football/story/_/id/49965321/college-football-week-3-preview-ole-miss-revenge-lsu",
               image:"https://a.espncdn.com/photo/2026/0917/r1718150_608x342_16-9.jpg",
               source:"ESPN", publishedAt: Date.parse("2026-09-18T10:11:31Z") },
   "a full article: headline, summary, web link, first image, source label, timestamp");
eq(TeamOS.espn.news({ articles: [{ headline:"No summary", published:"2026-09-01T00:00:00Z", links:{ web:{ href:"https://x/y" } } }] })[0].summary, "", "no description -> empty string (the preview shows no summary)");
eq(TeamOS.espn.news({ articles: [{ headline:"No picture", published:"2026-09-01T00:00:00Z", links:{ web:{ href:"https://x/y" } } }] })[0].image, "", "no image -> empty string (the view skips the <img>)");
eq(TeamOS.espn.news({ articles: [{ headline:"No date", links:{ web:{ href:"https://x/y" } } }] })[0].publishedAt, null, "no date -> null (the view shows no date and sorts it last)");
eq(TeamOS.espn.news({ articles: [{ headline:"Evil", links:{ web:{ href:"javascript:alert(1)" } } }] }), [],
   "a javascript: link is no link - the article is dropped, never written into an href");
eq(TeamOS.espn.news({ articles: [{ headline:"Odd image", links:{ web:{ href:"https://x/y" } }, images:[{ url:"javascript:x" }] }] })[0].image, "",
   "nor a non-web image address");
eq(TeamOS.espn.news({ articles: [{ headline:"No link" }, { links:{ web:{ href:"https://x/y" } } }] }), [], "no web link or no headline -> dropped");
eq(TeamOS.espn.news(null), [], "no payload -> empty list");

console.log("the home field");
var hf = TeamOS.espn.homeField;
eq([hf("Memorial Stadium", "Memorial Stadium"), hf("Memorial Stadium", "DKR-Texas Memorial Stadium"), hf("Memorial Stadium", "Memorial Stadium (Norman, OK)"),
    hf("Memorial Stadium", "Gies Memorial Stadium")], [true, false, false, false],
   "Missouri's Memorial Stadium is its own, not Texas's, Oklahoma's or Illinois's");
eq([hf("Memorial Stadium (Bloomington", "Memorial Stadium (Bloomington, IN)"), hf("Memorial Stadium (Bloomington", "Memorial Stadium (Lincoln, NE)")], [true, false],
   "a city-qualified name still matches its own stadium, and not the other Memorial Stadiums");
eq([hf("Tiger Stadium (LA)", "Tiger Stadium (LA)"), hf("notre dame stadium", "Notre Dame Stadium"), hf("Ohio Stadium", "Ohio Stadium Field"), hf("", "Ohio Stadium")], [true, true, true, false],
   "case-insensitive, a longer spelling of the same field still matches, and no name matches nothing");

// ---- exports ----
console.log("exports");
eq(Object.keys(TeamOS.espn).sort(),
   ["gameDetail","gameOdds","joinSeason","mark","matchupBetter","news","newsUrl","postseasonBoardUrl","postseasonSelected","postseasonUrl","rankings","rankingsHistory","rankingsUrl","roster","rosterUrl","schedule","scheduleUrl","scoreLines","scoreboard","scoreboardUrl","seasonStats","seasonStatsUrl","seasonTypeFor","summaryFinal","summaryUrl","teamPostseasonUrl","teamScheduleUrl","teamSchool","teamSeason","teamStatsUrl","teamStatus","teamUrl","homeField"].concat(["boxNames","leadersUrl","namedLeaders","seasonLeaders"]).concat(["cfpSeeds","playoffGames"]).concat(["postseasonGames"]).sort(),
   "exactly the documented functions");

console.log("mark");
eq(TeamOS.espn.mark("87"), "https://a.espncdn.com/combiner/i?img=/i/teamlogos/ncaa/500/87.png&w=180&h=180",
   "a program's mark, as the provider hosts it, at the 180 pixels a mark is drawn at (3 to 8 KB, not 20 to 43)");
eq(TeamOS.espn.mark(87, true), "https://a.espncdn.com/combiner/i?img=/i/teamlogos/ncaa/500-dark/87.png&w=180&h=180", "the variant drawn for dark backgrounds");
eq(TeamOS.espn.mark(87, true, true), "https://a.espncdn.com/i/teamlogos/ncaa/500-dark/87.png", "and the full 500, for Home's watermark");
eq(TeamOS.espn.mark(null), null, "no id, no mark - the view draws its own fallback");
eq(TeamOS.espn.mark("87/../x"), null, "an id is digits or nothing: it becomes part of a URL");

// ---- snapshot ownership: the same questions, two teams, two answers ----
console.log("teamos/snapshots.js");
var snapSrc = read("teamos/snapshots.js");
ok(!/\bfetch\s*\(/.test(snapSrc),                                        "does not call fetch()");
ok(!/\b(document|window|navigator|localStorage|caches)\b/.test(snapSrc),   "does not touch the DOM or browser storage");
ok(!/\bTEAM_ID\b|\bS\.\w|\bTEAM\b(?!_CONFIG)/.test(snapSrc), "does not read application globals (TEAM, TEAM_ID, S)");
ok(!/notre|irish|ohio|buckeye/i.test(snapSrc.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")), "names no team in code");
eq(Object.keys(TeamOS.snapshots).sort(), ["files","get","of","owned","stampedFor"], "exactly the documented functions");

console.log(" every file a team declares, for the worker to cache");
eq(TeamOS.snapshots.files(TEAM_CONFIG),
   ["data/notre-dame/depth.json", "data/notre-dame/depth-history.json", "data/notre-dame/availability.json",
    "data/notre-dame/availability-history.json", "data/notre-dame/news.json",
    "data/notre-dame/notes.json", "data/notre-dame/recruits.json"],
   "Notre Dame's snapshots, files and histories together - availability is its own now");
eq(TeamOS.snapshots.files(load("teams/ohio-state.js").TEAM_CONFIG), ["data/ohio-state/availability.json",
    "data/ohio-state/availability-history.json", "data/ohio-state/news.json",
    "data/ohio-state/notes.json", "data/ohio-state/recruits.json"],
   "Ohio State caches only what it declares: the Big Ten's availability report, its own beat news (W20), its recruits and game notes");
eq(TeamOS.snapshots.files({}), [], "a config with no snapshots section is not an error");
eq(TeamOS.snapshots.files({ snapshots: { depth: { file: "d.json" } } }), ["d.json"],
   "a kind with no history contributes one file");

var osu = load("teams/ohio-state.js");
var ND = TeamOS.createTeam(TEAM_CONFIG.team), OSU = osu.TeamOS.createTeam(osu.TEAM_CONFIG.team);
var ndFiles = { depth: JSON.parse(read("data/notre-dame/depth.json")), history: JSON.parse(read("data/notre-dame/depth-history.json")),
                availability: JSON.parse(read("data/notre-dame/availability.json")),
                availabilityHistory: JSON.parse(read("data/notre-dame/availability-history.json")),
                news: JSON.parse(read("data/notre-dame/news.json")) };

console.log(" notre-dame");
eq(TeamOS.snapshots.get(TEAM_CONFIG, "depth"),
   { file:"data/notre-dame/depth.json", history:"data/notre-dame/depth-history.json", label:"FightingIrish.com" }, "declares a depth chart");
eq(TeamOS.snapshots.get(TEAM_CONFIG, "availability"),
   { file:"data/notre-dame/availability.json", history:"data/notre-dame/availability-history.json", label:"FightingIrish.com" },
   "declares an availability report, separately from the depth chart");
eq(TeamOS.snapshots.get(TEAM_CONFIG, "beatNews"),    { file:"data/notre-dame/news.json" },         "declares beat news");
ok(TeamOS.snapshots.owned(ND, ndFiles.depth),   "owns the committed depth.json");
ok(TeamOS.snapshots.owned(ND, ndFiles.history), "owns the committed depth-history.json");
ok(TeamOS.snapshots.owned(ND, ndFiles.availability),        "owns the committed availability.json");
ok(TeamOS.snapshots.owned(ND, ndFiles.availabilityHistory), "owns the committed availability-history.json");
eq([ndFiles.depth.schema, ndFiles.history.schema], [2, 2], "the depth snapshots are in the slot model");
ok(typeof ndFiles.availability.reported === "boolean" && "effectiveAt" in ndFiles.availability,
   "the availability report says whether it exists, and when it is from");
ok(TeamOS.snapshots.owned(ND, ndFiles.news),    "owns the committed news.json");
eq([ndFiles.depth.team, ndFiles.history.team], ["notre-dame", "notre-dame"],
   "official personnel snapshots are stamped with their owning team");
ok([ndFiles.news.team].every(function (t) { return t == null || t === "notre-dame"; }),
   "the beat news is stamped Notre Dame's, or - written before stamping - relies on the declaration");

// Backlog C2: a team's files live in its own folder, so two teams' can never
// collide, and a folder never holds another team's file.
console.log(" every team's snapshots in data/<team id>/");
fs.readdirSync(path.join(root, "teams")).filter(function (f) { return /\.js$/.test(f) && f !== "index.js"; }).forEach(function (f) {
  var t = load("teams/" + f), id = t.TEAM_CONFIG.team.id;
  var files = t.TeamOS.snapshots.files(t.TEAM_CONFIG);
  ok(files.every(function (x) { return x.indexOf("data/" + id + "/") === 0; }),
     id + ": " + (files.length ? files.length + " files, all under data/" + id + "/" : "declares none"));
  ok(files.every(function (x) { return fs.existsSync(path.join(root, x)); }), id + ": every declared file is in the repository");
});
fs.readdirSync(path.join(root, "data")).forEach(function (d) {
  ok(d === "league" || fs.existsSync(path.join(root, "teams", d + ".js")),
     "data/" + d + "/ is a configured team's, or the league's");
  if (d === "league") return;
  fs.readdirSync(path.join(root, "data", d)).forEach(function (f) {
    var j = JSON.parse(read("data/" + d + "/" + f));
    ok(j.team == null || j.team === d, "data/" + d + "/" + f + " names no other team");
  });
});
ok(["depth", "depth-history", "availability", "availability-history", "odds-history", "news", "odds-title", "odds-playoff"]
   .every(function (n) { return !fs.existsSync(path.join(root, n + ".json")); }), "no team or market data is left at the root");

console.log(" ohio-state");
eq(osu.TeamOS.snapshots.get(osu.TEAM_CONFIG, "depth"),       null, "declares no depth chart");
eq(osu.TeamOS.snapshots.get(osu.TEAM_CONFIG, "beatNews"),    { file:"data/ohio-state/news.json" }, "declares its own beat news (W20)");
eq(osu.TEAM_CONFIG.sources.beatFeeds.map(function (f) { return f.name; }),
   ["Ohio State Athletics", "Land-Grant Holy Land", "Ohio State On SI", "On3", "The Lantern"], "the five feeds David approved, 2026-10-02");
ok(osu.TeamOS.snapshots.owned(osu.TeamOS.createTeam(osu.TEAM_CONFIG.team), JSON.parse(read("data/ohio-state/news.json"))),
   "and owns its committed news.json, empty until the first refresh fills it");
eq(TeamOS.snapshots.get({ team: osu.TEAM_CONFIG.team }, "depth"), null, "a config with no snapshots section declares nothing");

console.log(" a stamped file");
var stamped = { team: "notre-dame", points: [] };
ok(TeamOS.snapshots.owned(ND, stamped),   "a file stamped notre-dame is Notre Dame's");
ok(!TeamOS.snapshots.owned(OSU, stamped), "and is refused for Ohio State even if declared");
ok(!TeamOS.snapshots.owned(ND, null),     "no payload is not owned");
ok(!TeamOS.snapshots.owned(ND, "text"),   "a non-object payload is not owned");
ok(TeamOS.snapshots.owned(OSU, { points: [] }), "an unstamped file is owned by whoever declared it (the documented limitation)");

console.log(" malformed declarations fail loudly");
function throws(fn, what) { try { fn(); ok(false, what); } catch (e) { ok(true, what + " (" + e.message + ")"); } }
throws(function () { TeamOS.snapshots.get(TEAM_CONFIG, "depthChart"); }, "an unknown kind throws");
throws(function () { TeamOS.snapshots.get({ snapshots: { depth: { history: "x.json" } } }, "depth"); }, "a declaration without a file throws");
throws(function () { TeamOS.snapshots.get({ snapshots: { depth: "depth.json" } }, "depth"); }, "a bare string throws");
eq(TeamOS.snapshots.get({ snapshots: { beatNews: { file: "x.json" } } }, "beatNews"), { file: "x.json" }, "a minimal declaration passes through");
throws(function () { TeamOS.snapshots.get(TEAM_CONFIG, "oddsHistory"); }, "the Kalshi odds history is no longer a kind (removed 2026-11-19)");


// ---- team identity: the same questions, two teams, two answers ----
console.log("teamos/identity.js");
var idSrc = read("teamos/identity.js");
function uncomment(t) { return t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""); }
ok(!/\bfetch\s*\(/.test(idSrc), "does not call fetch()");
ok(!/\b(document|window|navigator|localStorage|caches)\b/.test(uncomment(idSrc)), "does not touch the DOM or browser storage");
ok(!/notre|irish|ohio|buckeye|navy|scarlet/i.test(uncomment(idSrc)), "names no team and no team colour in code");
eq(Object.keys(TeamOS.identity).sort(), ["LIGHT", "MIN", "contrast", "create", "luminance"], "exactly the documented functions");

// The contrast maths, against ratios computed independently.
ok(Math.abs(TeamOS.identity.contrast("#FFFFFF", "#000000") - 21) < 0.01, "white on black is 21:1");
ok(Math.abs(TeamOS.identity.contrast("#C99700", "#07192F") - 6.65) < 0.01, "Notre Dame gold on its page is 6.65:1");
ok(Math.abs(TeamOS.identity.contrast("#BA0C2F", "#0B1115") - 2.88) < 0.01, "Ohio State scarlet on its page is 2.88:1");
eq(TeamOS.identity.MIN, 4.5, "the minimum is WCAG AA for normal text");

var ndId = TeamOS.identity.create(TEAM_CONFIG, ND);
var osuId = osu.TeamOS.identity.create(osu.TEAM_CONFIG, OSU);

console.log(" notre-dame identity");
eq(ndId.programLabel, "NOTRE DAME FOOTBALL", "program label");
["productName", "title", "description", "shareTitle", "shareDescription", "manifest", "assets"].forEach(function (k) {
  ok(ndId[k] === undefined, "no identity." + k + ": the installed product is Suite's (decision 0024)");
});
ok(!("tagline" in ndId), "no team tagline: one line to keep for every team, not wanted (David, 2026-10-26)");
eq(ndId.colors.accent, "#C99700", "accent");
eq(ndId.colors.accentText, "#C99700", "accent text is the same gold, because it passes");
eq(ndId.colors.accentOnLight, "#876500", "on the Suite's light surfaces the gold darkens to a passing text tone");
eq(ndId.colors.accentRgb, "201,151,0", "accent channels, for the stylesheet's 43 tints");
eq(ndId.colors.surfaceRgb, "12,35,64", "surface channels");

console.log(" ohio-state identity");
eq(osuId.programLabel, "OHIO STATE FOOTBALL", "program label");
ok(!("tagline" in osuId), "no team tagline");
eq(osuId.colors.accent, "#BA0C2F", "BUX scarlet");
eq(osuId.colors.accentText, "#EFF1F2", "accent TEXT is BUX gray-light, not a lightened scarlet");
ok(osuId.colors.accentText !== osuId.colors.accent, "a team whose accent cannot carry text says so explicitly");
// C19: Ohio State's own fonts are not available for independent use; Nunito
// Sans is the public face it recommended, self-hosted under the OFL.
eq(osuId.fonts.ui.indexOf("Nunito Sans"), 1, "Nunito Sans, Ohio State's recommended public face, leads the UI stack");
eq(osuId.fonts.display.indexOf("Nunito Sans"), 1, "and the display stack");
ok(!/Buckeye/i.test(osuId.fonts.ui + osuId.fonts.display), "the Buckeye fonts, not licensed to us, are not named at all");
ok(/Instrument Sans/.test(osuId.fonts.ui), "with a fallback while the face loads");
var css = read("app.css"), faces = css.match(/@font-face\{font-family:'Nunito Sans';[^}]*\}/g) || [];
ok(faces.length === 4 && faces.every(function (f) {
  var u = (f.match(/url\(([^)]+)\)/) || [])[1];
  return u && fs.existsSync(path.join(root, u)) && /font-display:swap/.test(f) && /unicode-range:/.test(f);
}), "app.css declares it from the repository's own files (normal and italic, latin and latin-ext), swapped in, never blocking text");
ok(fs.existsSync(path.join(root, "assets/fonts/nunito-sans/OFL.txt")), "its Open Font License ships beside it");

console.log(" the two teams differ where identity lives");
["programLabel"].forEach(function (k) {
  ok(ndId[k] !== osuId[k], "identity." + k + " differs");
});
["accent", "accentText", "accentInk", "surface", "surfaceDeep"].forEach(function (k) {
  ok(ndId.colors[k] !== osuId.colors[k], "identity.colors." + k + " differs");
});
ok(ndId.fonts.headline === undefined && osuId.fonts.headline === undefined,
   "no team supplies an editorial face: news type is the Suite's, not a team's");
["ui", "display"].forEach(function (k) {
  ok(ndId.fonts[k] !== osuId.fonts[k], "identity.fonts." + k + " differs");
});

console.log(" every configured team is legible (WCAG AA)");
[["notre-dame", ndId], ["ohio-state", osuId]].forEach(function (p) {
  var n = p[0], c = p[1].contrast;
  ok(c.accentText >= 4.5, n + ": accentText on the page is " + c.accentText + ":1");
  ok(c.accentSoft >= 4.5, n + ": accentSoft on the page is " + c.accentSoft + ":1");
  ok(c.accentInk >= 4.5, n + ": accentInk on the accent is " + c.accentInk + ":1");
  ok(c.accentOnLight >= 4.5, n + ": accentOnLight on the Suite's light surfaces is " + c.accentOnLight + ":1");
  ok(c.surfaceOnLight >= 4.5, n + ": the team's surface as heading ink on light is " + c.surfaceOnLight + ":1");
  console.log("       (accent as text would be " + c.accentOnSurface + ":1 - reported, never enforced)");
});

console.log(" a config that would ship an unreadable page is refused");
function baseIdentity() {
  return { identity: {
    programLabel: "L",
    colors: { accent: "#BA0C2F", accentText: "#EFF1F2", accentOnLight: "#BA0C2F", accentInk: "#FFFFFF", accentSoft: "#A7B1B7",
              accentTint: "#EFF1F2", accentTintSoft: "#F6F7F8", focus: "#EFF1F2",
              surface: "#212325", surfaceDeep: "#0B1115", surfaceAbyss: "#070A0C", surfaceRaise: "#3F4443" },
    fonts: { ui: "a", display: "b" } } };
}
ok((function () { try { TeamOS.identity.create(baseIdentity(), ND); return true; } catch (e) { return false; } })(),
   "the baseline config these cases mutate is itself valid");
function idThrows(mutate, what) {
  var cfg = baseIdentity();
  mutate(cfg);
  try { TeamOS.identity.create(cfg, ND); ok(false, what); }
  catch (e) { ok(true, what + " (" + e.message + ")"); }
}
idThrows(function (c) { c.identity.colors.accentText = "#BA0C2F"; }, "accent text that fails on the surface throws");
idThrows(function (c) { c.identity.colors.accentInk = "#4A0513"; }, "ink that fails on the accent throws");
idThrows(function (c) { c.identity.colors.accentSoft = "#3F4443"; }, "a soft tone that fails throws");
// The call to action on the team's dark surface (David, 2026-10-30): the
// accent unless the team names a pair, which is held to the same 4.5:1.
(function () {
  var plain = TeamOS.identity.create(baseIdentity(), ND).colors;
  ok(plain.action === plain.accent && plain.actionInk === plain.accentInk, "with no action named, Game Details is the accent");
  var named = baseIdentity(); named.identity.colors.action = "#FFFFFF"; named.identity.colors.actionInk = "#212325";
  var nc = TeamOS.identity.create(named, ND).colors;
  ok(nc.action === "#FFFFFF" && nc.actionInk === "#212325" && nc.accent === "#BA0C2F", "a named action is its own, and the accent stays the team's");
})();
idThrows(function (c) { c.identity.colors.action = "#FFFFFF"; c.identity.colors.actionInk = "#EFF1F2"; }, "an action ink that fails on its fill throws");
idThrows(function (c) { c.identity.colors.action = "#FFFFFF"; }, "an action without its ink throws");
idThrows(function (c) { c.identity.colors.accentOnLight = "#C99700"; }, "accent text that fails on the light Suite surfaces throws");
idThrows(function (c) { c.identity.colors.surface = "#8A94A6"; }, "a surface too light to be heading ink on light pages throws");
idThrows(function (c) { c.identity.newsLabel = "N"; }, "a retired field (newsLabel) is refused, not ignored");
idThrows(function (c) { c.identity.colors.text = "#FFFFFF"; }, "and so are the retired text neutrals");
idThrows(function (c) { c.identity.colors.accent = "BA0C2F"; }, "a colour that is not #rrggbb throws");
idThrows(function (c) { delete c.identity.colors.surfaceDeep; }, "a missing colour throws");
idThrows(function (c) { delete c.identity.programLabel; }, "a missing program label throws");
idThrows(function (c) { delete c.identity.fonts; }, "missing type throws");
["productName", "title", "description", "shareTitle", "shareDescription", "manifest", "assets"].forEach(function (k) {
  idThrows(function (c) { c.identity[k] = k === "assets" ? {} : "x"; },
           "a team that declares install identity (" + k + ") is refused: that is Suite's");
});
ok((function () { try { TeamOS.identity.create({}, ND); return false; } catch (e) { return true; } })(),
   "a config with no identity section throws");

console.log(" hero art is optional, and checked when present (decision 0024 §10)");
eq(ndId.art, null, "no team ships photography yet: the fallback composition is the production state");
var withArt = baseIdentity(); withArt.identity.art = { src: "art/stadium.jpg", position: "70% 30%" };
eq(JSON.parse(JSON.stringify(TeamOS.identity.create(withArt, ND).art)), { src: "art/stadium.jpg", position: "70% 30%" },
   "declared art is carried through, with its focal position");
idThrows(function (c) { c.identity.art = { src: "javascript:alert(1)" }; }, "a script URL is not art");
idThrows(function (c) { c.identity.art = { src: "a.jpg", position: "0;background:red" }; }, "a position that is not a CSS position is refused");
idThrows(function (c) { c.identity.art = "a.jpg"; }, "art must be an object");

// ---- the stylesheet names no team ----
console.log("app.css");
// Every screen is canonical; app.css is the Suite's one stylesheet.
var css = read("app.css");
var cssClean = uncomment(css);
var tokenBlock = cssClean.match(/--t-accent:[\s\S]*?--t-accent-line:[^;}]*}/);
ok(!!tokenBlock, "the team token block is where it says it is");
var cssRules = cssClean.replace(tokenBlock ? tokenBlock[0] : "\u0000", "");
ok(!/#C99700|#0C2340|#07192F|#061525|#D8B84F|201,151,0|12,35,64/.test(cssRules),
   "no Notre Dame colour survives outside that block");
ok(!/\.nd\b/.test(css), "the team's own rows are .mine, not .nd");
ok(/\.tg\.mine\b/.test(css) && /tr\.mine\b/.test(css), "and .mine carries those rules (Top 25's games and rankings)");
ok(!/notre|irish|ohio|buckeye|south bend|columbus/i.test(cssRules),
   "no team and no home town named in any selector or value");
ok(!/--gold|--navy/.test(css), "no team-flavoured variable name survives (--gold holding scarlet reads as a lie)");
ok(!/:before{content:"[^"]*[A-Z]{2,}[^"]*"}/.test(cssRules), "no section label is written into the stylesheet");
ok(!/'Barlow|'Grenze/.test(cssRules.replace(/@font-face\{[^}]*\}/g, "")),
   "type comes from the team's stacks, not from the rules (a face's own @font-face aside: Barlow is Rutgers' since Phase 1)");

function liftFn2(name) {
  var src = read("app.js").replace(/\r\n/g, "\n");
  var m = src.match(new RegExp("^function " + name + "\\([^)]*\\)\\{[\\s\\S]*?^\\}", "m"));
  if (!m) throw new Error("could not find " + name + " in app.js");
  return m[0] + "\n";
}
console.log("app.js news: only web links reach an href");
{ var nl = vm.createContext({});
  vm.runInContext(liftFn2("newsList") + liftFn2("beatItem"), nl);
  var got = vm.runInContext("newsList([beatItem({ title:'Fine', link:'https://a.example/1', source:'A', published:'2026-09-30T12:00:00Z' })," +
    " beatItem({ title:'Evil', link:'javascript:alert(1)', source:'A' }), beatItem({ title:'Rel', link:'/x', source:'A' })," +
    " { title:'Espn', link:'https://espn.example/2', image:'', source:'ESPN', publishedAt: 1 }]).map(function(a){ return a.title; })", nl);
  eq(got, ["Fine", "Espn"], "a beat story with a javascript: or relative link never reaches Home or News"); }

// Season Outlook's odds are ESPN's FPI projections from the committed
// snapshot (David, 2026-11-19). Kalshi's markets were removed at Kalshi's
// request until Suite holds its data license.
console.log("Season Outlook: ESPN's projections, from our own snapshot only");
// line comments first: one of them mentions "teamos/*.js", which would
// otherwise open a block comment and swallow real code
var appSrc = read("app.js").replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
ok(!/corsproxy|allorigins|codetabs|https?:\/\/[^"']*proxy/i.test(appSrc), "app.js routes nothing through a third-party relay");
ok(!/kalshi/i.test(appSrc), "and asks Kalshi for nothing: no route, no market, no snapshot");
ok(!/odds-(title|playoff)\.json|odds-history\.json/.test(appSrc), "nor reads the removed Kalshi files");
ok(/"data\/league\/fpi\.json"/.test(appSrc), "the FPI snapshot is the route");
ok(!fs.existsSync(path.join(root, "teamos", "markets.js")), "the Kalshi adapter is gone");
ok(!fs.existsSync(path.join(root, "data", "league", "odds-title.json")) && !fs.existsSync(path.join(root, "data", "league", "odds-playoff.json")),
   "and so are the stored Kalshi files (Kalshi: storing them in a public repository is not covered)");
fs.readdirSync(path.join(root, "teams")).filter(function (f) { return /\.js$/.test(f); }).forEach(function (f) {
  if (/kalshi\s*:|oddsHistory/.test(read("teams/" + f))) ok(false, f + " still declares Kalshi markets or an odds history");
});
ok(true, "no team declares Kalshi markets or an odds history");

var appSrc = read("app.js").replace(/\r\n/g, "\n");

// Lift a function out of app.js by matching to a closing brace in column 1.
// A ONE-LINER has no such brace, so the match runs on and swallows whatever
// follows - which silently redefined the very stub a check was watching, and
// made the check pass on a broken build. Refuse to return an over-capture.
function liftFn(name) {
  var m = appSrc.match(new RegExp("^function " + name + "\\([^)]*\\)\\{[\\s\\S]*?^\\}", "m"));
  if (!m) throw new Error("could not find " + name + " in app.js");
  var extra = m[0].slice(("function " + name).length).match(/^function\s+\w+/m);
  if (extra) throw new Error("lifting " + name + " swallowed " + extra[0] +
                             " - it is probably a one-liner; stub it instead");
  return m[0] + "\n";
}
function outlookCtx() {
  var c = vm.createContext({});
  ["teamos/ratings.js", "teamos/outlook.js"].forEach(function (f) { vm.runInContext(read(f), c, { filename: f }); });
  return c;
}
var OL = outlookCtx().TeamOS.outlook, RT = outlookCtx().TeamOS.ratings;
eq(Object.keys(OL).sort(), ["MARKETS", "metrics"], "TeamOS.outlook: exactly the documented functions");
eq(Object.keys(RT).sort(), ["MAX_AGE_MS", "TOP", "fpi", "freshnessSource", "projectionField", "projections", "spPlus"], "TeamOS.ratings: the projections join its documented functions");
var olSrc = uncomment(read("teamos/outlook.js"));
ok(!/\bfetch\s*\(|\b(document|window|localStorage)\b/.test(olSrc), "teamos/outlook.js is pure: no fetch, no DOM, no storage");
ok(!/espn\.com|kalshi|notre|irish|ohio|buckeye/i.test(olSrc), "and names no provider host and no team");

var ndC = { sources: { espn: { teamId: "87" } } }, osuC = { sources: { espn: { teamId: "194" } } };
var proj = { source: "fpi", season: 2026, sourceUpdated: "2026-11-18T09:00Z", teams: [
  { espnId: "61",  name: "Georgia",    odds: { playoff: 97.2, title: 21.0 }, prev: { playoff: 96.0, title: 22.4 } },
  { espnId: "87",  name: "Notre Dame", odds: { playoff: 95.1, title: 12.3 }, prev: { playoff: 93.0 } },
  { espnId: "194", name: "Ohio State", odds: { playoff: 36.0 } },
  { espnId: "9",   name: "Arizona St", odds: { playoff: 0, title: 0 } },
  { espnId: "2",   name: "Auburn",     odds: { playoff: 0.4, title: 0 } } ] };

console.log("TeamOS.ratings.projections: the team's own numbers");
var mine = RT.projections(proj, ndC);
eq([mine.playoff.value, mine.playoff.previous, mine.title.value, mine.title.previous, mine.title.asOf],
   [95.1, 93, 12.3, null, "2026-11-18T09:00Z"], "Notre Dame: ESPN's playoff and title odds, each with the last edition's where kept");
eq(OL.metrics(mine).map(function (x) { return [x.key, x.value, x.change]; }), [["playoff", 95.1, 2.1], ["title", 12.3, null]],
   "and Home's metrics read them, a move shown only where there is one");
var osuMine = RT.projections(proj, osuC);
eq([osuMine.playoff.value, osuMine.title], [36, null], "each number independent: a playoff chance with no title number shows alone");
eq(RT.projections(proj, { sources: { espn: { teamId: "999" } } }), { playoff: null, title: null }, "a team not in the table: nothing, never a 0");
eq(RT.projections(proj, {}), { playoff: null, title: null }, "a config with no ESPN id: nothing, and no throw");
eq(RT.projections(null, ndC), { playoff: null, title: null }, "no snapshot: nothing");
eq(RT.projections({ source: "sp", teams: proj.teams }, ndC), { playoff: null, title: null }, "a snapshot that is not FPI's: nothing");

console.log("TeamOS.ratings.projectionField: the full field");
var pf = RT.projectionField(proj, ndC, "playoff");
eq(pf.label, "Playoff", "under Home's label");
eq(pf.rows.map(function (r) { return r.team; }), ["Georgia", "Notre Dame", "Ohio State", "Auburn"], "every team with a chance, most likely first; 0% left out");
eq(pf.rows.map(function (r) { return r.change; }), [1.2, 2.1, null, null], "each move against the last edition, else none");
eq(pf.rows.filter(function (r) { return r.mine; }).map(function (r) { return r.team; }), ["Notre Dame"], "the team's own row is marked");
eq(RT.projectionField(proj, osuC, "title").rows.map(function (r) { return r.team; }), ["Georgia", "Notre Dame"], "the title field: only teams with a title chance");
eq(RT.projectionField(proj, ndC, "heisman"), null, "an unknown view: nothing");
var settled = JSON.parse(JSON.stringify(proj));
settled.teams.forEach(function (t) { t.odds.title = t.espnId === "61" ? 100 : 0; });
eq([RT.projectionField(settled, ndC, "playoff"), RT.projections(settled, ndC)], [null, { playoff: null, title: null }],
   "once the season is decided (a title at 100%, the rest 0), there is nothing left to project");

console.log(" and the Season Outlook actually goes");
// Behavioural, not a grep: run the real loadStrip against a stubbed page and
// see what Home is given.
function stripRun(snapshot, config) {
  var c = outlookCtx();
  c.console = console;
  vm.runInContext("var TEAM_CONFIG = " + JSON.stringify(config) + ", SNAP = " + JSON.stringify(snapshot) + ";", c);
  vm.runInContext([
    "var asked = [], painted = 0;",
    "var HOME = { markets: {} }, SRC = {};",
    "function paintHome(){ painted++; } function paintOutlook(){} function paintTop25(){}",
    // answers synchronously, so the result is here when the check reads it
    // Rankings' FPI loader, stubbed: it keeps a usable snapshot as RATINGS.fpi.raw
    "var RATINGS = { fpi: { raw: null, cached: false } };",
    "function loadRating(key, force){ asked.push(key + (force ? ':force' : '')); var ok = !!SNAP && SNAP.source === 'fpi' && Array.isArray(SNAP.teams); if (ok) RATINGS.fpi.raw = SNAP; return { then: function(f){ return f({ key: 'fpi', outcome: ok ? 'network' : 'failed' }); } }; }",
    "var OUTLOOK = { title:null, playoff:null, settled:{}, failed:{} }; var OUTLOOK_KEYS = ['playoff', 'title'];"
  ].join("\n"), c);
  vm.runInContext(liftFn("loadStrip"), c);
  vm.runInContext("var RESULT = loadStrip();", c);
  return c;
}
var run1 = stripRun(proj, ndC);
eq(run1.asked, ["fpi"], "one read: the FPI snapshot, through Rankings' own loader, so the two never ask twice");
eq([run1.HOME.markets.playoff.value, run1.HOME.markets.title.value], [95.1, 12.3], "Home is given the team's two numbers");
eq([run1.OUTLOOK.playoff.rows.length, run1.OUTLOOK.title.rows.length], [4, 2], "and the full field behind each");
eq(run1.RESULT, [{ key: "fpi", outcome: "network" }], "and the refresh reports it");
var run2 = stripRun(proj, { sources: { espn: { teamId: "999" } } });
eq([run2.HOME.markets.playoff, run2.HOME.markets.title], [null, null], "a team the table does not list: no numbers, so no Season Outlook");
var run3 = stripRun({ truncated: true }, ndC);
eq([run3.HOME.markets, run3.OUTLOOK.failed, run3.RESULT[0].outcome], [{}, { playoff: true, title: true }, "failed"],
   "an unusable answer: nothing shown, each view marked failed");

ok(!/\$\("(strip|mTitle|mPlayoff|oddsboard|hero|heroMini|foot|panel-game|legacy)"\)/.test(appSrc),
   "app.js reaches no pre-canonical element");

// ---- app.js names no team, no colour, no team branch ----
console.log("app.js");
var js = read("app.js");
var jsBody = uncomment(js);
ok(!/#[0-9A-Fa-f]{6}\b/.test(jsBody), "carries no colour literal");
ok(!/notre dame|irish watch|fighting irish|ohio state|buckeye/i.test(jsBody), "names no team and no product");
ok(!/TEAM\.id\s*===|TEAM_CONFIG\.team\.id\s*===/.test(jsBody), "branches on no team id");
ok(/paintIdentity\(\);/.test(js), "applies identity once, in one place");
ok(!/\bnd\b/.test(jsBody), "no leftover nd identifier");


// ---- the page names no team ----
// index.html used to name Notre Dame in eight script tags, which is what made
// buckeye.html necessary: a second team meant a second copy of the page. 7A
// moved that decision into the boot script, so the markup names nobody.
console.log("index.html");
var idx = read("index.html").replace(/\r\n/g, "\n");
var boot = (idx.match(/<script id="team-boot">([\s\S]*?)<\/script>/) || [])[1] || "";
ok(!!boot, "carries the boot script that decides the team");
var markup = idx.replace(/<script id="team-boot">[\s\S]*?<\/script>/, "");
ok(!/<script src=/.test(markup), "and loads no script by name of its own");
ok(!/teams\/[a-z-]+\.js/.test(markup), "no team config is named in the markup");
ok(!/<style id="team-boot">/.test(idx), "the static token blocks are gone, replaced by the replay");
ok(!fs.existsSync(path.join(root, "buckeye.html")), "and buckeye.html is retired");

console.log(" its manifest");
// Decision 0024 §11 reversed the per-team manifests: one installed Suite, the
// same whichever team is chosen. identitycheck.js checks the rest of it.
var suiteMan = JSON.parse(read("manifest.json"));
eq(suiteMan.short_name, "Suite", "the installed app is Suite");
eq(suiteMan.start_url, "./", "and opens at the neutral root; the stored team is restored after launch");
ok(!/\?team=/.test(suiteMan.start_url), "no team in start_url: installing never picks a team for the fan");
ok(!fs.existsSync(path.join(root, "assets/notre-dame/manifest.json")) &&
   !fs.existsSync(path.join(root, "assets/ohio-state/manifest.json")), "the per-team manifests are gone");
ok(/<link rel="manifest" href="manifest.json">/.test(idx), "the page links the one Suite manifest");



// ---- one live state per game ----
// 2026-09-19: the Game Center showed Ohio State 49-0 in the fourth quarter
// while the hero and the schedule row still showed 0-0, because the team's
// schedule payload and the league scoreboard are different endpoints and only
// one of them was being refreshed. TeamOS.live.reconcile is the rule that
// makes the scoreboard the live truth for a game both describe; these checks
// are that rule, and the screenshot itself as a fixture.
console.log("teamos/live.js");
var liveSrc = read("teamos/live.js");
ok(!/\bfetch\s*\(/.test(liveSrc), "does not fetch");
ok(!/\b(document|window|navigator|localStorage|caches)\b/.test(uncomment(liveSrc)), "does not touch the DOM");
ok(!/espn|ESPN/.test(uncomment(liveSrc)), "names no provider: it reads domain objects");
ok(!/notre|irish|ohio|buckeye/i.test(uncomment(liveSrc)), "names no team");
eq(Object.keys(TeamOS.live).sort(), ["anyLive", "atHalf", "carryBall", "isLive", "openingSide", "receives", "reconcile", "reconcileAll", "withBall", "withOpening"], "exactly the documented functions");

// Under a roof or open to the sky: the scoreboard's venue.indoor, carried
// onto the team's game (brief §6.2: no rain on Game's header in a dome).
console.log("indoor venues");
var sbIn = JSON.parse(read("tools/fixtures/espn-scoreboard-sep26.json"));
var lgIn = TeamOS.espn.scoreboard(sbIn, TEAM_CONFIG);
ok(lgIn.length && lgIn.every(function (x) { return x.indoor === true || x.indoor === false || x.indoor === null; }), "every league game says indoor true, false or null");
var ev0 = JSON.parse(JSON.stringify(sbIn.events[0]));
ev0.competitions[0].venue.indoor = true;
eq(TeamOS.espn.scoreboard({ events: [ev0] }, TEAM_CONFIG)[0].indoor, true, "a dome reads as indoor");
delete ev0.competitions[0].venue.indoor;
eq(TeamOS.espn.scoreboard({ events: [ev0] }, TEAM_CONFIG)[0].indoor, null, "no word from ESPN: null, never a guess");
var lg0 = TeamOS.espn.scoreboard(sbIn, TEAM_CONFIG)[0], g0 = { id: lg0.id, home: true, state: "pre" };
eq(TeamOS.live.reconcile(g0, Object.assign({}, lg0, { indoor: false, state: "in" })).indoor, false, "the game takes the scoreboard's answer");
eq("indoor" in TeamOS.live.reconcile(g0, Object.assign({}, lg0, { indoor: null, state: "in" })), false, "and leaves it off when ESPN says nothing");

console.log("who gets the ball to start the second half (David, 2026-09-26)");
var purFinal = TeamOS.espn.gameDetail(JSON.parse(read("tools/fixtures/espn-summary-pur-final.json")), team, TEAM_CONFIG);
eq(TeamOS.live.openingSide(purFinal), purFinal.home.mine ? "away" : "home", "real ND at Purdue: Purdue (home) received the opening kickoff - the first drive is theirs");
eq([TeamOS.live.openingSide(null), TeamOS.live.openingSide({ drives: null })], [null, null], "no drives yet: not known");
function half(detail, opening) { return { id: "h1", state: "in", status: "live", detail: detail, live: { possession: null, opening: opening } }; }
eq(TeamOS.live.receives(half("Halftime", "home")), "away", "at halftime, the team that did not receive the opening kickoff gets the ball");
eq(TeamOS.live.receives(half("End of 2nd Quarter", "away")), "home", "the end of the 2nd quarter is halftime too");
eq([TeamOS.live.receives(half("8:10 - 3rd", "home")), TeamOS.live.receives(half("Halftime", undefined))], [null, null],
   "only at halftime, and only when the opening kickoff is known");
var stamped = TeamOS.live.withOpening([half("Halftime"), Object.assign(half("Halftime"), { id: "h2" })], { h1: "home" });
eq([stamped[0].live.opening, stamped[1].live.opening], ["home", undefined], "withOpening stamps the games it knows, and only those");
ok(stamped[1] === Object.assign(stamped[1]) && !half("Halftime").live.opening, "and changes neither list");

console.log("TeamOS.live.withBall - who has the ball, between plays too (David, 2026-09-26)");
var WB = TeamOS.live.withBall;
eq(WB({ live: { possession: "away", lastPlayKind: "score", lastPlaySide: "home" } }), "away", "the side the feed names comes first");
eq(WB({ live: { possession: null, lastPlayKind: "kickoff", lastPlaySide: "home" } }), "home", "after a kickoff: the team that received it");
eq(WB({ live: { possession: null, lastPlayKind: "score", lastPlaySide: "away" } }), "away", "after a score: the team that scored, which kicks off next");
eq(WB({ live: { possession: null, lastPlayKind: null, lastPlaySide: "away" } }), null, "anything else (a timeout, the end of a period, a safety): no one, as the feed says");
eq([WB({ live: null }), WB(null)], [null, null], "no live state: no one");

console.log("TeamOS.live.carryBall - the ball stays where it was when the feed goes quiet (David, 2026-09-26)");
// One game, poll by poll, the way the app sees it: each new scoreboard is
// carried over from the one before.
function poll(detail, live) { return { id: "g1", state: "in", status: "live", detail: detail, live: live }; }
var seq = [
  ["snap, feed names home",     poll("8:10 - 1st",  { possession: "home" }),                                  "home"],
  ["timeout",                   poll("8:01 - 1st",  { possession: null, lastPlayKind: null }),                "home"],
  ["end of the 1st quarter",    poll("End of 1st",  { possession: null, lastPlayKind: null }),                "home"],
  ["safety: the tackled offense kicks", poll("3:12 - 2nd", { possession: null, lastPlayKind: null, lastPlaySide: "away" }), "home"],
  ["the free kick, received by away", poll("3:12 - 2nd", { possession: null, lastPlayKind: "kickoff", lastPlaySide: "away" }), "away"],
  ["halftime: no one",          poll("Halftime",    { possession: null, lastPlayKind: null }),                null],
  ["second-half kickoff to home", poll("15:00 - 3rd", { possession: null, lastPlayKind: "kickoff", lastPlaySide: "home" }), "home"],
  ["a timeout after it",        poll("14:40 - 3rd", { possession: null, lastPlayKind: null }),                "home"],
  ["end of the 4th: overtime's coin toss decides", poll("End of 4th", { possession: null, lastPlayKind: null }), null]
];
var prevList = null, got = [];
seq.forEach(function (step) { var list = TeamOS.live.carryBall([step[1]], prevList); got.push(WB(list[0])); prevList = list; });
eq(got, seq.map(function (s) { return s[2]; }), "a timeout, the end of the 1st, a safety keep the ball; halftime and the end of the 4th clear it (" +
   seq.map(function (s) { return s[0]; }).join(" / ") + ")");
eq(WB(TeamOS.live.carryBall([poll("8:01 - 1st", { possession: null, lastPlayKind: null })], null)[0]), null,
   "first poll of a visit, mid-timeout: nothing to carry, no one");
var orig = poll("8:01 - 1st", { possession: null, lastPlayKind: null }), prevOne = [poll("8:10 - 1st", { possession: "away" })];
var carried = TeamOS.live.carryBall([orig], prevOne)[0];
ok(carried !== orig && orig.live.carried === undefined && carried.live.carried === "away", "new objects: neither scoreboard is changed");
eq(WB(TeamOS.live.carryBall([poll("8:01 - 1st", { possession: null })], [Object.assign(poll("8:10 - 1st", { possession: "away" }), { id: "other" })])[0]), null,
   "only the same game carries");

// The Kent State game as the app saw it: a Game from the schedule endpoint
// that never left the pre-game snapshot, and the scoreboard's live view.
function kentGame(over) {
  return { id: "401858464", date: "2026-09-19T16:00Z", timeSet: true, home: true, neutral: false,
           oppName: "Kent State", oppRank: null, venue: "Ohio Stadium", city: "Columbus",
           venueState: "OH", zip: "43210", net: "FOX", odds: { line: "OSU -52.5", total: 59.5 },
           series: null, state: over ? "pre" : "pre", detail: "", us: null, them: null, won: null };
}
function kentLeague(state, ours, theirs, detail) {
  return { id: "401858464", date: "2026-09-19T16:00Z", timeSet: true, state: state, detail: detail,
           venue: "Ohio Stadium", net: "FOX", odds: null,
           home: { name: "Ohio State", rank: 6, score: ours },
           away: { name: "Kent State", rank: null, score: theirs },
           mine: true,
           live: state === "in" ? { downDistance: "1st & 10", lastPlay: "Timeout Ohio State" } : null };
}

console.log(" the screenshot, as a fixture");
var pre = kentGame();
eq(pre.us, null, "before kickoff the schedule carries no score");

var atKickoff = TeamOS.live.reconcile(pre, kentLeague("in", "0", "0", "15:00 - 1st"));
eq([atKickoff.state, atKickoff.us, atKickoff.them], ["in", "0", "0"], "kickoff: 0-0 and in play");
eq(atKickoff.detail, "15:00 - 1st", "and the clock");

var fourth = TeamOS.live.reconcile(pre, kentLeague("in", "49", "0", "14:27 - 4th"));
eq([fourth.state, fourth.us, fourth.them, fourth.detail], ["in", "49", "0", "14:27 - 4th"],
   "the state the Game Center had, now on the Game every other surface reads");
ok(fourth.us !== "0" && fourth.them !== "49", "our side is ours: the Game is the team's point of view");
eq(fourth.won, null, "nobody has won while it is being played");

// the away perspective of the same game
var away = kentGame(); away.home = false;
var awayFourth = TeamOS.live.reconcile(away, kentLeague("in", "49", "0", "14:27 - 4th"));
eq([awayFourth.us, awayFourth.them], ["0", "49"], "the visiting team reads the same scoreboard the other way round");

console.log(" who has the ball reaches Home and Game through reconcile - between plays too");
function kentBall(live) { var lg = kentLeague("in", "49", "0", "14:27 - 4th"); lg.live = Object.assign({}, lg.live, live); return lg; }
eq(TeamOS.live.reconcile(pre, kentBall({ possession: "away" })).situation.possession, "them", "the named side, from our point of view");
eq(TeamOS.live.reconcile(pre, kentBall({ possession: null, lastPlayKind: "score", lastPlaySide: "home" })).situation.possession, "us",
   "we just scored and kick off next: the ball is with us");
eq(TeamOS.live.reconcile(pre, kentBall({ possession: null, lastPlayKind: "kickoff", lastPlaySide: "away" })).situation.possession, "them",
   "they received the kickoff: the ball is with them");
eq(TeamOS.live.reconcile(pre, kentBall({ possession: null, lastPlayKind: null, lastPlaySide: "home" })).situation.possession, null,
   "a timeout or the end of a period: no one");

eq(TeamOS.live.reconcile(pre, (function () { var lg = kentBall({ possession: null, opening: "home" }); lg.detail = "Halftime"; return lg; })()).situation.receives,
   "them", "at halftime Home and Game hear who gets the ball: we (home) received the opening kickoff, so them");

console.log(" a score of zero is a score");
var shutout = TeamOS.live.reconcile(pre, kentLeague("post", "59", "0", "Final"));
eq([shutout.state, shutout.us, shutout.them, shutout.won], ["post", "59", "0", true], "final 59-0: won, and the 0 survives");
var lost = TeamOS.live.reconcile(pre, kentLeague("post", "0", "17", "Final"));
eq([lost.us, lost.them, lost.won], ["0", "17", false], "and a 0 of our own is not mistaken for no score");
var tied = TeamOS.live.reconcile(pre, kentLeague("post", "20", "20", "Final"));
eq(tied.won, null, "a tie is neither won nor lost");

console.log(" it never moves a game backwards");
var running = TeamOS.live.reconcile(pre, kentLeague("in", "21", "7", "2:00 - 2nd"));
var stale = TeamOS.live.reconcile(running, kentLeague("pre", null, null, "4:00 PM"));
eq([stale.state, stale.us, stale.them], ["in", "21", "7"],
   "a scoreboard that still says pre cannot un-start a game in progress");
var done = TeamOS.live.reconcile(running, kentLeague("post", "49", "7", "Final"));
eq([done.state, done.us, done.them], ["post", "49", "7"], "but post is allowed to follow in");

console.log(" it leaves alone what the scoreboard has no opinion about");
var keep = TeamOS.live.reconcile(pre, kentLeague("in", "49", "0", "14:27 - 4th"));
["venue", "city", "venueState", "zip", "net", "odds", "series", "timeSet", "home", "neutral", "oppName", "date"].forEach(function (k) {
  eq(keep[k], pre[k], "keeps " + k);
});
ok(keep !== pre, "and returns a new object rather than mutating the schedule's");
eq(pre.state, "pre", "the input is untouched");

console.log(" a different game is not reconciled");
var other = TeamOS.live.reconcile(pre, kentLeague("in", "49", "0", "14:27 - 4th"));
var wrongId = kentLeague("in", "99", "0", "1:00 - 4th"); wrongId.id = "999999";
eq(TeamOS.live.reconcile(pre, wrongId), pre, "an id that does not match returns the game untouched");
eq(TeamOS.live.reconcile(pre, null), pre, "no scoreboard entry returns the game untouched");
eq(TeamOS.live.reconcile(null, wrongId), null, "no game returns nothing");

console.log(" the whole schedule against the whole scoreboard");
var season = [kentGame(), { id: "401858465", state: "pre", home: false, us: null, them: null, detail: "" }];
var board = [kentLeague("in", "49", "0", "14:27 - 4th")];
var out = TeamOS.live.reconcileAll(season, board);
eq([out[0].state, out[0].us], ["in", "49"], "the game the scoreboard knows is updated");
eq(out[1], season[1], "the one it does not know is passed through unchanged");
eq(TeamOS.live.reconcileAll(season, []), season, "an empty scoreboard changes nothing");
eq(TeamOS.live.reconcileAll(season, null), season, "and neither does a missing one");
ok(TeamOS.live.anyLive(board), "anyLive sees a game in play");
ok(!TeamOS.live.anyLive([kentLeague("post", "59", "3", "Final")]), "and sees that a final is not");
ok(TeamOS.live.isLive(fourth) && !TeamOS.live.isLive(pre), "isLive reads one game's state");

// ---- a Top 25 game that is not ours ----
console.log(" a Top 25 game nobody here follows");
var neutralGame = { id: "555", date: "2026-09-19T20:00Z", state: "pre", home: true, us: null, them: null, detail: "", oppName: "Somebody" };
var neutralBoard = { id: "555", state: "in", detail: "3:12 - 3rd",
                     home: { name: "Team A", rank: 4, score: "17" }, away: { name: "Team B", rank: 12, score: "21" },
                     mine: false, live: { downDistance: "3rd & 2", lastPlay: "Pass complete" } };
var n = TeamOS.live.reconcile(neutralGame, neutralBoard);
eq([n.state, n.us, n.them, n.detail], ["in", "17", "21", "3:12 - 3rd"],
   "reconciles by id whether or not the game is the configured team's");

// ---- the Suite is wired to one clock ----
console.log("app.js: one live loop");
var appLive = read("app.js");
ok(!/G\.poll/.test(appLive), "the Game tab no longer keeps its own timer");
ok(/TeamOS\.live\.reconcileAll\(games, SB\.games\)/.test(appLive),
   "the schedule is reconciled with the scoreboard where S.games is set");
ok(/getScoreboard\(0\)[\s\S]{0,200}refreshSchedule\(false\)/.test(appLive),
   "and the tick refreshes the scoreboard before the schedule, in that order");
ok(/refreshSchedule\(false\);[\s\S]{0,300}paintGame\(\)/.test(appLive),
   "the same tick drives the Game screen, after the schedule it reads");
ok(!/S\.tick|tickOnce/.test(appLive),
   "no countdown timer of its own: Home shows the kickoff, never a ticking countdown (suite/home.js)");
ok(/next\.state!=="pre"[\s\S]{0,400}?\n\}/.test(appLive) && /lateKickoffDue\(S\.next[\s\S]{0,120}refreshSchedule\(false\)/.test(appLive),
   "and a session opened before kickoff goes looking once kickoff passes (backing off: tools/pollcheck.js)");

console.log("teamos/espn.js: a 0 is a 0");
var espnSrc = read("teamos/espn.js");
ok(/function scoreOf\(c\)/.test(espnSrc), "scores go through one reader");
ok(!/us&&us\.score\?/.test(espnSrc), "the truthiness test that turned a real 0 into null is gone");
var zero = TeamOS.espn.schedule({ events: [{ id: "1", date: "2026-09-19T16:00Z",
  competitions: [{ status: { type: { state: "in", shortDetail: "14:27 - 4th" } },
    competitors: [{ id: "87", homeAway: "home", score: { value: 0, displayValue: "0" }, team: { id: "87" } },
                  { id: "999", homeAway: "away", score: { value: 49, displayValue: "49" }, team: { id: "999", displayName: "Them" } }] }] }] },
  ND, TEAM_CONFIG)[0];
eq([zero.us, zero.them], ["0", "49"], "a schedule payload with a real 0 keeps it");
var none = TeamOS.espn.schedule({ events: [{ id: "2", date: "2026-09-19T16:00Z",
  competitions: [{ status: { type: { state: "pre" } },
    competitors: [{ id: "87", homeAway: "home", team: { id: "87" } },
                  { id: "999", homeAway: "away", team: { id: "999", displayName: "Them" } }] }] }] },
  ND, TEAM_CONFIG)[0];
eq([none.us, none.them], [null, null], "and no score at all is still null");

console.log("teamos/espn.js: the overall record by name");
eq(TeamOS.espn.teamStatus({ team: { record: { items: [
  { type: "home", summary: "0-0" }, { type: "total", summary: "3-0" }] } } }).record, "3-0",
  "the total record is found even when it is not first");
eq(TeamOS.espn.teamStatus({ team: { record: { items: [{ type: "total", summary: "2-1" }] } } }).record, "2-1",
  "and when it is the only one");
eq(TeamOS.espn.teamStatus({ team: {} }).record, null, "no record at all is null");

// ---- the Stats screen's Team view (W27; real payloads, 2026-10-01) ----
console.log("teamos/espn.js: a team's season, for Stats");
function fx(f) { return JSON.parse(read("tools/fixtures/" + f)); }
var tsND = TeamOS.espn.teamSeason(fx("espn-teamstats-nd-2026-reg.json"), fx("espn-sitestats-nd.json"));
function rowOf(t, key) { var hit = null; t.groups.forEach(function (g) { g.rows.forEach(function (r) { if (r.key === key) hit = r; }); }); return hit; }
eq(tsND.groups.map(function (g) { return g.label; }), ["Offense", "Defense", "Special teams", "Turnovers and penalties"], "four groups, in order");
eq(tsND.games, 4, "four games played");
eq([rowOf(tsND, "pointsPerGame").value, rowOf(tsND, "pointsPerGame").rank], ["42.3", "17th"], "points per game with its national rank");
eq(rowOf(tsND, "completionPct").value, "69.6%", "a percentage says so");
eq([rowOf(tsND, "pointsAllowed").value, rowOf(tsND, "yardsAllowed").value, rowOf(tsND, "rushAllowed").value, rowOf(tsND, "passAllowed").value],
   ["8.3", "199.3", "53.8", "145.5"], "what the team allowed comes from the site API's opponent figures, never ESPN's 0 stubs");
ok(["pointsAllowed", "yardsAllowed", "rushAllowed", "passAllowed"].every(function (k) { return rowOf(tsND, k).rank === null; }),
   "and carries no rank: those ranks count beyond the FBS");
eq([rowOf(tsND, "sacks").value, rowOf(tsND, "sacks").rank], ["13", "Tied-10th"], "sacks are the defense's, not the passing game's sacks allowed");
eq(rowOf(tsND, "thirdDowns"), { key: "thirdDowns", label: "Third-down conversions", value: "17 of 41 (41.5%)", rank: null },
   "third downs as made of attempted, with no rank (ESPN never fills it)");
eq(rowOf(tsND, "possession").value, "31:05", "time of possession per game, from the season's seconds");
ok(["turnoverMargin", "takeaways", "giveaways"].every(function (k) { return !rowOf(tsND, k); }),
   "no turnover margin, takeaways or giveaways of ESPN's: its fumble counts are short (Notre Dame 2026: 10 takeaways to the NCAA's 16)");
eq([rowOf(tsND, "penalties").value, rowOf(tsND, "penalties").rank], ["2.5 for 26.5 yards", null],
   "penalties per game, with no rank: ESPN ranks the raw count, so the fewest would read last");
var shown = JSON.stringify(tsND);
ok(!/2075|Tied-289th/.test(shown), "none of ESPN's stub values or ranks reaches the screen");
var ranked = []; tsND.groups.forEach(function (g) { g.rows.forEach(function (r) { if (r.rank) ranked.push(r.key); }); });
eq(ranked, ["pointsPerGame", "yardsPerGame", "rushYards", "completionPct", "yardsPerPass", "yardsPerRush", "passTds", "rushTds",
            "sacks", "tacklesForLoss", "interceptions", "forcedFumbles"],
   "a rank only where more of the figure is better, and ESPN's rank follows it");
var tsOSU = TeamOS.espn.teamSeason(fx("espn-teamstats-osu-2026-reg.json"), null);
eq(tsOSU.groups.map(function (g) { return g.label + ":" + g.rows.length; }), ["Offense:12", "Defense:4", "Special teams:6", "Turnovers and penalties:1"],
   "Ohio State, the same code; without the site payload only the allowed rows are missing, never shown as 0");

console.log("teamos/fbs.js: turnovers");
var cf = TeamOS.fbs;
var SNAP = { source: "espn-box-scores", season: 2026, teams: {
  "87": { games: 7, takeaways: 16, giveaways: 2, rushAllowed: 88.4, passAllowed: 170.1,
          ranks: { passOffense: { rank: 55, tied: false }, turnoverMargin: { rank: 2, tied: true } } },
  "2426": { games: 9, takeaways: 8, giveaways: 14, rushAllowed: 0, passAllowed: 251,
            ranks: { passOffense: { rank: 113, tied: false }, turnoverMargin: { rank: 111, tied: true } } },
  "9": { games: 0 } } };
eq(cf.turnovers(cf.teamRow(SNAP, "87", 2026)), { margin: 14, takeaways: 16, giveaways: 2 },
   "taken away less given away (Notre Dame 2026, as the NCAA counts it)");
eq(cf.turnovers({ games: 3, giveaways: 10 }), { margin: null, takeaways: null, giveaways: 10 }, "half a margin is no margin: nothing is guessed");
eq(cf.turnovers(null), { margin: null, takeaways: null, giveaways: null }, "no row: nothing");
eq([cf.yardsAllowed(cf.teamRow(SNAP, 87, 2026)), cf.yardsAllowed(cf.teamRow(SNAP, "2426", 2026)).rush, cf.yardsAllowed(null)],
   [{ rush: 88.4, pass: 170.1, games: 7 }, 0, { rush: null, pass: null, games: null }], "yards allowed per game; a real 0 is kept; no row, nothing");
eq([cf.teamRow(SNAP, "87", 2025), cf.teamRow(SNAP, "9999", 2026), cf.teamRow(SNAP, "9", 2026),
    cf.teamRow({ source: "cfbd-ranks", season: 2026, teams: SNAP.teams }, "87", 2026), cf.teamRow(null, "87")],
   [null, null, null, null, null], "another season, a team it does not list (an FCS opponent), one with no games, another file, or none: no row");
eq([cf.signed(14), cf.signed(-6), cf.signed(0), cf.signed(null)], ["+14", "-6", "0", null], "a margin is printed with its sign; an even one is 0");
var withT = cf.withTurnovers(tsND, { margin: 14, takeaways: 16, giveaways: 2 });
eq(withT.groups.filter(function (g) { return g.id === "turnovers"; })[0].rows.map(function (r) { return [r.key, r.value, r.rank]; }),
   [["turnoverMargin", "+14", null], ["takeaways", "16", null], ["giveaways", "2", null], ["penalties", "2.5 for 26.5 yards", null]],
   "the box-score rows go first in the turnovers group, with no rank, ahead of ESPN's penalties");
ok(tsND.groups.filter(function (g) { return g.id === "turnovers"; })[0].rows.length === 1, "and the season it was given is not changed");
eq(cf.withTurnovers(tsND, { margin: null, takeaways: null, giveaways: null }), tsND, "no figures: the season as it was");
eq(cf.withTurnovers(tsND, null), tsND, "no row: the same");
var noGroup = cf.withTurnovers({ games: 7, groups: [{ id: "offense", label: "Offense", rows: [] }] }, { margin: -6, takeaways: 4, giveaways: 10 });
eq(noGroup.groups.map(function (g) { return g.id + ":" + g.rows.length; }), ["offense:0", "turnovers:3"], "a season without the group gets one, last");

console.log("teamos/fbs.js: the FBS ranks Suite computes");
var RB = SNAP;
eq(cf.ranksFor(RB, "87", 2026), { passOffense: { rank: 55, rankText: "55th" }, turnoverMargin: { rank: 2, rankText: "Tied-2nd" } },
   "an ESPN team id's places, printed as ESPN prints its own");
eq([cf.ranksFor(RB, 2426, 2026).passOffense.rankText, cf.ranksFor(RB, 2426, 2026).turnoverMargin.rankText], ["113th", "Tied-111th"], "113th and 111th, not 113rd");
eq([cf.ranksFor(RB, "87", 2025), cf.ranksFor(RB, "9999", 2026), cf.ranksFor({ source: "cfbd-sp", season: 2026, teams: {} }, "87", 2026), cf.ranksFor(null, "87")],
   [null, null, null, null], "another season, a team it does not place, another answer, or none: no ranks");
eq(cf.ranksFor({ source: "espn-box-scores", season: 2026, teams: { "87": { games: 7, ranks: { passOffense: { rank: 0 }, turnoverMargin: { rank: 1.5 } } } } }, "87", 2026), {},
   "a place that is not a place is dropped");
var ranked2 = cf.withRanks(withT, cf.ranksFor(RB, "87", 2026));
eq([rowOf(ranked2, "passYards").rank, rowOf(ranked2, "turnoverMargin").rank, rowOf(ranked2, "rushYards").rank],
   ["55th", "Tied-2nd", rowOf(tsND, "rushYards").rank], "on the Stats screen: passing yards and the margin take those places; ESPN's FBS ranks stay");
eq(rowOf(tsND, "passYards").rank, null, "and the season it was given is not changed");
eq(cf.withRanks(tsND, null), tsND, "no ranks: the season as it was");
eq(TeamOS.espn.teamSeason(fx("espn-teamstats-nd-2024-post.json"), null).games, 16,
   "the postseason payload is the whole season: Notre Dame 2024, 12 games and 4 in the CFP");
eq(TeamOS.espn.teamSeason(null, null).groups, [], "nothing to show is no groups, not empty rows");
eq([TeamOS.espn.seasonTypeFor(null), TeamOS.espn.seasonTypeFor(fx("espn-schedule-nd-2024-post.json"))], [2, 3],
   "the season type is the postseason once a postseason game has been played");
eq([TeamOS.espn.seasonStatsUrl("87", 2026), TeamOS.espn.seasonStatsUrl("87", 2024, 3)],
   ["https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/seasons/2026/types/2/teams/87/statistics",
    "https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/seasons/2024/types/3/teams/87/statistics"],
   "the season statistics URL takes the season type, the regular season by default (the Matchup card is unchanged)");

// ---- the postseason and the season's phase (W16) ----
// Real seasons: Notre Dame 2024 (four playoff games, lost the title game),
// Ohio State 2024 (won it), Ohio State 2025 (a conference title game in the
// regular season, out in the quarterfinal), Notre Dame 2025 (no postseason).
console.log("the postseason: what each game is (W16)");
function seasonOf(cfgCtx, reg, post) {
  var cfg = cfgCtx.TEAM_CONFIG, tm = cfgCtx.TeamOS.createTeam(cfg.team);
  return cfgCtx.TeamOS.espn.schedule(cfgCtx.TeamOS.espn.joinSeason(
    JSON.parse(read("tools/fixtures/espn-schedule-" + reg + ".json")),
    post ? JSON.parse(read("tools/fixtures/espn-schedule-" + post + ".json")) : null), tm, cfg);
}
var osuCtx = load("teams/ohio-state.js");
var nd24 = seasonOf(ctx, "nd-2024-default", "nd-2024-post-notes");
var nd25 = seasonOf(ctx, "nd-2025-reg", "nd-2025-post");
var nd26 = seasonOf(ctx, "nd-2026-reg", null);
var osu25 = seasonOf(osuCtx, "osu-2025-reg", "osu-2025-post-notes");
eq(nd24.map(function (g) { return g.postseason; }).filter(Boolean).length, 4, "Notre Dame 2024: four postseason games, every regular-season game not one");
eq(nd24.filter(function (g) { return g.postseason; }).map(function (g) { return [g.stage.kind, g.stage.round, g.stage.bowl, g.stage.last]; }),
   [["playoff", "First Round", null, false],
    ["playoff", "Quarterfinal", "Allstate Sugar Bowl", false],
    ["playoff", "Semifinal", "Capital One Orange Bowl", false],
    ["playoff", "National Championship", null, true]],
   "each playoff game's round and bowl, as ESPN's note says them - sponsor's 'Presented by' and the reschedule aside dropped");
eq(nd24.filter(function (g) { return g.postseason; })[1].stage.text,
   "College Football Playoff Quarterfinal at the Allstate Sugar Bowl - Rescheduled from Jan 1", "and the note itself is kept, word for word");
eq(osu25.filter(function (g) { return g.postseason; }).map(function (g) { return g.stage.bowl; }), ["Goodyear Cotton Bowl Classic"],
   "a bowl's name is kept as published, sponsor and all: which words are the sponsor's is not guessed");
var bowls = JSON.parse(read("tools/fixtures/espn-scoreboard-postseason-2024.json"));
var la = (bowls.events || []).filter(function (ev) { return /LA Bowl/.test(JSON.stringify(ev.competitions[0].notes)); })[0];
ok(!!la, "(the league's 2024 postseason fixture holds a non-playoff bowl)");
var laGame = TeamOS.espn.schedule({ events: [la] }, team, TEAM_CONFIG)[0];
eq([laGame.postseason, laGame.stage.kind, laGame.stage.bowl, laGame.stage.last], [true, "bowl", "Art of Sport LA Bowl", true],
   "a bowl outside the playoff: the last game of that team's season, from the scoreboard's season type");
eq(nd26.filter(function (g) { return g.postseason || g.stage; }).length, 0, "a regular season carries no postseason game and, trimmed of notes, no stage");

console.log("TeamOS.espn.postseasonSelected");
eq(TeamOS.espn.postseasonSelected(bowls), true, "the 2024 postseason, bracket set: selected");
var tbd = JSON.parse(JSON.stringify(bowls));
tbd.events.forEach(function (ev) { ev.competitions[0].competitors.forEach(function (c) { c.team = { id: "-2", displayName: "TBD" }; }); });
eq(TeamOS.espn.postseasonSelected(tbd), false, "the same games listed before selection, teams to be determined: not selected");
eq(TeamOS.espn.postseasonSelected({ events: [] }), false, "nothing listed: not selected");
eq(TeamOS.espn.postseasonBoardUrl(2026), "https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?groups=80&limit=400&seasontype=3&week=1&dates=2026",
   "the league's postseason board, as ESPN answers it");
// 2025: ESPN wrote the first round "College Football Playoff First Round Game"
// (tools/fixtures/espn-scoreboard-postboard-2025.json); the same rule reads it.
var board25 = JSON.parse(read("tools/fixtures/espn-scoreboard-postboard-2025.json"));
eq(TeamOS.espn.postseasonSelected(board25), true, "the 2025 postseason, its first round written \"First Round Game\": selected");
eq(TeamOS.espn.postseasonSelected(null), null, "no answer: not known");

console.log("TeamOS.season.phase (W16): where the season stands, never inferred");
var P = TeamOS.season.phase;
function ph(o) { var r = P(o); return [r.state, r.ended]; }
var D = function (s) { return new Date(s); };
eq(ph({ games: nd26, now: D("2026-10-02T12:00:00Z") }), ["in-season", null], "Notre Dame today: in season");
eq(P({ games: nd26, now: D("2026-10-02T12:00:00Z") }).askNext, false, "and next season is not asked for while this one is being played");
eq(ph({ games: upTo(osu25, "2025-12-05T12:00:00Z"), now: D("2025-12-05T12:00:00Z") }), ["in-season", null],
   "Ohio State before its conference title game: still the regular season - ESPN files that game as one");
var ndRegOnly = nd25.filter(function (g) { return !g.postseason; });
eq(ph({ games: ndRegOnly, now: D("2025-12-01T12:00:00Z") }), ["awaiting-postseason", null],
   "Notre Dame 2025 the day after its last game: the postseason is not settled - not 'no bowl'");
var r1 = P({ games: ndRegOnly, now: D("2025-12-01T12:00:00Z") });
ok(r1.askNext && r1.nextSeason === 2026 && r1.season === 2025, "and from now next season's schedule is asked for: 2026");
eq(r1.record, ndRegOnly[ndRegOnly.length - 1].usRecord, "the record is the last game's, as ESPN printed it");
eq(ph({ games: nd25, selected: null, now: D("2025-12-20T12:00:00Z") }), ["awaiting-postseason", null],
   "an empty postseason, selection not known: still 'not settled' - an empty feed is not a published answer");
eq(ph({ games: nd25, selected: true, now: D("2025-12-08T12:00:00Z") }), ["complete", "not-selected"],
   "selection made and no postseason game: the season is complete");
eq(ph({ games: nd25, selected: null, now: D("2026-02-01T00:00:00Z") }), ["complete", "calendar"],
   "from February no postseason is coming, selection known or not");
eq(ph({ games: nd25, selected: true, next: nd26, now: D("2026-03-01T12:00:00Z") }), ["next-published", "not-selected"],
   "next season's schedule published: next-published");
eq(P({ games: nd25, selected: true, next: nd26, now: D("2026-03-01T12:00:00Z") }).opener.oppName, nd26[0].oppName,
   "with its opener");
eq(ph({ games: nd25, selected: true, next: [], now: D("2026-03-01T12:00:00Z") }), ["complete", "not-selected"],
   "next season asked for and nothing listed: complete, no opener promised");

function upTo(list, iso) {
  // the season as the schedule read on that date: later postseason games not
  // yet listed, the listed ones not yet played
  var t = Date.parse(iso);
  return list.map(function (g) { return Object.assign({}, g); }).filter(function (g, i, all) {
    if (!g.postseason) return true;
    var prior = all.filter(function (x) { return x.postseason && Date.parse(x.date) < Date.parse(g.date); });
    return !prior.length || Date.parse(prior[prior.length - 1].date) + 6 * 3600e3 <= t;
  }).map(function (g) {
    if (Date.parse(g.date) > t) { g.state = "pre"; g.status = "scheduled"; g.won = false; }
    return g;
  });
}
eq(ph({ games: upTo(nd24, "2024-12-15T12:00:00Z"), now: D("2024-12-15T12:00:00Z") }), ["postseason", null],
   "Notre Dame 2024 after selection: its first-round game is listed - postseason");
eq(ph({ games: upTo(nd24, "2024-12-22T12:00:00Z").filter(function (g) { return !g.postseason || Date.parse(g.date) < Date.parse("2024-12-22"); }), now: D("2024-12-22T12:00:00Z") }),
   ["postseason", null], "a first-round win and the quarterfinal not yet listed: still the postseason - the bracket is fixed, selection never reopens (David)");
eq(ph({ games: upTo(nd24, "2025-01-03T12:00:00Z"), now: D("2025-01-03T12:00:00Z") }), ["postseason", null],
   "the semifinal listed after the quarterfinal win: postseason again");
eq(ph({ games: nd24, now: D("2025-01-22T12:00:00Z") }), ["complete", "lost"], "the title game lost: complete");
var title = nd24.map(function (g) { var c = Object.assign({}, g); if (c.stage && c.stage.round === "National Championship") c.won = true; return c; });
eq(ph({ games: title, now: D("2025-01-22T12:00:00Z") }), ["complete", "champion"], "the title game won: complete, champion");
eq(ph({ games: osu25, now: D("2026-01-02T12:00:00Z") }), ["complete", "lost"], "Ohio State 2025, out in the quarterfinal: complete");
var laWin = Object.assign({}, laGame, { state: "post", status: "final", won: true });
eq(ph({ games: ndRegOnly.concat([laWin]), now: D("2025-12-21T12:00:00Z") }), ["complete", "bowl"], "a bowl won: complete - no game follows a bowl");
var noStage = upTo(nd24, "2024-12-22T12:00:00Z").filter(function (g) { return !g.postseason || Date.parse(g.date) < Date.parse("2024-12-22"); })
  .map(function (g) { return g.postseason ? Object.assign({}, g, { stage: null }) : g; });
eq(ph({ games: noStage, now: D("2024-12-22T12:00:00Z") }), ["postseason", null],
   "a postseason win with no note to say which: still the postseason, never complete");
eq(ph({ games: noStage, now: D("2025-02-01T00:00:00Z") }), ["complete", "calendar"], "until the calendar rules out another game");
eq(ph({ games: [], now: D("2026-10-02T12:00:00Z") }), ["unknown", null], "no games at all: unknown, nothing claimed");
eq(ph({ games: [], next: nd26, now: D("2026-03-01T12:00:00Z") }), ["next-published", null], "only next season's games: next-published");
console.log("TeamOS.season.calendar: the next CFP show, Selection Day, the bowls (David, 2026-10-02)");
vm.runInContext(read("leagues/college-football.js"), ctx, { filename: "leagues/college-football.js" });
var CAL = ctx.LEAGUE_CALENDAR, cal = function (iso) { return TeamOS.season.calendar(CAL, 2026, new Date(iso)); };
var oct = cal("2026-10-02T16:00:00Z");
eq([oct.rankings.n, oct.rankings.first, oct.rankings.live, oct.rankings.start, oct.rankings.on], [1, true, false, "2026-11-03T19:00:00-05:00", "ESPN"],
   "today: the first rankings, Tue Nov 3 at 7 p.m. ET on ESPN - only that one, not the season's list");
eq([oct.selection.start, oct.selection.live, oct.bowls.day], ["2026-12-06T12:00:00-05:00", false, "2026-12-06"],
   "and Selection Day, Sun Dec 6 at noon ET, the day the bowls name their teams");
eq([cal("2026-11-04T00:30:00Z").rankings.n, cal("2026-11-04T00:30:00Z").rankings.live], [1, true], "during the first show (7:30 p.m. ET): on now");
eq([cal("2026-11-04T01:00:00Z").rankings.n, cal("2026-11-04T01:00:00Z").rankings.live], [2, false], "the moment it ends: the next show, Tue Nov 10");
eq(cal("2026-11-11T02:15:00Z").rankings.live, true, "a 9 p.m. ET show is on air at 9:15");
eq([cal("2026-12-01T12:00:00Z").rankings.n, cal("2026-12-01T12:00:00Z").rankings.last], [5, true], "Tue Dec 1: the last show before Selection Day");
eq(cal("2026-12-02T12:00:00Z").rankings, null, "after it, no rankings show is promised: the final rankings come with Selection Day");
eq(cal("2026-12-06T18:00:00Z").selection.live, true, "Selection Day at 1 p.m. ET: the field is being revealed now");
eq([cal("2026-12-06T20:00:00Z").selection, cal("2026-12-06T20:00:00Z").bowls], [null, null], "once its show is over, nothing: the games are on the schedule");
eq(TeamOS.season.calendar(CAL, 2027, new Date("2027-10-02T12:00:00Z")), { rankings: null, selection: null, bowls: null },
   "a season the league has not published: nothing is invented");
eq(TeamOS.season.calendar(null, 2026, new Date()), { rankings: null, selection: null, bowls: null }, "no calendar: nothing");
ok(CAL.seasons["2026"].filter(function (e) { return e.start; }).every(function (e) { return /-05:00$/.test(e.start) && (!e.end || /-05:00$/.test(e.end)); }),
   "every time carries Eastern standard time's offset (the calendar starts after Nov 1)");
var calSrc = uncomment(read("leagues/college-football.js"));
ok(!/notre|irish|ohio|buckeye/i.test(calSrc), "the league calendar names no team");

var seasonSrc = uncomment(read("teamos/season.js"));
ok(!/espn|kalshi|notre|irish|ohio|buckeye|\bfetch\s*\(|\b(document|window)\b/i.test(seasonSrc), "teamos/season.js names no provider and no team, and fetches nothing");

console.log("TeamOS.season.offseason (W16): the after-season Home model, as Codex's renderer asks");
var OFF = TeamOS.season.offseason;
// Real: Notre Dame's 2025 season and ESPN's rankings feed of January 2026,
// which still carried the committee's Selection Day release (Dec 7: Notre
// Dame No. 11). Notre Dame declined its bowl, so its postseason is empty.
var CFPFEED = TeamOS.espn.rankings(JSON.parse(read("tools/fixtures/espn-rankings-cfp-20260114.json")), TEAM_CONFIG);

// ---- the playoff bracket's inputs (decision 0051) ----
var CFPRAW = JSON.parse(read("tools/fixtures/espn-rankings-cfp-20260114.json"));
var SEEDS = TeamOS.espn.cfpSeeds(CFPRAW);
eq(SEEDS.map(function (x) { return x.seed + " " + x.abbr; }).join(","), "1 IU,2 OSU,3 UGA,4 TTU,5 ORE,6 MISS,7 TA&M,8 OU,9 ALA,10 MIA,11 TULN,12 JMU",
   "cfpSeeds: the committee's 12, seed 1 first (2025-26, real payload)");
eq([SEEDS[0].name, SEEDS[0].providerId, SEEDS[0].record], ["Indiana", "84", "13-0"], "named as Rankings names the entry, with the id and record");
eq(TeamOS.espn.cfpSeeds(JSON.parse(read("tools/fixtures/espn-rankings-sep20.json"))), null, "no seedings published: no field, nothing projected");
eq(CFPFEED.filter(function (q) { return q.key === "CFP"; })[0].ranks.length, 25, "the seedings never stand in for the committee's top 25 in Rankings");
eq(CFPFEED.map(function (q) { return q.key; }).join(","), "CFP,AP,Coaches", "and are not a poll of their own");
var PGAMES = TeamOS.espn.playoffGames(JSON.parse(read("tools/fixtures/espn-scoreboard-postboard-2025.json")), TEAM_CONFIG);
eq(PGAMES.length, 11, "playoffGames: the board's 11 playoff games, bowls left out");
eq(PGAMES.map(function (g) { return g.stage.round; }).filter(function (r, i, a) { return a.indexOf(r) === i; }).join(","),
   "First Round,Quarterfinal,Semifinal,National Championship", "each with its round");
eq([PGAMES[0].city, PGAMES.filter(function (g) { return g.stage.round === "Quarterfinal"; })[0].stage.bowl],
   ["Norman, OK", "Goodyear Cotton Bowl Classic"], "the town, and the bowl a round is played in");
var LG25 = { seasons: { "2025": [{ kind: "selection", start: "2025-12-07T12:00:00-05:00", end: "2025-12-07T15:00:00-05:00", on: "ESPN" }] } };
var waiting = P({ games: ndRegOnly, now: D("2025-12-01T12:00:00Z") });
var before = CFPFEED.map(function (q) { return Object.assign({}, q, { released: "2025-11-30T08:00Z" }); });
var s2 = OFF({ phase: waiting, polls: before, league: LG25, next: "loading", now: D("2025-12-01T12:00:00Z") });
eq(Object.keys(s2), ["phase", "record", "ranking", "last", "calendar", "nextSchedule"], "S2: the fields the handoff names, in its order");
eq(s2.phase, { state: "awaiting-postseason", season: 2025, nextSeason: 2026, opener: null, ended: null }, "S2: waiting on the postseason, 2025, next season 2026");
eq(s2.record, { text: waiting.record, season: 2025, kind: "regular" }, "the record as ESPN printed it on the last game, the regular season's");
eq(s2.ranking, { rank: 11, source: "CFP", season: 2025, final: false }, "the committee's rank, not yet its final edition");
eq([s2.last.id, s2.nextSchedule], [waiting.last.id, { outcome: "loading", opener: null }], "the last game played; next season's schedule still loading");
var over = P({ games: nd25, selected: true, now: D("2025-12-20T12:00:00Z") });
var s4 = OFF({ phase: over, polls: CFPFEED, league: LG25, next: "empty", now: D("2025-12-20T12:00:00Z") });
eq([s4.phase.state, s4.phase.ended, s4.record.kind], ["complete", "not-selected", "final"],
   "S4: Notre Dame 2025 - declined its bowl, no postseason game: complete once selection is known");
eq(s4.ranking, { rank: 11, source: "CFP", season: 2025, final: true }, "the Selection Day release: the final edition S4 may show");
eq(s4.nextSchedule, { outcome: "empty", opener: null }, "next season asked and empty, said as such");
eq(OFF({ phase: over, polls: CFPFEED, league: { seasons: {} }, next: "empty", now: D("2025-12-20T12:00:00Z") }).ranking.final, false,
   "no Selection Day in the calendar: never called final");
eq(OFF({ phase: over, polls: CFPFEED, league: LG25, now: D("2025-12-20T12:00:00Z") }).nextSchedule.outcome, "unknown", "no word on next season: unknown");
var apOnly = CFPFEED.filter(function (q) { return q.key === "AP"; });
var apr = OFF({ phase: over, polls: apOnly, league: LG25, now: D("2025-12-20T12:00:00Z") }).ranking;
ok(apr && apr.source === "AP" && apr.final === false, "before the committee publishes, the AP's - and an AP poll in December is not the final one");
var apJan = apOnly.map(function (q) { return Object.assign({}, q, { released: "2026-01-12T08:00Z" }); });
eq(OFF({ phase: over, polls: apJan, league: LG25, now: D("2026-01-13T12:00:00Z") }).ranking.final, false,
   "an AP poll released in January before the title game: not final (Codex, #153)");
var apFinal = apOnly.map(function (q) { return Object.assign({}, q, { released: "2026-01-20T08:00Z", last: true }); });
eq(OFF({ phase: over, polls: apFinal, league: LG25, now: D("2026-01-25T12:00:00Z") }).ranking.final, true,
   "the AP poll ESPN marks as its last (\"Final Rankings\"): final");
var later = Object.assign({}, over, { season: 2026, nextSeason: 2027 });
ok(!("ranking" in OFF({ phase: later, polls: CFPFEED, league: LG25 })), "a poll from another season is never shown as this season's");
var unranked = CFPFEED.map(function (q) { return Object.assign({}, q, { ranks: q.ranks.filter(function (r) { return !r.mine; }) }); });
ok(!("ranking" in OFF({ phase: over, polls: unranked, league: LG25 })), "a team outside the 25: no ranking, nothing invented");
ok(!("record" in OFF({ phase: Object.assign({}, over, { record: null }), league: LG25 })), "no record printed: none given");
eq([OFF({ phase: P({ games: nd26, now: D("2026-10-02T12:00:00Z") }) }), OFF({ phase: { state: "postseason", season: 2025 } }), OFF({}), OFF(null)],
   [null, null, null, null], "in season, in the postseason, or nothing known: no model - Home shows the game");
var s5 = OFF({ phase: Object.assign({}, over, { state: "next-published", opener: { id: "x" } }), league: LG25, next: "retained" });
eq([s5.phase.state, s5.phase.opener.id, s5.nextSchedule], ["complete", "x", { outcome: "retained", opener: { id: "x" } }],
   "next season's opener listed (S5): complete with the opener, so the renderer steps aside for the Game hero");

// ---- Stats, Players (W27 Phase 2): the season leaders, named ----
console.log("Stats: the Players view's model");
function rosterNames(file) {
  var n = {}; TeamOS.espn.roster(fx(file)).forEach(function (g) { g.players.forEach(function (p) { if (p.id) n[p.id] = p.name; }); }); return n;
}
function withBoxes(names, files) {
  files.forEach(function (f) { var b = TeamOS.espn.boxNames(fx(f)); for (var k in b) if (!names[k]) names[k] = b[k]; }); return names;
}
var ldND = TeamOS.espn.seasonLeaders(fx("espn-leaders-nd-2026-reg.json"));
eq(ldND.map(function (t) { return t.label + ":" + t.labels.join("/") + ":" + t.rows.length; }),
   ["Passing:C/ATT/YDS/TD/INT/RTG:3", "Rushing:CAR/YDS/TD:7", "Receiving:REC/YDS/TD:15", "Defense:TCK/SACK/INT:25"],
   "Notre Dame's leaders: four tables under the provider's own labels, kicking and punting left to the Team view");
eq(ldND[0].rows[0].stats, ["67/95", "963", "9", "1", "130.3"], "a row is the provider's line, split - never re-derived");
ok(ldND.every(function (t) { return t.rows.every(function (r) { return /^\d+$/.test(r.id) && r.stats.length === t.labels.length; }); }),
   "every row is keyed by athlete id and has a value or a dash for every column");
var rosterOnly = TeamOS.espn.namedLeaders(ldND, rosterNames("espn-roster-nd-oct02.json"));
ok(rosterOnly.unnamed === 6, "ESPN's roster leaves 6 of Notre Dame's leaders out (" + rosterOnly.unnamed + "), the top rusher among them");
var named = TeamOS.espn.namedLeaders(ldND, withBoxes(rosterNames("espn-roster-nd-oct02.json"), ["espn-summary-wis-final.json", "espn-summary-msu-final.json", "espn-summary-pur-final.json"]));
eq([named.unnamed, named.tables[1].rows[0].name], [0, "Aneyas Williams"], "the season's box scores name every one of them");
ok(!JSON.stringify(named).includes("$ref") && !/espn/i.test(JSON.stringify(named)), "nothing of the provider's shape reaches the view");
var ldOSU = TeamOS.espn.seasonLeaders(fx("espn-leaders-osu-2026-reg.json"));
var osuNamed = TeamOS.espn.namedLeaders(ldOSU, withBoxes(rosterNames("espn-roster-osu-oct02.json"),
  ["espn-summary-osu-g1-final.json", "espn-summary-osu-g2-final.json", "espn-summary-osu-kent-final.json", "espn-summary-osu-ill-final.json"]));
eq([osuNamed.tables.map(function (t) { return t.label; }), osuNamed.unnamed, osuNamed.tables[2].rows[0].name],
   [["Passing", "Rushing", "Receiving", "Defense"], 0, "Jeremiah Smith"], "Ohio State, the same code: every leader named");
var thin = TeamOS.espn.namedLeaders(ldND, {});
eq([thin.tables.length, thin.unnamed > 0], [0, true], "no names at all: no rows shown as ids, and the count says why");
eq(TeamOS.espn.leadersUrl("194", 2026, 3), "https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/seasons/2026/types/3/teams/194/leaders",
   "the leaders URL takes the season type");
eq(TeamOS.espn.seasonLeaders(null), [], "no payload: no tables");

console.log("plays: two fouls on one snap");
var twoFouls = shownFor(/PENALTY OhioSt Pass Interference \(#6 D.Sanchez\) Illini UNS/);
eq([twoFouls.text, twoFouls.tags, twoFouls.notes], ["K. Houser pass incomplete short left to C. Dixon", ["No play", "1st down"],
   ["Penalty on OSU: pass interference", "Penalty on ILL: unsportsmanlike conduct"]],
   "each foul its own line; the yardage, whose the feed does not say, is given to neither (Illinois-Ohio State 2026)");

console.log("a null where ESPN's list should have an entry (W10; bug hunt 2026-10-02)");
// Every list shape in real payloads, with one entry nulled - the first and
// the last of each list, every list - through each adapter: a feed glitch
// costs that entry, never the screen. Before the fix, 25 distinct throws.
(function () {
  var team = TeamOS.createTeam(TEAM_CONFIG.team);
  var cases = [
    ["schedule", "espn-schedule-nd-2026-reg.json", function (d) { return TeamOS.espn.schedule(d, team, TEAM_CONFIG); }],
    ["scoreboard", "espn-scoreboard-sep26.json", function (d) { return TeamOS.espn.scoreboard(d, TEAM_CONFIG); }],
    ["rankings", "espn-rankings-sep20.json", function (d) { return TeamOS.espn.rankings(d, TEAM_CONFIG); }],
    ["roster", "espn-roster-nd-sep24.json", function (d) { return TeamOS.espn.roster(d); }],
    ["news", "espn-news-nd-sep24.json", function (d) { return TeamOS.espn.news(d); }],
    ["gameDetail", "espn-summary-wis-final.json", function (d) { return TeamOS.espn.gameDetail(d, team, TEAM_CONFIG); }],
    ["boxNames", "espn-summary-wis-final.json", function (d) { return TeamOS.espn.boxNames(d); }],
    ["seasonLeaders", "espn-leaders-nd-2026-reg.json", function (d) { return TeamOS.espn.seasonLeaders(d); }]
  ];
  function spots(o, p, seen, out) {
    if (Array.isArray(o)) {
      var shape = p.map(function (x) { return typeof x === "number" ? "[]" : x; }).join(".");
      [0, o.length - 1].forEach(function (i, k) {
        if (o.length && !(k && i === 0) && !seen[shape + "#" + k]) { seen[shape + "#" + k] = 1; out.push(p.concat(i)); }
      });
      o.forEach(function (v, i) { spots(v, p.concat(i), seen, out); });
    } else if (o && typeof o === "object") {
      Object.keys(o).forEach(function (k) { spots(o[k], p.concat(k), seen, out); });
    }
    return out;
  }
  cases.forEach(function (cs) {
    var raw = read("tools/fixtures/" + cs[1]);
    var where = spots(JSON.parse(raw), [], {}, []), threw = [];
    where.forEach(function (p) {
      var d = JSON.parse(raw), o = d;
      for (var i = 0; i < p.length - 1; i++) o = o[p[i]];
      o[p[p.length - 1]] = null;
      try { cs[2](d); } catch (e) { threw.push(p.join(".") + ": " + e.message); }
    });
    ok(!threw.length, cs[0] + ": " + where.length + " lists, each with a null entry, and no throw" + (threw.length ? " - " + threw.slice(0, 3).join(" | ") : ""));
  });
  // and the null costs that entry alone
  var sched = JSON.parse(read("tools/fixtures/espn-schedule-nd-2026-reg.json"));
  var all = TeamOS.espn.schedule(JSON.parse(JSON.stringify(sched)), team, TEAM_CONFIG).length;
  sched.events.splice(2, 0, null);
  eq(TeamOS.espn.schedule(sched, team, TEAM_CONFIG).length, all, "a null game in the schedule: every real game still listed");
  var nws = JSON.parse(read("tools/fixtures/espn-news-nd-sep24.json"));
  var stories = TeamOS.espn.news(JSON.parse(JSON.stringify(nws))).length;
  nws.articles[1] = null;
  eq(TeamOS.espn.news(nws).length, stories - 1, "a null story: one fewer story, the rest kept");
  // a quarter's score stays in its quarter
  var sm = JSON.parse(read("tools/fixtures/espn-summary-wis-final.json"));
  var whole = TeamOS.espn.gameDetail(JSON.parse(JSON.stringify(sm)), team, TEAM_CONFIG).linescore;
  var hc = sm.header.competitions[0].competitors.filter(function (c) { return c.homeAway === "home"; })[0];
  hc.linescores[1] = null;
  var gap = TeamOS.espn.gameDetail(sm, team, TEAM_CONFIG).linescore;
  eq(gap.home, [whole.home[0], ""].concat(whole.home.slice(2)),
     "a null quarter reads blank in its own place; the next quarter does not slide into it");
  eq(gap.away, whole.away, "and the other side's quarters are untouched");
})();

console.log("\n" + (failures ? failures + " check(s) FAILED" : "all adapter checks passed"));
process.exit(failures ? 1 : 0);
