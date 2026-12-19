#!/usr/bin/env node
/* A story before it leaves Suite, and the fan's place kept across a reload
   (David, 2026-12-19: "make sure there is always a path back to Suite while
   reading a news article"). In the real app, on the fixtures:

     - a tap on a story on Home or News opens its preview in a sheet: the
       headline, the source, its summary, and Read on <source>, which opens
       the original in a new context; the page under it is inert
     - Close, the scrim and Escape close it, and focus returns to the story
       that opened it; a modified click (a new tab) is left to the browser
     - leaving the app keeps the screen, the scroll and the open story; a
       launch at the start address within half an hour opens there again,
       story and all; a stale place, another team's, or a link to somewhere
       in particular opens as it always did

   Usage: node tools/storycheck.js     (exit 1 on failure) */
"use strict";
var path = require("path");
var chromium = require("playwright").chromium;
var root = path.join(__dirname, "..");
var serve = require("./lib/serve"), stage = require("./lib/stage");

var failures = 0;
function ok(cond, what) { if (cond) { console.log("  ok   " + what); return; } failures++; console.log("  FAIL " + what); }

(async function () {
  var server = serve(root);
  await new Promise(function (r) { server.listen(0, "127.0.0.1", r); });
  var base = "http://127.0.0.1:" + server.address().port;
  var browser = await chromium.launch({ headless: true, executablePath: process.env.PW_CHROMIUM || undefined });

  async function open(opts) {
    var ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
    var page = await ctx.newPage();
    await page.clock.setSystemTime(new Date(stage.FIXTURE_NOW));
    await page.route("**/*", function (route) {
      var u = route.request().url();
      if (u.startsWith(base)) return route.continue();
      var body = stage.responseFor(u);
      return body ? route.fulfill({ status: 200, contentType: "application/json", body: body }) : route.abort();
    });
    if (opts && opts.place) await ctx.addInitScript(function (p) {
      try { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("suite-place", JSON.stringify(p)); sessionStorage.setItem("seeded", "1"); } } catch (e) {}
    }, opts.place);
    return { ctx: ctx, page: page };
  }
  function sheet(page) {
    return page.evaluate(function () {
      var h = document.getElementById("storyHost"), main = document.getElementById("main");
      if (!h || h.hidden) return { open: false };
      var a = h.querySelector(".sy-read"), t = h.querySelector(".sy-title");
      return { open: true, title: t && t.textContent, sum: (h.querySelector(".sy-sum") || {}).textContent || "",
               href: a && a.getAttribute("href"), target: a && a.target, rel: a && a.rel, read: a && a.textContent,
               inert: !!main && main.hasAttribute("inert"), focus: document.activeElement === t,
               dialog: !!h.querySelector('[role="dialog"][aria-modal="true"]') };
    });
  }

  console.log("Home: a story opens in Suite first");
  var h = await open();
  await h.page.goto(base + "/?team=notre-dame#home");
  await h.page.waitForSelector("#screenHome a.news-card", { timeout: 15000 });
  var card = await h.page.evaluate(function () { var a = document.querySelector("#screenHome a.news-card"); return { href: a.getAttribute("href"), hl: a.querySelector(".news-hl").textContent }; });
  await h.page.click("#screenHome a.news-card");
  await h.page.waitForTimeout(200);
  var s = await sheet(h.page);
  ok(s.open && s.dialog, "a tap opens the story's preview, a modal sheet");
  ok(s.title === card.hl, "with its headline (" + s.title + ")");
  ok(s.href === card.href && s.target === "_blank" && /noopener/.test(s.rel), "and Read on its source opens the original, in a new context");
  ok(/^Read on /.test(s.read || ""), "the button says where it goes (" + (s.read || "").trim() + ")");
  ok(s.inert && s.focus, "the page under it is inert, and focus is on the headline");
  await h.page.keyboard.press("Escape");
  await h.page.waitForTimeout(100);
  var after = await h.page.evaluate(function () { var a = document.activeElement; return { open: !document.getElementById("storyHost").hidden, back: !!(a && a.matches && a.matches("#screenHome a.news-card")), inert: document.getElementById("main").hasAttribute("inert") }; });
  ok(!after.open && after.back && !after.inert, "Escape closes it, and focus is back on the story that opened it");
  await h.page.click("#screenHome a.news-card");
  await h.page.waitForTimeout(150);
  await h.page.click("#storyHost .sh-close");
  await h.page.waitForTimeout(100);
  ok(!(await sheet(h.page)).open, "Close closes it");
  // A new tab is the fan's choice: the link is left to the browser
  var mod = await h.page.evaluate(function () {
    var a = document.querySelector("#screenHome a.news-card"), was = null;
    a.addEventListener("click", function (e) { was = e.defaultPrevented; e.preventDefault(); }, { once: true });
    a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }));
    return { prevented: was, open: !document.getElementById("storyHost").hidden };
  });
  ok(mod.prevented === false && !mod.open, "a modified click (new tab) goes straight to the original");

  console.log("News: the same preview, and the place kept as the app is left");
  await h.page.evaluate(function () { location.hash = "#news"; });
  await h.page.waitForSelector("#screenNews a.nw-row", { timeout: 10000 });
  await h.page.evaluate(function () { window.scrollTo(0, 500); });
  await h.page.waitForTimeout(150);
  var y = await h.page.evaluate(function () { return Math.round(scrollY); });
  var row = await h.page.evaluate(function () {
    var rows = document.querySelectorAll("#screenNews a.nw-row"), pick = null;
    for (var i = 0; i < rows.length && !pick; i++) { var r = rows[i].getBoundingClientRect(); if (r.top > 120 && r.bottom < innerHeight - 120) pick = rows[i]; }
    pick = pick || rows[0];
    pick.setAttribute("data-pick", "1");
    return pick.getAttribute("href");
  });
  await h.page.click('#screenNews a.nw-row[data-pick="1"]');
  await h.page.waitForTimeout(150);
  ok((await sheet(h.page)).href === row, "a story on News opens the same preview");
  await h.page.evaluate(function () { window.dispatchEvent(new Event("pagehide")); });
  var saved = await h.page.evaluate(function () { return JSON.parse(localStorage.getItem("suite-place") || "null"); });
  ok(saved && saved.hash === "#news" && saved.story === row && Math.abs(saved.y - y) < 4 && saved.team === "notre-dame",
     "leaving keeps the screen, the scroll and the open story (" + JSON.stringify(saved && { hash: saved.hash, y: saved.y }) + ")");
  await h.ctx.close();

  console.log("a reload opens where the fan was");
  var now = Date.parse(stage.FIXTURE_NOW);
  var r = await open({ place: { team: "notre-dame", hash: "#news", y: y, story: row, at: now - 5 * 60e3 } });
  await r.page.goto(base + "/?team=notre-dame");
  await r.page.waitForFunction(function () { var h = document.getElementById("storyHost"); return h && !h.hidden; }, null, { timeout: 12000 }).catch(function () {});
  var back = await r.page.evaluate(function () { return { hash: location.hash, y: Math.round(scrollY), news: !document.getElementById("screenNews").hidden }; });
  var rs = await sheet(r.page);
  ok(back.hash === "#news" && back.news, "five minutes later, the launch opens on News, not Home (" + back.hash + ")");
  ok(Math.abs(back.y - y) < 40, "at the same place on the page (" + back.y + " for " + y + ")");
  ok(rs.open && rs.href === row, "with the story's preview open again");
  await r.page.keyboard.press("Escape");
  await r.page.waitForTimeout(100);
  ok(await r.page.evaluate(function (h) { var a = document.activeElement; return !!(a && a.matches && a.matches("a.nw-row") && a.getAttribute("href") === h); }, row),
     "and closing it puts focus on that story in the list (Codex, #329)");
  await r.ctx.close();

  var cases = [
    ["an hour later, it opens on Home as always", { team: "notre-dame", hash: "#news", y: y, story: row, at: now - 60 * 60e3 }, "/?team=notre-dame"],
    ["another team's place is not this team's", { team: "ohio-state", hash: "#news", y: y, story: row, at: now - 60e3 }, "/?team=notre-dame"],
    ["a link to somewhere in particular wins over it", { team: "notre-dame", hash: "#news", y: y, story: row, at: now - 60e3 }, "/?team=notre-dame#roster"]
  ];
  for (var c of cases) {
    var o = await open({ place: c[1] });
    await o.page.goto(base + c[2]);
    await o.page.waitForSelector("#screenHead", { timeout: 12000 }).catch(function () {});
    await o.page.waitForTimeout(1500);
    var st = await o.page.evaluate(function () { var h = document.getElementById("storyHost"); return { hash: location.hash, story: !!(h && !h.hidden) }; });
    var want = /#roster/.test(c[2]) ? /^#roster/ : /^(#home)?$/;
    ok(want.test(st.hash) && !st.story, c[0] + " (" + (st.hash || "no hash") + ")");
    await o.ctx.close();
  }

  await browser.close(); server.close();
  if (failures) { console.log(failures + " check(s) FAILED"); process.exit(1); }
  console.log("A story always has a way back to Suite.");
})().catch(function (e) { console.error(e); process.exit(1); });
