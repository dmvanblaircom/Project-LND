#!/usr/bin/env node
/* app.js keeps what it learns honest across refreshes (code review,
   2026-10-01). The real functions are lifted out of app.js into a bare Node
   scope with the network and the caches stood in for:

   - a game's summary is kept as the final only when ESPN's own summary says
     the game is complete AND it came from the network - never the worker's
     offline copy, never a summary lagging the scoreboard; a mid-game copy
     already kept is dropped on the way out
   - the pregame line, which only the summary carries, survives the schedule
     being rebuilt on the next refresh
   - a failed Matchup preview is tried again, and a failed yards or points
     request is never remembered as "no figure" for the session
   - Game's views follow the hero game from the first paint, the saved copy
     included, and its Matchup is warmed from Home before the tap

   Usage: node tools/controllercheck.js     (exit 1 on failure) */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");
var root = path.join(__dirname, "..");
function read(p) { return fs.readFileSync(path.join(root, p), "utf8"); }
var appSrc = read("app.js").replace(/\r\n/g, "\n");

var failures = 0;
function ok(cond, what) { if (cond) { console.log("  ok   " + what); return; } failures++; console.log("  FAIL " + what); }
function lift(name) {
  var m = appSrc.match(new RegExp("^function " + name + "\\([^)]*\\)\\{[\\s\\S]*?^\\}", "m"));
  if (!m) throw new Error("could not find " + name + " in app.js");
  return m[0] + "\n";
}
function settle() { return new Promise(function (r) { setTimeout(r, 0); }); }
async function settled(n) { for (var i = 0; i < (n || 5); i++) await settle(); }
var SUMMARY = { final: JSON.parse(read("tools/fixtures/espn-summary-pur-final.json")),
                live: JSON.parse(read("tools/fixtures/espn-summary-pur-live.json")) };

// A fake Cache Storage holding one named cache.
function fakeCaches() {
  var store = {};
  var cache = { match: function (u) { return Promise.resolve(store[u] ? new Response(store[u]) : undefined); },
                put: function (u, r) { return r.text().then(function (t) { store[u] = t; }); },
                delete: function (u) { delete store[u]; return Promise.resolve(true); } };
  return { store: store, api: { open: function () { return Promise.resolve(cache); } } };
}

