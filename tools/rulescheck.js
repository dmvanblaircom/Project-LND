#!/usr/bin/env node
/* Season Outlook and screen freshness: the two Home rules that are not
   about a single game (decision 0024 §12, §13). Both are pure TeamOS
   functions; this runs them directly.

   Usage:  node tools/rulescheck.js      (exit 1 on any failure) */
"use strict";
var fs = require("fs"), path = require("path"), vm = require("vm");
var root = path.join(__dirname, "..");
function read(p) { return fs.readFileSync(path.join(root, p), "utf8"); }
var failures = 0;
function ok(cond, what) {
  if (cond) { console.log("  ok   " + what); return; }
  failures++; console.log("  FAIL " + what);
}
function eq(a, b, what) {
  var same = JSON.stringify(a) === JSON.stringify(b);
  ok(same, what + " = " + JSON.stringify(b) + (same ? "" : " (got " + JSON.stringify(a) + ")"));
}
function uncomment(t) { return t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""); }

var ctx = vm.createContext({ Date: Date });
["teamos/outlook.js", "teamos/freshness.js", "teamos/weather.js"].forEach(function (f) { vm.runInContext(read(f), ctx, { filename: f }); });
var O = ctx.TeamOS.outlook, F = ctx.TeamOS.freshness, W = ctx.TeamOS.weather;

