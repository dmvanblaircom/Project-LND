/* TeamOS - the College Football Playoff bracket (David, 2026-12-06:
   "I want to see the playoff bracket somewhere in suite now that CFP seeds
   have been picked"; decision 0051).

   Built from three things, none of them invented:
     seeds    the committee's seeding (TeamOS.espn.cfpSeeds) - no seeds, no
              bracket: nothing is projected before Selection Day
     games    the league's playoff games (TeamOS.espn.playoffGames), each
              with its round; a matchup takes the game its known teams play
     format   the league's pairings (leagues/college-football.js,
              LEAGUE_PLAYOFF) - which seeds meet, and whose winner meets whom

   A side is known when its seed is (the first round, and the top seeds in
   the quarterfinals) or when the game that feeds it has a final score. An
   unknown side says where it comes from ("8/9"), never a guess.

     TeamOS.bracket.build(seeds, games, format, mine) ->
       null, or {
         rounds:   [{ name, matchups: [Matchup] }], in the format's order
         champion: Side | null
         mine:     the selected team's Side in the field, or null
       }
     Matchup: { a: Side|null, b: Side|null, from: [where each unknown side
                comes from: "8/9", or the feeding game's bowl],
                feeds: [the Matchup whose winner fills each side, or null],
                game: LeagueGame|null, winner: "a"|"b"|null }
     Side:    { seed, providerId, name, abbr, record, mine, score }

     TeamOS.bracket.seedOf(seeds, providerId) -> the seed, or null
     TeamOS.bracket.matchupRows(away, home) -> a playoff game's matchup rows
     TeamOS.bracket.byKickoff(matchups) -> a round's matchups by kickoff
     TeamOS.bracket.next(bracket) -> the selected team's next matchup, or null
     TeamOS.bracket.undecided(game) -> a playoff Game whose opponent is TBD
     TeamOS.bracket.opponentFor(bracket, game) -> who an undecided opponent
       will be: { opp: Side } once known, else { from: Feed }, or null
     Feed: { bowl, a, b } - the game that decides a side: its bowl, and the
       names of its two sides (null where that side is not decided either)

   Names no team. */

var TeamOS = TeamOS || {};

