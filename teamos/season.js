/* TeamOS - season-to-date figures a team's own results already answer.

   Some of what a matchup card wants is not in any provider's team-statistics
   feed, but is sitting in the results the Suite has already fetched. Points
   allowed is the case that forced this file (decision 0011): ESPN's
   college-football team statistics endpoint publishes `pointsAllowed` and
   `yardsAllowed` and both are permanently 0 with rank "Tied-1st" - fields
   that exist without data. A team that has played and been scored on has
   allowed points, and its own schedule says exactly how many.

     Game[] (or score lines)  ->  TeamOS.season  ->  a number

   Pure arithmetic over domain objects. No provider is named here, no fetch is
   made, nothing is formatted for display - the Suite decides how a number is
   written. Only finished games count: a game in progress is a partial answer
   and a game not yet played is none.

   The input is anything carrying { state, us, them } - a Game, or the score
   lines TeamOS.espn.scoreLines() reads from a team's schedule payload, which
   is how the preview asks the same question about an opponent it has no team
   configuration for. `us` and `them` are the scores as the provider printed
   them, so they are read as text and parsed here; a 0 is a score.

   It also says which polls are in force: standingPolls(live, kept) is the
   feed's polls, with one the feed has stopped carrying (the CFP between the
   AP's Sunday and the committee's Tuesday) standing at this season's newest
   kept week that is not dated after now. */

var TeamOS = TeamOS || {};

