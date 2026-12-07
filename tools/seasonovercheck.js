#!/usr/bin/env node
/* Game with nothing to come (David, 2026-12-07: "I don't like this view.
   Feels very incomplete", then "Something that doesn't just say \"not
   scheduled\" when they are in the playoff"). When no game is left on the
   team's own schedule, Game shows the last game played, as it stood after
   the final, with one line on where the season stands; Home says the same
   while the team waits on a postseason game its schedule does not list.

   Drawn in the real app on the fixtures (tools/lib/stage.js, decision
   0048), the clock set past the fixtures' season, with the league's
   postseason board answered three ways: no postseason set yet; set, with
   Notre Dame in a bowl its schedule does not list yet; set, without it. */
"use strict";
var path = require("path"), chromium = require("playwright").chromium;
var root = path.join(__dirname, ".."), server = require("./lib/serve")(root), stage = require("./lib/stage");
var failures = 0, count = 0;
function ok(c, msg) { count++; if (!c) failures++; console.log((c ? "  ok   " : "  FAIL ") + msg); }

// the last game the fixtures' schedule has as played
var LAST_FINAL = (function () {
  var f = require("./fixtures/espn-schedule.json").events.filter(function (e) { return e.competitions[0].status.type.state === "post"; })
    .sort(function (a, b) { return Date.parse(a.date) - Date.parse(b.date); });
  return f.length ? String(f[f.length - 1].id) : null;
})();

// The league's postseason board, as ESPN shapes it
function team(id, name, abbr) { return { id: id, displayName: name, shortDisplayName: name, location: name, abbreviation: abbr }; }
function event(id, date, note, home, away) {
  return { id: id, date: date, competitions: [{ notes: [{ headline: note }], status: { type: { state: "pre", name: "STATUS_SCHEDULED", shortDetail: "" } },
    venue: { fullName: "Yankee Stadium", address: { city: "Bronx", state: "NY" } },
    competitors: [{ id: home.id, homeAway: "home", team: home }, { id: away.id, homeAway: "away", team: away }] }] };
}
var FIRST = event("900", "2026-12-19T20:00:00Z", "College Football Playoff First Round Game", team("61", "Georgia", "UGA"), team("333", "Alabama", "ALA"));
var BOWL = event("901", "2026-12-27T20:00:00Z", "Pinstripe Bowl", team("87", "Notre Dame", "ND"), team("164", "Rutgers", "RUTG"));
function board(events) { return JSON.stringify({ events: events }); }
var BOARD = /\/scoreboard\?[^#]*seasontype=3/;

function state(page) {
  return page.evaluate(function () {
    var h = document.getElementById("screenGame"), head = h.querySelector(".game-head"), note = h.querySelector(".gh-next");
    var m = window.__gameModel;
    return {
      empty: !!h.querySelector(".game-empty"),
      head: head ? head.className : null,
      note: note ? note.textContent : null,
      noteFits: note ? note.getBoundingClientRect().right <= innerWidth && note.getBoundingClientRect().left >= 0 : null,
      tabs: [].map.call(h.querySelectorAll(".game-tabs a"), function (a) { return a.textContent.trim(); }),
      id: m && m.game ? m.game.id : null, status: m && m.game ? m.game.status : null, noNext: m ? !!m.noNext : null,
      overflow: document.documentElement.scrollWidth > innerWidth
    };
  });
}
async function settle(page, re) {
  await page.waitForFunction(function (src) {
    var n = document.querySelector("#screenGame .gh-next");
    return n && new RegExp(src).test(n.textContent);
  }, re.source, { timeout: 15000 }).catch(function () {});
}

(async function () {
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  var base = "http://127.0.0.1:" + server.address().port;
  var browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROMIUM || undefined });
  var NOW = "2026-12-20T15:00:00Z";
  try {
    // 1. No postseason set yet (the fixtures' board is a regular-season one)
    for (var width of [320, 390]) {
      var o = await stage.open(browser, base, { team: "notre-dame", style: "team", width: width, screen: "game", now: NOW });
      var page = o.page;
      await settle(page, /Awaiting/);
      var s = await state(page);
      ok(!s.empty, "Game is not the empty \"No game to show\" view (" + width + ")");
      ok(LAST_FINAL && String(s.id) === LAST_FINAL && s.status === "final", "it shows the last game played (" + s.id + ", last final " + LAST_FINAL + ")");
      ok(s.head && /\bgh-final\b/.test(s.head), "its header is the final's (" + s.head + ")");
      ok(/^Awaiting bowl & Playoff selection/.test(s.note || "") && s.noteFits, "before selection, the line says so, within the screen (\"" + s.note + "\")");
      ok(s.tabs.length >= 2, "the final's views are there (" + s.tabs.join(", ") + ")");
      ok(!s.overflow, "no sideways scroll at " + width);
      await o.ctx.close();
    }

    // 2. Selection made, Notre Dame in a bowl its own schedule does not list
    o = await stage.open(browser, base, { team: "notre-dame", style: "team", width: 390, screen: "game", now: NOW, answers: [[BOARD, board([FIRST, BOWL])]] });
    await settle(o.page, /Pinstripe/);
    s = await state(o.page);
    ok(/^Pinstripe Bowl · vs Rutgers · \w+, \w+ \d+$/.test(s.note || ""), "picked for a bowl: the bowl, the opponent and the day, never \"not selected\" (\"" + s.note + "\")");
    await o.page.evaluate(function () { location.hash = "#home"; });
    await o.page.waitForFunction(function () { return document.querySelector("#screenHome .stage-next"); }, null, { timeout: 15000 }).catch(function () {});
    var home = await o.page.evaluate(function () { var n = document.querySelector("#screenHome .stage-next"); return n ? n.textContent : null; });
    ok(home === s.note, "Home says the same on its stage (\"" + home + "\")");
    await o.ctx.close();

    // 3. Selection made, Notre Dame in nothing
    o = await stage.open(browser, base, { team: "notre-dame", style: "team", width: 390, screen: "game", now: NOW, answers: [[BOARD, board([FIRST])]] });
    await settle(o.page, /Season complete/);
    s = await state(o.page);
    ok(/^Season complete( · \d+–\d+)?$/.test(s.note || ""), "not picked: season complete, with the record (\"" + s.note + "\")");
    await o.ctx.close();

    // A scheduled next game: no line.
    o = await stage.open(browser, base, { team: "notre-dame", style: "team", width: 390, screen: "game" });
    await o.page.waitForFunction(function () { return document.querySelector("#screenGame .game-head"); }, null, { timeout: 15000 }).catch(function () {});
    s = await state(o.page);
    ok(s.head && s.note === null && s.noNext === false, "with a game to come, Game shows it and no line");
    await o.ctx.close();
    console.log("\n" + count + " checks; " + failures + " failures: with nothing to come, Game shows the last game and where the season stands");
    if (failures) process.exitCode = 1;
  } finally { await browser.close(); server.close(); }
})().catch(function (e) { console.error(e); server.close(); process.exitCode = 1; });