["teamos/outlook.js", "teamos/freshness.js"].forEach(function (f) {
  var s = uncomment(read(f));
  ok(!/\bfetch\s*\(|\b(document|window|localStorage)\b/.test(s), f + " is pure");
  ok(!/espn|kalshi|notre|irish|ohio|buckeye/i.test(s), f + " names no provider and no team");
});

console.log("Season Outlook (0024 §12)");
function keys(ms) { return ms.map(function (m) { return m.key; }); }
eq(keys(O.metrics({ playoff: { value: 84 }, title: { value: 12 } })), ["playoff", "title"], "two markets: both, playoff first");
eq(keys(O.metrics({ playoff: { value: 84 }, title: null })), ["playoff"], "one market: that one alone - no 'No market' card");
eq(keys(O.metrics({ playoff: null, title: { value: 3 } })), ["title"], "either one can stand alone");
eq(O.metrics({ playoff: null, title: null }), [], "no market: nothing, so the section hides");
eq(O.metrics({}), [], "no markets object: nothing");
eq(O.metrics({ playoff: { value: "n/a" }, title: { value: 140 } }), [], "a value that is not a percentage is not shown, never guessed");
eq(O.metrics({ playoff: { value: 0 } }).length, 1, "0% is a real value");
var m = O.metrics({ playoff: { value: 84, previous: 82.5, asOf: "2026-09-24T12:00:00Z", cached: true } })[0];
eq([m.label, m.value, m.change, m.stale, m.asOf], ["Playoff", 84, 1.5, true, "2026-09-24T12:00:00Z"],
   "a cached value is kept, with its change, and marked stale with its as-of time");

console.log("freshness (0024 §13)");
var NOW = Date.parse("2026-09-24T12:00:00Z"), MIN = 60 * 1000;
function src(key, agoMin, extra) { return Object.assign({ key: key, fetchedAt: NOW - agoMin * MIN, maxAgeMs: 30 * MIN }, extra || {}); }
eq(F.summary([src("schedule", 5), src("news", 10)], { now: NOW, online: true }).state, "fresh", "everything recent: fresh, and no timestamps");
var st = F.summary([src("schedule", 5), src("news", 42, { cached: true })], { now: NOW, online: true });
eq([st.state, st.keys, st.since], ["stale", ["news"], NOW - 42 * MIN], "a cached source on this screen: stale, since its last refresh");
eq(F.summary([src("schedule", 45)], { now: NOW }).state, "stale", "past its maximum age: stale");
eq(F.summary([src("schedule", 5), src("weather", 0, { optional: true, missing: true })], { now: NOW }).state, "fresh",
   "a missing optional source is omitted, not a warning");
eq(F.summary([src("schedule", 5)], { now: NOW, online: false }).state, "offline", "offline is the network's state");
// The screen decides which sources it passes. Availability is stale but Home does not show it.
var availability = src("availability", 600, { cached: true });
var home = [src("schedule", 5), src("news", 5)], roster = home.concat([availability]);
eq([F.summary(home, { now: NOW }).state, F.summary(roster, { now: NOW }).state], ["fresh", "stale"],
   "a stale source warns only on the screen that shows it - not 'the stalest source anywhere'");
eq(F.summary([], { now: NOW }).state, "fresh", "a screen with no data sources is fresh");

console.log("weather (teamos/weather.js)");
ok(/api\.open-meteo\.com/.test(W.url(41.7, -86.2)) && /timezone=auto/.test(W.url(41.7, -86.2)), "one request, asking for the venue's own zone");
var wx = { timezone: "America/Indiana/Indianapolis", utc_offset_seconds: -4 * 3600,
  hourly: { time: ["2026-10-03T15:00", "2026-10-03T16:00"], temperature_2m: [61.4, 63.6],
            precipitation_probability: [10, 20], wind_speed_10m: [7.4, 9.1], weather_code: [2, 61] },
  current: { time: "2026-10-03T15:15", temperature_2m: 62.2, wind_speed_10m: 8.2, weather_code: 3 } };
eq(JSON.parse(JSON.stringify(W.at(wx, "2026-10-03T19:30:00Z"))),
   { tempF: 64, sky: "rain", rainPct: 20, windMph: 9, zone: "America/Indiana/Indianapolis", at: "2026-10-03T19:30:00Z" },
   "the kickoff hour at the venue (3:30 PM EDT rounds to 4 PM), in plain words");
// Code review, 2026-10-01: the forecast is fetched in October (EDT, -4h), the
// game is after DST ends (EST, -5h). 2:30 PM EST rounds to 3 PM; today's
// offset would have said 4 PM and shown the wrong hour.
var dst = { timezone: "America/New_York", utc_offset_seconds: -4 * 3600,
  hourly: { time: ["2026-11-07T14:00", "2026-11-07T15:00", "2026-11-07T16:00"], temperature_2m: [40, 45, 50],
            precipitation_probability: [0, 0, 0], wind_speed_10m: [5, 5, 5], weather_code: [0, 0, 0] } };
eq(W.at(dst, "2026-11-07T19:30:00Z").tempF, 45, "a kickoff after the clocks change reads the venue's own hour, not today's offset");
eq(W.at(Object.assign({}, dst, { timezone: "Not/AZone" }), "2026-11-07T19:30:00Z").tempF, 50,
   "(an unknown zone falls back to the offset - which is the old answer, an hour out)");
eq((W.at({ timezone: "America/Chicago", hourly: { time: ["2026-11-01T00:00"], temperature_2m: [33] } }, "2026-11-01T05:10:00Z") || {}).tempF, 33,
   "midnight at the venue is hour 00");
// Rain or snow on Game's header (brief §6.2): only what is falling now, at a
// venue open to the sky, during the game, from an answer read in the last
// 45 minutes.
console.log("weather on Game's header (brief §6.2)");
var T0 = Date.parse("2026-10-03T19:30:00Z"), LIVE = { state: "in", indoor: false };
function now(sky) { return Object.assign({}, W.current(wx), { sky: sky }); }
eq(W.current(wx).observed, true, "conditions now say they are observed");
eq(W.effect(now("rain"), LIVE, T0, T0), "rain", "rain now, outdoors, live, just read: rain");
eq([W.effect(now("showers"), LIVE, T0, T0), W.effect(now("drizzle"), LIVE, T0, T0), W.effect(now("thunderstorms"), LIVE, T0, T0)],
   ["rain", "rain", "rain"], "showers, drizzle and thunderstorms fall as rain");
eq([W.effect(now("snow"), LIVE, T0, T0), W.effect(now("snow showers"), LIVE, T0, T0)], ["snow", "snow"], "snow and snow showers as snow");
eq([W.effect(now("overcast"), LIVE, T0, T0), W.effect(now("fog"), LIVE, T0, T0), W.effect(now(""), LIVE, T0, T0)], [null, null, null],
   "clouds, fog or an unknown code: nothing");
eq(W.effect(W.at(wx, "2026-10-03T19:30:00Z"), LIVE, T0, T0), null, "a forecast never rains on the header, even a rainy one");
eq(W.effect(now("rain"), { state: "in", indoor: true }, T0, T0), null, "under a roof: nothing");
eq(W.effect(now("rain"), { state: "in" }, T0, T0), null, "a venue the scoreboard has not ruled out a roof for: nothing");
eq([W.effect(now("rain"), { state: "pre", indoor: false }, T0, T0), W.effect(now("rain"), { state: "post", indoor: false }, T0, T0)], [null, null],
   "before or after the game: nothing");
eq(W.effect(now("rain"), LIVE, T0, T0 + 44 * 60e3), "rain", "read 44 minutes ago: still shown");
eq(W.effect(now("rain"), LIVE, T0, T0 + 46 * 60e3), null, "read 46 minutes ago: stale, nothing");
eq(W.effect(now("rain"), LIVE, null, T0), null, "a kept copy of unknown age (the worker's, offline): nothing (Codex, #302)");
eq([W.effect(now("rain"), LIVE, null, T0), W.effect(null, LIVE, T0, T0), W.effect(now("rain"), null, T0, T0)], [null, null, null],
   "no read time, no weather or no game: nothing");

console.log("geocoding (teamos/weather.js)");
ok(/^https:\/\/geocoding-api\.open-meteo\.com\/v1\/search\?name=South%20Bend&/.test(W.placeUrl("South Bend")), "one search, the name encoded");
var geo = { results: [ { latitude: 50.1, longitude: 8.6, country_code: "DE", admin1: "Hesse" },
                       { latitude: 33.4, longitude: -91.0, country_code: "US", admin1: "Mississippi" },
                       { latitude: 40.4, longitude: -86.9, country_code: "US", admin1: "Indiana" } ] };
eq(W.place(geo, "IN"), { lat: 40.4, lon: -86.9 }, "the hit in the game's state, by its postal code");
eq(W.place(geo, null), { lat: 33.4, lon: -91.0 }, "with no state, the first U.S. hit - never one abroad");
eq(W.place(geo, "OH"), null, "no hit in that state: nothing, never another state's town");
eq(W.place({}, "IN"), null, "no results: nothing");
eq(W.at(wx, "2026-10-09T19:30:00Z"), null, "a kickoff outside the forecast: nothing, never a guess");
eq(W.current(wx).tempF, 62, "current conditions, during a game");
eq(W.current({}), null, "no payload: nothing");
var wsrc = uncomment(read("teamos/weather.js"));
ok(/var STATES = \{[^}]*Ohio[^}]*\};/.test(wsrc), "(the geocoder's state names are a table of U.S. states, Ohio among them)");
ok(!/espn|kalshi|notre|irish|ohio|buckeye/i.test(wsrc.replace(/var STATES = \{[^}]*\};/, "")), "outside that table, names no other provider and no team");

console.log("\n" + (failures ? failures + " check(s) FAILED" : "Season Outlook, freshness and weather say one thing"));
process.exit(failures ? 1 : 0);
