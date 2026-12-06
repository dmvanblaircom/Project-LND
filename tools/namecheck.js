#!/usr/bin/env node
/* Home's stage and Game's header name the teams the same way once there is
   a score (David, 2026-12-06: "#11 IU" on Home, "#11 Indiana" on Game):
   short on a phone, full where there is room. Drawn in the real app
   (tools/lib/stage.js, decision 0048), live and final, three widths. */
"use strict";
var path = require("path"), chromium = require("playwright").chromium;
var root = path.join(__dirname, ".."), server = require("./lib/serve")(root), stage = require("./lib/stage");
var fails = 0, count = 0;
function ok(c, msg) { count++; if (!c) fails++; console.log((c ? "  ok   " : "  FAIL ") + msg); }
(async function () {
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  var base = "http://127.0.0.1:" + server.address().port;
  var b = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROMIUM || undefined });
  try {
    // 544-576: where a container measured outside the gutters split them (Codex, #309)
    for (var team of ["indiana", "ohio-state"]) for (var w of [320, 393, 520, 544, 560, 576, 600, 640, 720, 1280]) for (var st of ["live", "final-win"]) {
      var got = {};
      for (var scr of ["home", "game"]) {
        var o = await stage.open(b, base, { team: team, width: w, screen: scr, still: true });
        await stage.paint(o.page, st, { screen: scr, opp: ["26", "UCLA", "UCLA"] });
        await stage.settle(o.page);
        got[scr] = await o.page.evaluate(function (s) {
          return [].map.call(document.querySelectorAll(s === "game" ? "#screenGame .gh-name" : "#screenHome .sb-name"),
                             function (e) { return e.innerText.replace(/\s+/g, " ").trim(); }).join(" / ");
        }, scr);
        await o.ctx.close();
      }
      ok(got.home && got.home === got.game, team + " " + st + " at " + w + ": Home \"" + got.home + "\", Game \"" + got.game + "\"");
    }
  } finally { await b.close(); server.close(); }
  console.log("\n" + count + " checks; " + fails + " failures: Home and Game name the teams alike");
  if (fails) process.exitCode = 1;
})().catch(function (e) { console.error(e); server.close(); process.exitCode = 1; });
