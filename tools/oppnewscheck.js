#!/usr/bin/env node
/* Home's Latest News switch (David, 2026-12-04): in game week our stories
   by default and the opponent's on a tap, in the same section and never
   mixed. Drawn in the real app on the fixtures (tools/lib/stage.js,
   decision 0048). The opponent's ESPN feed is answered here with stories
   that say whose they are, so a mix-up shows. */
"use strict";
var fs = require("fs"), path = require("path"), chromium = require("playwright").chromium;
var root = path.join(__dirname, ".."), server = require("./lib/serve")(root), stage = require("./lib/stage");
var shots = process.env.OPPNEWS_SHOTS || path.join(root, "artifacts/visual/oppnews");
fs.mkdirSync(shots, { recursive: true });
var failures = 0, count = 0;
function ok(c, msg) { count++; if (!c) failures++; console.log((c ? "  ok   " : "  FAIL ") + msg); }

var fixture = JSON.parse(fs.readFileSync(path.join(root, "tools/fixtures/espn-news.json"), "utf8"));
function theirs() {
  var d = JSON.parse(JSON.stringify(fixture));
  d.articles.forEach(function (a, i) { a.headline = "OPPONENT STORY " + (i + 1) + ": " + a.headline; a.links.web.href += "?opp=" + i; });
  return JSON.stringify(d);
}

function state(page) {
  return page.evaluate(function () {
    var h = document.getElementById("screenHome"), head = h.querySelector("#newsHead");
    var sec = head && head.closest("section, .home-sec, div[data-sec]") || (head && head.parentNode.parentNode);
    var sw = h.querySelector(".news-sides");
    var hl = [].map.call(h.querySelectorAll(".news-row .news-hl"), function (x) { return x.textContent; });
    var quiet = sec ? [].map.call(sec.querySelectorAll(".sec-quiet"), function (x) { return x.textContent; }).join(" ") : "";
    return {
      sw: sw ? [].map.call(sw.querySelectorAll("button"), function (b) { return b.textContent + "=" + b.getAttribute("aria-pressed"); }) : null,
      hl: hl, quiet: quiet,
      viewAll: !!(head && head.parentNode.querySelector('a[href="#news"]')),
      focused: document.activeElement ? document.activeElement.getAttribute("data-news-side") : null,
      swTop: sw ? sw.getBoundingClientRect().top + scrollY : null,
      opp: window.__homeModel && window.__homeModel.newsSides ? window.__homeModel.newsSides.abbr : null
    };
  });
}

(async function () {
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  var base = "http://127.0.0.1:" + server.address().port;
  var browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROMIUM || undefined });
  try {
    for (var mode of ["ok", "feed", "down"]) {
      // The fixtures' next game (S.next) is MSU on Sep 19: its week.
      var o = await stage.open(browser, base, { team: "notre-dame", style: "team", width: 390, screen: "home", now: "2026-09-17T16:00:00Z" });
      if (!o.ready) { ok(false, "the app drew Home (" + mode + ")"); await o.ctx.close(); continue; }
      var page = o.page, ourId = null, asked = [];
      // Later routes win: the opponent's ESPN feed answers with their own
      // stories, or (down) fails, as does their beat file.
      await page.route(/\/news\?team=/, function (route) {
        var id = /[?&]team=([^&]+)/.exec(route.request().url())[1];
        if (ourId == null) ourId = id;
        if (id === ourId) return route.fallback();
        asked.push(id);
        return mode !== "down" ? route.fulfill({ status: 200, contentType: "application/json", body: theirs() })
                             : route.fulfill({ status: 500, body: "" });
      });
      if (mode !== "ok") await page.route(/\/data\/[a-z0-9-]+\/news\.json/, function (route) {
        return /\/data\/notre-dame\//.test(route.request().url()) ? route.fallback() : route.fulfill({ status: 500, body: "" });
      });
      ourId = await page.evaluate(function () { return String(TEAM_CONFIG.sources.espn.teamId); });
      await page.waitForFunction(function () { return document.querySelector("#screenHome .news-sides") && document.querySelector("#screenHome .news-row"); }, null, { timeout: 15000 });
      var s = await state(page), ours = s.hl.slice(), topUs = s.swTop;
      if (mode === "ok") {
        ok(s.sw && s.sw.length === 2 && /=true$/.test(s.sw[0]) && /=false$/.test(s.sw[1]) && s.sw[1].indexOf(s.opp) === 0,
           "in game week a switch reads ours | theirs, ours pressed (" + (s.sw || []).join(" | ") + ")");
        ok(s.hl.length > 0 && !s.hl.some(function (t) { return /OPPONENT STORY/.test(t); }) && s.viewAll,
           "by default our stories only, with View All");
        ok(asked.length === 0, "the opponent's stories are not read before a fan asks for them");
      }
      await page.click('#screenHome [data-news-side="them"]');
      await page.waitForFunction(function () {
        var b = document.querySelector('#screenHome [data-news-side="them"]');
        var q = document.querySelector("#screenHome .news-sides ~ .sec-quiet, #screenHome .news-sides ~ .news-row");
        return b && b.getAttribute("aria-pressed") === "true" && q && !/Loading/.test(q.textContent);
      }, null, { timeout: 15000 });
      s = await state(page);
      if (mode === "ok") {
        // theirs: their ESPN feed (marked here) and their own beat file
        // (their beat file's real stories are newer than the fixture's feed)
        ok(s.hl.length > 0 && !s.hl.some(function (t) { return ours.indexOf(t) >= 0; }),
           "their side shows their stories, none of ours mixed in (" + s.hl.join(" | ") + ")");
        ok(!s.viewAll, "their side has no View All: the full list is ours");
        ok(s.focused === "them", "the pressed button keeps focus after the redraw");
        ok(Math.abs(s.swTop - topUs) <= 1, "the switch stays where it was: no jump under the finger (" + topUs + " -> " + s.swTop + ")");
        ok(asked.length >= 1 && asked.every(function (id) { return id !== ourId; }), "their feed is read by their own ESPN id (" + asked.join() + ")");
        await page.screenshot({ path: path.join(shots, "them-390.png") });
        await page.click('#screenHome [data-news-side="us"]');
        await page.waitForFunction(function () { var b = document.querySelector('#screenHome [data-news-side="us"]'); return b && b.getAttribute("aria-pressed") === "true"; });
        s = await state(page);
        ok(s.hl.length > 0 && !s.hl.some(function (t) { return /OPPONENT STORY/.test(t); }) && s.viewAll,
           "back to ours: our stories and View All again");
      } else if (mode === "feed") {
        ok(s.hl.length === 3 && s.hl.every(function (t) { return /^OPPONENT STORY/.test(t); }),
           "without their beat file, their ESPN feed alone fills their side (" + s.hl.length + ")");
      } else {
        ok(s.hl.length === 0 && /didn.t load/.test(s.quiet), "when their stories fail, their side says so plainly (\"" + s.quiet + "\")");
        await page.click('#screenHome [data-news-side="us"]');
        await page.waitForFunction(function () { return document.querySelector("#screenHome .news-row"); });
        s = await state(page);
        ok(s.hl.length > 0, "and ours are still there");
      }
      await o.ctx.close();
    }
    console.log("\n" + count + " checks; " + failures + " failures: Latest News shows one team's stories at a time");
    if (failures) process.exitCode = 1;
  } finally { await browser.close(); server.close(); }
})().catch(function (e) { console.error(e); server.close(); process.exitCode = 1; });