(async function () {
  // ---- R1: the final summary ----
  console.log("a game's summary, kept for good only when it is truly final");
  function summaryScope(answer, cachedHeader, kept) {
    var fc = fakeCaches();
    if (kept) fc.store["SUM/1"] = JSON.stringify(kept);
    var c = vm.createContext({ console: console, Promise: Promise, Response: Response, setTimeout: setTimeout, caches: fc.api });
    vm.runInContext(read("teamos/espn.js") + "\nvar SUM={ mem:{}, inflight:{} }, SUM_CACHE='iw-final-summaries';" +
      "var fetches=0; function gameById(){ return { id:'1', state:'post' }; }", c);
    c.TeamOS.espn.summaryUrl = function () { return "SUM/1"; };
    c.fetch = function () { c.fetches++; return Promise.resolve(new Response(JSON.stringify(answer), { headers: cachedHeader ? { "X-IW-Cached": "1" } : {} })); };
    vm.runInContext(lift("summaryFor"), c);
    return { c: c, store: fc.store };
  }
  ok(vm.runInContext("TeamOS.espn.summaryFinal", summaryScope(SUMMARY.final).c)(SUMMARY.final) === true &&
     vm.runInContext("TeamOS.espn.summaryFinal", summaryScope(SUMMARY.final).c)(SUMMARY.live) === false,
     "TeamOS reads ESPN's own completed flag (final: yes, mid-game: no)");
  var a = summaryScope(SUMMARY.final);
  await a.c.summaryFor("1", false); await settled();
  ok(a.c.SUM.mem["1"].final === true && !!a.store["SUM/1"], "the schedule says final and the network's summary is complete: kept");
  var b = summaryScope(SUMMARY.live, true);
  await b.c.summaryFor("1", false); await settled();
  ok(b.c.SUM.mem["1"].final === false && !b.store["SUM/1"], "the worker's offline copy from the 4th quarter: shown, never kept as the final");
  var d = summaryScope(SUMMARY.live, false);
  await d.c.summaryFor("1", false); await settled();
  ok(d.c.SUM.mem["1"].final === false && !d.store["SUM/1"], "ESPN's summary still lagging the scoreboard: not kept either");
  var e = summaryScope(SUMMARY.final, false, SUMMARY.live);
  await e.c.summaryFor("1", false); await settled();
  ok(e.c.fetches === 1 && e.c.SUM.mem["1"].final === true && JSON.parse(e.store["SUM/1"]).header.competitions[0].status.type.completed === true,
     "a mid-game copy kept before this rule is dropped and replaced with the real final");

  // ---- R3 + R8: refreshSchedule keeps the line and sets Game's views ----
  console.log("the schedule, rebuilt");
  var S_DECL = appSrc.match(/^var S = \{[^\n]*\};$/m)[0];
  function scheduleScope(cached, slowSummary) {
    var c = vm.createContext({ console: console, Promise: Promise, setTimeout: setTimeout });
    vm.runInContext([S_DECL,
      "var SB={ games:null }, SC={}, POST=null, TEAM={}, TEAM_CONFIG={}, window={}, rules=0, painted=[];",
      "var TeamOS={ espn:{ scheduleUrl:function(){ return 'SCHED'; }, postseasonUrl:function(){ return 'POST'; },",
      "  schedule:function(){ return [{ id:'9', state:'pre' }]; }, joinSeason:function(d){ return d; }, gameOdds:function(){ return { line:'ND -7.5', total:52.5 }; } },",
      "  live:{ reconcileAll:function(g){ return g; } }, game:{ underWay:function(){ return false; } } };",
      "function get(){ return Promise.resolve({ events:[] }); }",
      "function cachedJSON(){ return " + (cached ? "Promise.resolve({ events:[] })" : "Promise.reject(0)") + "; }",
      "function hasEvents(){ return true; } function outcomeOf(){ return 'network'; } function say(){}",
      "function startAuto(){} function paintScheduleScreen(){} function paintHome(){ painted.push('home'); } function paintGame(){} function paintTop25(){} function statsInputsChanged(){}",
      "function warmTabs(){} function applyGameRules(){ rules++; }",
      "function undecidedNames(g){ return { games:g, changed:false }; } function wantBracketFor(){}",
      slowSummary ? "var release; function summaryFor(){ return new Promise(function(r){ release=r; }); }"
                  : "function summaryFor(){ return Promise.resolve({}); }"].join("\n"), c);
    vm.runInContext(lift("refreshSchedule"), c);
    return c;
  }
  var s = scheduleScope(false);
  await s.refreshSchedule(false); await settled();
  ok(s.S.next && s.S.next.odds && s.S.next.odds.line === "ND -7.5", "the line arrives from the summary");
  await s.refreshSchedule(false); await settled();
  ok(s.S.games[0].odds && s.S.games[0].odds.line === "ND -7.5", "and is still there after the schedule is rebuilt (it used to vanish within 30 seconds)");
  // Codex review of PR #67: a slow summary must not hand its line to the
  // game the schedule moved on to meanwhile.
  var slow = scheduleScope(false, true);
  slow.refreshSchedule(false); await settled();
  slow.S.next = { id: "10", state: "pre" };
  slow.release({}); await settled();
  ok(slow.S.odds["9"] && slow.S.odds["9"].line === "ND -7.5" && !slow.S.odds["10"] && !slow.S.next.odds,
     "a line that arrives after the next game has changed is kept for the game it was asked for, not the new one");
  var r = scheduleScope(true);
  r.refreshSchedule(true); await settle(); await settle();
  ok(r.rules >= 1, "Game's views and the live state are set from the saved copy's paint, before the network answers");

  // ---- R6: the Matchup preview and its figures ----
  console.log("the Matchup preview");
  function previewScope() {
    var c = vm.createContext({ console: console, Promise: Promise, setTimeout: setTimeout });
    vm.runInContext([
      "var S={ games:[] }, PTS_ALLOWED={}, SEASON_FIG=null, EDGE='E', statsFail=1, edgeFail=1, repaints=0;",
      "var Suite={ game:{ sides:function(){ return { us:{ key:'87', school:'Notre Dame' }, them:{ key:'2509', school:'Purdue' } }; } } };",
      "var TeamOS={ espn:{ teamScheduleUrl:function(){ return 'TS'; }, teamPostseasonUrl:function(){ return 'TP'; }, scoreLines:function(){ return []; }, joinSeason:function(a){ return a; } },",
      "  season:{ pointsAllowedPerGame:function(){ return 20; } }, fbs:{ PATH:'E/season-stats.json', teamRow:function(snap){ return snap ? {} : null; }, yardsAllowed:function(){ return { rush:100, pass:200 }; }, turnovers:function(){ return { margin:3 }; }, ranksFor:function(){ return null; } } };",
      "function seasonYear(){ return 2026; }",
      "function get(u){ if(u.indexOf('E')===0 && edgeFail>0){ edgeFail--; return Promise.reject(new Error('edge down')); } if(u==='TS' && statsFail>0){ return Promise.reject(new Error('down')); } return Promise.resolve({}); }",
      "function teamSeasonStats(){ if(statsFail>0){ statsFail--; return Promise.reject(new Error('down')); } return Promise.resolve([]); }",
      "function withDerived(rows, p, y){ return { p:p, y:y }; }"].join("\n"), c);
    vm.runInContext("TeamOS.game={ underWay:function(){ return false; } }; var summaries=0; function summaryFor(){ summaries++; return Promise.resolve({}); }", c);
    vm.runInContext(lift("seasonFigures") + lift("figuresFor") + lift("pointsAllowedFor") + lift("loadGamePreview") + lift("loadGameDetail"), c);
    return c;
  }
  var p = previewScope(), V = {};
  p.loadGamePreview(V, {}, function () { p.repaints++; }); await settled();
  ok(V.preview === null && V.previewFailed === true, "a failed request leaves no card, marked to be tried again");
  p.loadGamePreview(V, {}, function () {}); await settled();
  ok(V.preview && V.previewFailed === false, "and the next try draws it (it used to stay gone for the session)");
  var q = previewScope();
  ok(await q.seasonFigures() === null && q.SEASON_FIG === null, "a failed read of the season figures is not remembered as no figures");
  var got = q.figuresFor(await q.seasonFigures(), "2509");
  ok(got.yards.rush === 100 && got.turnovers.margin === 3, "so the next ask gets them: yards allowed and turnovers, from one file");
  ok(q.figuresFor(null, "2509") === null, "and with no file, a side has no figures (its rows show a dash)");
  q.statsFail = 1;
  ok(await q.pointsAllowedFor("2509", null) === null && !("2509" in q.PTS_ALLOWED), "nor a failed points-allowed request");
  var twice = previewScope(), V2 = {}, calls = 0, orig = twice.teamSeasonStats;
  twice.statsFail = 0; twice.teamSeasonStats = function () { calls++; return new Promise(function () {}); };
  twice.loadGamePreview(V2, {}, function () {}); twice.loadGamePreview(V2, {}, function () {});
  ok(calls === 2, "one preview request set out at a time (2 calls = one set of us and them, not two sets)");

  // Codex review of PR #67: re-entering Game inside the summary's five
  // minutes still retries a failed preview (at most every 30 seconds).
  var re = previewScope(); re.statsFail = 0; re.edgeFail = 0;
  var V3 = { at: Date.now(), gd: {}, preview: null, previewFailed: true, previewAt: Date.now() - 31e3 };
  re.loadGameDetail(V3, {}, { phase: "pregame" }, function () {}); await settled();
  ok(V3.preview && V3.previewFailed === false && re.summaries === 0, "re-entering within the summary's five minutes retries the failed preview, without refetching the summary");
  var V4 = { at: Date.now(), gd: {}, preview: null, previewFailed: true, previewAt: Date.now() - 5e3 };
  re.loadGameDetail(V4, {}, { phase: "pregame" }, function () {}); await settled();
  ok(V4.preview === null, "but not on every paint: not again within 30 seconds");

  // Sweep, 2026-10-29: Game's Matchup is warmed from Home, into the state
  // Game reads, so the tap opens it drawn.
  var w = previewScope(); w.statsFail = 0; w.edgeFail = 0;
  vm.runInContext("var NEXT={ id:'g1', date:'2026-10-31T16:00Z' }, paints=0, SB={}, SUM={ mem:{} }, TEAM={}, TEAM_CONFIG={}, OPENING={};" +
    "TeamOS.espn.gameDetail=function(){ return {}; }; TeamOS.game.lifecycle=function(){ return { phase:'pregame' }; };" +
    "function learnOpening(){ return false; } function heroGame(){ return NEXT; } function paintGame(){ paints++; }" +
    "function gameState(id){ return { id:id, gd:null, preview:undefined, at:0, loading:false }; } var GV=gameState(null);" + lift("warmGame"), w);
  w.S.games = null; w.warmGame();
  ok(w.summaries === 0, "warming Game waits for the schedule");
  w.S.games = [w.NEXT]; w.warmGame(); await settled(8);
  ok(w.GV.id === "g1" && w.GV.gd && w.GV.preview && w.summaries === 1, "then loads the next game's summary and Matchup into Game's own state");
  w.warmGame(); await settled();
  ok(w.summaries === 1, "and opening Game after it asks for nothing again");

  // ---- Stats: the right season, and an honest refresh (Codex review, #82) ----
  console.log("Stats: the season type, and what a refresh came to");
  var ST_DECL = appSrc.match(/^var ST=\{[^\n]*\};$/m)[0];
  function statsScope() {
    var c = vm.createContext({ console: console, Promise: Promise, setTimeout: setTimeout });
    vm.runInContext(read("teamos/espn.js") + "\n" + read("teamos/fbs.js") + "\n" + ST_DECL + "\n" + [
      "var POST=null, S={ next:null }, TEAM_CONFIG={ sources:{ espn:{ teamId:'87' } } }, asked=[], mode='network', figAsked=0;",
      "function seasonFigures(){ figAsked++; return Promise.resolve(mode==='down' ? null : { source:'espn-box-scores', season:2026, teams:{ '87':{ games:7, takeaways:16, giveaways:2,",
      "  ranks:{ passOffense:{ rank:55, tied:false }, turnoverMargin:{ rank:2, tied:true } } } } }); }",
      "function seasonYear(){ return 2026; } function noteSource(){} function paintStats(){}",
      "function $(){ return { hidden:false }; } function statsView(){ return 'team'; }",
      "var CORE=" + JSON.stringify(read("tools/fixtures/espn-teamstats-nd-2026-reg.json")) + ", SITE=" + JSON.stringify(read("tools/fixtures/espn-sitestats-nd.json")) + ";",
      "function fetchJSON(url){ asked.push(url);",
      "  if(mode==='down') return Promise.reject(new Error('offline'));",
      "  return Promise.resolve({ data: JSON.parse(/\\/types\\//.test(url) ? CORE : SITE), cached: mode==='cached' ? new Date().toUTCString() : null }); }"
    ].join("\n"), c);
    ["figuresFor", "statsType", "teamSeasonFor", "gameWeekGame", "loadStats", "statsInputsChanged"].forEach(function (f) { vm.runInContext(lift(f), c); });
    return c;
  }
  var st = statsScope();
  await st.loadStats(); await settled();
  ok(st.ST.type === 2 && st.asked.some(function (u) { return /\/types\/2\/teams\/87\//.test(u); }),
     "opened before the postseason schedule is known: the regular season, and it says which");
  var tov = st.ST.us && st.ST.us.groups.filter(function (g) { return g.id === "turnovers"; })[0];
  ok(st.figAsked > 0 && tov && tov.rows.map(function (r) { return r.key + "=" + r.value; }).join() === "turnoverMargin=+14,takeaways=16,giveaways=2,penalties=2.5 for 26.5 yards",
     "its turnover rows are the box scores', by the team's ESPN id, ahead of ESPN's penalties (" + (tov ? tov.rows.map(function (r) { return r.key + "=" + r.value; }).join() : "none") + ")");
  var pass = st.ST.us.groups[0].rows.filter(function (r) { return r.key === "passYards"; })[0];
  ok(pass.rank === "55th" && tov.rows[0].rank === "Tied-2nd",
     "passing yards and the turnover margin carry the FBS ranks the season figures computed (" + pass.rank + ", " + tov.rows[0].rank + ")");
  st.POST = JSON.parse(read("tools/fixtures/espn-schedule-nd-2024-post.json")); st.asked.length = 0;
  st.statsInputsChanged(); await settled();
  ok(st.ST.type === 3 && st.asked.some(function (u) { return /\/types\/3\/teams\/87\//.test(u); }),
     "the postseason's schedule arrives with a game played: the season is asked again, postseason included - never relabelled");
  st.asked.length = 0; await st.loadStats(); await settled();
  ok(st.asked.length === 0, "and once it holds the right season it is not asked again on the next visit");
  st.mode = "cached"; await st.loadStats(true); await settled();
  ok(st.ST.outcome === "cached", "a refresh answered by the worker's kept copy says so, not 'refreshed'");
  st.mode = "down"; var kept = st.ST.us; await st.loadStats(true); await settled();
  ok(st.ST.outcome === "failed" && st.ST.us === kept && !st.ST.failed,
     "a refresh that fails keeps the figures on screen and reports the failure");
  st.mode = "network"; await st.loadStats(true); await settled();
  ok(st.ST.outcome === "network", "and a real answer is a real refresh");
  // David, 2026-10-02: opened straight onto Stats in game week, the
  // figures were fetched before the schedule said who this week's opponent
  // was, and the opponent's column never came.
  var gw = statsScope(), wk = { oppProviderId: "2509", oppName: "Purdue", state: "pre", date: new Date(Date.now() + 2 * 864e5).toISOString() };
  var first = gw.loadStats();
  gw.S.next = wk; gw.statsInputsChanged();             // the schedule answers while the first ask is out
  await first; await settled(); await settled();
  ok(gw.ST.oppFor === "2509" && !!gw.ST.them && gw.asked.some(function (u) { return /\/teams\/2509\//.test(u); }),
     "the schedule naming this week's opponent after Stats opened: the opponent's season is asked for and shown");
  gw.asked.length = 0; gw.statsInputsChanged(); await settled();
  ok(gw.asked.length === 0, "and the schedule's next answer, the same week, asks nothing");
  var fo = statsScope(); fo.S.next = wk;
  fo.fetchJSON = function (url) { fo.asked.push(url); return /2509/.test(url) ? Promise.reject(new Error("down")) : Promise.resolve({ data: JSON.parse(/\/types\//.test(url) ? fo.CORE : fo.SITE), cached: null }); };
  await fo.loadStats(); await settled(); fo.asked.length = 0;
  fo.statsInputsChanged(); await settled();
  ok(!fo.ST.them && fo.asked.length === 0, "an opponent whose season failed is not asked for on every schedule poll (a refresh asks again)");

  // ---- Stats, Players: names from the roster and the box scores (W27 Phase 2) ----
  console.log("Stats, Players: who is named, and when a missing name is counted");
  var PL_DECL = appSrc.match(/^var PL=\{[^\n]*\};$/m)[0];
  var pc = vm.createContext({ console: console, Promise: Promise, setTimeout: setTimeout });
  vm.runInContext(read("teamos/espn.js") + "\n" + PL_DECL + "\n" +
    "var RO={ roster:null }, S={ games:null }, summaries={}, asked=[];" +
    "function paintStats(){} function loadRosterScreen(){ return Promise.resolve(); }" +
    "function summaryFor(id){ asked.push(id); return summaries[id] ? Promise.resolve(summaries[id]) : Promise.reject(new Error('down')); }", pc);
  ["playerNames", "playersModel", "loadPlayerNames"].forEach(function (f) { vm.runInContext(lift(f), pc); });
  pc.PL.tables = pc.TeamOS.espn.seasonLeaders(JSON.parse(read("tools/fixtures/espn-leaders-nd-2026-reg.json")));
  pc.RO.roster = pc.TeamOS.espn.roster(JSON.parse(read("tools/fixtures/espn-roster-nd-oct02.json")));
  ok(pc.playersModel() === null,
     "before the box scores have answered, tables missing a name are still loading - not shown as if complete, nor counted as unnamed (Codex, #92)");
  pc.S.games = [{ id: "w", state: "post" }, { id: "m", state: "post" }, { id: "p", state: "post" }, { id: "next", state: "pre" }];
  pc.summaries = { w: JSON.parse(read("tools/fixtures/espn-summary-wis-final.json")), m: JSON.parse(read("tools/fixtures/espn-summary-msu-final.json")),
                   p: JSON.parse(read("tools/fixtures/espn-summary-pur-final.json")) };
  await pc.loadPlayerNames(); await settled();
  var full = pc.playersModel();
  ok(full.unnamed === 0 && full.tables[1].rows[0].name === "Aneyas Williams",
     "each finished game's box score names the players the roster leaves out");
  ok(JSON.stringify(pc.asked.slice().sort()) === '["m","p","w"]', "only finished games are read, never one still to be played");
  pc.asked.length = 0; await pc.loadPlayerNames(); await settled();
  ok(pc.asked.length === 0, "and each is read once");
  var pd = vm.createContext({ console: console, Promise: Promise, setTimeout: setTimeout });
  vm.runInContext(read("teamos/espn.js") + "\n" + PL_DECL + "\n" +
    "var RO={ roster:null }, S={ games:[{ id:'w', state:'post' }] };" +
    "function paintStats(){} function loadRosterScreen(){ return Promise.resolve(); } function summaryFor(){ return Promise.reject(new Error('offline')); }", pd);
  ["playerNames", "playersModel", "loadPlayerNames"].forEach(function (f) { vm.runInContext(lift(f), pd); });
  pd.PL.tables = pd.TeamOS.espn.seasonLeaders(JSON.parse(read("tools/fixtures/espn-leaders-nd-2026-reg.json")));
  pd.RO.roster = pd.TeamOS.espn.roster(JSON.parse(read("tools/fixtures/espn-roster-nd-oct02.json")));
  await pd.loadPlayerNames(); await settled();
  ok(pd.playersModel().unnamed === 6, "every source answered or failed: what is still unnamed is counted, so the page can say so");

  // The schedule answers while a name pass is still waiting on the roster:
  // that pass saw no finished games, so it must scan again (Codex, #92).
  var pe = vm.createContext({ console: console, Promise: Promise, setTimeout: setTimeout });
  vm.runInContext(read("teamos/espn.js") + "\n" + PL_DECL + "\n" +
    "var RO={ roster:null }, S={ games:null }, summaries={}, asked=[], openRoster;" +
    "function paintStats(){} function loadRosterScreen(){ return new Promise(function(r){ openRoster=r; }); }" +
    "function summaryFor(id){ asked.push(id); return summaries[id] ? Promise.resolve(summaries[id]) : Promise.reject(new Error('down')); }", pe);
  ["playerNames", "playersModel", "loadPlayerNames"].forEach(function (f) { vm.runInContext(lift(f), pe); });
  pe.PL.tables = pe.TeamOS.espn.seasonLeaders(JSON.parse(read("tools/fixtures/espn-leaders-nd-2026-reg.json")));
  var pass = pe.loadPlayerNames();
  pe.S.games = pc.S.games; pe.summaries = pc.summaries;
  pe.loadPlayerNames();
  pe.RO.roster = pe.TeamOS.espn.roster(JSON.parse(read("tools/fixtures/espn-roster-nd-oct02.json"))); pe.openRoster();
  await settled(); pe.openRoster(); await pass; await settled();
  ok(JSON.stringify(pe.asked.slice().sort()) === '["m","p","w"]' && pe.playersModel() && pe.playersModel().unnamed === 0,
     "the schedule arriving mid-pass: its finished games are still read, and no leader is left unnamed");

  // The postseason arrives while the regular-season leaders are out: the
  // Players view asks again for the new type when that request settles.
  var pf = vm.createContext({ console: console, Promise: Promise, setTimeout: setTimeout });
  vm.runInContext(read("teamos/espn.js") + "\n" + PL_DECL + "\n" +
    "var RO={ roster:null }, S={ games:[] }, TEAM_CONFIG={ sources:{ espn:{ teamId:'87' } } }, T=2, asked=[], answer=[];" +
    "function statsType(){ return T; } function seasonYear(){ return 2026; } function $(){ return { hidden:false }; }" +
    "function paintStats(){} function loadRosterScreen(){ return Promise.resolve(); } function summaryFor(){ return Promise.reject(new Error('x')); }" +
    "function fetchJSON(u){ asked.push(u); return new Promise(function(r){ answer.push(r); }); }", pf);
  ["playerNames", "playersModel", "loadPlayerNames", "loadPlayers"].forEach(function (f) { vm.runInContext(lift(f), pf); });
  var leaders = JSON.parse(read("tools/fixtures/espn-leaders-nd-2026-reg.json"));
  pf.loadPlayers(); pf.T = 3; pf.loadPlayers();
  pf.answer[0]({ data: leaders, cached: null }); await settled();
  ok(pf.asked.length === 2 && /types\/3\//.test(pf.asked[1]), "the season type moving mid-request asks again, for the new type");
  pf.answer[1]({ data: leaders, cached: null }); await settled();
  ok(pf.PL.type === 3 && !pf.PL.p, "and what is held is the new type's leaders");

  console.log("\n" + (failures ? failures + " check(s) FAILED" : "what the app learns stays honest across refreshes"));
  process.exit(failures ? 1 : 0);
})().catch(function (e) { console.error(e); process.exit(1); });
