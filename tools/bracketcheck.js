#!/usr/bin/env node
/* The College Football Playoff bracket (decision 0051): TeamOS.bracket on
   real payloads - the committee's 2025-26 seedings and the whole 2025-26
   postseason board, the season Indiana won - then the app: Around's Playoff
   view and Home's Bracket action, in the real app on those payloads. Nothing
   is projected: no seeds, no bracket and no view. */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm"), chromium = require("playwright").chromium;
var root = path.join(__dirname, ".."), stage = require("./lib/stage");
var fails = 0, count = 0;
function ok(c, msg) { count++; if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); }
function read(f) { return fs.readFileSync(path.join(root, f), "utf8"); }

var ctx = { console: console }; vm.createContext(ctx);
["teamos/espn.js", "leagues/college-football.js", "teamos/bracket.js"].forEach(function (f) { vm.runInContext(read(f), ctx, { filename: f }); });
vm.runInContext("this.FORMAT = LEAGUE_PLAYOFF;", ctx);
var E = ctx.TeamOS.espn, B = ctx.TeamOS.bracket, CFG = { sources: { espn: { teamId: "145" } } };
var RANK = read("tools/fixtures/espn-rankings-cfp-20260114.json"), BOARD = read("tools/fixtures/espn-scoreboard-postboard-2025.json");
var seeds = E.cfpSeeds(JSON.parse(RANK)), games = E.playoffGames(JSON.parse(BOARD), CFG);
function line(m) {
  function s(x, i) { return x ? x.seed + " " + x.abbr + (x.score != null ? " " + x.score : "") + (m.winner === (i ? "b" : "a") ? "*" : "") : "(" + m.from[i] + ")"; }
  return s(m.a, 0) + " v " + s(m.b, 1);
}

console.log("TeamOS.bracket: the 2025-26 playoff, as it was played");
var b = B.build(seeds, games, ctx.FORMAT, "145");
ok(b.rounds.map(function (r) { return r.name + ":" + r.matchups.length; }).join(",") === "First Round:4,Quarterfinal:4,Semifinal:2,National Championship:1", "four rounds of 4, 4, 2 and 1");
ok(b.rounds[0].matchups.map(line).join(" | ") === "8 OU 24 v 9 ALA 34* | 5 ORE 51* v 12 JMU 34 | 7 TA&M 3 v 10 MIA 10* | 6 MISS 41* v 11 TULN 10", "the first round: 8-9, 5-12, 7-10, 6-11, scores and winners");
ok(b.rounds[1].matchups.map(line).join(" | ") === "1 IU 38* v 9 ALA 3 | 4 TTU 0 v 5 ORE 23* | 2 OSU 14 v 10 MIA 24* | 3 UGA 34 v 6 MISS 39*", "the quarterfinals: each top seed meets its first-round winner");
ok(b.rounds[2].matchups.map(line).join(" | ") === "1 IU 56* v 5 ORE 22 | 10 MIA 31* v 6 MISS 27", "the semifinals: 1/8/9 meets 4/5/12, 2/7/10 meets 3/6/11");
ok(line(b.rounds[3].matchups[0]) === "1 IU 27* v 10 MIA 21" && b.champion.abbr === "IU", "the title game, and Indiana the champion");
ok(b.rounds[1].matchups[0].game.stage.bowl === "Rose Bowl", "each matchup carries its game: the Rose Bowl");
ok(b.mine && b.mine.seed === 6 && b.rounds[0].matchups[3].a.mine && b.rounds[2].matchups[1].b.mine, "the selected team (Ole Miss, 6) is marked wherever it plays");

console.log("Selection Day: seeded, the first round set, nothing played");
var pre = games.filter(function (g) { return /First Round|Quarterfinal/.test(g.stage.round); }).map(function (g) {
  var y = JSON.parse(JSON.stringify(g)); y.state = "pre"; y.status = "scheduled"; y.home.score = null; y.away.score = null; return y;
});
var p = B.build(seeds, pre, ctx.FORMAT, null);
ok(p.rounds[0].matchups.every(function (m) { return m.a && m.b && m.a.score == null && !m.winner && m.game; }), "the first round: both seeds, the game, no score");
ok(p.rounds[1].matchups.map(line).join(" | ") === "1 IU v (8/9) | 4 TTU v (5/12) | 2 OSU v (7/10) | 3 UGA v (6/11)", "the quarterfinals: the top seed, and where the other side comes from");
ok(p.rounds[2].matchups.map(line).join(" | ") === "(Rose Bowl) v (Capital One Orange Bowl) | (Goodyear Cotton Bowl Classic) v (Allstate Sugar Bowl)",
   "the semifinals: each side named by the bowl that decides it");
