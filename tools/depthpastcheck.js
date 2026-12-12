#!/usr/bin/env node
/* The depth chart over a season, in the real app (tools/lib/stage.js,
   decision 0048). David, 2026-12-12:
   - "are we saving depth charts so a fan could go back to say the ND Miami
     game and see who the starters were?" - each week's whole chart is a tap
     away under Week by week, at #roster/depth/<unit>/game-<n>;
   - "seeing last seasons depth chart is helpful but should take
     considerably less real estate" - once the season is over, the chart
     folds to one row, open in full at #roster/depth/<unit>/full.
   On the repository's own data/notre-dame depth history (twelve charts).
   The season is over at 2026-12-20 with the league's postseason board set
   and Notre Dame not in it, as tools/seasonovercheck.js stages it. */
"use strict";
var path = require("path"), chromium = require("playwright").chromium;
var root = path.join(__dirname, ".."), server = require("./lib/serve")(root), stage = require("./lib/stage");
var failures = 0, count = 0;
function ok(c, msg) { count++; if (!c) failures++; console.log((c ? "  ok   " : "  FAIL ") + msg); }
var history = require("../data/notre-dame/depth-history.json").snapshots;

function team(id, name, abbr) { return { id: id, displayName: name, shortDisplayName: name, location: name, abbreviation: abbr }; }
var FIRST = { id: "900", date: "2026-12-19T20:00:00Z", competitions: [{ notes: [{ headline: "College Football Playoff First Round Game" }],
  status: { type: { state: "pre", name: "STATUS_SCHEDULED", shortDetail: "" } }, venue: { fullName: "Sanford Stadium", address: { city: "Athens", state: "GA" } },
  competitors: [{ id: "61", homeAway: "home", team: team("61", "Georgia", "UGA") }, { id: "333", homeAway: "away", team: team("333", "Alabama", "ALA") }] }] };
var OVER = { now: "2026-12-20T15:00:00Z", answers: [[/\/scoreboard\?[^#]*seasontype=3/, JSON.stringify({ events: [FIRST] })]] };

async function at(browser, base, hash, opts) {
  var o = await stage.open(browser, base, Object.assign({ team: "notre-dame", width: 390, screen: "home" }, opts || {}));
  await o.page.evaluate(function (h) { location.hash = h; }, hash);
  await o.page.waitForFunction(function () {
    var s = document.getElementById("screenRoster");
    return s && !s.hidden && (s.querySelector(".ro-title") || s.querySelector(".ro-folded"));
  }, null, { timeout: 15000 }).catch(function () {});
  await o.page.waitForTimeout(400);
  var info = await o.page.evaluate(function () {
    var s = document.getElementById("screenRoster");
    function all(q) { return [].map.call(s.querySelectorAll(q), function (x) { return x; }); }
    return { title: (s.querySelector(".ro-title") || {}).textContent || "",
             meta: all(".ro-head .ro-meta").map(function (x) { return x.textContent; }).join(" | "),
             back: (s.querySelector(".ro-back") || {}).getAttribute ? s.querySelector(".ro-back").getAttribute("href") : null,
             seg: all(".unit-seg a").map(function (a) { return a.getAttribute("href"); }),
             folded: s.querySelector(".ro-folded") ? s.querySelector(".ro-folded").textContent.replace(/\s+/g, " ").trim() : null,
             show: s.querySelector(".ro-folded-row") ? s.querySelector(".ro-folded-row").getAttribute("href") : null,
             field: !!s.querySelector(".df-card svg"),
             cards: s.querySelectorAll(".ro-card").length,
             see: all(".ro-week-see").map(function (x) { return (x.getAttribute("href") || "") + "=" + x.textContent; }) };
  });
  await o.page.close();
  return info;
}

(async function () {
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  var base = "http://127.0.0.1:" + server.address().port;
  var browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  try {
    var n = history.length, miami = history.findIndex(function (s) { return /miami/i.test(s.game); }) + 1;
    console.log("a past game's chart (in season)");
    var p = await at(browser, base, "#roster/depth/offense/game-" + miami);
    ok(/MIAMI/i.test(p.title) && p.field && p.cards > 0, "game " + miami + ": that game's chart, on the field and in cards (" + p.title + ")");
    ok(p.meta.indexOf("Game " + miami + " of " + n) > -1 && p.back === "#roster/depth/offense", "says which game of the season, and links back to the latest chart");
    ok(p.seg.join() === ["#roster/depth/offense/game-" + miami, "#roster/depth/defense/game-" + miami].join(), "Offense | Defense stay on that game");
    ok(p.see.indexOf("=Showing") > -1 && p.see.filter(function (x) { return x === "=Showing"; }).length === 1 &&
       p.see.some(function (x) { return x.indexOf("game-" + n + "=See this chart") > -1; }), "Week by week marks that game Showing; every other game links to its chart");
    var cur = await at(browser, base, "#roster/depth/offense");
    ok(cur.title === history[n - 1].title && !cur.back, "the latest chart: no game header, no back link");
    ok(cur.see.filter(function (x) { return x === "=Showing"; }).length === 1 && cur.see.length === n, "and its own week reads Showing");
    var bad = await at(browser, base, "#roster/depth/offense/game-99");
    ok(bad.title === history[n - 1].title, "a game the season does not have: the latest chart");

    console.log("the season over: last season's chart in one row");
    var f = await at(browser, base, "#roster/depth", OVER);
    ok(f.folded && /2026 final depth chart/.test(f.folded) && /Transfers, graduation and the draft/.test(f.folded) && !f.field && f.cards === 0,
       "one row and one line, no field and no cards (" + (f.folded || "none") + ")");
    ok(f.show === "#roster/depth/offense/full" && f.see.length === n, "Show opens it in full; each game's chart is still a tap away");
    var full = await at(browser, base, "#roster/depth/defense/full", OVER);
    ok(full.field && full.back === "#roster/depth/defense" && full.seg.join() === "#roster/depth/offense/full,#roster/depth/defense/full",
       "in full: the chart, a link to fold it away, and the units stay in full");
    var pg = await at(browser, base, "#roster/depth/offense/game-" + miami, OVER);
    ok(/MIAMI/i.test(pg.title) && !pg.folded, "a past game opens in full after the season too");
  } finally {
    await browser.close();
    server.close();
  }
  console.log("\n" + count + " checks; " + (failures ? failures + " FAILED" : "every game's chart is a tap away, and last season's takes one row"));
  process.exit(failures ? 1 : 0);
})();
