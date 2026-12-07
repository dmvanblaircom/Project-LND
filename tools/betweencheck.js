#!/usr/bin/env node
/* Between games (David, 2026-12-07): what Game and Home say while nothing
   is listed to come - awaiting selection, in the Playoff with the next
   round not set, a bowl just announced, out, a bowl played, champion - and
   the TBD opponent named from the bracket. Pure: TeamOS.season.between,
   TeamOS.bracket.next / opponentFor, and Suite.game's line, on a synthetic
   12-team field (seed n is "Team n", id 100+n; we are the 1 seed).

   Usage:  node tools/betweencheck.js */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");
var root = path.join(__dirname, "..");
var noop = function () {};
var ctx = vm.createContext({ console: console, Date: Date, addEventListener: noop, removeEventListener: noop, matchMedia: function () { return { matches: false, addEventListener: noop }; },
  document: { addEventListener: noop, removeEventListener: noop, querySelector: function () { return null; }, querySelectorAll: function () { return []; } } });
ctx.window = ctx;
["leagues/college-football.js", "teamos/game.js", "teamos/season.js", "teamos/bracket.js", "suite/ui.js", "suite/game.js"].forEach(function (f) {
  vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f });
});
var SE = ctx.TeamOS.season, BR = ctx.TeamOS.bracket, LINE = ctx.Suite.game.betweenLine, FORMAT = ctx.LEAGUE_PLAYOFF;
var failures = 0;
function ok(c, what) { console.log((c ? "  ok   " : "  FAIL ") + what); if (!c) failures++; }
function eq(a, b, what) { ok(a === b, what + " (" + JSON.stringify(a) + ")"); }

var ME = "101";
var seeds = [];
for (var n = 1; n <= 12; n++) seeds.push({ seed: n, providerId: String(100 + n), name: "Team " + n, abbr: "T" + n, record: "11-1" });
function side(n, score) { return { providerId: String(100 + n), name: "Team " + n, abbr: "T" + n, score: score == null ? null : String(score) }; }
function lg(id, round, bowl, home, away, state, date) {
  return { id: id, date: date || "2026-12-20T20:00:00Z", timeSet: true, state: state || "pre", status: state === "post" ? "final" : "scheduled",
           stage: { kind: "playoff", round: round, bowl: bowl || null, last: round === "National Championship" }, home: home, away: away };
}
function bracket(games) { return BR.build(seeds, games, FORMAT, ME); }

// ---- the season's phase: in, though our own schedule lists nothing ----
function g(o) { return Object.assign({ id: String(Math.random()), state: "post", status: "final", date: "2026-11-28T19:30:00Z", usRecord: "11-1" }, o); }
var regular = [g({ date: "2026-09-05T19:30:00Z" }), g({})];
var now = new Date("2026-12-08T15:00:00Z");
eq(SE.phase({ games: regular, selected: true, entered: true, now: now }).state, "postseason",
   "selected, and the board or the seeds have us: postseason, not \"not selected\"");
var notIn = SE.phase({ games: regular, selected: true, now: now });
ok(notIn.state === "complete" && notIn.ended === "not-selected", "selected, and nothing has us: not selected (" + notIn.state + "/" + notIn.ended + ")");
eq(SE.phase({ games: regular, now: now }).state, "awaiting-postseason", "selection not known yet: awaiting");

// ---- awaiting: over the bowl line, or under it ----
var aw = SE.phase({ games: regular, now: now });
var sel = { start: "2026-12-06T17:00:00Z", live: false };
var b1 = SE.between({ phase: aw, selection: sel, bowlWins: FORMAT.bowlWins });
eq(b1.kind, "awaiting", "11-1, before selection: awaiting");
ok(/^Awaiting bowl & Playoff selection · \w+, \w+ \d+$/.test(LINE(b1)), "it says so, with the day (" + LINE(b1) + ")");
var under = SE.phase({ games: [g({ usRecord: "4-8" })], now: now });
var b2 = SE.between({ phase: under, selection: sel, bowlWins: FORMAT.bowlWins });
eq(LINE(b2), "Season complete · 4–8", "4-8 is under the bowl line: season complete");
eq(LINE(SE.between({ phase: SE.phase({ games: [g({ usRecord: "6-6" })], now: now }), bowlWins: FORMAT.bowlWins })), "Awaiting bowl & Playoff selection",
   "6-6 is bowl eligible: awaiting, no day when the calendar has none");

// ---- in the Playoff, the next round not set ----
var post = SE.phase({ games: regular, selected: true, entered: true, now: now });
var nx = BR.next(bracket([]));
ok(nx && nx.round === "Quarterfinal" && !nx.opp && nx.from && nx.from.a === "Team 8" && nx.from.b === "Team 9",
   "the 1 seed's next: the Quarterfinal, against the 8/9 winner");
