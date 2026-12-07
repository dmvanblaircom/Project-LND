/* Suite - Around (the Top 25 tab until 2026-11-05; route #top25): the
   team's Season Outlook, then Top 25 - national college football inside
   the fan's Suite
   (reference 07; decisions 0024 §5, §6, 0025).

   Peer views, all routes:
     #top25                       Games: this week's games with a ranked side
     #top25/games/<event id>      ...with one game open in a sheet over them
     #top25/playoff               Playoff: the CFP bracket, from Selection Day
     #top25/rankings[/<source>[/<week>]]   Rankings: CFP | AP | Coaches | FPI | SP+, all 25
                                  rows, any kept week (model.weeks, model.week)

   The header - the SUITE bar with the selected team as quiet context, and
   the "Top 25" heading - is suite/nav.js's. This file draws the view strip
   and the view.

   This file only draws. app.js hands over normalized TeamOS data; nothing
   here fetches, reads a provider payload or names a team.

     Suite.top25.paint(host, model)
       model.view      "games" | "rankings" | "playoff"
       model.playoff   true once the committee has seeded the field: the
                       Playoff view is offered (decision 0051)
       model.bracket   TeamOS.bracket.build() output, on the Playoff view
       model.bracketGames, model.bracketFailed  the playoff games read, and
                       whether reading them failed
       model.poll      the poll asked for by the route ("ap", "cfp", ...) or null
       model.calendar  TeamOS.season.calendar(): the next CFP rankings show and
                       Selection Day, from the league's published calendar
       model.polls     Poll[] | null (still loading)
       model.ratingSources [{key,label}] - enabled predictive sources only
       model.ratings   Rating[] from TeamOS; model.ratingsFailed keyed by source:
                       true (failed) or "unpublished"
       model.games     LeagueGame[] | null (still loading)
       model.gamesFailed, model.pollsFailed   no copy and the network failed
       model.heroId    the team's hero game - the one #game opens - or null
       model.mark      providerId -> logo URL for a light surface
       model.fresh     TeamOS.freshness.summary() output
       model.outlook   TeamOS.outlook.metrics() - the team's Season Outlook card
       model.around    TeamOS.around.layers() - our conference, the games that
                       matter, Top 25; null before the team's data is in
       model.now       Date

   The selected team is highlighted where it appears; it is never moved. */

var Suite = Suite || {};

