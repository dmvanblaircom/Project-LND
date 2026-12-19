#!/usr/bin/env node
/* Game's own header over every venue photograph, read off the screen
   (decision 0052; Codex on #312: the down-and-distance line sat outside
   every shade). tools/herocontrastcheck.js measures Home's stage and the
   scoreboard's Game variant; this measures the header Game actually draws
   (suite/game.js, .game-head), in the real app, by day - the brightest
   light - before kickoff (the opponent, the kickoff, the venue, the
   countdown, the line) and live (scores, clock, down and distance).

   Every header is drawn on one page and captured once per team; each word
   is rated by the worst tenth of the pixels behind it (tools/a11yaudit.js),
   WCAG AA. Teams: the lightest abyss (Texas), Notre Dame, a white accent
   on crimson (Alabama), a grey accent (Memphis), and Suite Style.

   Usage:  node tools/gameheadcheck.js
           GAMEHEAD_SHOTS=dir  also writes each team's capture there */
"use strict";
var fs = require("fs"), path = require("path"), chromium = require("playwright").chromium;
var root = path.join(__dirname, ".."), server = require("./lib/serve")(root), stage = require("./lib/stage"), audit = require("./a11yaudit");
var shots = process.env.GAMEHEAD_SHOTS || null;
if (shots) fs.mkdirSync(shots, { recursive: true });
var RUNS = [["texas", "team"], ["notre-dame", "team"], ["alabama", "team"], ["memphis", "team"], ["notre-dame", "suite"]];
// Game's header is Home's stage since 2026-12-19, and taller: one page of all
// 420 headers came to about 70 megapixels, and Chromium left its last rows
// unpainted - white on white. The headers are drawn and measured in parts,
// and a header past the capture fails rather than passing unmeasured.
var CELL = 390, PER_ROW = 18, CAP = 16000, PARTS = 3;

function draw(page, part) {
  return page.evaluate(function (a) {
    var old = document.getElementById("gh-audit"); if (old) old.remove();
    var oldCss = document.getElementById("gh-audit-css"); if (oldCss) oldCss.remove();
    var m = window.__gameModel, venues = (window.TEAM_ART || {}).venues || {};
    var DAY = "2026-10-27T17:00:00Z";   // 1 PM Eastern: day light everywhere in the US
    var host = document.createElement("div");
    host.id = "gh-audit";
    host.style.cssText = "position:absolute;left:0;top:0;z-index:99;display:flex;flex-wrap:wrap;width:" + (a.cell * a.perRow) + "px;background:#fff";
    document.body.appendChild(host);
    var css = document.createElement("style");
    css.id = "gh-audit-css";
    css.textContent = "#gh-audit > div{width:" + a.cell + "px;overflow:hidden;padding:0 16px;box-sizing:border-box}" +
      "#gh-audit [data-game=strip],#gh-audit .game-schedule,#gh-audit [data-game=body],#gh-audit [data-game=info]{display:none!important}" +
      "body > *:not(#gh-audit){visibility:hidden!important}";
    document.head.appendChild(css);
    window.__stageHold = true;
    var n = 0;
    Object.keys(venues).filter(function (k) { return k !== "neutral"; }).forEach(function (k, i) {
      if (i % a.parts !== a.part) return;
      var name = (venues[k].names || [venues[k].label])[0];
      [["pre", { status: "scheduled", state: "pre", hasStarted: false, date: DAY, timeSet: true }, "2026-10-27T09:00:00Z"],
       ["live", { status: "live", state: "in", hasStarted: true, date: DAY, period: 3, clock: "9:35", us: 14, them: 10,
                  situation: { possession: "us", short: "1st & 10", spot: "OPP 45" } }, "2026-10-27T18:30:00Z"],
       // a Playoff bowl names itself over the matchup (David, 2026-12-12)
       ["bowl", { status: "final", state: "post", hasStarted: true, date: DAY, period: 4, us: 31, them: 17, neutral: true,
                  stage: { kind: "playoff", round: "Quarterfinal", bowl: "Cotton Bowl", last: false, text: "College Football Playoff Quarterfinal at the Cotton Bowl" } }, "2026-10-27T22:30:00Z"]].forEach(function (S) {
        var g = Object.assign({}, m.game, { venue: name, home: false, neutral: false, city: "", venueState: "", detail: "" }, S[1]);
        if (S[0] !== "pre") g.odds = null;
        var lc = TeamOS.game.lifecycle(g);
        var cell = document.createElement("div");
        cell.setAttribute("data-case", k + "-" + S[0]);
        host.appendChild(cell);
        Suite.game.__wrapped(cell, Object.assign({}, m, { game: g, lifecycle: lc, view: lc.defaultView, detail: null, weather: null, weatherFx: null, now: new Date(S[2]) }));
        n++;
      });
    });
    return n;
  }, { cell: CELL, perRow: PER_ROW, part: part, parts: PARTS });
}

