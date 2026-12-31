#!/usr/bin/env node
/* TeamOS.depthField on Notre Dame's real chart (David, 2026-12-11): each
   unit placed in the structure its configuration names, every spot with
   its player, every first-team spot on the field; the receivers where the
   configuration puts them; and a chart that no longer fits its structure
   (a fullback added, the tight end gone) drawn as cards, never as a wrong
   picture.

   Usage:  node tools/depthfieldcheck.js */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");
var root = path.join(__dirname, "..");
var ctx = vm.createContext({ console: console });
["teams/notre-dame.js", "leagues/college-football-formations.js", "teamos/depthfield.js"].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f });
});
var DF = ctx.TeamOS.depthField, F = ctx.LEAGUE_FORMATIONS, CFG = ctx.TEAM_CONFIG;
var chart = JSON.parse(fs.readFileSync(path.join(root, "data/notre-dame/depth.json"), "utf8"));
var failures = 0;
function ok(c, what) { console.log((c ? "  ok   " : "  FAIL ") + what); if (!c) failures++; }
function unitOf(name) {
  var u = chart.units.filter(function (x) { return x.unit === name; })[0];
  return { unit: u.unit, key: u.unit.toLowerCase().replace(/[^a-z]/g, ""), slots: JSON.parse(JSON.stringify(u.slots)) };
}
function at(placed, id) { return placed.people.filter(function (p) { return p.spot.id === id; })[0]; }

var off = DF.unit(CFG, F, unitOf("Offense")), def = DF.unit(CFG, F, unitOf("Defense"));
ok(off && off.id === "spread-11" && off.people.length === 11, "the offense is drawn in 11 personnel, eleven players");
ok(def && def.id === "4-2-5" && def.people.length === 11, "the defense is drawn in the 4-2-5, eleven players");
ok(off && off.people.every(function (p) { return p.starters.length; }) && def && def.people.every(function (p) { return p.starters.length; }), "every spot has its first team");
if (off) {
  var nm = function (id) { return at(off, id).starters.map(function (x) { return x.name; }).join(" or "); };
  // the receivers in the order ND's chart lists them, left to right: no
  // role it does not publish (David, 2026-12-11)
  // read from this week's chart, never by name: the depth chart moves
  var wr = function (n) {
    return unitOf("Offense").slots.filter(function (s) { return s.label === "WR" && s.ordinal === n; })[0]
      .levels[0].players.map(function (x) { return x.name; }).join(" or ");
  };
  ok(nm("x") === wr(1) && nm("slot") === wr(2) && nm("z") === wr(3),
     "the receivers in the chart's own order: " + nm("x") + ", " + nm("slot") + ", " + nm("z"));
  ok(!CFG.depthField.offense.map, "and no placement the school does not publish");
  ok(/Flanagan/.test(nm("te")) && at(off, "te").starters.length === 2, "the tight end's co-starters both kept (" + nm("te") + ")");
  ok(at(off, "lt").backups.length >= 1, "backups kept by level");
}
if (def) ok(/Shuler/.test(at(def, "s-b").starters[0].name) && /Johnson/.test(at(def, "s-f").starters[0].name), "the boundary and field safeties from the chart's BOUND and FIELD");
ok(DF.unit(CFG, F, unitOf("Special Teams")) === null, "special teams: no structure, so the list");

// a chart that no longer fits: never a wrong picture
var noTe = unitOf("Offense");
noTe.slots = noTe.slots.filter(function (s) { return s.label !== "TE"; });
ok(DF.unit(CFG, F, noTe) === null && DF.check(F["spread-11"], noTe.slots, CFG.depthField.offense.map).missing.indexOf("te") > -1,
   "the tight end gone: the offense falls back to its cards");
var fb = unitOf("Offense");
fb.slots.push({ label: "FB", ordinal: 1, levels: [{ level: 1, players: [{ no: "44", name: "A Fullback" }] }] });
ok(DF.unit(CFG, F, fb) === null && DF.check(F["spread-11"], fb.slots, CFG.depthField.offense.map).unplaced.indexOf("FB#1") > -1,
   "a fullback added: no place for him on the field, so the cards");
ok(DF.unit({ team: {} }, F, unitOf("Offense")) === null, "a team without a configuration: the cards");
ok(DF.unit({ depthField: { offense: { formation: "4-2-5" } } }, F, unitOf("Offense")) === null, "a defensive structure named for the offense: the cards");

console.log("");
if (failures) { console.log(failures + " check(s) FAILED"); process.exit(1); }
console.log("the depth chart is drawn on the field only where it fits");