TeamOS.season = (function () {
  "use strict";

  // "17" -> 17, "1,223" -> 1223, null/"" /"-" -> null. A 0 survives.
  function num(v) {
    if (v == null) return null;
    var t = String(v).replace(/,/g, "").trim();
    if (t === "") return null;                    // Number("") is 0: an empty score is no score
    var n = Number(t);
    return isFinite(n) ? n : null;
  }

  // Played to the end. ESPN puts postponed and canceled games in state
  // "post" too, so the status decides where there is one, as TeamOS.game
  // does (code review, 2026-11-09): a canceled game is no 0-0 in the
  // average, and a canceled bowl is no loss.
  function isFinal(g) { return !!g && (g.status ? g.status === "final" : g.state === "post"); }

  // The games that can answer a season-to-date question at all.
  function completed(games) {
    return (games || []).filter(isFinal);
  }

  // The average of one column over the finished games, to one decimal.
  // null when nothing has finished, or when no finished game carries a score
  // - which is the honest answer in week zero and the view skips the row.
  function perGame(games, field) {
    var total = 0, n = 0;
    completed(games).forEach(function (g) {
      var v = num(g[field]);
      if (v == null) return;
      total += v; n++;
    });
    return n ? Math.round((total / n) * 10) / 10 : null;
  }

  /* ---------- the season's phase (W16) ----------

     Where a team's season stands, from what the sources have actually said -
     docs/product/offseason-home-proposal.md §2, states S1-S5:

       in-season            a regular-season game is still to come or under way (S1)
       awaiting-postseason  the regular season is done and selection has not
                            happened (S2)
       postseason           a postseason game is scheduled or under way, or a
                            playoff round was won: the bracket is fixed, so the
                            season goes on to the next round whether or not
                            the feed lists that game yet (S3)
       complete             nothing more this season, and next season's
                            schedule is not published (S4)
       next-published       nothing more this season, and next season's
                            opener is listed (S5)
       unknown              no games at all: nothing to say

     It never infers. An empty postseason is "not selected" only when the
     league's selection is known to have happened (`selected`), or once the
     calendar rules any postseason out; a won playoff game ends the season
     only when it was the title game, and never sends it back to selection.
     What ended the season is `ended`:
     lost | bowl | champion | not-selected | calendar.

     Input:  { games    Game[] of this season, regular and postseason joined
               next     Game[] of next season; null when not known, [] when
                        asked and nothing is published
               selected true once the league's postseason is set
                        (TeamOS.espn.postseasonSelected), null when not known
               entered  true when this team is known to be in it - a bowl or
                        playoff game the league lists it in, still to come, or
                        a playoff seed - though its own schedule does not list
                        that game yet (a bye seed, a bowl just announced)
               season   this season's year; read from the games when absent
               now }
     Pure: no provider is named, nothing is fetched or formatted. */

  // A listed game that has not started is still to come for this long after
  // its kickoff - the hero's rule (TeamOS.game), so the two never disagree.
  var GRACE_MS = 4 * 60 * 60 * 1000;
  // The longest a team that won a playoff round waits for the next one to be
  // listed, with a wide margin: the rounds are one to two weeks apart.
  var ROUND_GAP_MS = 30 * 24 * 60 * 60 * 1000;
  // No college football postseason game is played after January: from
  // February 1 an empty postseason means there is none.
  function postseasonOver(season, t) { return season != null && t >= Date.UTC(season + 1, 1, 1); }

  function at(g) { return Date.parse(g.date); }
  function byDate(a, b) { return at(a) - at(b); }
  function dated(list) { return (list || []).filter(function (g) { return g && g.date && isFinite(at(g)); }).sort(byDate); }

  function toCome(g, t) {
    if (g.status === "final" || g.status === "canceled") return false;
    // postponed is "post" in ESPN's state, but it is still to be played: its date decides
    if (g.state === "post" && g.status !== "postponed") return false;
    if (g.state === "in") return true;
    if (g.status === "delayed" && !g.hasStarted) return true;
    return at(g) >= t - GRACE_MS;
  }

  function phase(o) {
    o = o || {};
    var now = o.now == null ? new Date() : o.now;
    var t = (now instanceof Date ? now : new Date(now)).getTime();
    var games = dated(o.games);
    var regular = games.filter(function (g) { return !g.postseason; });
    var post = games.filter(function (g) { return g.postseason; });
    var played = games.filter(isFinal), last = played[played.length - 1] || null;
    var postPlayed = post.filter(isFinal), lastPost = postPlayed[postPlayed.length - 1] || null;
    var season = o.season != null ? o.season
      : (regular[0] || games[0]) ? new Date(at(regular[0] || games[0])).getUTCFullYear() : null;
    var next = o.next == null ? null : dated(o.next);
    var after = games.length ? at(games[games.length - 1]) : -Infinity;
    var opener = next ? (next.filter(function (g) { return at(g) > after; })[0] || null) : null;

    var p = {
      state: null, ended: null, season: season,
      last: last, record: last ? (last.usRecord || null) : null,
      postseason: post.length ? { games: post, last: lastPost,
        result: lastPost ? (lastPost.won === true ? "won" : "lost") : null } : null,
      nextSeason: season != null ? season + 1 : null,
      opener: opener,
      // Ask for next season's schedule once this season's regular season is done.
      askNext: false
    };
    function is(state, ended) {
      p.state = state; p.ended = ended || null;
      p.askNext = state !== "in-season" && state !== "unknown";
      return p;
    }
    function over(ended) { return is(opener ? "next-published" : "complete", ended); }

    if (!games.length) return opener ? is("next-published") : is("unknown");
    if (regular.some(function (g) { return toCome(g, t); })) return is("in-season");
    if (post.some(function (g) { return toCome(g, t); })) return is("postseason");

    if (lastPost) {
      if (lastPost.won !== true) return over("lost");
      var st = lastPost.stage;
      if (st && st.last) return over(st.kind === "bowl" ? "bowl" : "champion");
      // A playoff round won: the bracket is fixed, so the team plays on
      // (David, 2026-10-02) - postseason, even before the feed lists the
      // next game. Selection never reopens.
      if (t - at(lastPost) < ROUND_GAP_MS && !postseasonOver(season, t)) return is("postseason");
      return over("calendar");
    }
    // In the field or picked for a bowl, its own schedule not caught up:
    // postseason, never "not selected" (David, 2026-12-07)
    if (o.entered === true && !postseasonOver(season, t)) return is("postseason");
    if (o.selected === true) return over("not-selected");
    if (postseasonOver(season, t)) return over("calendar");
    return is("awaiting-postseason");
  }

  /* ---------- the league's calendar (the CFP's rankings, Selection Day) ----------

     What a fan should know is coming, from the league's published calendar
     (leagues/<league>.js, LEAGUE_CALENDAR): the ONE rankings release on air
     now or next - never the whole list, so it moves on by itself each week -
     Selection Day until its show ends, and the day the bowls name their teams.
     Nothing once Selection Day is over: the bowl and playoff games are then on
     the schedule itself.

       { rankings  { n, start, end, on, live, first, last } | null
         selection { start, end, on, live } | null
         bowls     { day } | null - while Selection Day is still to come }

     Pure: the calendar is passed in, nothing is fetched or formatted. */
  function calendar(cal, season, now) {
    var t = (now instanceof Date ? now : new Date(now == null ? Date.now() : now)).getTime();
    var events = (cal && cal.seasons && cal.seasons[String(season)]) || [];
    var shows = events.filter(function (e) { return e.kind === "rankings" && isFinite(Date.parse(e.start)); })
      .sort(function (a, b) { return Date.parse(a.start) - Date.parse(b.start); });
    var lastN = shows.length ? shows[shows.length - 1].n : null;
    function on(e) { return Date.parse(e.start) <= t && t < Date.parse(e.end || e.start); }
    var pick = shows.filter(on)[0] || shows.filter(function (e) { return Date.parse(e.start) > t; })[0] || null;
    var sel = events.filter(function (e) { return e.kind === "selection"; })[0] || null;
    var selection = sel && t < Date.parse(sel.end || sel.start)
      ? { start: sel.start, end: sel.end || null, on: sel.on || null, live: on(sel) } : null;
    var bowls = events.filter(function (e) { return e.kind === "bowls"; })[0] || null;
    return {
      rankings: pick ? { n: pick.n, start: pick.start, end: pick.end || null, on: pick.on || null,
                         live: on(pick), first: pick.n === 1, last: pick.n === lastN } : null,
      selection: selection,
      bowls: bowls && selection ? { day: bowls.day } : null
    };
  }

  /* ---------- the after-season Home model (W16) ----------

     What Suite.offseason.hero (Codex's renderer, docs/engineering/
     offseason-renderer-handoff-2026-10-12.md) draws while the season waits
     on the postseason (S2) or is over (S4), in exactly the shape that
     handoff asks for; null in every other phase - in season, in the
     postseason, or with nothing to say. A season whose next opener is
     listed (S5) is "complete" with that opener, and the renderer steps aside
     for the Game hero.

       Input:  { phase     TeamOS.season.phase() output
                 polls     Poll[] from the live rankings feed
                           (TeamOS.espn.rankings), or null
                 league    the league's calendar (LEAGUE_CALENDAR)
                 next      the next season's schedule request:
                           "loading" | "empty" | "failed" | "retained" | "unknown"
                 now }
       Output: { phase    { state: "awaiting-postseason" | "complete",
                            season, nextSeason, opener, ended }
                 record   { text, season, kind: "regular" | "final" }   when known
                 ranking  { rank, source: "CFP" | "AP", season, final } when ranked
                 last     the last game played (a Game)                when any
                 calendar TeamOS.season.calendar() for the season
                 nextSchedule { outcome, opener } }

     The ranking is the committee's when it has published this season, else
     the AP's; only the team's own rank, only a poll released inside the
     season (August to January), and only when the team is in it. It is
     "final" only as the last edition: the committee's Selection Day release,
     or the AP poll ESPN marks as its last (its "Final Rankings", after the
     title game) - never a January date alone (Codex, #153). A declined or
     missing bowl needs nothing here: the phase is already "complete"
     (ended "not-selected") once selection is known. Pure, like the rest. */
  function inSeason(iso, season) {
    var t = Date.parse(iso || "");
    return isFinite(t) && t >= Date.UTC(season, 6, 1) && t < Date.UTC(season + 1, 1, 1);
  }
  function selectionDay(league, season) {
    var events = (league && league.seasons && league.seasons[String(season)]) || [];
    var sel = events.filter(function (e) { return e.kind === "selection"; })[0];
    return sel ? String(sel.start).slice(0, 10) : null;
  }
  function ranking(polls, season, league) {
    var by = {};
    (polls || []).forEach(function (p) { var k = String(p.key || p.label || "").toUpperCase(); if (inSeason(p.released || p.updated, season)) by[k] = p; });
    var src = by.CFP ? "CFP" : by.AP ? "AP" : null, p = src ? by[src] : null;
    var mine = p ? (p.ranks || []).filter(function (r) { return r.mine; })[0] : null;
    if (!mine || typeof mine.rank !== "number") return null;
    var at = String(p.released || p.updated).slice(0, 10), sel = selectionDay(league, season);
    var final = src === "CFP" ? !!sel && at >= sel : p.last === true;
    return { rank: mine.rank, source: src, season: season, final: final };
  }
  // The polls in force (David, 2026-11-17: "CFP rankings are missing
  // today"). ESPN's feed carries only the latest week's polls, so from the
  // AP's Sunday release to the committee's Tuesday one it has no CFP, while
  // the committee's last ranking is still the one that stands. A poll the
  // feed does not carry is filled from this season's kept weeks
  // (TeamOS.espn.rankingsHistory), its newest, marked `kept`; a poll the
  // feed does carry is always the feed's own. The CFP leads, as the feed
  // orders it. No feed yet (loading, or failed) stays exactly that. A kept
  // week dated after `now` (default: the clock) is not yet a ranking.
  var STANDING = ["cfp", "ap", "coaches"];
  function standingPolls(live, kept, now) {
    if (!live) return live;
    var t = now == null ? Date.now() : +now;
    var key = function (p) { return String(p.key || p.label || "").toLowerCase(); };
    var have = {}, out = live.slice();
    live.forEach(function (p) { have[key(p)] = true; });
    STANDING.forEach(function (k) {
      var weeks = ((kept && kept[k]) || []).filter(function (w) { var d = Date.parse(w.date || ""); return !isFinite(d) || d <= t; });
      if (have[k] || !weeks.length) return;
      var newest = weeks.slice().sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); })[weeks.length - 1];
      if (newest && newest.poll && (newest.poll.ranks || []).length) out.push(Object.assign({}, newest.poll, { kept: true }));
    });
    var rank = function (p) { var i = STANDING.indexOf(key(p)); return i < 0 ? STANDING.length : i; };
    return out.map(function (p, i) { return [p, i]; })
      .sort(function (a, b) { return rank(a[0]) - rank(b[0]) || a[1] - b[1]; })
      .map(function (x) { return x[0]; });
  }

  function offseason(o) {
    o = o || {};
    var p = o.phase;
    if (!p || p.season == null || ["awaiting-postseason", "complete", "next-published"].indexOf(p.state) < 0) return null;
    var over = p.state !== "awaiting-postseason";
    var out = { phase: { state: over ? "complete" : "awaiting-postseason", season: p.season, nextSeason: p.nextSeason,
                         opener: p.opener || null, ended: p.ended || null } };
    if (p.record) out.record = { text: p.record, season: p.season, kind: over ? "final" : "regular" };
    var r = ranking(o.polls, p.season, o.league);
    if (r) out.ranking = r;
    if (p.last) out.last = p.last;
    out.calendar = calendar(o.league, p.season, o.now == null ? new Date() : o.now);
    var known = ["loading", "empty", "failed", "retained", "unknown"];
    out.nextSchedule = { outcome: known.indexOf(o.next) > -1 ? o.next : "unknown", opener: p.opener || null };
    return out;
  }

  /* ---------- between games (W16; David, 2026-12-07) ----------

     What Game says over the last game played while nothing is listed to
     come, and Home under its stage while the team waits on a postseason
     game its schedule does not list yet. Pure; Suite words it.

       Input:  { phase      phase() output
                 next       TeamOS.bracket.next() - the team's next playoff
                            matchup, or null
                 board      this team's next bowl or playoff LeagueGame on
                            the league's board, still to come, or null
                 selection  TeamOS.season.calendar().selection, or null
                 bowlWins   wins a team needs to be picked for a bowl
                            (LEAGUE_PLAYOFF.bowlWins), or null
                 teamId     this team's provider id, to tell its side of a
                            board game from the opponent's }
       Output: null in season, else one of
         { kind: "awaiting", selection }       selections still to come
         { kind: "complete", record }          nothing more: under the bowl
                                               line, not picked, or the
                                               calendar ran out
         { kind: "playoff", round, bowl, date, timeSet, opp: Side|null,
           from: Feed|null }                   in the field, next round
         { kind: "bowl", bowl, date, timeSet, opp: name|null }
         { kind: "postseason" }                in, and nothing more known
         { kind: "out", round, bowl }          lost in the playoff
         { kind: "bowl-result", bowl, won }    a bowl played
         { kind: "champion" }                                          */
  function wins(record) {
    var m = /^(\d+)\s*[-\u2013]\s*\d+/.exec(String(record || ""));
    return m ? Number(m[1]) : null;
  }
  function between(o) {
    o = o || {};
    var p = o.phase;
    if (!p) return null;
    if (p.state === "awaiting-postseason") {
      var w = wins(p.record);
      if (o.bowlWins != null && w != null && w < o.bowlWins) return { kind: "complete", record: p.record };
      return { kind: "awaiting", selection: o.selection || null };
    }
    if (p.state === "postseason") {
      var n = o.next;
      if (n) {
        var g = n.game;
        return { kind: "playoff", round: n.round, bowl: g && g.stage ? g.stage.bowl : null,
                 date: g ? g.date : null, timeSet: g ? g.timeSet : null, opp: n.opp, from: n.from };
      }
      var b = o.board;
      if (b && b.stage) {
        var me = o.teamId == null ? null : String(o.teamId);
        var them = [b.home, b.away].filter(function (x) { return x && x.providerId !== me; })[0] || null;
        if (them && (!them.providerId || /\bTBD\b|to be (determined|announced)/i.test(them.name || ""))) them = null;
        if (b.stage.kind === "playoff")
          return { kind: "playoff", round: b.stage.round, bowl: b.stage.bowl, date: b.date, timeSet: b.timeSet,
                   opp: them && them.name ? { name: them.name, abbr: them.abbr || null } : null, from: null };
        return { kind: "bowl", bowl: b.stage.bowl, date: b.date, timeSet: b.timeSet, opp: them && them.name ? them.name : null };
      }
      return { kind: "postseason" };
    }
    if (p.state !== "complete" && p.state !== "next-published") return null;
    var lp = p.postseason && p.postseason.last, st = lp && lp.stage;
    if (p.ended === "champion") return { kind: "champion" };
    if (p.ended === "bowl") return { kind: "bowl-result", bowl: st ? st.bowl : null, won: true };
    if (p.ended === "lost" && st && st.kind === "playoff") return { kind: "out", round: st.round, bowl: st.bowl };
    if (p.ended === "lost" && st && st.kind === "bowl") return { kind: "bowl-result", bowl: st.bowl, won: false };
    return { kind: "complete", record: p.record };
  }

  // This team's next game on the league's postseason board - a bowl or a
  // playoff game it is in (LeagueGame.mine), still to come by the season's
  // own rule, so a postponed bowl still counts (Codex, #313) - or null.
  function onBoard(board, now) {
    var t = (now instanceof Date ? now : new Date(now == null ? Date.now() : now)).getTime();
    return dated((board || []).filter(function (g) { return g && g.mine && toCome(g, t); }))[0] || null;
  }

  return {
    between: between,
    onBoard: onBoard,
    calendar: calendar,
    standingPolls: standingPolls,

    // Points this team has allowed per finished game: the opponent's score,
    // averaged. `them` is the opponent's score from this team's point of
    // view, which is what both a Game and a score line carry.
    pointsAllowedPerGame: function (games) { return perGame(games, "them"); },

    // The mirror, kept because the two are only meaningful together and a
    // caller that has one will want the other for a sanity check. The Suite
    // reads points scored from the provider, which ranks it nationally.
    pointsPerGame: function (games) { return perGame(games, "us"); },

    // How many games the figures above are averaged over, so a caller can
    // say "through 3 games" rather than implying a full season.
    gamesCounted: function (games) { return completed(games).length; },

    phase: phase,
    offseason: offseason
  };
})();