ok(!p.champion && p.mine === null, "no champion, and no selected team in the field");
var none = B.build(seeds, [], ctx.FORMAT, null);
ok(none && none.rounds[0].matchups.every(function (m) { return m.a && m.b && !m.game; }), "no games read yet: the committee's pairings still stand");

console.log("Nothing projected");
ok(B.build(null, games, ctx.FORMAT, null) === null, "no seeds: no bracket");
ok(B.build(seeds.slice(0, 11), games, ctx.FORMAT, null) === null, "an incomplete field: no bracket");
ok(B.seedOf(seeds, "145") === 6 && B.seedOf(seeds, "87") === null, "seedOf: Ole Miss is 6; Notre Dame is not in the field");

(async function () {
  var server = require("./lib/serve")(root);
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  var base = "http://127.0.0.1:" + server.address().port;
  var browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROMIUM || undefined });
  var NOW = "2026-12-08T16:00:00Z";
  async function open(team, answers) {
    return stage.open(browser, base, { team: team, width: 390, screen: "home", still: true, now: NOW, answers: answers });
  }
  function around(page) {
    return page.evaluate(function () {
      return { hash: location.hash,
               tabs: [].map.call(document.querySelectorAll("#screenTop25 .view-tabs a"), function (a) { return a.textContent; }).join(","),
               rounds: document.querySelectorAll("#screenTop25 .bk-round").length,
               matches: document.querySelectorAll("#screenTop25 .bk-match").length,
               mine: document.querySelectorAll("#screenTop25 .bk-match.mine").length,
               champ: (document.querySelector("#screenTop25 .bk-champ-n") || {}).textContent || null,
               tbd: [].map.call(document.querySelectorAll("#screenTop25 .bk-side.is-tbd"), function (x) { return x.textContent; }),
               note: (document.querySelector("#screenTop25 .bk .sec-quiet") || {}).textContent || "" };
    });
  }
  function actions(page) {
    return page.evaluate(function () {
      return [].map.call(document.querySelectorAll("#screenHome .qa-item"), function (a) { return a.getAttribute("href") + " " + a.textContent.replace(/\s+/g, " ").trim(); });
    });
  }
  async function go(page, hash) { await page.evaluate(function (h) { location.hash = h; }, hash); await page.waitForTimeout(1200); }
  var SEEDED = [[/\/rankings(\?|$)/, RANK], [/seasontype=3&week=1/, BOARD]];
  try {
    console.log("The app, from Selection Day");
    var o = await open("ole-miss", SEEDED), page = o.page;
    await page.waitForFunction(function () { return document.querySelector("#screenHome .qa-bracket"); }, null, { timeout: 15000 }).catch(function () {});
    var a = await actions(page);
    ok(a.some(function (x) { return /^#top25\/playoff Bracket ?No\. 6 seed$/.test(x); }), "Home: a Bracket action with the team's seed, to Around's Playoff (" + a.join(" | ") + ")");
    await go(page, "#top25/playoff");
    await page.waitForFunction(function () { return document.querySelectorAll("#screenTop25 .bk-match").length === 11 && document.querySelector("#screenTop25 .bk-champ-n"); }, null, { timeout: 15000 }).catch(function () {});
    var s = await around(page);
    ok(s.tabs === "Games,Rankings,Playoff" && s.hash === "#top25/playoff", "Around offers Games | Rankings | Playoff (" + s.tabs + ")");
    ok(s.rounds === 4 && s.matches === 11 && s.champ === "Indiana", "Playoff: four rounds, 11 matchups, the champion (" + s.champ + ")");
    ok(s.mine === 3, "the team's three matchups are marked (" + s.mine + ")");
    await o.ctx.close();

    o = await open("notre-dame", SEEDED); page = o.page;
    await page.waitForTimeout(2500);
    a = await actions(page);
    ok(!a.some(function (x) { return /Bracket/.test(x); }), "a team outside the field: no Bracket action (" + a.join(" | ") + ")");
    await go(page, "#top25/playoff");
    s = await around(page);
    ok(s.matches === 11 && s.mine === 0, "but Around's bracket is there for every fan, nothing marked");
    await o.ctx.close();

    console.log("The games did not load");
    o = await open("ole-miss", [[/\/rankings(\?|$)/, RANK], [/seasontype=3&week=1/, "not json"]]); page = o.page;
    await go(page, "#top25/playoff"); await page.waitForTimeout(1500);
    s = await around(page);
    ok(s.matches === 11 && !s.champ && s.tbd.indexOf("8/9 winner") >= 0 && /didn.t load/.test(s.note),
       "the committee's pairings, the undecided sides by where they come from, and the failure said (" + s.tbd.slice(0, 2).join(", ") + ")");
    await o.ctx.close();

    console.log("Kept fresh, and never in a loop (Codex, #310)");
    // A live title game: the open view picks up the next score by itself.
    var live = JSON.parse(BOARD);
    live.events.forEach(function (ev) {
      var c = ev.competitions[0];
      if (!/National Championship/.test(((c.notes || [])[0] || {}).headline || "")) return;
      c.status = { clock: 600, displayClock: "10:00", period: 2, type: { state: "in", completed: false, description: "In Progress", detail: "10:00 - 2nd", shortDetail: "10:00 - 2nd" } };
      c.competitors.forEach(function (x) { x.score = x.team.abbreviation === "IU" ? "7" : "3"; x.winner = false; });
    });
    var LIVE = JSON.stringify(live);
    o = await open("ole-miss", [[/\/rankings(\?|$)/, RANK], [/seasontype=3&week=1/, LIVE]]); page = o.page;
    await go(page, "#top25/playoff");
    await page.waitForFunction(function () { return [].some.call(document.querySelectorAll("#screenTop25 .bk-round:last-child .bk-score"), function (x) { return x.textContent === "7"; }); }, null, { timeout: 15000 }).catch(function () {});
    var asked = 0;
    await page.route(/seasontype=3&week=1/, function (r) { asked++; return r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: LIVE.replace(/"score":"7"/g, '"score":"14"') }); });
    // the page's clock is the harness's: a minute on, twice, so the
    // minute's tick runs past the one-minute freshness of a live board
    for (var k = 0; k < 2; k++) await page.clock.runFor(61e3).catch(function (e) { console.log("  (clock: " + e.message.split("\n")[0] + ")"); });
    var moved = await page.waitForFunction(function () { return [].some.call(document.querySelectorAll("#screenTop25 .bk-round:last-child .bk-score"), function (x) { return x.textContent === "14"; }); }, null, { timeout: 15000 }).then(function () { return true; }, function () { return false; });
    ok(moved && asked >= 1, "the open Playoff view reads the board again while a game is live: 7 became 14 (" + asked + " reads)");
    await o.ctx.close();

    // the rankings unreadable from the first request: each failure repaints
    // Home, and the repaint must not ask again at once
    var reads = 0;
    o = await stage.open(browser, base, { team: "ole-miss", width: 390, screen: "home", still: true, now: NOW,
                                          answers: [[/\/rankings(\?|$)/, "not json"], [/seasontype=3&week=1/, BOARD]] });
    page = o.page;
    page.on("request", function (r) { if (/\/rankings(\?|$)/.test(r.url())) reads++; });
    await page.evaluate(function () { location.hash = "#home"; window.dispatchEvent(new Event("resize")); });
    await page.waitForTimeout(4000);
    ok(reads <= 2, "a failed rankings read from Home waits before the next, not a request per repaint (" + reads + " in 4 s)");
    await o.ctx.close();

    console.log("Before Selection Day");
    o = await open("ole-miss", []); page = o.page;
    await page.waitForTimeout(2000);
    a = await actions(page);
    await go(page, "#top25/playoff");
    s = await around(page);
    ok(s.tabs === "Games,Rankings" && s.hash !== "#top25/playoff" && s.matches === 0, "no seedings: no Playoff view, and its address goes to Games (" + s.hash + ")");
    ok(!a.some(function (x) { return /Bracket/.test(x); }), "and no Bracket action on Home");
    await o.ctx.close();
  } finally { await browser.close(); server.close(); }
  console.log("\n" + count + " checks; " + fails + " failures: the bracket is the committee's, as it stands");
  if (fails) process.exitCode = 1;
})().catch(function (e) { console.error(e); process.exitCode = 1; });