Suite.top25 = (function () {
  "use strict";

  var ui = Suite.ui, esc = ui.esc;
  var last = {};

  var CHEVRON = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 6 6 6-6 6"/></svg>';
  // The three polls the product names, in its order (README: CFP | AP |
  // Coaches). A poll the feed has not published yet still has its place.
  var POLLS = [{ key: "cfp", label: "CFP" }, { key: "ap", label: "AP" }, { key: "coaches", label: "Coaches" }];

  function quiet(text) { return '<p class="sec-quiet">' + esc(text) + "</p>"; }

  function strip(view, playoff) {
    return '<nav class="game-tabs view-tabs" aria-label="Top 25 views">' +
      [["games", "Games", "#top25"], ["rankings", "Rankings", "#top25/rankings"]]
        .concat(playoff ? [["playoff", "Playoff", "#top25/playoff"]] : []).map(function (v) {
        return '<a href="' + v[2] + '"' + (v[0] === view ? ' aria-current="page"' : "") + ">" + v[1] + "</a>";
      }).join("") + "</nav>";
  }

  // ---- Games -------------------------------------------------------------------

  function ranked(games) {
    return (games || []).filter(function (g) { return g.home.rank || g.away.rank; });
  }
  function dayKey(iso) { var d = new Date(iso); return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); }
  function dayLabel(iso) { return new Date(iso).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }); }

  function spoken(s) { return (s.rank ? "number " + s.rank + " " : "") + s.name; }

  // One side of a game: mark, rank, name and record, and the score once there
  // is one. In a final the winner's score carries the weight; no word says it.
  function side(m, s, g, won) {
    var scored = g.state !== "pre";
    return '<span class="tg-side' + (scored && won === false ? " lost" : "") + '">' +
             ui.mark(s.providerId ? m.mark(s.providerId) : null, s.name, s.abbr, "plain", m.eager) +
             '<span class="tg-name">' + (s.rank ? '<span class="tg-rank">' + s.rank + "</span> " : "") + esc(s.name) +
               (s.record ? ' <span class="tg-rec">' + esc(s.record) + "</span>" : "") + "</span>" +
             (scored ? '<span class="tg-score">' + (hasBall(g, s) ? ui.ball("tg-ball") : "") + esc(s.score == null ? "0" : s.score) + "</span>" : "") +
           "</span>";
  }

  // The possession football, as on Home and Game (David, 2026-09-26): on
  // the side TeamOS.live says has the ball - between plays too - while the
  // game is on, a delay included (David, 2026-10-25: who had the ball when
  // play stopped still has it); never at halftime or once it is over. At
  // halftime no one has the ball: who gets it to start the second half
  // (TeamOS.live.receives) is said in words instead (David, 2026-10-14).
  function sideOf(g, p) { return p === "home" ? g.home : p === "away" ? g.away : null; }
  function ballSide(g) {
    if (g.state !== "in" || TeamOS.game.halftime(g)) return null;
    return sideOf(g, TeamOS.live.withBall(g));
  }
  function atHalf(g) { return g.state === "in" && TeamOS.game.halftime(g); }
  function receiver(g) { return atHalf(g) ? sideOf(g, TeamOS.live.receives(g)) : null; }
  function hasBall(g, s) { return ballSide(g) === s; }

  function status(g) {
    if (g.state === "in") {
      var paused = g.status === "delayed" || g.status === "suspended";
      return (paused ? '<span class="state-pill paused">' + (g.status === "suspended" ? "Suspended" : "Delayed") + "</span>"
                     : '<span class="live-pill tg-live">Live</span>') +
             '<span class="tg-when">' + esc(g.detail) + "</span>";
    }
    if (g.state === "post") return '<span class="tg-final">' + esc(g.detail || "Final") + "</span>";
    if (g.status === "postponed" || g.status === "canceled")
      return '<span class="state-pill ' + g.status + '">' + esc(g.status) + "</span>";
    var ko = ui.kickoff(g.date, g.timeSet);
    return '<span class="tg-when">' + esc(ko.time) + "</span>" + (g.net ? '<span class="tg-net">' + esc(g.net) + "</span>" : "");
  }

  function summary(g, won) {
    var a = g.away, h = g.home;
    if (g.state === "pre") {
      var ko = ui.kickoff(g.date, g.timeSet);
      return spoken(a) + " at " + spoken(h) + ". " + ko.full + (g.net ? " on " + g.net : "") + "." +
             (g.odds && g.odds.line ? " " + g.odds.line + (g.odds.total != null ? ", over/under " + g.odds.total : "") + "." : "");
    }
    return (g.state === "post" ? "Final. " : g.state === "in" ? "Live, " + g.detail + ". " : "") +
           spoken(a) + " " + (a.score || 0) + ", at " + spoken(h) + " " + (h.score || 0) + "." +
           (receiver(g) ? " " + receiver(g).name + " gets the ball to start the second half." : ballSide(g) ? " " + ballSide(g).name + " has the ball." : "") +
           (lastPlay(g) ? " Last play" + (lastAt(g) ? " at " + lastAt(g) : "") + ": " + lastPlay(g) : "");
  }

  // The latest play of a game under way, as TeamOS normalized it: the
  // source's own words, with the snap's clock lifted out as a time
  // (lastPlayAt). Never before kickoff or after the final.
  function lastPlay(g) {
    return g.state === "in" && g.live && g.live.lastPlay ? g.live.lastPlay : "";
  }
  function lastAt(g) { return lastPlay(g) && g.live.lastPlayAt ? g.live.lastPlayAt : ""; }

  function gameRow(m, g, why, label) {
    var as = Number(g.away.score), hs = Number(g.home.score);
    var final = g.state === "post" && !isNaN(as) && !isNaN(hs) && as !== hs;
    var awayWon = final ? as > hs : null, homeWon = final ? hs > as : null;
    // Values only, as secondary metadata (0025); not once the game is on.
    var odds = g.state === "pre" && g.odds && (g.odds.line || g.odds.total != null)
      ? '<span class="tg-odds">' + esc([g.odds.line, g.odds.total != null ? "O/U " + g.odds.total : ""].filter(Boolean).join(" · ")) + "</span>"
      : "";
    var body = '<span class="tg-body" aria-hidden="true">' +
                 '<span class="tg-sides">' + side(m, g.away, g, awayWon) + side(m, g.home, g, homeWon) + "</span>" +
                 '<span class="tg-status">' + status(g) + "</span>" + odds +
                 // At halftime, who gets the ball next says more than "End of 2nd quarter."
                 (receiver(g) ? '<span class="tg-last">' + esc(receiver(g).name) + " gets the ball to start the second half</span>"
                  : lastPlay(g) ? '<span class="tg-last">' + (lastAt(g) ? '<span class="tg-at">' + esc(lastAt(g)) + "</span> " : "") + esc(lastPlay(g)) + "</span>" : "") +
               // Why this game is in "Games that matter" (TeamOS.around): its
               // label, then the one sentence that says why
               (why && why.length ? '<span class="tg-why">' + (label ? '<span class="tg-tag">' + esc(label) + "</span> " : "") + esc(why.join(" · ")) + "</span>" : "") +
               "</span>" +
               '<span class="sr-only">' + esc(summary(g)) + (why && why.length ? ". " + (label ? esc(label) + ": " : "") + esc(why.join(". ")) : "") + "</span>";
    // Every row is a way in (David, 2026-10-20): the team's own game - the
    // one #game opens - to Game, every other game to its sheet.
    var game = g.mine && m.heroId && g.id === m.heroId;
    return '<li class="tg' + (g.mine ? " mine" : "") + (g.state === "in" ? " is-live" : "") + '" data-ev="' + esc(g.id) + '">' +
             (game ? '<a class="tg-row" href="#game">' + body + '<span class="sr-only"> Open Game.</span>' + CHEVRON + "</a>"
                   : '<a class="tg-row" href="#top25/games/' + esc(g.id) + '">' + body + '<span class="sr-only"> Open details.</span>' + CHEVRON + "</a>") +
           "</li>";
  }

  // One section of Around's games: a heading, then the games by day, what
  // is happening now first within a day (TeamOS.game.boardOrder).
  function section(m, key, title, rows, intro) {
    var days = [], byDay = {};
    rows.forEach(function (r) {
      var k = dayKey(r.game.date);
      if (!byDay[k]) { byDay[k] = []; days.push({ key: k, label: dayLabel(r.game.date), rows: byDay[k] }); }
      byDay[k].push(r);
    });
    days.forEach(function (d) { d.rows.sort(function (x, y) { return TeamOS.game.boardOrder(x.game, y.game); }); });
    return '<section class="ar-sec" aria-labelledby="' + key + 'Head">' +
             '<div class="sec-head t25-head"><h2 class="sec-title" id="' + key + 'Head">' + esc(title) + "</h2></div>" +
             (intro ? '<p class="t25-intro">' + intro + "</p>" : "") +
             days.map(function (d, i) {
               var id = key + "Day" + i;
               return '<div class="t25-day" role="group" aria-labelledby="' + id + '"><h3 class="t25-day-title" id="' + id + '">' + esc(d.label) + "</h3>" +
                      '<ul class="card tg-list">' + d.rows.map(function (r) { return gameRow(m, r.game, r.why, r.label); }).join("") + "</ul></div>";
             }).join("") +
           "</section>";
  }

  // Games that matter, in TeamOS's order of importance (the stake, then how
  // close it is), not by day: the first row is the one to watch.
  function matterSection(m, rows) {
    return '<section class="ar-sec" aria-labelledby="arMatterHead">' +
             '<div class="sec-head t25-head"><h2 class="sec-title" id="arMatterHead">Games that matter</h2></div>' +
             '<ul class="card tg-list">' + rows.map(function (r) { return gameRow(m, r.game, r.why, r.label); }).join("") + "</ul>" +
           "</section>";
  }

  // Around's Games: the games that matter to us first (David, 2026-11-18:
  // what is at stake for the team leads), then our conference, then Top 25 -
  // each game once, in the first layer that claims it (TeamOS.around).
  // Without layers (no team data yet), Top 25.
  function games(m) {
    if (m.games == null) return quiet(m.gamesFailed ? "This week’s games didn’t load. They appear when the connection returns."
                                                    : "Loading this week’s Top 25 games…");
    var a = m.around || { conference: null, matter: [], top25: ranked(m.games) };
    // Whether a layer above Top 25 actually lists games: a conference with
    // none this week says so, and then nothing is "listed above" (sweep,
    // 2026-11-09: an offseason Around said "Every ranked game this week is
    // listed above" under its conference's "No games in this window").
    var out = "", listed = false;
    if (a.matter.length) { out += matterSection(m, a.matter); listed = true; }
    if (a.conference) {
      listed = listed || a.conference.games.length > 0;
      out += a.conference.games.length
        ? section(m, "arConf", a.conference.name, a.conference.games, "")
        : '<section class="ar-sec"><div class="sec-head t25-head"><h2 class="sec-title">' + esc(a.conference.name) + "</h2></div>" +
          quiet("No " + a.conference.name + " games in this window.") + "</section>";
    }
    var top = a.top25.map(function (g) { return { game: g, why: null }; });
    out += top.length
      ? section(m, "t25", "Top 25", top, top.length + (top.length === 1 ? " game" : " games") + " with a ranked team" +
          (listed ? " not listed above" : "") + " · times in your time zone")
      : '<section class="ar-sec"><div class="sec-head t25-head"><h2 class="sec-title" id="t25Head">Top 25</h2></div>' +
        quiet(listed ? "Every ranked game this week is listed above." : "No ranked teams play in this window.") + "</section>";
    return out;
  }

  // ---- Rankings ----------------------------------------------------------------

  function pollKey(p) { return String(p.key || p.label || "").toLowerCase(); }
  function sources(m) { return POLLS.concat(m.ratingSources || []); }

  // The poll on screen: the route's, else CFP once it is published, else AP
  // (README: AP leads until the committee releases the CFP rankings).
  function chosen(m) {
    var have = {}; (m.polls || []).concat(m.ratings || []).forEach(function (p) { have[pollKey(p)] = p; });
    var want = String(m.poll || "").toLowerCase();
    if (sources(m).some(function (x) { return x.key === want; })) return { key: want, poll: have[want] || null };
    var key = have.cfp ? "cfp" : have.ap ? "ap" : (m.polls && m.polls[0] ? pollKey(m.polls[0]) : "ap");
    return { key: key, poll: have[key] || null };
  }

  // The week shown (David, 2026-10-20): every kept week, newest first and
  // newest by default, as a native select - one compact control, any number
  // of weeks. Picking one moves the route (#top25/rankings/<source>/<week>;
  // app.js listens), the newest back to the plain route. Not drawn with only
  // one week to choose from.
  // Each week by its name alone (David, 2026-10-21: "just say week 7");
  // the date only tells apart two weeks of the same name (SP+ moving twice
  // in one week).
  // Weeks that were never kept are said, not skipped over: between two kept
  // regular-season weeks, the missing ones are a line that can't be picked
  // (SP+ weeks 10-13 of 2026; CFBD keeps only the latest table, Bill,
  // 2026-12-03).
  function weekNo(x) { var n = /^w(\d+)(?:-|$)/.exec(String(x && x.id || "")); return n ? +n[1] : null; }
  function gap(newer, older) {
    var a = weekNo(older), b = weekNo(newer);
    if (a == null || b == null || b - a < 2) return "";
    var span = b - a === 2 ? "Week " + (a + 1) : "Weeks " + (a + 1) + "\u2013" + (b - 1);
    return '<option disabled value="">' + esc(span + " \u00b7 not available") + "</option>";
  }
  function weekPick(m, key) {
    var w = m.weeks || [];
    if (w.length < 2) return "";
    var named = {};
    w.forEach(function (x) { named[x.label] = (named[x.label] || 0) + 1; });
    return '<div class="rk-weekpick"><label for="rkWeek">Week</label><select id="rkWeek" data-week data-source="' + esc(key) + '">' +
      w.map(function (x, i) {
        var d = named[x.label] > 1 && x.date ? new Date(x.date) : null;
        var day = d && !isNaN(d) ? " · " + d.toLocaleDateString([], { month: "short", day: "numeric" }) : "";
        return (i ? gap(w[i - 1], x) : "") +
               '<option value="' + esc(i === 0 ? "" : x.id) + '"' + (x.id === m.week ? " selected" : "") + ">" +
               esc(x.label + day + (i === 0 ? " (latest)" : "")) + "</option>";
      }).join("") + "</select></div>";
  }

  function pollSeg(key, m) {
    return '<nav class="seg-light poll-seg" aria-label="Ranking source">' + sources(m).map(function (x) {
      return '<a href="#top25/rankings/' + x.key + '"' + (x.key === key ? ' aria-current="page"' : "") + ">" + x.label + "</a>";
    }).join("") + "</nav>";
  }

  function trend(r) {
    if (r.isNew) return '<span class="rk-new">New<span class="sr-only"> to the poll</span></span>';
    if (r.change == null) return '<span class="sr-only">No earlier rank</span>';
    if (r.change === 0) return '<span class="rk-same" aria-hidden="true">—</span><span class="sr-only">No change</span>';
    var up = r.change > 0, n = Math.abs(r.change);
    return '<span class="rk-move ' + (up ? "up" : "down") + '"><span aria-hidden="true">' + (up ? "▲" : "▼") + " </span>" + n +
           '<span class="sr-only"> ' + (up ? "up" : "down") + (n === 1 ? " place" : " places") + "</span></span>";
  }

  function pollTable(m, p) {
    var updated = p.updated ? new Date(p.updated) : null;
    var head = '<div class="rk-head"><h2 class="rk-title">' + esc(p.name) + (p.asOf ? '<span class="rk-week"> · ' + esc(p.asOf) + "</span>" : "") + "</h2>" +
               (updated && !isNaN(updated) ? '<p class="rk-updated">Updated ' +
                 esc(updated.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })) + "</p>" : "") + "</div>";
    return '<section class="card rk-card">' + head +
      '<table class="rk-table"><caption class="sr-only">' + esc(p.name + (p.asOf ? ", " + p.asOf : "")) + "</caption>" +
        '<thead><tr><th scope="col" class="rk-n">Rank</th><th scope="col" class="rk-team">Team</th>' +
          '<th scope="col" class="rk-rec">Record</th><th scope="col" class="rk-prev">Prev</th><th scope="col" class="rk-trend">Trend</th></tr></thead>' +
        "<tbody>" + p.ranks.map(function (r) {
          return '<tr' + (r.mine ? ' class="mine"' : "") + '><td class="rk-n">' + esc(r.rank) + "</td>" +
                 '<th scope="row" class="rk-team"><span class="rk-teamcell">' + ui.mark(r.providerId ? m.mark(r.providerId) : null, r.team, r.abbr, "plain") +
                   '<span class="rk-name">' + esc(r.team) + (r.mine ? '<span class="sr-only"> (selected team)</span>' : "") + "</span></span></th>" +
                 '<td class="rk-rec">' + esc(r.record) + "</td>" +
                 '<td class="rk-prev">' + (r.isNew ? "NR" : r.previous != null ? esc(r.previous) : "—") + "</td>" +
                 '<td class="rk-trend">' + trend(r) + "</td></tr>";
        }).join("") + "</tbody></table></section>";
  }

  function rankings(m) {
    var c = chosen(m), rating = (m.ratingSources || []).filter(function (x) { return x.key === c.key; })[0];
    if (rating) {
      return pollSeg(c.key, m) + weekPick(m, c.key) + calendarNote(m.calendar, (m.polls || []).some(function (p) { return pollKey(p) === "cfp"; })) +
        (c.poll ? ratingTable(m, c.poll) : quiet(m.ratingsFailed && m.ratingsFailed[c.key] === "unpublished"
          ? rating.label + " isn’t published for this season yet."
          : m.ratingsFailed && m.ratingsFailed[c.key]
          ? rating.label + " didn’t load. Return to this view or use Refresh Data to try again."
          : "Loading " + rating.label + "…"));
    }
    if (m.polls == null) return pollSeg(c.key, m) + weekPick(m, c.key) + quiet(m.pollsFailed ? "The rankings didn’t load. They appear when the connection returns."
                                                                             : "Loading the rankings…");
    var hasCfp = (m.polls || []).some(function (p) { return pollKey(p) === "cfp"; });
    var body = c.poll ? pollTable(m, c.poll) : c.key === "cfp" ? "" : quiet("This poll is not available right now.");
    return pollSeg(c.key, m) + weekPick(m, c.key) + calendarNote(m.calendar, hasCfp) + body;
  }

  // A source with no change history (SP+) has no Change column at all:
  // an empty column would read as "no team moved" (handoff 2026-10-14).
  function ratingTable(m, p) {
    var updated = p.updated ? new Date(p.updated) : null, moves = !!p.changeWindow;
    var credit = esc(p.credit || p.name);
    var source = p.sourceUrl && /^https:\/\//i.test(p.sourceUrl)
      ? '<a href="' + esc(p.sourceUrl) + '" target="_blank" rel="noopener noreferrer">' + credit + '<span class="sr-only"> (opens in a new tab)</span></a>' : credit;
    var head = '<div class="rk-head"><h2 class="rk-title">' + esc(p.name) + '</h2>' +
      (updated && !isNaN(updated) ? '<p class="rk-updated">Updated ' + esc(updated.toLocaleDateString([], {month:"short",day:"numeric",year:"numeric"})) + '</p>' : '') + '</div>';
    var edition = '<p class="rk-method">Predictive rating · ' + esc(p.season) + ' season' + (p.asOf ? ' · ' + esc(p.asOf) : '') +
      (moves ? '. Rank change over ' + esc(p.changeWindow) : '') + '.</p>';
    var previous = p.current === false ? '<p class="rk-edition" role="note">Showing the ' + esc(p.season) + ' edition. This is not the current season’s rating.</p>' : '';
    var mine = p.mine && !p.ranks.some(function (r) { return r.mine; })
      ? '<p class="rk-outside">Your team: <strong>#' + esc(p.mine.rank) + ' ' + esc(p.mine.team) + '</strong> · Rating ' + esc(p.mine.rating.toFixed(1)) + '</p>' : '';
    return '<section class="card rk-card">' + head + edition + previous +
      '<table class="rk-table rk-ratings"><caption class="sr-only">' + esc(p.name + ', ' + p.season + ', predictive ratings' + (moves ? '. Change over ' + p.changeWindow : '')) + '</caption>' +
      '<thead><tr><th scope="col" class="rk-n">Rank</th><th scope="col" class="rk-team">Team</th><th scope="col" class="rk-value">Rating</th>' +
      (moves ? '<th scope="col" class="rk-trend">Change<span class="sr-only"> over ' + esc(p.changeWindow) + '</span></th>' : '') + '</tr></thead><tbody>' +
      p.ranks.map(function (r) {
        return '<tr' + (r.mine ? ' class="mine"' : '') + '><td class="rk-n">' + esc(r.rank) + '</td><th scope="row" class="rk-team"><span class="rk-teamcell">' +
          ui.mark(r.providerId ? m.mark(r.providerId) : null, r.team, r.abbr, 'plain') + '<span class="rk-name">' + esc(r.team) +
          (r.mine ? '<span class="sr-only"> (selected team)</span>' : '') + (r.record ? '<span class="rk-rating-record">' + esc(r.record) + '</span>' : '') + '</span></span></th>' +
          '<td class="rk-value">' + esc(r.rating.toFixed(1)) + '</td>' + (moves ? '<td class="rk-trend">' + trend(r) + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table>' + mine + '<p class="rk-source">Source: ' + source + '</p></section>';
  }

  // What is coming from the committee (David, 2026-10-02; decision 0033):
  // one compact notice directly under the poll selector, on every poll. It
  // names only the NEXT rankings show, or the one on air, so it moves on by
  // itself each week - never the whole season's list - and Selection Day,
  // when the playoff field and then every bowl matchup are announced. The
  // dates are the league's published calendar (leagues/), in the fan's own
  // time; nothing is said once Selection Day is over.
  function show(e) { return ui.kickoff(e.start).full; }
  function calendarNote(cal, hasCfp) {
    var lines = [];
    var r = cal && cal.rankings, s = cal && cal.selection;
    if (r) {
      lines.push(r.live ? "<strong>CFP rankings:</strong> on now" + (r.on ? " on " + esc(r.on) : "")
        : "<strong>" + (r.first ? "First CFP rankings" : "Next CFP rankings") + ":</strong> " + esc(show(r)) + (r.on ? " on " + esc(r.on) : ""));
    }
    if (s) {
      lines.push(s.live ? "<strong>Selection Day:</strong> the playoff field is being revealed now" + (s.on ? " on " + esc(s.on) : "") + "."
        : "<strong>Selection Day:</strong> " + esc(show(s)) + (s.on ? " on " + esc(s.on) : "") + ". The 12-team playoff field" +
          (cal.bowls ? ", then every bowl matchup that afternoon." : "."));
    }
    if (!lines.length) return hasCfp ? "" : '<p class="rk-note" role="note">CFP rankings will appear once the committee releases them.</p>';
    return '<div class="rk-note" role="note">' + lines.map(function (l) { return "<p>" + l + "</p>"; }).join("") + "</div>";
  }

  // ---- One game, in a sheet ----------------------------------------------------
  // #top25/games/<event id> (David, 2026-10-20: a sheet, every row). It lifts
  // over the list rather than replacing it, so the board is one Back away,
  // and it carries a fixed few things - never the whole Game screen:
  //   before kickoff  when, where, on what, and the line (the list's own facts)
  //   live            who has the ball and where, win probability, the
  //                   last three plays, score by quarter, the leaders
  //   final           score by quarter and the leaders
  // Everything but the list's facts comes from the game's summary, which
  // app.js fetches only while the sheet is open.
  //   model.game    the LeagueGame from the board, or null (an old link)
  //   model.detail  TeamOS GameDetail, or null while it loads
  //   model.failed  the summary did not load
  var SHEET_LEADERS = ["Passing", "Rushing", "Receiving"];
  function pct(x) { return Math.round(x * 100) + "%"; }
  function sideMark(m, s) { return '<span class="sh-mark">' + ui.mark(s.providerId ? m.mark(s.providerId) : null, s.name, s.abbr, "plain", m.eager) + "</span>"; }
  function abbr(s) { return s.abbr || s.name; }

  // Each section is a card on the sheet's page colour, so what it holds
  // reads as one thing and the sections stand apart (David, 2026-10-24:
  // the sheet's text "blends together").
  function sheetSection(title, body, cls) {
    return '<section class="sh-sec card' + (cls ? " " + cls : "") + '"><h3 class="sh-h">' + esc(title) + "</h3>" + body + "</section>";
  }
  function sheetLinescore(gd, g) {
    var ls = gd && gd.linescore;
    if (!ls) return "";
    var a = ls.away || [], h = ls.home || [], n = Math.max(4, a.length, h.length);
    // the quarter being played, while the game is on
    var cur = g.state === "in" && g.period ? g.period - 1 : -1;
    var as = Number(g.away.score), hs = Number(g.home.score), lead = isNaN(as) || isNaN(hs) || as === hs ? null : as > hs ? "away" : "home";
    var head = '<tr><th scope="col"><span class="sr-only">Team</span></th>';
    for (var i = 0; i < n; i++) head += '<th scope="col"' + (i === cur ? ' class="cur"' : "") + ">" + (i < 4 ? i + 1 : i === 4 ? "OT" : (i - 3) + "OT") + "</th>";
    head += '<th scope="col">T</th></tr>';
    function row(key, side, list) {
      var r = '<tr><th scope="row">' + esc(abbr(side)) + "</th>";
      for (var i = 0; i < n; i++) r += "<td" + (i === cur ? ' class="cur"' : "") + ">" + esc(list[i] != null && list[i] !== "" ? list[i] : "–") + "</td>";
      return r + '<td class="t' + (lead && lead !== key ? " trail" : "") + '">' + esc(side.score == null ? "–" : side.score) + "</td></tr>";
    }
    return sheetSection("Score by quarter", '<table class="ls"><thead>' + head + "</thead><tbody>" +
      row("away", g.away, a) + row("home", g.home, h) + "</tbody></table>");
  }

  // Where the ball is, on a field that runs left to right for the offense
  // (as Game's drive card does): the line of scrimmage and the line to gain,
  // from the current drive's last snap. Nothing when the drive does not say.
  function sheetField(gd, g, b) {
    var d = gd && gd.drives && gd.drives.current;
    var key = b === g.home ? "home" : b === g.away ? "away" : null;
    if (!d || !key || d.side !== key || d.result) return "";
    var snaps = (d.plays || []).filter(function (p) { return p.offense && p.start && p.start.fromOwn != null; });
    if (!snaps.length) return "";
    var lastP = snaps[snaps.length - 1];
    var kept = lastP.end && lastP.end.fromOwn != null && (!lastP.end.teamId || lastP.end.teamId === lastP.start.teamId);
    var los = kept ? lastP.end.fromOwn : lastP.start.fromOwn;
    var first = kept && lastP.end.distance ? Math.min(100, los + lastP.end.distance) : null;
    var them = b === g.home ? g.away : g.home;
    return '<div class="sh-field" aria-hidden="true">' +
      '<span class="sh-ez">' + esc(abbr(b)) + "</span>" +
      '<span class="sh-turf"><span class="sh-fifty"></span>' +
        (first != null && first < 100 ? '<span class="sh-first" style="left:' + first + '%"></span>' : "") +
        '<span class="sh-los" style="left:' + los + '%"></span>' +
        // last, so the lines pass behind it and it always reads (David,
        // 2026-10-24: a line to gain at the 49 covered it)
        '<span class="sh-fifty-n">50</span></span>' +
      '<span class="sh-ez">' + esc(abbr(them)) + "</span></div>";
  }

  // Win probability as a split bar: each team's share in its own colour,
  // where ESPN publishes one that is not the other's; else quiet greys.
  function sheetWinProb(m, gd, g) {
    var wp = gd && gd.winProb && typeof gd.winProb.homePct === "number" ? gd.winProb.homePct : null;
    if (wp == null) return "";
    function col(side) { var c = gd[side] && gd[side].colors; return c && c.primary ? c.primary : null; }
    var ca = col("away"), ch = col("home");
    if (!ca || !ch || ca === ch) { ca = "var(--s-ink-2)"; ch = "var(--s-line-strong)"; }
    var aw = Math.round((1 - wp) * 100), hw = 100 - aw;
    return '<div class="sh-wp"><p class="sh-sub">Win probability</p>' +
      '<p class="sh-wp-row"><span class="sh-wp-side">' + sideMark(m, g.away) + esc(abbr(g.away)) + ' <b>' + aw + '%</b></span>' +
      '<span class="sh-wp-side"><b>' + hw + "%</b> " + esc(abbr(g.home)) + sideMark(m, g.home) + "</span></p>" +
      '<span class="sh-wp-bar" aria-hidden="true"><span style="width:' + aw + "%;background:" + ca + '"></span><span style="background:' + ch + '"></span></span></div>';
  }

  function sheetSituation(m, gd, g) {
    if (g.state !== "in") return "";
    var r = receiver(g), b = ballSide(g), out = "";
    if (r) out += '<p class="sh-poss">' + sideMark(m, r) + "<span>" + esc(r.name) + " gets the ball to start the second half</span></p>";
    else if (b) {
      var lv = g.live || {}, dd = lv.short && lv.spot ? [lv.short, lv.spot] : [lv.downDistance, ""];
      out += '<p class="sh-poss">' + sideMark(m, b) + "<span>" + esc(b.name) + " has the ball</span></p>" +
             (dd[0] ? '<p class="sh-dd">' + esc(dd[0]) + (dd[1] ? ' <span class="sh-spot">at ' + esc(dd[1]) + "</span>" : "") + "</p>" : "") +
             sheetField(gd, g, b);
    }
    out += sheetWinProb(m, gd, g);
    return out ? sheetSection("Right now", out, "sh-now") : "";
  }

  // The newest plays first, each with its quarter and clock, the yards it
  // gained and what it was (a score, a turnover). The newest is marked.
  // Only snaps: a timeout or the end of a quarter is not one of the last
  // plays (code review, 2026-10-25).
  function sheetPlays(gd, g) {
    if (g.state !== "in" || !gd || !gd.drives) return "";
    var all = [];
    gd.drives.list.forEach(function (d) { d.plays.forEach(function (p) { if (p.text && p.snap !== false) all.push(p); }); });
    var last = all.slice(-3).reverse();
    if (!last.length) return "";
    return sheetSection("Last plays", '<ol class="sh-plays">' + last.map(function (p, i) {
      var at = [p.period ? ui.period(p.period) : "", p.clock].filter(Boolean).join(" ");
      var gain = p.snap !== false && typeof p.yards === "number" && !(p.tags || []).some(function (t) { return /No play/.test(t); })
        ? '<span class="sh-gain' + (p.yards > 0 ? " up" : p.yards < 0 ? " loss" : "") + '">' + (p.yards > 0 ? "+" : p.yards < 0 ? "−" : "") + Math.abs(p.yards) + '<span class="sr-only"> yards</span></span>' : "";
      var tags = ui.playTags(p.tags);
      return "<li" + (i === 0 ? ' class="is-new"' : "") + ">" + (at ? '<span class="sh-at">' + esc(at) + "</span>" : "") +
             '<span class="sh-play">' + esc(p.text) + (tags ? " " + tags : "") + "</span>" + gain + "</li>";
    }).join("") + "</ol>");
  }

  // One row per category, the two teams side by side: the yards large, the
  // rest of ESPN's line under the name.
  function sheetLeaders(m, gd, g) {
    var ld = gd && gd.leaders;
    if (!ld) return "";
    function one(list, cat) { return (list || []).filter(function (r) { return r.category === cat; })[0] || null; }
    var rows = SHEET_LEADERS.map(function (cat) {
      var a = one(ld.away, cat), h = one(ld.home, cat);
      if (!a && !h) return "";
      function cell(side, r) {
        if (!r) return '<span class="sh-ld-cell"></span>';
        return '<span class="sh-ld-cell"><span class="sr-only">' + esc(abbr(side)) + " </span>" +
          '<span class="sh-ld-who">' + esc(r.name) + "</span>" +
          (r.yards != null ? '<span class="sh-ld-n">' + esc(r.yards.toLocaleString("en-US")) + '<span class="sh-ld-u"> yds</span></span>' : "") +
          (r.rest ? '<span class="sh-ld-line">' + esc(r.rest) + "</span>" : "") + "</span>";
      }
      return '<li><span class="sh-ld-cat">' + esc(cat) + "</span>" + cell(g.away, a) + cell(g.home, h) + "</li>";
    }).join("");
    if (!rows) return "";
    return sheetSection("Leaders", '<div class="sh-ld-head" aria-hidden="true"><span>' + sideMark(m, g.away) + esc(abbr(g.away)) + "</span><span>" +
      sideMark(m, g.home) + esc(abbr(g.home)) + '</span></div><ul class="sh-ld">' + rows + "</ul>");
  }
  function sheetBefore(g, m) {
    var ko = ui.kickoff(g.date, g.timeSet), facts = [];
    // a playoff game says which round, and the bowl it is played in
    if (m && m.stage && m.stage.round) facts.push(["Round", [m.stage.round, m.stage.bowl].filter(Boolean).join(" \u00B7 ")]);
    facts.push(["Kickoff", ko.full]);
    if (g.net) facts.push(["TV", g.net]);
    if (g.odds && (g.odds.line || g.odds.total != null))
      facts.push(["Line", [g.odds.line, g.odds.total != null ? "O/U " + g.odds.total : ""].filter(Boolean).join(" · ")]);
    if (g.venue) facts.push(["Venue", g.venue]);
    if (m && m.city && (!g.venue || g.venue.indexOf(m.city.split(",")[0]) < 0)) facts.push(["Location", m.city]);
    return sheetSection("Game info", '<dl class="sh-facts">' + facts.map(function (f) {
      return "<dt>" + esc(f[0]) + "</dt><dd>" + esc(f[1]) + "</dd>";
    }).join("") + "</dl>");
  }

  // A playoff game's matchup (decision 0051): the two teams side by side,
  // the better figure marked; rows Suite has no figure for are left out.
  function sheetMatchup(m, g) {
    var rows = m.matchup;
    if (!rows) return "";
    if (!rows.length) return sheetSection("Matchup", '<p class="sec-quiet">Loading the matchup…</p>');
    function val(r, v) {
      if (v == null) return "\u2014";
      if (r.key === "turnoverMargin") return (v > 0 ? "+" : "") + v;
      if (r.key === "seed" || r.key === "cfpRank") return "No. " + v;
      return typeof v === "number" ? v.toFixed(1).replace(/\.0$/, "") : String(v);
    }
    function cell(r, side) {
      var on = r.better === side;
      return '<span class="sh-mu-v' + (on ? " is-better" : "") + '">' + esc(val(r, r[side])) + (on ? '<span class="sr-only"> (better)</span>' : "") + "</span>";
    }
    return sheetSection("Matchup", '<div class="sh-ld-head" aria-hidden="true"><span>' + sideMark(m, g.away) + esc(abbr(g.away)) + "</span><span>" +
      sideMark(m, g.home) + esc(abbr(g.home)) + '</span></div><ul class="sh-mu">' + rows.map(function (r) {
        return '<li><span class="sh-mu-k">' + esc(r.label) + "</span>" + cell(r, "away") + cell(r, "home") + "</li>";
      }).join("") + "</ul>");
  }

  function sheetHtml(m) {
    var g = m.game;
    if (!g) return '<p class="sec-quiet">' + (m.failed ? "This game didn’t load." : "Loading the game…") + "</p>";
    var as = Number(g.away.score), hs = Number(g.home.score), fin = g.state === "post" && !isNaN(as) && !isNaN(hs) && as !== hs;
    var head = '<div class="sh-score card" aria-hidden="true"><span class="tg-sides">' + side(m, g.away, g, fin ? as > hs : null) + side(m, g.home, g, fin ? hs > as : null) +
               '</span><span class="tg-status">' + status(g) + "</span></div>" + '<p class="sr-only">' + esc(summary(g)) + "</p>";
    var body;
    if (g.state === "pre") body = sheetBefore(g, m) + sheetMatchup(m, g);
    else {
      // last plays before the score by quarter (David, 2026-10-24)
      var more = sheetSituation(m, m.detail, g) + sheetPlays(m.detail, g) + sheetLinescore(m.detail, g) + sheetLeaders(m, m.detail, g);
      body = m.detail ? (more || '<p class="sec-quiet">No details published for this game yet.</p>')
           : sheetSituation(m, null, g) + '<p class="sec-quiet">' + (m.failed ? "The box score didn’t load. It is asked for again while this is open." : "Loading the box score…") + "</p>";
      // a playoff game, under way or over: where it is played, and the matchup
      if (m.stage) body += sheetBefore(g, m) + sheetMatchup(m, g);
    }
    return head + body;
  }

  // The sheet's frame is drawn once per opening; only its body is refilled,
  // so focus and scroll inside it hold while a live game updates.
  var lastSheet = null;
  function sheet(host, m) {
    if (!host) return;
    if (!m) { host.hidden = true; host.innerHTML = ""; lastSheet = null; return; }
    var g = m.game;
    var title = g ? g.away.name + " at " + g.home.name : "Game";
    if (!host.querySelector(".sh")) {
      host.innerHTML = '<div class="sh-scrim" data-close></div>' +
        '<section class="sh" role="dialog" aria-modal="true" aria-labelledby="shTitle" data-no-swipe data-no-pull>' +
          '<div class="sh-top"><h2 class="sh-title" id="shTitle" tabindex="-1"></h2>' +
          '<button type="button" class="sh-close" data-close aria-label="Close">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>' +
          '<div class="sh-body"></div></section>';
      lastSheet = null;
    }
    host.hidden = false;
    var t = host.querySelector(".sh-title");
    if (t.textContent !== title) t.textContent = title;
    // Once a game has kicked off its box score is coming, so the sheet opens
    // at its full height and fills in place - never short, then a jump to
    // tall when the box score lands (David's iPhone, 2026-10-25). Before
    // kickoff it has all it shows already, and fits it.
    host.querySelector(".sh").classList.toggle("tall", !!g && g.state !== "pre");
    var html = sheetHtml(Object.assign({}, m, { eager: true }));
    if (html !== lastSheet) { ui.fill(host.querySelector(".sh-body"), html); lastSheet = html; }
  }

  // The team's own two numbers, as a card with its full field one tap away
  // (W18). Around's, since 2026-11-05 (David: Season Outlook answers "where
  // do we stand", Around's question); before, Home's.
  function outlookCard(metrics) {
    if (!metrics || !metrics.length) return "";                   // no projection: no section
    return '<div class="sec-head"><h2 class="sec-title" id="outHead">Season Outlook</h2>' +
             '<a class="sec-link" href="#outlook">View Full Field' + CHEVRON + "</a></div>" +
      '<div class="card outlook" role="group" aria-labelledby="outHead"><div class="out-metrics">' +
      metrics.map(function (x) {
        // A move that rounds to nothing is not shown as "0".
        var step = x.change == null ? 0 : Math.round(Math.abs(x.change));
        var chg = step >= 1
          ? '<span class="out-chg ' + (x.change > 0 ? "up" : "down") + '"><span aria-hidden="true">' + (x.change > 0 ? "▲" : "▼") +
            "</span>" + step + '<span class="sr-only"> points ' + (x.change > 0 ? "up" : "down") + "</span></span>"
          : "";
        return '<div class="out-metric"><span class="out-value">' + Math.round(x.value) + '<span class="pct">%</span></span>' + chg +
               '<span class="out-label">' + esc(x.label) + " probability</span>" +
               '<span class="out-bar" aria-hidden="true"><span style="width:' + Math.max(0, Math.min(100, x.value)) + '%"></span></span>' +
               (x.stale && x.asOf ? '<span class="out-asof">As of ' + esc(new Date(x.asOf).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })) + "</span>" : "") +
               "</div>";
      }).join("") + "</div>" +
      '<p class="out-credit">Projected odds · ESPN FPI</p></div>';
  }


  // ---- Playoff (decision 0051) ---------------------------------------------------
  // The bracket as the committee seeded it, round by round: each matchup's
  // two sides with their seeds, the score once there is one and the winner
  // marked, then when, where and on what channel. A side not yet decided
  // says which game decides it ("8/9 winner", "Rose Bowl winner"). On a
  // phone the rounds stack; on a desktop they stand side by side.
  var ROUND_TITLE = { "First Round": "First Round", Quarterfinal: "Quarterfinals", Semifinal: "Semifinals",
                      "National Championship": "National Championship" };

  function bkSide(m, x, from, state) {
    if (!x) return '<div class="bk-side is-tbd"><span class="bk-seed" aria-hidden="true"></span>' +
                   '<span class="bk-name">' + esc(from) + " winner</span></div>";
    return '<div class="bk-side' + (state ? " is-" + state : "") + (x.mine ? " mine" : "") + '">' +
             '<span class="bk-seed"><span class="sr-only">Seed </span>' + esc(x.seed) + "</span>" +
             ui.mark(x.providerId ? m.mark(x.providerId) : null, x.name, x.abbr, "plain") +
             '<span class="bk-name">' + esc(x.name) + (x.mine ? '<span class="sr-only"> (selected team)</span>' : "") +
               (state === "won" ? '<span class="sr-only"> (won)</span>' : "") + "</span>" +
             (x.score != null ? '<span class="bk-score">' + esc(x.score) + "</span>" : "") +
           "</div>";
  }

  function bkMeta(g) {
    if (!g) return "";
    var where = (g.stage && g.stage.bowl) || g.venue;
    // the town, unless the bowl names the place or the venue's own name
    // already carries it ("Memorial Stadium (Norman, OK)")
    var town = g.stage && g.stage.bowl ? "" : g.city && where.indexOf(g.city.split(",")[0]) < 0 ? g.city : "";
    var site = [where, town].filter(Boolean).join(" \u00B7 ");
    var when = g.state === "in" || g.state === "post" ? status(g) : (function () {
      var ko = ui.kickoff(g.date, g.timeSet);
      return '<span class="tg-when">' + esc(ko.day + (ko.time ? " \u00B7 " + ko.time : "")) + "</span>" +
             (g.net ? '<span class="tg-net">' + esc(g.net) + "</span>" : "");
    })();
    return '<p class="bk-meta">' + when + (site ? '<span class="bk-site">' + esc(site) + "</span>" : "") + "</p>";
  }

  function bkMatch(m, x) {
    var a = x.winner === "a" ? "won" : x.winner === "b" ? "lost" : "";
    var b = x.winner === "b" ? "won" : x.winner === "a" ? "lost" : "";
    var mine = (x.a && x.a.mine) || (x.b && x.b.mine);
    var inner = bkSide(m, x.a, x.from ? x.from[0] : "", a) + bkSide(m, x.b, x.from ? x.from[1] : "", b) + bkMeta(x.game);
    // a listed game opens its sheet: game info and the matchup (David, 2026-12-06)
    return '<li class="bk-match card' + (mine ? " mine" : "") + (x.game ? " has-game" : "") + '">' +
             (x.game ? '<a class="bk-link" href="#top25/playoff/' + esc(x.game.id) + '">' + inner +
                       '<span class="sr-only"> Open game info and matchup.</span>' + CHEVRON + "</a>" : inner) +
           "</li>";
  }

  function playoff(m) {
    var b = m.bracket;
    if (!b) return quiet("The playoff field has not been seeded yet.");
    var champ = b.champion
      ? '<section class="bk-champ card"><span class="bk-champ-k">National Champion</span>' +
          ui.mark(b.champion.providerId ? m.mark(b.champion.providerId) : null, b.champion.name, b.champion.abbr, "plain") +
          '<span class="bk-champ-n">' + esc(b.champion.name) + "</span></section>"
      : "";
    var note = m.bracketFailed && !m.bracketGames
      ? quiet("Game times and scores didn't load. The seeds and pairings are the committee's.") : "";
    return '<div class="bk">' + champ + note + '<div class="bk-rounds">' + b.rounds.map(function (r, i) {
      return '<section class="bk-round" aria-labelledby="bkR' + i + '"><h2 class="sec-title bk-title" id="bkR' + i + '">' +
               esc(ROUND_TITLE[r.name] || r.name) + "</h2>" +
             '<ol class="bk-list">' + r.matchups.map(function (x) { return bkMatch(m, x); }).join("") + "</ol></section>";
    }).join("") + "</div></div>";
  }

  // ---- mount -------------------------------------------------------------------

  function paint(host, m) {
    if (!host) return;
    if (!host.querySelector("[data-t25]")) {
      host.innerHTML = '<div data-t25="fresh" role="status"></div><div data-t25="strip"></div>' +
                       '<div data-t25="outlook" class="t25-outlook"></div><div data-t25="body" class="t25-body"></div>';
      last = {};
    }
    var html = { fresh: ui.freshBanner(m.fresh), strip: strip(m.view, m.playoff),
                 // The team's Season Outlook leads Around's Games (David, 2026-11-05)
                 outlook: m.view === "games" ? outlookCard(m.outlook) : "",
                 body: m.view === "rankings" ? rankings(m) : m.view === "playoff" ? playoff(m) : games(m) };
    ["fresh", "strip", "outlook", "body"].forEach(function (k) {
      if (last[k] === html[k]) return;
      ui.fill(host.querySelector('[data-t25="' + k + '"]'), html[k]);
      last[k] = html[k];
    });
  }

  return { paint: paint, sheet: sheet, chosenPoll: function (m) { return chosen(m).key; }, calendarNote: calendarNote };
})();
