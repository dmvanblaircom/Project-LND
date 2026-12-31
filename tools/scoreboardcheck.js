#!/usr/bin/env node
/* The scoreboard component (suite/scoreboard.js), unit checks on two edges
   Codex found on #239:
   - a final whose score the source left out is never read out as 0-0;
   - a stage given no zone still gets its day or night lighting, from the
     venue's state, then the team's own zone.

   Usage:  node tools/scoreboardcheck.js */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");
var root = path.join(__dirname, "..");
function read(p) { return fs.readFileSync(path.join(root, p), "utf8"); }
var failures = 0;
function ok(c, what) { console.log((c ? "  ok   " : "  FAIL ") + what); if (!c) failures++; }

var ctx = vm.createContext({ console: console, Intl: Intl, Date: Date });
["teams/notre-dame.js", "teamos/team.js", "teamos/identity.js", "teamos/espn.js", "teamos/game.js"].forEach(function (f) { vm.runInContext(read(f), ctx, { filename: f }); });
ctx.document = { addEventListener: function () {}, fonts: null };
ctx.window = { addEventListener: function () {} };
["suite/ui.js", "suite/schedule.js", "suite/prospects.js", "leagues/college-football-art.js", "teamos/art.js", "suite/home.js", "suite/scoreboard.js"].forEach(function (f) { vm.runInContext(read(f), ctx, { filename: f }); });
var SB = ctx.Suite.scoreboard;

function game(o) {
  return Object.assign({ id: "1", status: "final", state: "post", hasStarted: true, oppName: "Navy", oppAbbr: "NAVY",
                         home: true, timeSet: true, date: "2026-10-31T16:00:00Z", us: 49, them: 10 }, o || {});
}
function label(html) { var m = /aria-label="([^"]*)"/.exec(html); return m ? m[1] : ""; }
var team = { name: "Notre Dame", abbr: "ND", markUrl: null, timeZone: "America/New_York" };

console.log("what a screen reader hears");
ok(/Final\. Notre Dame 49, Navy 10\./.test(label(SB.board({ team: team, game: game() }))), "a final with its score reads the score");
var noScore = label(SB.board({ team: team, game: game({ us: null, them: null }) }));
ok(/^Final\. Notre Dame versus Navy\.$/.test(noScore) && !/\b0\b/.test(noScore), "a final with no score reads no score, never 0-0 (" + noScore + ")");
var half = label(SB.board({ team: team, game: game({ us: 21, them: "" }) }));
ok(!/\b0\b/.test(half) && !/21/.test(half), "one score missing: neither is read out (" + half + ")");

