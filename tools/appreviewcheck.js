#!/usr/bin/env node
/* app.js rules found by the code review of 2026-11-09, each run on its own:
   the function is lifted out of app.js as written and called with the
   collaborators it uses stubbed, so the rule is tested, not a copy of it.

   - the play-by-play is judged behind only against a recent summary;
   - a tick whose schedule poll failed still brings its scoreboard to Home
     and Game;
   - a manual refresh that throws still ends;
   - the team's status answered from the worker's copy counts as cached;
   - an odds answer of the wrong shape never counts as fresh;
   - the snapshot for a market path comes from the league's series names.

   Usage:  node tools/appreviewcheck.js */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");
var root = path.join(__dirname, "..");
var APP = fs.readFileSync(path.join(root, "app.js"), "utf8");
var failures = 0;
function ok(c, what) { console.log((c ? "  ok   " : "  FAIL ") + what); if (!c) failures++; }

// The source of one top-level function, by its braces.
function lift(name) {
  var at = APP.indexOf("\nfunction " + name + "(");
  if (at < 0) throw new Error("app.js has no function " + name);
  var i = APP.indexOf("{", at), depth = 0;
  for (; i < APP.length; i++) {
    var c = APP[i];
    if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) break; }
  }
  return APP.slice(at + 1, i + 1);
}
function constant(name) {
  var m = new RegExp("\\nvar " + name + "=([^;]+);").exec(APP);
  return m ? "var " + name + "=" + m[1] + ";" : "";
}
function run(ctx, names, extra) {
  vm.runInContext((extra || "") + "\n" + names.map(lift).join("\n"), ctx);
  return ctx;
}

console.log("the play-by-play is judged behind only against a recent summary");
(function () {
  var said = [];
  var ctx = vm.createContext({ Date: Date, say: function (t) { said.push(t); },
    TeamOS: { game: { feedState: function (g, d, was) { return { behind: true, gap: 300, play: null }; } } } });
  run(ctx, ["feedOf"], constant("FEED_FRESH_MS"));
  var V = { gd: {}, gdAt: Date.now() - 4 * 60e3, behind: false };
  var f = ctx.feedOf(V, {});
  ok(!f.behind && !said.length && V.behind === false, "back on Game after 4 minutes, the summary on hand is old: not behind, nothing announced");
  V.gdAt = Date.now();
  f = ctx.feedOf(V, {});
  ok(f.behind && said.length === 1 && V.behind === true, "the fresh summary says behind: behind, announced once");
  V.gdAt = Date.now() - 4 * 60e3;
  f = ctx.feedOf(V, {});
  ok(f.behind && said.length === 1, "behind already, the summary aging: still behind, not announced again");
})();