eq(LINE(SE.between({ phase: post, next: nx })), "CFP Quarterfinal · vs winner of Team 8–Team 9", "its line");
var fr = lg("fr1", "First Round", null, side(8, 30), side(9, 20), "post");
nx = BR.next(bracket([fr]));
ok(nx && nx.opp && nx.opp.name === "Team 8", "once 8 beats 9, the opponent is Team 8 (" + (nx && nx.opp && nx.opp.name) + ")");
var qf = lg("qf1", "Quarterfinal", "Rose Bowl", side(1), side(8), "pre", "2027-01-01T21:00:00Z");
nx = BR.next(bracket([fr, qf]));
var line = LINE(SE.between({ phase: post, next: nx }));
ok(/^CFP Quarterfinal · Rose Bowl · vs Team 8 · \w+, \w+ \d+$/.test(line), "listed on the board: round, bowl, opponent and day (" + line + ")");
// we won the Rose Bowl; the other semifinal side is the Sugar Bowl's, whose 5/12 side is not decided
var qfWon = lg("qf1", "Quarterfinal", "Rose Bowl", side(1, 35), side(8, 14), "post", "2027-01-01T21:00:00Z");
var qf2 = lg("qf2", "Quarterfinal", "Sugar Bowl", side(4), null, "pre", "2027-01-01T01:00:00Z");
nx = BR.next(bracket([fr, qfWon, qf2]));
eq(LINE(SE.between({ phase: post, next: nx })), "CFP Semifinal · vs winner of Sugar Bowl (Team 4–TBD)",
   "a semifinal against a quarterfinal not decided: \"winner of Sugar Bowl (Team 4–TBD)\"");

// ---- a TBD opponent on our own schedule, named from the bracket ----
var tbd = { id: "qf1", oppName: "TBD", oppProviderId: null, stage: { kind: "playoff", round: "Quarterfinal", bowl: "Rose Bowl" } };
ok(BR.undecided(tbd), "a playoff game against TBD is undecided");
ok(!BR.undecided({ oppName: "Team 8", oppProviderId: "108", stage: tbd.stage }), "one with a named opponent is not");
var o = BR.opponentFor(bracket([lg("qf1", "Quarterfinal", "Rose Bowl", side(1), { providerId: null, name: "TBD" })]), tbd);
ok(o && o.from && o.from.a === "Team 8" && o.from.b === "Team 9" && o.from.aAbbr === "T8", "before the 8/9 game: who could be it");
eq(ctx.Suite.game.winnerOf(o.from), "winner of Team 8–Team 9", "named as the winner of that game");
o = BR.opponentFor(bracket([fr, lg("qf1", "Quarterfinal", "Rose Bowl", side(1), { providerId: null, name: "TBD" })]), tbd);
ok(o && o.opp && o.opp.name === "Team 8", "after it: the team itself");
eq(ctx.Suite.ui.initials("Winner of Team 8–Team 9", "T8/T9"), "TBD", "the mark of a pair of possible opponents says TBD");

// ---- a bowl just announced, not on our schedule yet ----
var bowlBoard = { id: "b1", date: "2026-12-27T20:00:00Z", timeSet: true, state: "pre", mine: true,
  stage: { kind: "bowl", bowl: "Pinstripe Bowl", last: true },
  home: { providerId: ME, name: "Us" }, away: { providerId: "77", name: "Rutgers" } };
var bb = SE.between({ phase: post, next: null, board: bowlBoard, teamId: ME });
ok(/^Pinstripe Bowl · vs Rutgers · \w+, \w+ \d+$/.test(LINE(bb)), "a bowl from the board: bowl, opponent, day (" + LINE(bb) + ")");
eq(LINE(SE.between({ phase: post })), "Next game to be announced", "in, and nothing more known");

// ---- the board: our next game on it, by the season's own rule ----
var bnow = new Date("2026-12-20T12:00:00Z");
ok(SE.onBoard([bowlBoard], bnow) === bowlBoard, "our bowl still to come is on the board");
var postponed = Object.assign({}, bowlBoard, { state: "post", status: "postponed" });
ok(SE.onBoard([postponed], bnow) === postponed, "a postponed bowl, dated ahead, still counts (Codex, #313)");
ok(SE.onBoard([Object.assign({}, bowlBoard, { state: "post", status: "final" })], bnow) === null, "a played one does not");
ok(SE.onBoard([Object.assign({}, bowlBoard, { status: "canceled", state: "post" })], bnow) === null, "nor a canceled one");
ok(SE.onBoard([Object.assign({}, bowlBoard, { mine: false })], bnow) === null, "nor someone else's");

// ---- after: out, a bowl played, champion, not picked ----
function ended(last) { return SE.phase({ games: regular.concat([last]), now: new Date("2027-01-03T12:00:00Z") }); }
eq(LINE(SE.between({ phase: ended(g({ date: "2027-01-01T21:00:00Z", postseason: true, won: false, stage: { kind: "playoff", round: "Quarterfinal", bowl: "Rose Bowl", last: false } })) })),
   "Season over · Lost in the CFP Quarterfinal", "lost in the Playoff");
eq(LINE(SE.between({ phase: ended(g({ date: "2026-12-27T21:00:00Z", postseason: true, won: true, stage: { kind: "bowl", bowl: "Pinstripe Bowl", last: true } })) })),
   "Season complete · Won the Pinstripe Bowl", "won a bowl");
eq(LINE(SE.between({ phase: ended(g({ date: "2026-12-27T21:00:00Z", postseason: true, won: false, stage: { kind: "bowl", bowl: "Pinstripe Bowl", last: true } })) })),
   "Season complete · Lost the Pinstripe Bowl", "lost a bowl");
eq(LINE(SE.between({ phase: ended(g({ date: "2027-01-19T01:00:00Z", postseason: true, won: true, stage: { kind: "playoff", round: "National Championship", bowl: null, last: true } })) })),
   "National champions", "won the title");
eq(LINE(SE.between({ phase: notIn })), "Season complete · 11–1", "not picked (or declined): season complete with the record");
ok(SE.between({ phase: SE.phase({ games: [g({ state: "pre", status: "scheduled", date: "2026-12-12T19:30:00Z" })], now: now }) }) === null,
   "in season: nothing to say");

console.log("");
if (failures) { console.log(failures + " check(s) FAILED"); process.exit(1); }
console.log("between games, Suite says where the season stands");
