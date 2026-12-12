/* Suite - Game, the canonical game screen (references 03 and 04; decisions
   0022 #5, #6, 0024 §7, §14, §15).

   One game - TeamOS's hero game, the same one Home and the nav are about.
   Its lifecycle decides the views:
     pregame  Game Details, with no tab strip (Tickets is hidden in v1)
     live     Drive Tracker | Box Score | Plays | Stats
     final    Box Score | Plays | Stats
   The views are routes (#game/drive ...) that suite/nav.js corrects in place
   when the lifecycle removes one.

   This file only draws. app.js hands over a model of normalized TeamOS
   data; nothing here fetches or reads a provider payload.

     Suite.game.paint(host, model)
       model.team        { name, abbr, markUrl }
       model.oppMark     providerId -> URL
       model.game        normalized Game (null: nothing to show)
       model.detail      GameDetail | null (still loading)
       model.lifecycle   TeamOS.game.lifecycle(game)
       model.view        the current view id
       model.preview     { us: SeasonStat[], them: SeasonStat[] } | null
       model.side        "us" | "them" - Leaders and Box Score team toggle
       model.open        { disclosure key: open? } - the fan's own choices
       model.weather     Weather | null
       model.weatherFx   "rain" | "snow" | null: what is falling at the venue now
                         (TeamOS.weather.effect), drawn faintly on the header
       model.now         Date
       model.base        the route its views hang off: "#game" (default) or
                         "#schedule/<id>"
       model.notes       TeamOS.notes.forGame() | null - the week's official
                         game notes, only for the game they were written for
       model.gameNotes   { url, label, kind: "index" | "schedule" } | null -
                         where the program posts them (team config links)

   The screen is written from the team's side: the team is always on the
   left, whoever is home. */

var Suite = Suite || {};

