#!/usr/bin/env node
/* Game with nothing to come (David, 2026-12-07: "I don't like this view.
   Feels very incomplete" - a blank "No game to show right now." while Notre
   Dame waited on its postseason). When no game is left on the schedule, Game
   shows the last game played, as it stood after the final, with a note that
   the next is not scheduled yet. Drawn in the real app on the fixtures
   (tools/lib/stage.js, decision 0048), with the clock set past the season. */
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

(async function () {
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  var base = "http://127.0.0.1:" + server.address().port;
  var browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROMIUM || undefined });
  try {
    for (var width of [320, 390]) {
      // Past every game the fixtures list: nothing to come, no recent final.
      var o = await stage.open(browser, base, { team: "notre-dame", style: "team", width: width, screen: "game", now: "2026-12-20T15:00:00Z" });
      var page = o.page;
      await page.waitForFunction(function () { return document.querySelector("#screenGame .game-head, #screenGame .game-empty"); }, null, { timeout: 15000 }).catch(function () {});
      var s = await state(page);
      ok(!s.empty, "Game is not the empty \"No game to show\" view (" + width + ")");
      ok(LAST_FINAL && String(s.id) === LAST_FINAL && s.status === "final", "it shows the last game played (" + s.id + ", last final " + LAST_FINAL + ")");
      ok(s.head && /\bgh-final\b/.test(s.head), "its header is the final's (" + s.head + ")");
      ok(s.note === "Next game not scheduled yet" && s.noteFits, "a note says the next game is not scheduled yet, within the screen (\"" + s.note + "\")");
      ok(s.tabs.length >= 2, "the final's views are there (" + s.tabs.join(", ") + ")");
      ok(!s.overflow, "no sideways scroll at " + width);
      await o.ctx.close();
    }
    // A scheduled next game: no note.
    o = await stage.open(browser, base, { team: "notre-dame", style: "team", width: 390, screen: "game" });
    await o.page.waitForFunction(function () { return document.querySelector("#screenGame .game-head"); }, null, { timeout: 15000 }).catch(function () {});
    s = await state(o.page);
    ok(s.head && s.note === null && s.noNext === false, "with a game to come, Game shows it and no note");
    await o.ctx.close();
    console.log("\n" + count + " checks; " + failures + " failures: Game with nothing to come shows the last game");
    if (failures) process.exitCode = 1;
  } finally { await browser.close(); server.close(); }
})().catch(function (e) { console.error(e); server.close(); process.exitCode = 1; });