console.log("the worker's kept copy of a summary keeps its own age (Codex, #247)");
(function () {
  var old = Date.now() - 5 * 60e3;
  var ctx = vm.createContext({ Date: Date, SB: {}, SUM: { mem: { "9": { keptAt: old } } }, TEAM: {}, TEAM_CONFIG: {},
    TeamOS: { game: { underWay: function () { return true; } }, espn: { gameDetail: function () { return {}; } } },
    learnOpening: function () { return false; }, loadGamePreview: function () {},
    summaryFor: function () { return Promise.resolve({}); } });
  run(ctx, ["loadGameDetail"]);
  var V = {};
  ctx.loadGameDetail(V, { id: 9 }, { phase: "live" }, function () {});
  return V.p.then(function () {
    ok(V.gdAt === old, "a summary from the worker's copy is as old as when it was kept, not fresh (" + (Date.now() - V.gdAt) + " ms)");
    ctx.SUM.mem["9"] = { keptAt: null };
    var V2 = {};
    ctx.loadGameDetail(V2, { id: 9 }, { phase: "live" }, function () {});
    return V2.p.then(function () { ok(Date.now() - V2.gdAt < 1000, "a summary from the network is fresh"); });
  });
})().then(function () {
console.log("a tick whose schedule poll failed still brings its scoreboard to Home and Game");
(function () {
  var calls = [];
  var ctx = vm.createContext({ document: { hidden: false }, SB: { games: [{ id: "1" }] },
    somethingLive: function () { return true; }, startAuto: function () {},
    getScoreboard: function () { return Promise.resolve({}); },
    refreshSchedule: function () { return Promise.resolve({ key: "schedule", outcome: "failed" }); },
    scoreboardArrived: function () { calls.push("arrived"); },
    paintGame: function () { calls.push("game"); }, paintTop25: function () { calls.push("top25"); } });
  run(ctx, ["autoTick"]);
  ctx.autoTick();
  return new Promise(function (r) { setTimeout(r, 20); }).then(function () {
    ok(calls.indexOf("arrived") > -1 && calls.indexOf("arrived") < calls.indexOf("game"), "the schedule failed: the scoreboard is reconciled before Game redraws (" + calls.join(", ") + ")");
  });
})(); }).then(function () {
  console.log("a manual refresh that throws still ends");
  var painted = 0;
  var ctx = vm.createContext({ Date: Date, MORE: { p: null, refreshing: false, result: null },
    paintMore: function () { painted++; },
    refreshAll: function () { return Promise.reject(new Error("a renderer threw")); } });
  run(ctx, ["refreshResult", "manualRefresh"], constant("REFRESH_NEEDS"));
  return ctx.manualRefresh().then(function (r) {
    ok(ctx.MORE.p === null && ctx.MORE.refreshing === false, "the refresh ended: Refresh Data and pull to refresh work again");
    ok(/Couldn.t refresh/.test(r.say), "and it says it could not refresh (" + r.say + ")");
  }, function () { ok(false, "manualRefresh rejected; the refresh never ends"); });
}).then(function () {
  // One word, and the screen's own: where a screen keeps its freshness (the
  // "may be outdated" line), that verdict decides (Codex, #325)
  console.log("a refresh is judged by the screen's own freshness");
  var now = Date.now(), FRESH = require("fs").readFileSync(require("path").join(__dirname, "..", "teamos", "freshness.js"), "utf8");
  function judge(screen, sources, outcomes) {
    var ctx = vm.createContext({ Date: Date, Suite: { nav: { current: function () { return { screen: screen, view: null }; } } },
      heroGame: function () { return null; }, homeSources: function () { return sources; }, top25Sources: function () { return sources; },
      scheduleSources: function () { return sources; }, newsFreshSources: function () { return sources; },
      rosterFreshSources: function () { return sources; }, rosterViews: function () { return [{ id: "depth" }]; } });
    vm.runInContext(FRESH, ctx);
    ctx.TeamOS.game = { underWay: function () { return false; } };
    run(ctx, ["freshSourcesFor", "refreshResult"], constant("REFRESH_NEEDS"));
    return ctx.refreshResult(outcomes, screen);
  }
  var ok3 = [{ key: "team", outcome: "network" }, { key: "schedule", outcome: "network" }, { key: "scoreboard", outcome: "network" }];
  var homeFresh = [{ key: "schedule", fetchedAt: now, maxAgeMs: 12 * 36e5 }, { key: "news", fetchedAt: now, maxAgeMs: 24 * 36e5 }];
  var homeNewsOld = [{ key: "schedule", fetchedAt: now, maxAgeMs: 12 * 36e5 }, { key: "news", fetchedAt: now - 1e3, cached: true }];
  ok(judge("home", homeFresh, ok3.concat([{ key: "news", outcome: "network" }])).ok === true, "Home, everything it shows fresh: Updated");
  ok(judge("home", homeNewsOld, ok3.concat([{ key: "news", outcome: "failed" }])).ok === false,
     "Home, its headlines still the last copy: Couldn't update - as its own outdated line says");
  ok(judge("home", homeFresh.concat([{ key: "weather", optional: true, missing: true }]), ok3.concat([{ key: "weather", outcome: "failed" }])).ok === true,
     "Home, only an optional source (the weather) missed: Updated");
  var rating = [{ key: "sp-plus", fetchedAt: now - 1e3, cached: true }];
  ok(judge("top25", rating, [{ key: "scoreboard", outcome: "network" }, { key: "sp-plus", outcome: "failed" }]).ok === false,
     "Around on a rating: that rating still the last copy is Couldn't update (Codex, #325)");
  ok(judge("game", null, [{ key: "schedule", outcome: "network" }, { key: "summary", outcome: "network" }, { key: "scoreboard", outcome: "network" }, { key: "news", outcome: "failed" }]).ok === true,
     "Game, its own sources fresh: Updated, whatever news did");
}).then(function () {
  console.log("the team's status from the worker's copy counts as cached");
  var ctx = vm.createContext({ SRC: {}, Date: Date, HOME: {}, paintHome: function () {}, Suite: { nav: { current: function () { return { screen: "home" }; } } },
    EDGE: "https://edge", TEAM_CONFIG: {},
    TeamOS: { espn: { teamUrl: function () { return "https://site/teams/87"; }, scheduleUrl: function () { return "s"; }, rankingsUrl: function () { return "r"; },
                      rosterUrl: function () { return "ro"; }, teamStatus: function () { return {}; } },
              snapshots: { get: function () { return null; } } },
    fetchJSON: function (url) { return Promise.resolve({ data: { team: {} }, cached: new Date().toUTCString() }); } });
  run(ctx, ["get", "outcomeOf", "sourceKey", "noteSource", "loadTeamStatus"]);
  return ctx.loadTeamStatus().then(function (r) {
    ok(r.outcome === "cached", "offline, the team step answered from the kept copy reports cached, not network (" + r.outcome + ")");
  });
}).then(function () {
  console.log("a projections answer of the wrong shape never counts as fresh");
  var painted = 0;
  var ctx = vm.createContext({ SRC: {}, Date: Date, HOME: { markets: {} }, Object: Object, console: console,
    Suite: { nav: { current: function () { return { screen: "home" }; } } }, EDGE: "https://edge", TEAM_CONFIG: {},
    paintHome: function () { painted++; }, paintOutlook: function () {}, paintTop25: function () {},
    cachedCopy: function () { return Promise.reject(new Error("none")); }, seasonYear: function () { return 2026; },
    TeamOS: { espn: { teamUrl: function () { return "t"; }, scheduleUrl: function () { return "s"; }, rankingsUrl: function () { return "r"; }, rosterUrl: function () { return "ro"; } },
              snapshots: { get: function () { return null; } },
              ratings: { fpi: function (d) { return d && d.source === "fpi" && Array.isArray(d.teams) ? { season: 2026, ranks: d.teams } : null; },
                         projections: function () { return {}; }, projectionField: function () { return null; } } },
    fetchJSON: function () { return Promise.resolve({ data: { truncated: true }, cached: null }); } });
  run(ctx, ["get", "outcomeOf", "sourceKey", "noteSource", "loadRating", "loadStrip"],
      "var RATINGS={ fpi: { label:'FPI', url:function(){ return 'data/league/fpi.json'; }, model:function(d){ return TeamOS.ratings.fpi(d); }, whole:function(m){ return m.ranks.length===25; }, raw:null, ok:0, p:null } };" +
      "var OUTLOOK={ title:null, playoff:null, settled:{}, failed:{} }; var OUTLOOK_KEYS=['playoff','title'];");
  return ctx.loadStrip().then(function (r) {
    ok(r[0].outcome === "failed" && !ctx.SRC.fpi, "the snapshot came back without teams: failed, and FPI not marked fresh (" + JSON.stringify(ctx.SRC.fpi || null) + ")");
    ok(painted === 0 && Object.keys(ctx.HOME.markets).length === 0, "and Home is given no odds from it");
  });
}).then(function () {
  console.log("");
  if (failures) { console.log(failures + " check(s) FAILED"); process.exit(1); }
  console.log("app.js's refresh rules hold where the review found them weak");
}).catch(function (e) { console.error(e); process.exit(1); });
