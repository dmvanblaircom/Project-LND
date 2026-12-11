#!/usr/bin/env node
/* Roster's depth chart on the field, in the real app (David, 2026-12-11;
   docs/design/depth-field/README.md), on Notre Dame's committed chart, at
   every phone width and the desktop: eleven players a unit, nobody's
   marker or name on another's, every word at WCAG AA over the grass, a tap
   on a player finding his card and a tap on a card finding his player,
   the keyboard doing the same, special teams listed under the field, and
   the page never wider than the screen.

   Usage:  node tools/depthviewcheck.js
           DEPTHVIEW_SHOTS=dir  also writes a screenshot of each */
"use strict";
var fs = require("fs"), path = require("path"), chromium = require("playwright").chromium;
var root = path.join(__dirname, ".."), server = require("./lib/serve")(root), stage = require("./lib/stage"), audit = require("./a11yaudit");
var shots = process.env.DEPTHVIEW_SHOTS || null;
if (shots) fs.mkdirSync(shots, { recursive: true });
var failures = 0, count = 0;
function ok(c, msg) { count++; if (!c) failures++; console.log((c ? "  ok   " : "  FAIL ") + msg); }

function measure(page) {
  return page.evaluate(function () {
    var host = document.getElementById("screenRoster"), svg = host.querySelector(".df");
    if (!svg) return null;
    function box(e) { var r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }
    function hit(a, b, pad) { return a.l < b.r - pad && b.l < a.r - pad && a.t < b.b - pad && b.t < a.b - pad; }
    var marks = [].map.call(host.querySelectorAll(".df-p"), function (g) { return { id: g.getAttribute("data-spot"), m: box(g.querySelector(".df-mk")), p: box(g.querySelector(".df-plate")) }; });
    var clash = [];
    marks.forEach(function (a, i) {
      marks.forEach(function (b, j) {
        if (j <= i) return;
        if (hit(a.m, b.m, 1)) clash.push(a.id + "/" + b.id + " markers");
        if (hit(a.p, b.p, 1)) clash.push(a.id + "/" + b.id + " names");
        if (hit(a.p, b.m, 2)) clash.push(a.id + " name on " + b.id);
        if (hit(b.p, a.m, 2)) clash.push(b.id + " name on " + a.id);
      });
    });
    var sv = box(svg), sc = host.querySelector(".df-scroll");
    return {
      n: marks.length, clash: clash,
      inside: marks.every(function (x) { return x.m.l >= sv.l - 1 && x.m.r <= sv.r + 1 && x.p.l >= sv.l - 1 && x.p.r <= sv.r + 1 && x.p.t >= sv.t - 1 && x.p.b <= sv.b + 1; }),
      scrolls: sc.scrollWidth > sc.clientWidth + 1,
      pageWide: document.documentElement.scrollWidth > innerWidth,
      cards: host.querySelectorAll(".df-list .ro-card[data-spot]").length,
      st: [].map.call(host.querySelectorAll(".df-st .ro-spot-label, .df-st .ro-spot"), function (e) { return e.textContent; }).join(" "),
      te: (host.querySelector('.df-p[data-spot="te"]') || { getAttribute: function () { return ""; } }).getAttribute("aria-label")
    };
  });
}
function selected(page) {
  return page.evaluate(function () {
    return { marks: [].map.call(document.querySelectorAll("#screenRoster .df-p.sel"), function (g) { return g.getAttribute("data-spot"); }),
             cards: [].map.call(document.querySelectorAll("#screenRoster .ro-card.sel"), function (c) { return c.getAttribute("data-spot"); }) };
  });
}