(async function () {
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  var base = "http://127.0.0.1:" + server.address().port;
  var browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROMIUM || undefined });
  var failures = [], total = 0, cases = 0;
  try {
    for (var R of RUNS) {
      var o = await stage.open(browser, base, { team: R[0], style: R[1], width: CELL * PER_ROW, screen: "game", still: true });
      if (!o.ready) { failures.push(R.join("/") + ": the app did not draw Game"); await o.ctx.close(); continue; }
      var n = 0, checked = 0, mine = [];
      for (var part = 0; part < PARTS; part++) {
        var drawn = await draw(o.page, part);
        n += drawn;
        await stage.settle(o.page);
        await o.page.waitForTimeout(400);
        if (shots) await o.page.screenshot({ path: path.join(shots, R.join("-") + "-" + part + ".png"), fullPage: true });
        var r = await audit.auditText(o.page, R.join("/"), { worst: 0.1, maxHeight: CAP });
        // only the words inside the headers: the page behind them is hidden
        var boxes = await o.page.evaluate(function () {
          return [].map.call(document.querySelectorAll("#gh-audit > div"), function (c) {
            var h = c.querySelector(".game-head"), b = h ? h.getBoundingClientRect() : null;
            return b ? { k: c.getAttribute("data-case"), x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height } : null;
          }).filter(Boolean);
        });
        var caseOf = (function (boxes) { return function (f) {
          var x = f.box[0] + f.box[2] / 2, y = f.box[1] + f.box[3] / 2;
          return boxes.filter(function (b) { return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; })[0] || null;
        }; })(boxes);
        r.failures.filter(function (f) { return caseOf(f); }).forEach(function (f) { mine.push({ f: f, k: caseOf(f).k }); });
        checked += r.checked;
        if (boxes.length !== drawn) failures.push(R.join("/") + ": " + boxes.length + " of " + drawn + " headers drawn");
        var past = boxes.filter(function (b) { return b.y + b.h > CAP; }).length;
        if (past) failures.push(R.join("/") + ": " + past + " headers lie past the " + CAP + "px capture and were not measured");
      }
      cases += n;
      total += checked;
      console.log((mine.length ? "  FAIL " : "  ok   ") + R.join("/") + ": " + n + " headers, " + checked + " text runs" + (mine.length ? ", " + mine.length + " below AA" : ""));
      mine.forEach(function (x) { failures.push(R.join("/") + " " + x.k + ": " + x.f.sel + ' "' + x.f.text + '" ' + x.f.detail); });
      await o.ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  console.log("");
  failures.forEach(function (f) { console.log("  FAIL " + f); });
  if (failures.length) { console.log("\n" + failures.length + " problem(s): Game's header below WCAG AA"); process.exitCode = 1; }
  else console.log(cases + " headers, " + total + " text runs: every word on Game's header reads at WCAG AA");
})().catch(function (e) { console.error(e); server.close(); process.exitCode = 1; });
