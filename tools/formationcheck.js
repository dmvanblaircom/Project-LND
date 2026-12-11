#!/usr/bin/env node
/* Every formation in leagues/college-football-formations.js is legal,
   recognizable football (David, 2026-12-11: "Football accuracy is a
   requirement, not a visual detail").

   Offense: eleven spots; seven on the line of scrimmage, the rest off it;
   the five interior linemen on the line, adjacent and ineligible (no one
   between them); an eligible receiver at each end of the line; exactly one
   passer, behind the center; nobody on the defense's side.
   Defense: eleven spots, all on the defense's side of the ball.
   Both: no two spots on top of each other, every fill named.

   Usage:  node tools/formationcheck.js */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");
var root = path.join(__dirname, "..");
var ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root, "leagues/college-football-formations.js"), "utf8"), ctx);
var F = ctx.LEAGUE_FORMATIONS;
var failures = 0, count = 0;
function ok(c, msg) { count++; if (!c) failures++; console.log((c ? "  ok   " : "  FAIL ") + msg); }
var OL = ["lt", "lg", "c", "rg", "rt"];

Object.keys(F).filter(function (k) { return k !== "league"; }).forEach(function (k) {
  var f = F[k], s = f.spots;
  console.log(k + " (" + f.label + ")");
  ok(s.length === 11, "eleven players (" + s.length + ")");
  ok(s.every(function (p) { return p.fill && p.fill.length && p.tag; }), "every spot has a tag and the chart spot that fills it");
  // a quarterback under center stands right behind the center: that is no clash
  function underCenter(p, q) { return (p.passer && q.id === "c" || q.passer && p.id === "c") && Math.abs(p.y - q.y) >= 0.6; }
  var clash = s.filter(function (p, i) { return s.some(function (q, j) { return j < i && Math.abs(p.x - q.x) < 0.9 && Math.abs(p.y - q.y) < 0.9 && !underCenter(p, q); }); });
  ok(!clash.length, "no two players on top of each other" + (clash.length ? " (" + clash.map(function (p) { return p.id; }) + ")" : ""));
  ok(["middle", "left-hash"].indexOf(f.ball) >= 0, "the ball is placed (" + f.ball + ")");
  if (f.unit === "offense") {
    var on = s.filter(function (p) { return p.line; }), off = s.filter(function (p) { return !p.line; });
    ok(on.length === 7, "seven on the line of scrimmage (" + on.length + ")");
    ok(on.every(function (p) { return p.y === -0.5; }) && off.every(function (p) { return p.y <= -1.2; }), "on the line means at the line; off it means a yard or more back");
    var ol = OL.map(function (id) { return s.filter(function (p) { return p.id === id; })[0]; });
    ok(ol.every(Boolean) && ol.every(function (p) { return p.line && !p.elig; }), "five interior linemen, on the line, ineligible");
    ok(ol.every(function (p, i) { return !i || p.x > ol[i - 1].x; }) && ol[2].x === 0, "left to right LT LG C RG RT, the center on the ball");
    var between = s.filter(function (p) { return OL.indexOf(p.id) < 0 && p.line && p.x > ol[0].x && p.x < ol[4].x; });
    ok(!between.length, "nobody on the line between the tackles but the five");
    var sorted = on.slice().sort(function (a, b) { return a.x - b.x; });
    ok(sorted[0].elig && sorted[sorted.length - 1].elig, "an eligible end at each end of the line (" + sorted[0].id + ", " + sorted[sorted.length - 1].id + ")");
    var gaps = ol.slice(1).map(function (p, i) { return p.x - ol[i].x; });
    ok(gaps.every(function (g) { return g >= 1.4 && g <= 2.2; }), "line splits of a lineman's width plus two to three feet (" + gaps.join(", ") + " yd)");
    var passer = s.filter(function (p) { return p.passer; });
    ok(passer.length === 1 && passer[0].x === 0 && passer[0].y < -0.5, "one quarterback, behind the center");
    ok(s.every(function (p) { return p.y < 0; }), "nobody on the defense's side");
    ok(s.every(function (p) { return Math.abs(p.x) <= 24; }), "everyone inside the field (a sideline is 26.7 yards from the middle)");
  } else {
    ok(s.every(function (p) { return p.y >= 1; }), "everyone on the defense's side, a yard or more off the ball");
    var down = s.filter(function (p) { return p.y === 1; });
    ok(down.length >= 3 && down.length <= 5, "three to five down linemen (" + down.length + ")");
    ok(s.every(function (p) { var fx = p.x + (f.ball === "left-hash" ? -6.67 : 0); return Math.abs(fx) <= 25; }), "everyone inside the field");
  }
});
console.log("\n" + count + " checks; " + failures + " failures: every formation is legal football");
if (failures) process.exitCode = 1;