Suite.game = (function () {
  "use strict";

  var ui = Suite.ui, esc = ui.esc;

  var CHEVRON = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 6 6 6-6 6"/></svg>';
  var TROPHY = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 4h8v5a4 4 0 0 1-8 0V4ZM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4v3h-4z"/></svg>';

  var ordinal = ui.period;
  function state(g) { return Suite.home.cardState(g); }

  // Which side of a GameDetail is the team's.
  function sides(gd, g) {
    if (!gd) return null;
    var usHome = gd.home.mine ? true : gd.away.mine ? false : !!(g && g.home);
    return usHome ? { us: gd.home, them: gd.away, usKey: "home", themKey: "away" }
                  : { us: gd.away, them: gd.home, usKey: "away", themKey: "home" };
  }

  // ---- header -----------------------------------------------------------------

  function countdown(g, now) {
    if (g.timeSet === false) return "";
    var ms = Date.parse(g.date) - now.getTime();
    if (!(ms > 0)) return "";
    var d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4);
    // Each label with a short form, for a face too wide for the long one
    // in the hero's middle column (fit(): "HOURSMINUTES", David 2026-10-07).
    function cell(n, l, s) { return '<span class="cd-cell"><span class="cd-n">' + n + '</span><span class="cd-l"><span class="lbl-long">' + l +
                                    '</span><span class="lbl-short">' + s + "</span></span></span>"; }
    return '<p class="gh-countdown" aria-label="Kickoff in ' + d + " days, " + h + " hours, " + m + ' minutes">' +
           '<span aria-hidden="true">' + cell(d, d === 1 ? "Day" : "Days", d === 1 ? "Day" : "Days") +
           cell(h, h === 1 ? "Hour" : "Hours", h === 1 ? "Hr" : "Hrs") +
           cell(m, m === 1 ? "Minute" : "Minutes", "Min") + "</span></p>";
  }

  // Which side has the ball while it is live: the league's live state on the
  // game (the scoreboard, as on Home - decision 0010), else the game summary.
  function hasBall(m, us, st) {
    if (st !== "live" && st !== "paused") return false;
    var g = m.game, side = us ? "us" : "them";
    // At halftime no one has the ball; the pill under the score says who
    // gets it to start the second half (David, 2026-10-14).
    if (TeamOS.game.halftime(g)) return false;
    if (g.situation && g.situation.possession) return g.situation.possession === side;
    var gd = m.detail || {};
    var mine = gd.home && gd.home.mine ? gd.home : gd.away && gd.away.mine ? gd.away : null;
    var theirs = mine === gd.home ? gd.away : gd.home;
    var s = us ? mine : theirs;
    return !!(s && s.possession);
  }

  function teamBlock(m, us, st) {
    var g = m.game;
    var mark = us ? ui.mark(m.team.markUrl, m.team.name, m.team.abbr, "bare")
                  : ui.mark(m.oppMark(g.oppProviderId), g.oppName, g.oppAbbr, "bare");
    var rank = us ? g.usRank : g.oppRank, rec = us ? g.usRecord : g.oppRecord;
    var score = us ? g.us : g.them;
    var name = us ? m.team.name : g.oppName, abbr = us ? m.team.abbr : g.oppAbbr;
    // A final without a score shows none (B7), as on Home.
    var scored = st === "live" || st === "paused" || (st === "final" && TeamOS.game.scored(g));
    return '<div class="gh-team ' + (us ? "us" : "them") + Suite.home.scoreTone(g, us) + '">' + mark +
             (scored ? '<span class="gh-score">' + esc(score == null ? "0" : score) +
               (hasBall(m, us, st) ? ui.ball("gh-ball poss-ball") + '<span class="sr-only"> (has the ball)</span>' : "") + "</span>" : "") +
             // The short name, and the abbreviation fit() swaps in for BOTH
             // sides when either name will not fit whole (never an ellipsis).
             '<p class="gh-name">' + (rank ? '<span class="gc-rank">#' + rank + "</span> " : "") +
               '<span class="gh-full">' + esc(name) + '</span><span class="gh-abbr">' + esc(abbr || name) + "</span></p>" +
             (rec ? '<p class="gh-record">' + esc(rec) + "</p>" : "") +
           "</div>";
  }

  function tertiary(g, st, wx) {
    var bits = [];
    if (wx && st !== "final" && st !== "canceled" && st !== "postponed")
      bits.push('<span class="gh-wx"><strong>' + esc(wx.tempF + "°F") + "</strong>" + (wx.sky ? " " + esc(wx.sky) : "") +
                (wx.windMph != null ? '<span class="gh-sub">Wind ' + esc(wx.windMph) + " mph</span>" : "") + "</span>");
    if (g.odds && (g.odds.line || g.odds.total != null) && st !== "final" && st !== "canceled")
      // The spread and the total as plain values, stacked as the canonical
      // header has them (decision 0025): no labels, no betting UI.
      bits.push('<span class="gh-odds">' + (g.odds.line ? "<strong>" + esc(g.odds.line) + "</strong>" : "") +
                (g.odds.total != null ? '<span class="gh-odds-ou">O/U ' + esc(g.odds.total) + "</span>" : "") + "</span>");
    return bits.length ? '<div class="gh-extra">' + bits.join("") + "</div>" : "";
  }

  function header(m) {
    var g = m.game, st = state(g), ko = ui.kickoff(g.date, g.timeSet);
    // the bowl or Playoff round names the game; "Neutral site" said nothing
    // (David, 2026-12-12)
    var ev = Suite.scoreboard && Suite.scoreboard.eventName ? Suite.scoreboard.eventName(g) : "";
    var where = g.neutral ? "Neutral site" : g.home ? "Home vs" : "Away at";
    var center = "", halfLine = "", sitLine = "";
    if (st === "upcoming" || st === "delayed" || st === "postponed" || st === "canceled") {
      var when = st === "postponed" ? Suite.home.newDate(g) : st === "canceled" ? ko.day : ko.full;
      center = '<div class="gh-center">' +
        // a bowl at a neutral site names itself over the matchup; a Playoff
        // game on campus still says who is at home (Codex, #318)
        (st === "upcoming" ? (ev && g.neutral ? "" : '<p class="gh-where">' + esc(where) + "</p>")
                           : (Suite.scoreboard && Suite.scoreboard.badge ? Suite.scoreboard.badge(g, m.now) : "")) +  // Home's badge: Delayed, Postponed, Canceled (Codex, #280)
        // Never an ellipsis: fit() shrinks it, then takes the abbreviation.
        // A one- or two-letter word stays with its neighbour - never "E" over
        // "MICHIGAN" (sweep, 2026-10-29).
        '<p class="gh-opp"><span class="go-full">' + esc(glue(g.oppName)) + '</span><span class="go-short">' + esc(g.oppAbbr || g.oppName) + "</span></p>" +
        // Day, time and network each stay whole in the narrow middle: it
        // breaks at a dot, never inside "SEC Network" (sweep, 2026-10-29).
        '<p class="gh-when">' + (st === "upcoming" ? nb(ko.day) + " · " + nb(ko.time) : esc(when)) +
          (g.net && st !== "canceled" ? " · " + nb(g.net) : "") + "</p>" +
        (g.venue ? '<p class="gh-venue">' + esc([g.venue, [g.city, g.venueState].filter(Boolean).join(", ")].filter(Boolean).join(" · ")) + "</p>" : "") +
        (g.series ? '<p class="gh-series">' + esc(g.series) + "</p>" : "") +
        "</div>";
    } else {
      // the same badge as Home's stage: Live, Halftime, Overtime, Delayed,
      // Suspended, End of game, Final (David, 2026-11-25)
      var top = Suite.scoreboard && Suite.scoreboard.badge ? Suite.scoreboard.badge(g, m.now) : "";
      var half = TeamOS.game.halftime(g);
      // the badge says Halftime; the clock line does not repeat it
      var clock = st === "final" || half ? "" : '<p class="gh-clock">' + esc([ordinal(g.period), g.clock].filter(Boolean).join(" · ")) + "</p>";
      // Down and distance at the spot: on its own line under the score, the
      // header's full width. In the centre column it ran into the
      // opponent's name ("1st & Goal | UCLA 2", David's iPhone 2026-12-06).
      sitLine = (st === "live" || st === "paused") && !half && g.situation && g.situation.short
        ? '<p class="gc-situation"><span>' + esc(g.situation.short) + "</span>" + (g.situation.spot ? "<span>" + esc(g.situation.spot) + "</span>" : "") + "</p>"
        : "";
      // at halftime, who gets the ball: Home's words (David, 2026-11-25), on
      // a full-width line under the score, where the sentence has room
      halfLine = half && g.situation && g.situation.receives
        ? '<p class="gc-situation gh-half"><span>' + esc(g.situation.receives === "us" ? m.team.name : g.oppName) + " gets the ball to start the 2nd half</span></p>"
        : "";
      center = '<div class="gh-center">' + top + clock + "</div>";
    }
    // The stadium the game is played in, as on Home (David, 2026-11-20); the
    // team's art when Suite has no photograph.
    var bd = Suite.scoreboard && Suite.scoreboard.backdrop ? Suite.scoreboard.backdrop(m) : null;
    // Once there is a score the names go short on a phone, as on Home's
    // stage (David, 2026-12-06: "#11 IU" on Home, "#11 Indiana" here)
    var scoring = st === "live" || st === "paused" || (st === "final" && TeamOS.game.scored(g));
    return '<section class="game-head on-dark gh-' + st + (scoring ? " is-scoring" : "") + (bd ? bd.cls : "") + '" aria-label="' + esc((ev ? ev + ". " : "") + summary(m, st)) + '">' +
             (bd ? bd.html : ui.art({ photo: m.photo, name: m.team.name, abbr: m.team.abbr, markUrl: m.team.markUrl })) +
             // what is falling at the venue now, over the photograph and
             // under the light that keeps the text readable (brief §6.2)
             (m.weatherFx === "rain" || m.weatherFx === "snow" ? '<div class="wx-fx wx-' + m.weatherFx + '" aria-hidden="true"></div>' : "") +
             '<div class="gh-inner">' +
               // the last game played, while the next is not on the schedule
               (m.noNext ? '<p class="gh-next">' + esc(betweenLine(m.between) || "Next game to be announced") + "</p>" : "") +
               // the bowl or Playoff round, over the matchup at the header's
               // full width: in the middle column "ReliaQuest Bowl" broke in two
               (ev ? '<p class="gh-event" aria-hidden="true">' + esc(ev) + "</p>" : "") +
               '<div class="gh-row" aria-hidden="true">' + teamBlock(m, true, st) + center + teamBlock(m, false, st) + "</div>" +
               (halfLine || sitLine ? '<div aria-hidden="true">' + (halfLine || sitLine) + "</div>" : "") +
               // The countdown under the matchup, the hero's full width: in
               // the middle column its labels ran together in a wider face
               // ("HOURSMINUTES", David 2026-10-07).
               (st === "upcoming" ? countdown(g, m.now) : "") +
               // the conditions follow the game they describe, centred under
               // it (David, 2026-10-01: in the corner it read unbalanced)
               tertiary(g, st, m.weather) +
               '<p class="sr-only">' + esc((ev ? ev + ". " : "") + summary(m, st)) + "</p>" +
             "</div></section>";
  }

  function summary(m, st) {
    var g = m.game, opp = (g.oppRank ? "#" + g.oppRank + " " : "") + g.oppName;
    var vs = g.home || g.neutral ? " versus " : " at ";
    if (st === "final" && !TeamOS.game.scored(g)) return "Final. " + m.team.name + vs + opp + ".";
    if (st === "live" || st === "paused" || st === "final") {
      var line = m.team.name + " " + (g.us || 0) + ", " + opp + " " + (g.them || 0);
      if (st === "final") return "Final. " + line + ".";
      if (st === "paused") return (g.status === "suspended" ? "Suspended" : "Delayed") + ", " + ordinal(g.period) + " quarter. " + line + ".";
      // 0:00 in the 4th before the source says final: the badge says End of
      // game, and so does what a screen reader hears (Codex, #280)
      if (TeamOS.game.endOfGame && TeamOS.game.endOfGame(g)) return "End of game, not yet final. " + line + ".";
      if (TeamOS.game.halftime(g)) return "Halftime. " + line + "." +
        (g.situation && g.situation.receives ? " " + (g.situation.receives === "us" ? m.team.name : g.oppName) + " gets the ball to start the second half." : "");
      return "Live, " + ordinal(g.period) + " quarter" + (g.clock ? ", " + g.clock : "") + ". " + line + "." +
        (g.situation && g.situation.short ? " " + g.situation.short + (g.situation.spot ? " at " + g.situation.spot : "") + "." : "");
    }
    var ko = ui.kickoff(g.date, g.timeSet);
    if (st === "postponed") return "Postponed. " + m.team.name + vs + opp + ". " + Suite.home.newDate(g) + ".";
    if (st === "canceled") return "Canceled. " + m.team.name + vs + opp + ", " + ko.day + ".";
    return (st === "delayed" ? "Delayed. " : "") + m.team.name + vs + opp + ", " + ko.full + (g.net ? ", on " + g.net : "") + ".";
  }

  // ---- the view strip (live and final only) -------------------------------------

  function strip(m) {
    if (m.lifecycle.views.length < 2) return "";           // pregame: one destination, no strip (0024 §7)
    return '<nav class="game-tabs" aria-label="Game views">' + m.lifecycle.views.map(function (v) {
      var on = v.id === m.view;
      return '<a href="' + esc(base(m)) + "/" + esc(v.id) + '"' + (on ? ' aria-current="page"' : "") + ">" + esc(v.label) + "</a>";
    }).join("") + "</nav>";
  }

  // ---- views ---------------------------------------------------------------------

  function card(title, body, right, cls) {
    return '<section class="card gcard' + (cls ? " " + cls : "") + '"><div class="gcard-head"><h2 class="gcard-title">' + esc(title) + "</h2>" +
           (right || "") + "</div>" + body + "</section>";
  }
  function glue(name) {
    return String(name || "").replace(/(^|\s)(\S{1,2}) (?=\S)/g, "$1$2\u00A0").replace(/(\S) (\S{1,2})$/, "$1\u00A0$2");
  }
  function nb(text) { return '<span class="nb">' + esc(text) + "</span>"; }
  function quiet(text) { return '<p class="sec-quiet">' + esc(text) + "</p>"; }

  // Matchup: season averages side by side, the better side marked by an
  // arrow and a tint - as well as its rank, so colour is never the only cue.
  function matchup(m) {
    var p = m.preview;
    if (p === undefined) return card("Matchup", quiet("Loading the matchup…"));
    if (!p || !p.us || !p.them) return "";
    var rows = "";
    p.us.forEach(function (a, i) {
      var b = p.them[i];
      if (!b || a.value == null && b.value == null) return;
      var better = TeamOS.espn.matchupBetter(a, b);
      function cell(s, side) {
        var rk = s.rankText || (s.rank ? ordinalRank(s.rank) : "");
        return '<span class="mu-v ' + side + (better === side ? " better" : "") + '">' +
               '<span class="mu-n">' + esc(s.value == null ? "–" : s.value) + "</span>" +
               (rk ? '<span class="mu-rk">' + esc(rk) + "</span>" : "") +
               (better === side ? '<span class="sr-only"> (better)</span>' : "") + "</span>";
      }
      rows += '<li class="mu-row">' + cell(a, "us") +
              '<span class="mu-l">' + (better === "us" ? '<span class="mu-arrow l" aria-hidden="true"></span>' : "") +
              esc(a.label) + (better === "them" ? '<span class="mu-arrow r" aria-hidden="true"></span>' : "") + "</span>" +
              cell(b, "them") + "</li>";
    });
    if (!rows) return "";
    return card("Matchup", '<p class="mu-teams"><span>' + esc(m.team.abbr) + "</span><span>" + esc(m.game.oppAbbr || m.game.oppName) + "</span></p>" +
                '<ul class="mu-list">' + rows + "</ul>" +
                // the whole season, both teams side by side in game week (W27)
                '<a class="sec-link" href="#stats">Full season stats' + CHEVRON + "</a>",
                '<span class="gcard-note">Season averages</span>');
  }
  function ordinalRank(n) {
    var s = ["th", "st", "nd", "rd"], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  function sideToggle(m, which) {
    var abbrs = { us: m.team.abbr, them: m.game.oppAbbr || m.game.oppName };
    return '<div class="seg-light seg-mini" role="group" aria-label="Team">' + ["us", "them"].map(function (k) {
      return '<button type="button" data-side="' + k + '" aria-pressed="' + (which === k) + '">' + esc(abbrs[k]) + "</button>";
    }).join("") + "</div>";
  }

  function leaders(m, title) {
    var gd = m.detail, s = sides(gd, m.game);
    if (!gd || !gd.leaders || !s) return "";
    var rows = gd.leaders[m.side === "them" ? s.themKey : s.usKey] || [];
    var body = rows.length ? '<ul class="ld-list">' + rows.map(function (r) {
      return '<li><span class="ld-cat">' + esc(r.category) + '</span><span class="ld-name">' + esc(r.name) +
             '</span><span class="ld-line">' + esc(r.line) + "</span></li>";
    }).join("") + "</ul>" : quiet("No leaders published for this team yet.");
    return card(title, body, sideToggle(m, m.side), "gcard-leaders");
  }

  // Where the week's notes came from: their facts are the program's own,
  // so each card carries the source and a link to the document.
  function notesSource(notes) {
    var s = notes.source, label = esc(s.label);
    return '<p class="gn-src">From the game notes \u00b7 ' +
           (s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + label + "</a>" : label) + "</p>";
  }

  function seriesCard(g, notes) {
    var facts = notes && notes.glance.length ? notes.glance : null;
    if (!g.series && !facts) return "";
    // The trophy, rivalry or series name, which the team's configuration
    // verifies. The trophy mark only for a trophy (W21): a rivalry name or a
    // branded game (The Game, the Shamrock Series) has nothing to win. Its
    // story is the program's own, from the week's game notes ("Game Day at a
    // Glance": the all-time series, the last meeting, the trophy) - the
    // trustworthy source the 2026-09-24 Game review waited for. Without
    // notes, the name alone: nothing generic stands in for them.
    var name = g.series ? '<p class="series-name">' + esc(g.series.replace(/^Playing for (the )?/i, "")) + "</p>" : "";
    if (!facts) {
      return '<section class="card gcard series">' + (g.seriesKind === "trophy" ? '<span class="series-ic">' + TROPHY + "</span>" : "") +
             name + "</section>";
    }
    return card("The series",
      (name ? '<div class="series series-in">' + (g.seriesKind === "trophy" ? '<span class="series-ic">' + TROPHY + "</span>" : "") + name + "</div>" : "") +
      '<ul class="gn-facts">' + facts.map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul>" +
      notesSource(notes), "", "gcard-series");
  }

  // By the Numbers: the program's own weekly figures, the number big and the
  // fact it counts beside it. The first six; the rest a tap away.
  var NUMBERS_SHOWN = 6;
  function numberItem(x) {
    return '<li><span class="bn-n">' + esc(x.n) + '</span><span class="bn-t">' + esc(x.text) + "</span></li>";
  }
  function numbersCard(notes) {
    var list = notes && notes.numbers;
    if (!list || !list.length) return "";
    var more = list.slice(NUMBERS_SHOWN);
    return card("By the numbers",
      '<ul class="bn-list">' + list.slice(0, NUMBERS_SHOWN).map(numberItem).join("") + "</ul>" +
      (more.length ? '<details class="bn-more"><summary>' + "Show " + more.length + " more</summary>" +
                     '<ul class="bn-list">' + more.map(numberItem).join("") + "</ul></details>" : "") +
      notesSource(notes), "", "gcard-numbers");
  }

  function linescore(m) {
    var gd = m.detail, s = sides(gd, m.game);
    if (!gd || !gd.linescore || !s) return "";
    var ours = gd.linescore[s.usKey] || [], theirs = gd.linescore[s.themKey] || [];
    var n = Math.max(4, ours.length, theirs.length);
    var head = "<tr><th scope=\"col\"><span class=\"sr-only\">Team</span></th>";
    for (var i = 0; i < n; i++) head += '<th scope="col">' + (i < 4 ? i + 1 : ordinal(i + 1)) + "</th>";
    head += '<th scope="col">T</th></tr>';
    function row(name, list, total) {
      var r = '<tr><th scope="row">' + esc(name) + "</th>";
      for (var i = 0; i < n; i++) r += "<td>" + esc(list[i] != null ? list[i] : "–") + "</td>";
      return r + '<td class="t">' + esc(total == null ? "–" : total) + "</td></tr>";
    }
    return card("Score by quarter", '<table class="ls"><thead>' + head + "</thead><tbody>" +
      row(m.team.name, ours, m.game.us) + row(m.game.oppName, theirs, m.game.them) + "</tbody></table>");
  }

  // Team stats, the team on the left. Bars show the share of the two values
  // when both are plain numbers; the numbers are always text. A header row
  // names the two columns and stays in view under the app bar while the list
  // scrolls, so the numbers are never unlabelled once the game header is gone;
  // each value also carries its team's name for screen readers.
  function statRows(m, limit) {
    var gd = m.detail, s = sides(gd, m.game);
    if (!gd || !gd.teamStats || !s) return "";
    var rows = limit ? gd.teamStats.slice(0, limit) : gd.teamStats;
    var usAb = s.us.abbreviation || s.us.name, themAb = s.them.abbreviation || s.them.name;
    var usSr = '<span class="sr-only">' + esc(s.us.name) + " </span>", themSr = '<span class="sr-only">' + esc(s.them.name) + " </span>";
    return '<ul class="ts-list"><li class="ts-head" aria-hidden="true"><span class="ts-t us">' + esc(usAb) + '</span><span></span>' +
           '<span class="ts-t them">' + esc(themAb) + "</span></li>" + rows.map(function (r) {
      var a = r[s.usKey], b = r[s.themKey];
      var na = parseFloat(a), nb = parseFloat(b), both = isFinite(na) && isFinite(nb) && /^-?[\d.]+$/.test(String(a)) && /^-?[\d.]+$/.test(String(b));
      // A share bar only where more is better; for turnovers it would read backwards.
      var pa = both && !r.lowerWins && na + nb > 0 ? Math.round(na / (na + nb) * 100) : null;
      var better = r.better === s.usKey ? "us" : r.better === s.themKey ? "them" : null;
      return '<li class="ts-row"><span class="ts-v us' + (better === "us" ? " better" : "") + '">' + usSr + esc(a == null ? "–" : a) + "</span>" +
             '<span class="ts-l">' + esc(r.label) + "</span>" +
             '<span class="ts-v them' + (better === "them" ? " better" : "") + '">' + themSr + esc(b == null ? "–" : b) + "</span>" +
             (pa != null ? '<span class="ts-bar" aria-hidden="true"><span class="us" style="width:' + pa + '%"></span><span class="them" style="width:' + (100 - pa) + '%"></span></span>' : "") +
             "</li>";
    }).join("") + "</ul>";
  }

  // ---- drive tracker ---------------------------------------------------------------

  // A drive on a field that always runs left to right for the offense:
  // position = yards from the offense's own goal line.
  function field(drive, m) {
    var W = 1000, H = 230, EZ = 80, FW = W - 2 * EZ, Y = function (v) { return EZ + FW * v / 100; };
    // Only the offense's own snaps: the kickoff that opens a drive is the
    // other team's play, measured from the other end.
    var plays = (drive.plays || []).filter(function (p) { return p.offense && p.start && p.start.fromOwn != null; });
    if (!plays.length) return "";
    // A play's end counts only while the same team still has the ball.
    function endOf(p) {
      return p.end && p.end.fromOwn != null && (!p.end.teamId || p.end.teamId === p.start.teamId) ? p.end.fromOwn : null;
    }
    var start = plays[0].start.fromOwn;
    var lastP = plays[plays.length - 1];
    var los = endOf(lastP) != null ? endOf(lastP) : lastP.start.fromOwn;
    var toGo = endOf(lastP) != null && lastP.end.distance ? lastP.end.distance : null;
    var first = toGo != null ? Math.min(100, los + toGo) : null;
    var s = '<svg class="field" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(driveLabel(drive, m, los)) + '">';
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="10" class="f-turf"/>';
    for (var i = 0; i < 10; i++) if (i % 2) s += '<rect x="' + Y(i * 10) + '" y="0" width="' + FW / 10 + '" height="' + H + '" class="f-stripe"/>';
    s += '<rect x="0" y="0" width="' + EZ + '" height="' + H + '" class="f-ez own' + (drive.mine ? " mine" : "") + '"/>';
    s += '<rect x="' + (W - EZ) + '" y="0" width="' + EZ + '" height="' + H + '" class="f-ez opp' + (drive.mine ? "" : " mine") + '"/>';
    s += '<text x="' + EZ / 2 + '" y="' + H / 2 + '" class="f-ezt" transform="rotate(-90 ' + EZ / 2 + " " + H / 2 + ')">' + esc(drive.mine ? m.team.abbr : (m.game.oppAbbr || "")) + "</text>";
    s += '<text x="' + (W - EZ / 2) + '" y="' + H / 2 + '" class="f-ezt" transform="rotate(90 ' + (W - EZ / 2) + " " + H / 2 + ')">' + esc(drive.mine ? (m.game.oppAbbr || "") : m.team.abbr) + "</text>";
    for (var y = 5; y < 100; y += 5) s += '<line x1="' + Y(y) + '" y1="0" x2="' + Y(y) + '" y2="' + H + '" class="f-line' + (y % 10 ? " thin" : "") + '"/>';
    [10, 20, 30, 40, 50, 60, 70, 80, 90].forEach(function (y) {
      s += '<text x="' + Y(y) + '" y="' + (H - 18) + '" class="f-num">' + (y > 50 ? 100 - y : y) + "</text>";
    });
    if (first != null && first < 100) s += '<line x1="' + Y(first) + '" y1="0" x2="' + Y(first) + '" y2="' + H + '" class="f-first"/>';
    s += '<line x1="' + Y(los) + '" y1="0" x2="' + Y(los) + '" y2="' + H + '" class="f-los"/>';
    var pts = [start].concat(plays.map(function (p) { return endOf(p) != null ? endOf(p) : p.start.fromOwn; }));
    s += '<polyline points="' + pts.map(function (v) { return Y(v) + "," + (H * 0.42); }).join(" ") + '" class="f-path"/>';
    pts.forEach(function (v, i) {
      s += '<circle cx="' + Y(v) + '" cy="' + H * 0.42 + '" r="' + (i === 0 ? 16 : 12) + '" class="' + (i === 0 ? "f-start" : "f-play") + '"/>';
    });
    return s + "</svg>";
  }
  // Whose drive it is, in their colour: ours for our drive, the opponent's
  // for theirs (David, 2026-09-26: an opponent's drive in our colour reads
  // as ours). Of the opponent's two published colours, the one that stands
  // apart from the turf most - by colour, not brightness alone: Illinois
  // orange reads on green although it is barely brighter. Neither far enough
  // (a green team), or none published: neutral white. Ours is the team's
  // accent, as everywhere else.
  var TURF = [0x2E, 0x6A, 0x35];
  function fromTurf(hex) {
    var rgb = [1, 3, 5].map(function (i) { return parseInt(hex.substr(i, 2), 16); });
    return Math.sqrt(rgb.reduce(function (a, v, i) { return a + (v - TURF[i]) * (v - TURF[i]); }, 0));
  }
  function driveColor(d, m) {
    if (d.mine) return null;
    var gd = m.detail || {}, them = gd.home && gd.home.mine ? gd.away : gd.away && gd.away.mine ? gd.home : null;
    var c = them && them.colors || {};
    var options = [c.primary, c.alt].filter(function (x) { return /^#[0-9A-F]{6}$/.test(x || ""); });
    options.sort(function (x, y) { return fromTurf(y) - fromTurf(x); });
    return options.length && fromTurf(options[0]) >= 100 ? options[0] : "#FFFFFF";
  }

  function driveLabel(d, m, los) {
    var who = d.mine ? m.team.name : m.game.oppName;
    var sum = d.summary ? ", " + d.summary : "";
    if (d.result) return "Last drive: " + who + sum + ". Result: " + d.result + ".";
    return "Current drive: " + who + sum + ". Ball at the " + (los <= 50 ? "own " + los : "opponent's " + (100 - los)) + ".";
  }

  // The play-by-play running behind the game clock (TeamOS.game.feedState,
  // computed once per draw by the host as m.feed): the Last Play card says
  // so, and the drive card stops quoting a description and counts the
  // record has not caught up with. One state for both; never an estimate.
  function behind(m) { return !!(m.feed && m.feed.behind); }

  function driveCard(m) {
    var d = m.detail && m.detail.drives && m.detail.drives.current;
    if (!d) return "";
    // While the record is behind, nothing of the drive it holds is shown as
    // current - not whose drive it is, not where the ball is, not a count
    // (David, 2026-11-08: at 12:05 the record called it Notre Dame's drive
    // while Miami had the ball). A neutral card in the platform's own
    // colours says the drive will be back; the field returns with the record.
    if (behind(m)) {
      return card("Latest recorded drive",
        '<div class="pbp-drive-wait"><p>Drive and field position return when the play-by-play catches up.</p></div>',
        '<span class="gcard-note pbp-updating">Drive details updating</span>', "gcard-drive gcard-neutral");
    }
    var svg = field(d, m);
    if (!svg) return "";
    var color = driveColor(d, m), who = d.mine ? m.team.name : (m.game.oppName || "Opponent");
    return card(who + " drive", '<div class="f-wrap"' + (color ? ' style="--drive:' + color + '"' : "") + ">" + svg +
      '<ul class="f-legend" aria-hidden="true"><li><span class="k start"></span>Drive start</li><li><span class="k play"></span>Play</li>' +
      '<li><span class="k los"></span>Line of scrimmage</li><li><span class="k first"></span>First down</li></ul></div>',
      // A finished drive says how it ended ("Touchdown", "Turnover on downs")
      // - the card stays up between possessions until the next snap.
      (d.result || d.summary ? '<span class="gcard-note">' + (d.result ? '<span class="f-result">' + esc(d.result) + "</span>" + (d.summary ? " · " : "") : "") +
        esc(d.summary || "") + "</span>" : ""), "gcard-drive");
  }

  function lastPlay(m) {
    var lp = m.detail && m.detail.lastPlay;
    if (behind(m)) {
      // The latest play the record holds, with its own quarter and clock -
      // not the situation after it, which the record has not caught up with.
      // Its team is the record's attribution, as recorded (a kickoff is the
      // kicking team's), said as the record has it - with the play, not as
      // whose ball it is now.
      var p = m.feed.play, gd = m.detail || {}, tid = p.start && p.start.teamId;
      var side = tid && gd.home && gd.home.key === tid ? gd.home : tid && gd.away && gd.away.key === tid ? gd.away : null;
      return card("Last play", '<div class="pbp-fresh"><p class="pbp-fresh-title">Play-by-play is catching up</p>' +
          '<p class="pbp-fresh-sub">The game clock is ahead of the latest recorded play.</p></div>' +
        '<p class="lp-text"><span class="lp-at">' + esc(ordinal(+p.period)) + " \u00B7 " + esc(p.clock) +
          (side && side.abbreviation ? " \u00B7 " + esc(side.abbreviation) : "") + "</span> " + keepNames(p.text) +
          (p.tags && p.tags.length ? " " + playTags(p.tags) : "") + "</p>" +
        playNotes(p.notes) +
        '<a class="sec-link" href="' + esc(base(m)) + '/plays">View play-by-play' + CHEVRON + "</a>");
    }
    if (!lp) return "";
    return card("Last play", (lp.downDistance ? '<p class="lp-dd">' + esc(lp.downDistance) + "</p>" : "") +
      '<p class="lp-text">' + (lp.at ? '<span class="lp-at">' + esc(lp.at) + "</span> " : "") + keepNames(lp.text) + (lp.tags && lp.tags.length ? " " + playTags(lp.tags) : "") + "</p>" +
      playNotes(lp.notes) +
      '<a class="sec-link" href="' + esc(base(m)) + '/plays">View play-by-play' + CHEVRON + "</a>");
  }

  // ---- plays -----------------------------------------------------------------------

  // Scoring drives, then every drive (David, 2026-10-01, with a fan's
  // feedback: a score should open the drive that made it). Each score is a
  // row that opens its drive's plays, ending with the score itself, marked;
  // anything ESPN logged after it in the drive (a TV timeout, a penalty on
  // the try) stays in the full drive under Drives, so the score is always
  // the last thing a scoring drive shows. A score whose drive the payload
  // does not carry is a plain row, as before.
  // One play, for a fan (TeamOS cleans ESPN's words): where it started and
  // when, what happened, how it ended, and what happened around it.
  var playTags = ui.playTags;
  // "C. Carr" never breaks between the initial and the name.
  function keepNames(t) { return esc(t).replace(/\b([A-Z]\.) (?=[A-Z])/g, "$1\u00a0"); }
  function playNotes(notes) {
    return notes && notes.length ? '<ul class="pl-notes">' + notes.map(function (n) { return "<li>" + keepNames(n) + "</li>"; }).join("") + "</ul>" : "";
  }
  function playRow(p, score) {
    if (p.snap === false) return '<li class="pl-between"><span class="pl-text">' + esc(p.text) + "</span></li>";
    var where = p.start && p.start.short ? p.start.short + (p.start.spot ? " at " + p.start.spot : "") : "";
    return '<li' + (score ? ' class="is-score"' : "") + ">" +
           (where || p.at ? '<span class="pl-meta"><span class="pl-dd">' + esc(where) + "</span>" + (p.at ? '<span class="pl-at">' + esc(p.at) + "</span>" : "") + "</span>" : "") +
           '<span class="pl-text">' + keepNames(p.text) + (p.tags && p.tags.length ? " " + playTags(p.tags) : "") + "</span>" +
           playNotes(p.notes) + "</li>";
  }
  function plays(m) {
    var gd = m.detail;
    if (!gd) return quiet("Loading the plays…");
    var out = "", drives = gd.drives && gd.drives.list || [];
    function driveOf(id) { return id ? drives.filter(function (d) { return d.id === id; })[0] || null : null; }
    function teamOf(d) { return d.mine ? m.team.abbr : (m.game.oppAbbr || m.game.oppName); }
    if (gd.scoring && gd.scoring.length) {
      out += card("Scoring drives", '<ol class="sp-list">' + gd.scoring.map(function (p) {
        var head = '<span class="sp-when">' + esc([ordinal(p.period), p.clock].filter(Boolean).join(" · ")) + "</span>" +
                   '<span class="sp-team">' + esc(p.teamAbbr) + "</span>" +
                   '<span class="sp-text">' + esc(p.text) + "</span>" +
                   (p.awayScore != null ? '<span class="sp-score">' + esc(scoreFor(m, p)) + "</span>" : "");
        var d = driveOf(p.driveId), at = -1;
        if (d) d.plays.forEach(function (q, i) { if (q.id === p.id) at = i; });
        if (at < 0) return '<li class="' + (p.mine ? "mine" : "") + '"><div class="sp-row">' + head + "</div></li>";
        var key = "score-" + p.id, open = m.open && m.open[key];
        return '<li class="' + (p.mine ? "mine" : "") + '"><details data-key="' + esc(key) + '"' + (open ? " open" : "") + ">" +
               '<summary class="sp-row">' + head + '<span class="dr-chev" aria-hidden="true"></span></summary>' +
               (d.summary ? '<p class="sp-drive">' + esc(teamOf(d) + " drive · " + d.summary) + "</p>" : "") +
               '<ol class="pl-list">' + d.plays.slice(0, at + 1).map(function (q, i) { return playRow(q, i === at); }).join("") +
               "</ol></details></li>";
      }).join("") + "</ol>");
    }
    if (drives.length) {
      out += card("Drives", '<ol class="dr-list">' + drives.slice().reverse().map(function (d) {
        var dk = "drive-" + (d.id || ""), dopen = m.open && m.open[dk];
        return '<li><details data-key="' + esc(dk) + '"' + (dopen ? " open" : "") + '><summary><span class="dr-team">' + esc(teamOf(d)) + "</span>" +
               '<span class="dr-sum">' + esc(d.summary || "") + "</span>" +
               '<span class="dr-res">' + esc(d.result || "") + "</span>" +
               '<span class="dr-chev" aria-hidden="true"></span></summary>' +
               '<ol class="pl-list">' + (d.plays || []).map(function (q) { return playRow(q, false); }).join("") + "</ol></details></li>";
      }).join("") + "</ol>");
    }
    return out || quiet("No plays yet.");
  }
  function scoreFor(m, p) {
    var s = sides(m.detail, m.game);
    var us = s.usKey === "home" ? p.homeScore : p.awayScore, them = s.usKey === "home" ? p.awayScore : p.homeScore;
    return us + "–" + them;
  }

  // ---- box score ---------------------------------------------------------------------

  // Which categories start open: the core offense, and any short table that
  // is not defense or special teams. Everything else starts closed.
  var CORE = /^(passing|rushing|receiving)$/i;
  var LONG_OR_SPECIAL = /defen|kick|punt|return/i;
  function openByDefault(t) {
    var k = String(t.key || t.label || "");
    if (CORE.test(k)) return true;
    return !LONG_OR_SPECIAL.test(k) && t.rows.length <= 3;
  }

  function box(m) {
    var gd = m.detail, s = sides(gd, m.game);
    if (!gd) return quiet("Loading the box score…");
    if (!gd.box || !s) return quiet("No box score yet.");
    var which = m.side === "them" ? "them" : "us";
    var tables = gd.box[which === "them" ? s.themKey : s.usKey] || [];
    var who = which === "them" ? m.game.oppName : m.team.name;
    // Every category is its own disclosure: collapse the category, never
    // truncate it. Expanded, it shows every player. The fan's choice is kept
    // across refreshes (model.open); until they choose, the core offense
    // opens and the long defensive and special-teams tables start closed.
    var body = tables.length ? tables.map(function (t) {
      var key = "box-" + which + "-" + (t.key || t.label);
      var open = m.open && key in m.open ? m.open[key] : openByDefault(t);
      var n = t.rows.length;
      return '<details class="bx-cat" data-key="' + esc(key) + '"' + (open ? " open" : "") + ">" +
             '<summary><span class="bx-name">' + esc(t.label || t.title) + "</span>" +
               '<span class="bx-count">' + n + (n === 1 ? " player" : " players") + "</span>" +
               '<span class="bx-state" aria-hidden="true"></span></summary>' +
             '<div class="bx-wrap"><table class="bx" aria-label="' + esc(who + " " + (t.label || t.title)) + '">' +
             '<thead><tr><th scope="col">Player</th>' + t.labels.map(function (l) { return '<th scope="col">' + esc(l) + "</th>"; }).join("") + "</tr></thead>" +
             "<tbody>" + t.rows.map(function (r) {
               return '<tr><th scope="row">' + esc(r.name) + "</th>" + r.stats.map(function (v) { return "<td>" + esc(v) + "</td>"; }).join("") + "</tr>";
             }).join("") + "</tbody></table></div></details>";
    }).join("") : quiet("No box score for this team yet.");
    return card("Box score", body, sideToggle(m, m.side), "gcard-box");
  }

  // Where the program posts its game notes: a maintained notes page, or its
  // schedule, where each game's notes are posted (David, 2026-10-30). The
  // program's own document, read on its own site.
  var EXTERNAL = '<svg class="ext" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4"/></svg>';
  function notesLink(m) {
    var n = m.gameNotes;
    if (!n || !n.url) return "";
    return card(n.kind === "schedule" ? "Schedule and game notes" : "Game notes",
      '<a class="ro-src gn-link" href="' + esc(n.url) + '" target="_blank" rel="noopener noreferrer">' + esc(n.label) + EXTERNAL +
      '<span class="sr-only"> (opens in a new tab)</span></a>', "", "gcard-docs");
  }

  // ---- compose -------------------------------------------------------------------------

  function body(m) {
    var g = m.game, v = m.view;
    if (m.lifecycle.phase === "pregame") {
      return matchup(m) + leaders(m, "Leaders (season)") + seriesCard(g, m.notes) + numbersCard(m.notes) + notesLink(m);
    }
    if (v === "drive") {
      var html = driveCard(m) + lastPlay(m) + linescore(m);
      var sr = statRows(m, 6);
      if (sr) html += card("Game stats", sr + '<a class="sec-link" href="' + esc(base(m)) + '/stats">View all stats' + CHEVRON + "</a>");
      return html || quiet(m.detail ? "The drive tracker fills in once the first drive starts." : "Loading the game…");
    }
    if (v === "plays") return plays(m);
    if (v === "stats") {
      if (!m.detail) return quiet("Loading the stats…");
      return (statRows(m) ? card("Team stats", statRows(m)) : "") + linescore(m) + leaders(m, "Leaders") || quiet("No stats yet.");
    }
    return box(m) + linescore(m) + notesLink(m);                // box, the final default
  }

  // Game Info, beside the views on desktop (the boards of 2026-11-20): when
  // and where, the broadcast, the kickoff weather and the line - each only
  // when the source has it; the line only before kickoff (decision 0025).
  // On a phone the header already says all of it, so the panel is not shown.
  function info(m) {
    var g = m.game, st = state(g), ko = ui.kickoff(g.date, g.timeSet), wx = m.weather, rows = [];
    function row(k, v, sub) { rows.push('<div class="gi-row"><dt>' + esc(k) + "</dt><dd>" + v + (sub ? '<span class="gi-sub">' + esc(sub) + "</span>" : "") + "</dd></div>"); }
    if (ko.day) row("Date", esc(ko.day));
    if (g.timeSet !== false && ko.time && st !== "final") row("Kickoff", esc(ko.time));
    if (g.venue) row("Venue", esc(g.venue), [g.city, g.venueState].filter(Boolean).join(", "));
    if (g.net) row("TV", esc(g.net));
    if (wx && st !== "final" && st !== "canceled" && st !== "postponed")
      row(st === "live" || st === "paused" ? "Weather now" : "Kickoff weather", esc(wx.tempF + "°F") + (wx.sky ? " " + esc(wx.sky) : ""), wx.windMph != null ? "Wind " + wx.windMph + " mph" : "");
    if (g.odds && (g.odds.line || g.odds.total != null) && (st === "upcoming" || st === "delayed"))
      row("Line", esc([g.odds.line, g.odds.total != null ? "O/U " + g.odds.total : ""].filter(Boolean).join(" · ")));
    if (g.series) row("Series", esc(g.series));
    return rows.length ? card("Game Info", '<dl class="gi-list">' + rows.join("") + "</dl>", "", "gi") : "";
  }

  // The names row follows ui.fitNames: never an ellipsis, both sides alike.
  // The opponent's title shrinks to fit (to 18px, then its abbreviation),
  // and the countdown's labels take their short forms when they must.
  function fit(host) {
    ui.fitNames(host, ".gh-row", ".gh-name");
    ui.fitText(host, ".gh-opp", 18);
    ui.fitLabels(host, ".gh-countdown > span");
  }

  // One module draws the hero game on Game and any game opened from
  // Schedule, so what each host last received is remembered per host.
  function paint(host, m) {
    if (!host) return;
    var last = host.__gameLast || (host.__gameLast = {});
    if (!m.game) {
      host.innerHTML = '<section class="game-empty">' + quiet("No game to show right now.") +
        '<a class="btn btn-secondary" href="#schedule">Full Schedule' + CHEVRON + "</a></section>";
      host.__gameLast = {};
      return;
    }
    if (!host.querySelector("[data-game]")) {
      host.innerHTML = '<div data-game="head"></div><div data-game="strip"></div>' +
        '<div class="game-schedule"><a class="sec-link" href="#schedule">Full Schedule' + CHEVRON + "</a></div>" +
        '<div data-game="body" class="game-body"></div>' +
        '<aside data-game="info" class="game-side" aria-label="Game information"></aside>';
      last = host.__gameLast = {};
    }
    var html = { head: header(m), strip: strip(m), body: body(m), info: info(m) };
    ["head", "strip", "body", "info"].forEach(function (k) {
      if (last[k] === html[k]) return;
      var el = host.querySelector('[data-game="' + k + '"]');
      ui.fill(el, html[k]);
      last[k] = html[k];
      if (k === "head") fit(host);
    });
  }
  // Where this game's views live: #game for the hero, #schedule/<id> for a
  // game opened from Schedule (model.base).
  function base(m) { return m.base || "#game"; }

  // Where the season stands while no game is listed to come, in one line
  // (TeamOS.season.between; David, 2026-12-07: "Something that doesn't just
  // say \"not scheduled\" when they are in the playoff"). "" for nothing.
  function winnerOf(f) {
    if (!f) return "TBD";
    var sides = (f.a || "TBD") + "\u2013" + (f.b || "TBD");
    return "winner of " + (f.bowl ? f.bowl + " (" + sides + ")" : sides);
  }
  function dash(rec) { return String(rec || "").replace(/-/g, "\u2013"); }
  function betweenLine(b) {
    if (!b) return "";
    var day = function (iso) { return iso ? ui.kickoff(iso).day : ""; };
    var join = function (parts) { return parts.filter(Boolean).join(" \u00B7 "); };
    switch (b.kind) {
      case "awaiting":
        return join(["Awaiting bowl & Playoff selection",
                     b.selection ? (b.selection.live ? "On now" : day(b.selection.start)) : ""]);
      case "complete": return join(["Season complete", dash(b.record)]);
      case "playoff":
        return join(["CFP " + b.round, b.bowl, "vs " + (b.opp ? b.opp.name : winnerOf(b.from)), day(b.date)]);
      case "bowl": return join([b.bowl || "Bowl game", b.opp ? "vs " + b.opp : "", day(b.date)]);
      case "postseason": return "Next game to be announced";
      case "out": return join(["Season over", "Lost in the CFP " + b.round]);
      case "bowl-result": return join(["Season complete", b.bowl ? (b.won ? "Won the " : "Lost the ") + b.bowl : ""]);
      case "champion": return "National champions";
    }
    return "";
  }

  return { paint: paint, sides: sides, betweenLine: betweenLine, winnerOf: winnerOf };
})();