(async function () {
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  var base = "http://127.0.0.1:" + server.address().port;
  var browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROMIUM || undefined });
  try {
    for (var w of [320, 375, 390, 1280]) for (var unit of ["offense", "defense"]) {
      var label = unit + " at " + w;
      var o = await stage.open(browser, base, { team: "notre-dame", style: "team", width: w, screen: "home", still: true });
      var page = o.page;
      await page.evaluate(function (u) { location.hash = "#roster/depth/" + u; }, unit);
      await page.waitForSelector("#screenRoster .df", { timeout: 15000 }).catch(function () {});
      await page.evaluate(function () { return document.fonts.ready; });
      await page.waitForTimeout(300);
      var s = await measure(page);
      if (!s) { ok(false, label + ": the field is drawn"); await o.ctx.close(); continue; }
      ok(s.n === 11 && s.cards === 11, label + ": eleven players, eleven cards (" + s.n + ", " + s.cards + ")");
      ok(!s.clash.length, label + ": no marker or name on another" + (s.clash.length ? " (" + s.clash.join("; ") + ")" : ""));
      ok(s.inside, label + ": every marker and name inside the field");
      ok(!s.pageWide, label + ": the page no wider than the screen" + (s.scrolls ? " (the field scrolls sideways)" : ""));
      ok(/HLD|P\b|PK|LS/.test(s.st), label + ": special teams listed under the field");
      if (unit === "offense") ok(/^TE: #87 Cooper Flanagan, or #88 James Flanigan\. Second team/.test(s.te || ""), label + ": a player says his spot, every starter and the backups (\"" + (s.te || "").slice(0, 60) + "...\")");
      // a tap on a player finds his card; a tap on a card finds its player
      await page.click('#screenRoster .df-p[data-spot="' + (unit === "offense" ? "te" : "nb") + '"]');
      var sel = await selected(page), want = unit === "offense" ? "te" : "nb";
      ok(sel.marks.join() === want && sel.cards.join() === want, label + ": a tap on the player finds his card (" + JSON.stringify(sel) + ")");
      var other = unit === "offense" ? "qb" : "mike";
      await page.click('#screenRoster .ro-card[data-spot="' + other + '"] .ro-card-head');
      sel = await selected(page);
      ok(sel.marks.join() === other && sel.cards.join() === other, label + ": a tap on a card finds his player");
      var kb = unit === "offense" ? "c" : "dt-l";
      await page.focus('#screenRoster .df-p[data-spot="' + kb + '"]');
      await page.keyboard.press("Enter");
      sel = await selected(page);
      ok(sel.marks.join() === kb, label + ": the keyboard selects a player too");
      await page.evaluate(function () { [].forEach.call(document.querySelectorAll(".sel"), function (e) { e.classList.remove("sel"); }); window.scrollTo(0, 0); });
      if (shots) await (await page.$("#screenRoster .df-card")).screenshot({ path: path.join(shots, unit + "-" + w + ".png") });
      // every word on the field at AA, rated by the worst tenth behind it
      var field = await page.evaluate(function () { var r = document.querySelector("#screenRoster .df").getBoundingClientRect(); return { t: r.top + scrollY, b: r.bottom + scrollY, l: r.left, r: r.right }; });
      var a = await audit.auditText(page, label, { worst: 0.1, maxHeight: 6000 });
      var onField = a.failures.filter(function (f) { var cx = f.box[0] + f.box[2] / 2, cy = f.box[1] + f.box[3] / 2; return cy >= field.t && cy <= field.b && cx >= field.l && cx <= field.r; });
      ok(!onField.length, label + ": every word on the field at WCAG AA" + (onField.length ? " - " + onField.slice(0, 3).map(function (f) { return f.sel + ' "' + f.text + '" ' + f.detail; }).join("; ") : ""));
      await o.ctx.close();
    }
    // a unit whose chart no longer fits its structure keeps its cards and
    // its place in the control (Codex, #315): offense named a flexbone here
    var o2 = await stage.open(browser, base, { team: "notre-dame", style: "team", width: 390, screen: "home", still: true });
    await o2.page.evaluate(function () { TEAM_CONFIG.depthField.offense = { formation: "flexbone" }; location.hash = "#roster/depth/offense"; });
    await o2.page.waitForSelector("#screenRoster .ro-card", { timeout: 15000 }).catch(function () {});
    await o2.page.waitForTimeout(300);
    var fb = await o2.page.evaluate(function () {
      var h = document.getElementById("screenRoster");
      return { field: !!h.querySelector(".df"), cards: h.querySelectorAll(".ro-card").length,
               seg: [].map.call(h.querySelectorAll(".unit-seg a"), function (a) { return a.textContent.trim(); }).join("|"), st: !!h.querySelector(".df-st") };
    });
    ok(!fb.field && fb.cards >= 11 && fb.seg === "Offense|Defense" && fb.st,
       "an offense that no longer fits: its cards, still under Offense | Defense, special teams below (" + JSON.stringify(fb) + ")");
    await o2.page.evaluate(function () { location.hash = "#roster/depth/defense"; });
    await o2.page.waitForSelector("#screenRoster .df", { timeout: 15000 }).catch(function () {});
    ok(await o2.page.evaluate(function () { return document.querySelectorAll("#screenRoster .df-p").length === 11; }), "and the defense, which fits, is still on the field");
    await o2.ctx.close();
    console.log("\n" + count + " checks; " + failures + " failures: the depth chart on the field");
    if (failures) process.exitCode = 1;
  } finally { await browser.close(); server.close(); }
})().catch(function (e) { console.error(e); server.close(); process.exitCode = 1; });