TeamOS.bracket = (function () {
  "use strict";

  function seedOf(seeds, id) {
    var s = (seeds || []).filter(function (x) { return x.providerId === String(id); })[0];
    return s ? s.seed : null;
  }

  function build(seeds, games, format, mine) {
    if (!format || !seeds || seeds.length < format.teams) return null;
    var bySeed = {}, me = mine == null ? null : String(mine);
    seeds.forEach(function (s) { bySeed[s.seed] = s; });
    for (var n = 1; n <= format.teams; n++) if (!bySeed[n]) return null;   // a field with a gap is not a field

    function side(seed) {
      var s = bySeed[seed];
      return { seed: s.seed, providerId: s.providerId, name: s.name, abbr: s.abbr, record: s.record, mine: s.providerId === me, score: null };
    }
    function ids(g) { return [g.home && g.home.providerId, g.away && g.away.providerId]; }
    // the game of this round that either known side plays in
    function gameFor(round, a, b) {
      var known = [a, b].filter(Boolean).map(function (x) { return x.providerId; });
      if (!known.length) return null;
      return (games || []).filter(function (g) {
        return g.stage && g.stage.round === round && ids(g).some(function (id) { return known.indexOf(id) >= 0; });
      })[0] || null;
    }
    function scoreFor(g, id) {
      if (!g) return null;
      var s = g.home && g.home.providerId === id ? g.home : g.away && g.away.providerId === id ? g.away : null;
      return s && s.score != null && s.score !== "" ? s.score : null;
    }
    function match(round, a, b, from, feeds) {
      var m = { a: a ? Object.assign({}, a) : null, b: b ? Object.assign({}, b) : null, from: from, feeds: feeds || [null, null], game: null, winner: null, round: round };
      m.game = gameFor(round, m.a, m.b);
      if (m.game && m.game.state !== "pre") {
        if (m.a) m.a.score = scoreFor(m.game, m.a.providerId);
        if (m.b) m.b.score = scoreFor(m.game, m.b.providerId);
      }
      if (m.game && m.game.state === "post" && m.a && m.b && m.a.score != null && m.b.score != null) {
        var x = Number(m.a.score), y = Number(m.b.score);
        if (isFinite(x) && isFinite(y) && x !== y) m.winner = x > y ? "a" : "b";
      }
      return m;
    }
    function won(m) { return m.winner ? Object.assign({}, m[m.winner], { score: null }) : null; }
    function label(m) { return [m.a, m.b].map(function (x, i) { return x ? String(x.seed) : m.from ? m.from[i] : "?"; }).join("/"); }
    // where a later round's side comes from: the bowl that game is played
    // in once it is listed ("Rose Bowl"), else the seeds that can reach it
    function source(m) { return m.game && m.game.stage && m.game.stage.bowl ? m.game.stage.bowl : label(m); }

    var first = format.firstRound.map(function (p) { return match(format.rounds[0], side(p[0]), side(p[1]), null); });
    var quarter = format.quarterfinals.map(function (p) {
      return match(format.rounds[1], side(p[0]), won(first[p[1]]), [String(p[0]), label(first[p[1]])], [null, first[p[1]]]);
    });
    var semi = format.semifinals.map(function (p) {
      return match(format.rounds[2], won(quarter[p[0]]), won(quarter[p[1]]), [source(quarter[p[0]]), source(quarter[p[1]])], [quarter[p[0]], quarter[p[1]]]);
    });
    var final = match(format.rounds[3], won(semi[0]), won(semi[1]), [source(semi[0]), source(semi[1])], [semi[0], semi[1]]);

    var myself = null;
    if (me) seeds.forEach(function (s) { if (s.providerId === me) myself = side(s.seed); });
    return {
      rounds: [{ name: format.rounds[0], matchups: byKickoff(first) }, { name: format.rounds[1], matchups: byKickoff(quarter) },
               { name: format.rounds[2], matchups: byKickoff(semi) }, { name: format.rounds[3], matchups: [final] }],
      champion: won(final),
      mine: myself
    };
  }

  // A playoff game's matchup, side by side (David, 2026-12-06: "make the
  // cards clickable and open up a game info and match up screen"). Each side
  // is what Suite knows of the team - { seed, record, cfpRank, ppg, papg,
  // yardsAllowed, turnoverMargin }, null where it does not - and each row
  // says which side is better where "better" means something (a record does
  // not). Rows with no figure on either side are left out.
  //   matchupRows(away, home) -> [{ key, label, away, home, better: "away"|"home"|null }]
  var ROWS = [
    ["seed", "Seed", "low"], ["record", "Record", null], ["cfpRank", "CFP ranking", "low"],
    ["ppg", "Points per game", "high"], ["papg", "Points allowed per game", "low"],
    ["yardsAllowed", "Yards allowed per game", "low"], ["turnoverMargin", "Turnover margin", "high"]
  ];
  function matchupRows(away, home) {
    away = away || {}; home = home || {};
    return ROWS.map(function (r) {
      var a = away[r[0]], h = home[r[0]], better = null;
      if (r[2] && typeof a === "number" && typeof h === "number" && a !== h)
        better = (r[2] === "low" ? a < h : a > h) ? "away" : "home";
      return { key: r[0], label: r[1], away: a == null ? null : a, home: h == null ? null : h, better: better };
    }).filter(function (r) { return r.away != null || r.home != null; });
  }

  // Each round's matchups in kickoff order (David, 2026-12-06: "order the
  // cards by kickoff time"): a matchup with a game by its date, a matchup
  // whose game is not listed yet after them, in the bracket's order.
  function byKickoff(matchups) {
    return matchups.map(function (m, i) { return { m: m, i: i, t: m.game ? Date.parse(m.game.date) : NaN }; })
      .sort(function (x, y) {
        var a = isNaN(x.t), b = isNaN(y.t);
        if (a !== b) return a ? 1 : -1;
        return (a || x.t === y.t) ? x.i - y.i : x.t - y.t;
      }).map(function (x) { return x.m; });
  }

  // The game that decides a side, as a fan would name it: its bowl when it
  // has one, and its two sides (null where undecided).
  function feed(m) {
    if (!m) return null;
    return { bowl: m.game && m.game.stage && m.game.stage.bowl ? m.game.stage.bowl : null,
             a: m.a ? m.a.name : null, b: m.b ? m.b.name : null,
             aAbbr: m.a ? m.a.abbr : null, bAbbr: m.b ? m.b.abbr : null };
  }

  // The selected team's next matchup: the first, in round order, it is in
  // and that has no winner yet (David, 2026-12-07: "TBD - winner of rose
  // bowl (wake forest vs tbd)"). null when the team is out or not in.
  //   -> { round, game: LeagueGame|null, opp: Side|null, from: Feed|null }
  function next(b) {
    if (!b || !b.mine) return null;
    for (var r = 0; r < b.rounds.length; r++) {
      var ms = b.rounds[r].matchups;
      for (var i = 0; i < ms.length; i++) {
        var m = ms[i], us = m.a && m.a.mine ? "a" : m.b && m.b.mine ? "b" : null;
        if (!us) continue;
        if (m.winner) { if (m.winner !== us) return null; continue; }
        var them = us === "a" ? "b" : "a", k = us === "a" ? 1 : 0;
        return { round: b.rounds[r].name, game: m.game, opp: m[them] ? Object.assign({}, m[them]) : null,
                 from: m[them] ? null : feed(m.feeds[k]) };
      }
    }
    return null;
  }

  // A playoff game on the team's own schedule whose opponent the source has
  // not named: no id, or a name that says TBD.
  function undecided(g) {
    if (!g || !g.stage || g.stage.kind !== "playoff") return false;
    var id = g.oppProviderId;
    return !id || !(Number(id) > 0) || /\bTBD\b|to be (determined|announced)/i.test(g.oppName || "");
  }

  // Who an undecided opponent will be, from the bracket: the matchup this
  // game is (by its id, else the team's matchup in the game's round).
  function opponentFor(b, g) {
    if (!b || !undecided(g)) return null;
    var hit = null;
    b.rounds.forEach(function (r) {
      r.matchups.forEach(function (m) {
        var mine = (m.a && m.a.mine) || (m.b && m.b.mine);
        if (!mine || hit) return;
        if ((m.game && String(m.game.id) === String(g.id)) || (!m.game && r.name === g.stage.round)) hit = m;
      });
    });
    if (!hit) return null;
    var us = hit.a && hit.a.mine ? "a" : "b", them = us === "a" ? "b" : "a";
    return hit[them] ? { opp: Object.assign({}, hit[them]) } : { from: feed(hit.feeds[us === "a" ? 1 : 0]) };
  }

  return { build: build, seedOf: seedOf, matchupRows: matchupRows, byKickoff: byKickoff,
           next: next, undecided: undecided, opponentFor: opponentFor };
})();