// Codex review, 2026-11-09: the label says what the board shows.
var halfL = label(SB.board({ team: team, game: game({ status: "live", state: "in", period: 2, clock: "0:00", detail: "Halftime", us: 14, them: 7 }) }));
ok(/^Live\. Halftime\. Notre Dame 14, Navy 7\.$/.test(halfL), "halftime reads Halftime, not '2nd quarter, 0:00' (" + halfL + ")");
var otL = label(SB.board({ team: team, game: game({ status: "live", state: "in", period: 5, clock: "", us: 24, them: 24 }) }));
ok(/^Live\. Overtime\. /.test(otL) && !/quarter/.test(otL), "overtime reads Overtime, never 'OT quarter' (" + otL + ")");
var ot2 = label(SB.board({ team: team, game: game({ status: "live", state: "in", period: 6, clock: "", us: 31, them: 31 }) }));
ok(/^Live\. Overtime 2\. /.test(ot2), "double overtime: Overtime 2 (" + ot2 + ")");
var liveNone = SB.board({ team: team, game: game({ status: "live", state: "in", period: 1, clock: "15:00", us: null, them: null }) });
ok(/Notre Dame 0, Navy 0\./.test(label(liveNone)) && /sb-n">0</.test(liveNone), "a live game with no score yet: the board shows 0-0 and the label says 0-0, the same");
var soon = new Date("2026-11-14T17:00:00Z"), now1 = new Date(soon.getTime() - (864e5 + 36e5 + 6e4));
var cdL = (/class="sb-cd[^"]*" aria-label="([^"]*)"/.exec(SB.board({ team: team, game: game({ status: "pre", state: "pre", hasStarted: false, date: soon.toISOString(), us: null, them: null }), now: now1 })) || [])[1];
ok(cdL === "Kickoff in 1 day, 1 hour, 1 minute", "one day, one hour, one minute: singular, as the cells show (" + cdL + ")");
var noDate = label(SB.board({ team: team, game: game({ status: "pre", state: "pre", hasStarted: false, date: "", us: null, them: null }) }));
ok(!/, ,|, \./.test(noDate) && /^Next game: Notre Dame versus Navy\.$/.test(noDate), "no date: no empty parts read out (" + noDate + ")");
var tie = SB.board({ team: team, game: game({ us: -1, them: 3 }) });
ok(!/is-winner|is-loser/.test(tie), "a sentinel negative score is never styled as a result, as on Home and Game");

console.log("the stage's light, without a zone given");
function art(g, t, opts) { var m = /class="stage [^"]*"/.exec(SB.stage({ team: t || team, game: g }, opts || { variant: "home" })); return m ? m[0] : ""; }
ok(/art-night/.test(art(game({ status: "pre", state: "pre", hasStarted: false, date: "2026-11-15T00:30:00Z", venueState: "IN" })) ),
   "7:30 PM kickoff in Indiana, no zone passed: night, from the venue's state");
ok(/art-day/.test(art(game({ status: "pre", state: "pre", hasStarted: false, date: "2026-11-14T17:00:00Z", venueState: "IN" }))),
   "noon kickoff in Indiana: day");
ok(/art-night/.test(art(game({ status: "pre", state: "pre", hasStarted: false, date: "2026-11-15T00:30:00Z" }))),
   "no venue state: the team's own zone decides (7:30 PM Eastern, night)");
ok(/art-day/.test(art(game({ status: "pre", state: "pre", hasStarted: false, date: "2026-11-15T00:30:00Z", venueState: "CA" }))),
   "4:30 PM in California is day, whatever the team's own zone");
ok(/art-day/.test(art(game({ status: "pre", state: "pre", hasStarted: false, date: "2026-11-15T00:30:00Z" }), team, { variant: "home", zone: "America/Los_Angeles" })),
   "a zone the caller gives wins");
ok(/art-day/.test(art(game({ status: "pre", state: "pre", hasStarted: false, date: "2026-11-14T20:59:00Z", venueState: "IN" }))),
   "3:59 PM in Indiana is still day");
ok(!/art-(day|night)/.test(art(game({ status: "pre", state: "pre", hasStarted: false, timeSet: false }))), "no kickoff time: no atmosphere");

console.log("");
console.log("the end of the game, before it is final (brief §4.2)");
var G = ctx.TeamOS.game;
ok(G.endOfGame({ status: "live", period: 4, clock: "0:00", us: 27, them: 24 }), "4th quarter at 0:00, score not tied: the end of the game");
ok(!G.endOfGame({ status: "live", period: 4, clock: "0:00", us: 24, them: 24 }), "tied at 0:00: overtime is coming, not an end");
ok(!G.endOfGame({ status: "live", period: 5, clock: "0:00", us: 31, them: 24 }), "overtime has no clock: its 0:00 says nothing");
ok(!G.endOfGame({ status: "live", period: 4, clock: "0:12", us: 27, them: 24 }), "time left: still live");
ok(!G.endOfGame({ status: "final", period: 4, clock: "0:00", us: 27, them: 24 }), "final is final, not the end of the game");
var endB = SB.board({ team: team, game: game({ status: "live", state: "in", period: 4, clock: "0:00", us: 27, them: 24 }) });
ok(/End of game/.test(endB) && !/live-pill/.test(endB) && !/is-winner/.test(endB), "the board says End of game - not LIVE, and no winner yet");
ok(/^End of game, not yet final\./.test(label(endB)), "and the screen reader hears that it is not yet final");
var ot = SB.board({ team: team, game: game({ status: "live", state: "in", period: 6, clock: "0:00", us: 31, them: 31 }) });
ok(/2OT/.test(ot) && !/sb-clock/.test(ot), "double overtime is named, with no clock");
console.log("the countdown grows as the kickoff nears (brief §4.1)");
ok(typeof SB.tick === "function", "a board on screen can be ticked");
var t0 = new Date("2026-10-27T16:00:00Z");
function near(ms) { return SB.nearness({ date: new Date(t0.getTime() + ms).toISOString(), timeSet: true }, t0); }
ok(near(4 * 864e5) === "far" && near(864e5 + 2 * 36e5) === "eve" && near(5 * 36e5) === "day" && near(75 * 6e4) === "near",
   "days away: a line; tomorrow; game day; the last two hours");
ok(SB.nearness({ date: t0.toISOString(), timeSet: false }, t0) === null, "no kickoff time: no countdown");
// never "0 min", never nothing while the kickoff is late (David, 2026-12-19)
ok(near(30e3) === "now" && near(-10 * 6e4) === "now" && near(-29 * 6e4) === "now",
   "the last minute, and the minutes after the kickoff time until it starts: now");
ok(near(-31 * 6e4) === null, "half an hour past it, not started: no countdown");
function cdOf(ms) {
  var g = game({ status: "pre", state: "pre", hasStarted: false, date: new Date(t0.getTime() + ms).toISOString(), us: null, them: null });
  return SB.board({ team: team, game: g, now: t0 });
}
var any = cdOf(30e3);
ok(/sb-cd-now" aria-label="Kickoff any minute"><span class="sb-cd-k"[^>]*>Kickoff<\/span><span class="sb-cd-n"[^>]*>Any minute</.test(any),
   "30 seconds out: KICKOFF / ANY MINUTE, not 0 MIN");
ok(/>Any minute</.test(cdOf(-5 * 6e4)), "five minutes past the kickoff time, not yet live: still ANY MINUTE");
ok(/>2 min</.test(cdOf(90e3)) && !/>0 min</.test(cdOf(61e3)), "minutes round up: 90 seconds out is 2 min, never 0 min");
ok(/pill-next"><span>Game day</.test(SB.stage({ team: team, game: game({ status: "pre", state: "pre", hasStarted: false, date: new Date(t0.getTime() - 5 * 6e4).toISOString(), us: null, them: null }), now: t0 })),
   "and the badge still says Game day");

console.log("the bowl or Playoff round the game is (David, 2026-12-12)");
var bowlG = game({ status: "scheduled", state: "pre", hasStarted: false, neutral: true, home: false, us: null, them: null,
                   stage: { kind: "bowl", round: null, bowl: "ReliaQuest Bowl", last: true, text: "ReliaQuest Bowl" } });
ok(SB.eventName(bowlG) === "ReliaQuest Bowl", "a bowl reads its name");
ok(SB.eventName(game({ stage: { kind: "playoff", round: "Quarterfinal", bowl: "Orange Bowl" } })) === "CFP Quarterfinal \u00B7 Orange Bowl", "a Playoff bowl reads its round and bowl");
ok(SB.eventName(game({ stage: { kind: "playoff", round: "First Round", bowl: null } })) === "CFP First Round", "a campus first-round game reads its round");
ok(SB.eventName(game({ stage: { kind: "other", text: "Week 0 Game" } })) === "" && SB.eventName(game()) === "", "any other game reads nothing");
var bowlStage = SB.stage({ team: team, game: bowlG, now: t0 });
ok(/<p class="stage-event">ReliaQuest Bowl<\/p>/.test(bowlStage), "Home's stage names the bowl over the board");
ok(/^ReliaQuest Bowl\. /.test(label(SB.board({ team: team, game: bowlG }))), "and a screen reader hears it first");
ok(!/stage-event/.test(SB.stage({ team: team, game: game(), now: t0 })), "a regular-season game has no such line");
ok(/<div class="sb-words"><p class="sb-name">/.test(bowlStage), "the name and record are one group, for their shade");

if (failures) { console.log(failures + " check(s) FAILED"); process.exit(1); }
console.log("the scoreboard reads only what it was given, and lights by the venue's clock");
