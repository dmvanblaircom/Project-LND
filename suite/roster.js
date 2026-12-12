/* Suite - Roster: the team's people (reference 09; decisions 0019, 0024
   §8, §9).

   Under the SUITE bar and the Roster title, peer views that follow what the team has
   (TeamOS.roster.views): Depth Chart | Roster | Availability for a team with
   an official depth chart and availability report, Roster alone for one
   without, and Prospects for a team with a recruiting class. Routes:
   #roster/depth[/<unit>], #roster/roster[/<unit>], #roster/availability,
   #roster/prospects.

   Depth Chart: the official chart's title and source, what moved since last
   week, an Offense | Defense | Special Teams control that stays in reach,
   and one card per spot - or, where the team's chart fits the structure
   its configuration names, Offense | Defense on the field, its cards as the
   list, special teams listed under it (decision 0054). A spot keeps every level and every OR (0019):
   first, second and third team, and a first-team OR marked as a battle.
   Each person carries the roster's height, weight, hometown and headshot
   where TeamOS could join them; the headshot is the provider's, loaded from
   where it is hosted, with a designed fallback - never a broken image.

   This file only draws. TeamOS joined, named and decided; nothing here
   fetches, reads a provider payload or names a team.

     Suite.roster.paint(host, model)
       model.views     [{ id, label }] from TeamOS.roster.views
       model.view      the current view id
       model.unit      the unit asked for by the route, or null
       model.depth     TeamOS.roster.depth() | null (none / still loading)
       model.field     { offense, defense } - TeamOS.depthField.unit() for
                       each, or null where the team has no structure or its
                       chart does not fit it: that unit keeps its cards
       model.hasDepth  the team has a depth chart source
       model.history   TeamOS.roster.history() - newest first | null
       model.roster    roster groups (TeamOS.espn.roster) | null (loading)
       model.avail     TeamOS.roster.availability() | null (loading or none)
       model.availLink { url, label, conference } | null - the conference's
                       own report page, for a team with no report Suite reads
       model.query     the roster search, as typed
       model.notes     TeamOS.notes.model() | null - pronunciations, captains
                       and honors from the week's official game notes
       model.prospects { recruits, draft, loaded } - TeamOS.prospects output;
                       loaded once the first read has answered or failed
       model.failed    { depth, roster, avail } - no copy and the network failed
       model.fresh     TeamOS.freshness.summary() output                     */

var Suite = Suite || {};

Suite.roster = (function () {
  "use strict";

  var ui = Suite.ui, esc = ui.esc;
  var CHEVRON = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 6 6 6-6 6"/></svg>';
  var last = {};

  var EXTERNAL = '<svg class="ext" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4"/></svg>';
  var LEVEL = ["", "1st", "2nd", "3rd", "4th"];
  var LEVEL_SAID = ["", "First team", "Second team", "Third team", "Fourth team"];

  function quiet(text) { return '<p class="sec-quiet">' + esc(text) + "</p>"; }
  function fold(s) { return String(s || "").toLowerCase().replace(/[^a-z]/g, ""); }
  function external(url, label) {
    return url ? '<a class="ro-src" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(label || "Source") + EXTERNAL +
                 '<span class="sr-only"> (opens in a new tab)</span></a>' : esc(label || "");
  }

  function strip(m) {
    if (!m.views || m.views.length < 2) return "";
    var href = { depth: "#roster/depth", roster: "#roster/roster", availability: "#roster/availability", prospects: "#roster/prospects" };
    return '<nav class="game-tabs view-tabs" aria-label="Roster views">' + m.views.map(function (v) {
      return '<a href="' + (href[v.id] || "#roster/" + v.id) + '"' + (v.id === m.view ? ' aria-current="page"' : "") + ">" + esc(v.label) + "</a>";
    }).join("") + "</nav>";
  }

  // Offense | Defense | Special Teams, as links: the unit is part of the
  // route, so Back and a shared link keep it.
  var UNIT_ORDER = ["all", "offense", "defense", "specialteams"];
  function unitSeg(view, units, key, suffix) {
    // Offense | Defense | Special Teams, in that order (0024 §8), whatever
    // order the source lists them in; anything else follows.
    units = units.slice().sort(function (a, b) {
      var x = UNIT_ORDER.indexOf(a.key), y = UNIT_ORDER.indexOf(b.key);
      return (x < 0 ? 99 : x) - (y < 0 ? 99 : y);
    });
    return '<nav class="seg-light unit-seg" aria-label="Unit">' + units.map(function (u) {
      return '<a href="#roster/' + view + "/" + esc(u.key) + esc(suffix || "") + '"' + (u.key === key ? ' aria-current="page"' : "") + ">" + esc(u.label) + "</a>";
    }).join("") + "</nav>";
  }
  function pickUnit(units, want) {
    var keys = units.map(function (u) { return u.key; });
    if (want && keys.indexOf(want) > -1) return want;
    return keys.indexOf("offense") > -1 ? "offense" : keys[0];
  }

  // A person's picture: the provider's headshot over a designed fallback -
  // their initials on the team's colours (the number has its own column). A headshot that fails is
  // removed by suite/ui.js and the fallback shows.
  function photo(p) {
    return '<span class="ro-ph' + (p.photo ? "" : " none") + '" aria-hidden="true"><span class="ro-ph-no">' + esc(ui.initials(p.name)) + "</span>" +
           (p.photo ? '<img src="' + esc(p.photo) + '" alt="" loading="lazy" decoding="async" data-fallback>' : "") + "</span>";
  }
  function town(h) { return h && (h.city || h.state) ? [h.city, h.state].filter(Boolean).join(", ") : ""; }
  function weight(w) { return String(w || "").replace(/\s*lbs?$/i, ""); }
  // Height, weight and class as one line - what a phone shows in place of
  // the three columns.
  function bio(p) {
    var t = [p.height, weight(p.weight) ? weight(p.weight) + " lbs" : "", p.classYear].filter(Boolean).join(" · ");
    return t ? '<span class="ro-bio">' + esc(t) + "</span>" : "";
  }

  // ---- Depth Chart ---------------------------------------------------------

  // Listed out on the availability report: an "O" after the name.
  function outMark(out) {
    if (!out) return "";
    var said = out === "out-season" ? "out for the season" : "out for the game";
    return ' <abbr class="ro-out" title="' + said.charAt(0).toUpperCase() + said.slice(1) + '">O</abbr>' +
           '<span class="sr-only"> (' + said + ")</span>";
  }
  // From the week's game notes (David, 2026-10-09): a captain's C after the
  // name, how to say it, and the player's honors - folded, because a
  // preseason All-American can carry twenty.
  function captainMark(n) {
    return n && n.captain ? ' <abbr class="ro-capt" title="Captain">C</abbr><span class="sr-only"> (captain)</span>' : "";
  }
  function sayLine(n) {
    return n && n.say ? '<span class="ro-say"><span class="ro-say-l">Say</span> ' + esc(n.say) + "</span>" : "";
  }
  function honorsFold(n) {
    if (!n || !n.honors.length) return "";
    var k = n.honors.length;
    if (k === 1) return '<span class="ro-honor">' + esc(n.honors[0]) + "</span>";
    return '<details class="ro-honors"><summary>' + k + " honors</summary>" +
           "<ul>" + n.honors.map(function (h) { return "<li>" + esc(h) + "</li>"; }).join("") + "</ul></details>";
  }

  // Moved since the last chart: an arrow, for one chart.
  function moveMark(moved) {
    if (moved !== "up" && moved !== "down") return "";
    return ' <span class="ro-move ' + moved + '" aria-hidden="true" title="Moved ' + moved + ' since the last chart">' +
           (moved === "up" ? "\u25B2" : "\u25BC") + "</span>" +
           '<span class="sr-only"> (moved ' + moved + " since the last chart)</span>";
  }

  function spotCard(s, notes, spot) {
    var rows = [];
    s.levels.forEach(function (lv) {
      lv.players.forEach(function (p, i) {
        var said = (LEVEL_SAID[lv.level] || "Level " + lv.level) + (i ? ", or" : "") + ": ";
        rows.push('<li class="ro-row' + (lv.level === 1 ? " first" : "") + '">' +
          '<span class="ro-lvl">' + (i ? '<span class="ro-or">or</span>' : esc(LEVEL[lv.level] || lv.level)) + "</span>" +
          '<span class="ro-no">' + esc(p.no) + "</span>" + photo(p) +
          '<span class="ro-who"><span class="sr-only">' + esc(said) + '</span><span class="ro-name">' + esc(p.name) +
            captainMark(TeamOS.notes.player(notes, p.name)) + moveMark(p.moved) + outMark(p.out) + "</span>" +
            (town(p.hometown) ? '<span class="ro-town">' + esc(town(p.hometown)) + "</span>" : "") + bio(p) + "</span>" +
          '<span class="ro-ht">' + esc(p.height) + '</span><span class="ro-wt">' + esc(weight(p.weight)) + '</span><span class="ro-cl">' + esc(p.classYear) + "</span>" +
          "</li>");
      });
    });
    var kicker = s.name.indexOf(s.label) === 0 ? "" : '<span class="ro-spot-label">' + esc(s.label + (s.repeated ? " " + s.ordinal : "")) + "</span>";
    return '<section class="card ro-card"' + (spot ? ' data-spot="' + esc(spot) + '" tabindex="-1"' : "") + '><div class="ro-card-head"><h3 class="ro-spot">' + esc(s.name) + "</h3>" + kicker +
           (s.open ? '<span class="ro-battle">Battle</span>' : "") + "</div>" +
           '<div class="ro-cols" aria-hidden="true"><span>#</span><span>Player</span><span>Ht</span><span>Wt</span><span>Class</span></div>' +
           '<ul class="ro-list">' + rows.join("") + "</ul></section>";
  }

  // Which week's chart is on screen: the game picked, else the newest.
  function showing(m) { return m.past ? m.past.n : m.history && m.history[0] ? m.history[0].n : null; }

  // Week by week: each game's changes, and that game's whole chart a tap
  // away (David, 2026-12-12) - #roster/depth/<unit>/game-<n>.
  function history(h, key, showing) {
    if (!h || h.length < 2) return "";
    return '<details class="card ro-fold"><summary><span class="ro-fold-title">Week by week</span>' +
           '<span class="ro-fold-count">' + h.length + ' charts</span><span class="ro-chev" aria-hidden="true"></span></summary>' +
           '<ol class="ro-weeks">' + h.map(function (w, i) {
             var moves = i === h.length - 1 ? "First chart of the season"
               : w.changes.length ? w.changes.length + (w.changes.length === 1 ? " change" : " changes") : "No changes";
             var av = !w.availability ? "" : !w.availability.reported ? "no official availability report"
               : w.availability.out + " out" + (w.availability.questionable ? ", " + w.availability.questionable + " questionable" : "");
             var see = w.n == null ? "" : w.n === showing ? '<span class="ro-week-see is-on">Showing</span>'
               : '<a class="ro-week-see" href="#roster/depth/' + esc(key || "offense") + "/game-" + w.n + '">See this chart</a>';
             return '<li><p class="ro-week"><strong>' + esc(w.game) + "</strong> · " + esc(moves) +
                    (av ? " · " + esc(av) : "") + see + "</p>" +
                    (w.changes.length ? '<ul class="ro-changes">' + w.changes.map(function (c) { return "<li>" + esc(c.text) + "</li>"; }).join("") + "</ul>" : "") +
                    '<p class="ro-week-src">' + external(w.url, w.title || "Source") + "</p></li>";
           }).join("") + "</ol></details>";
  }

  // The chart on the field (David, 2026-12-11): Offense | Defense, the
  // unit in the structure it lines up in, and beside it (below it on a
  // phone) the unit's cards as its list - a tap on a player finds his card,
  // a tap on a card finds his player. Special teams follow as a list: there
  // is no one formation to draw them in.
  function fieldView(m, d, head) {
    // both units the chart has, whether or not each fits its structure: one
    // that does not keeps its cards (Codex, #315) - never disappears
    var units = ["offense", "defense"].filter(function (k) { return d.units.some(function (u) { return u.key === k; }); }).map(function (k) {
      return { key: k, label: d.units.filter(function (u) { return u.key === k; })[0].unit };
    });
    var key = m.unit && units.some(function (u) { return u.key === m.unit; }) ? m.unit : units[0].key;
    var unit = d.units.filter(function (u) { return u.key === key; })[0], f = m.field[key];
    var st = d.units.filter(function (u) { return u.key === "specialteams"; })[0];
    var stList = st && st.slots.length ? '<section class="df-st"><h3 class="df-st-title">' + esc(st.unit) + "</h3>" +
      '<div class="ro-unit" role="region" aria-label="' + esc(st.unit + " depth chart") + '">' +
        st.slots.map(function (s) { return spotCard(s, m.notes); }).join("") + "</div></section>" : "";
    var weeks = history(m.history, key, showing(m));
    if (!f) return head + unitSeg("depth", units, key, m.suffix) +
      '<div class="ro-unit" role="region" aria-label="' + esc(unit.unit + " depth chart") + '">' +
        unit.slots.map(function (s) { return spotCard(s, m.notes); }).join("") + "</div>" + stList + weeks;
    var spotOf = {};
    f.people.forEach(function (p) { if (p.slot) spotOf[p.slot.label + "#" + p.slot.ordinal] = p.spot.id; });
    var box = m.box || 390, desk = box >= 900;
    var width = desk ? Math.min(920, box - 372) : box;
    var svg = Suite.depthField.svg({ formation: f.formation, people: f.people, mode: desk ? "desktop" : "phone", width: width,
                                     title: unit.unit + " on the field: " + f.formation.label });
    return head + unitSeg("depth", units, key, m.suffix) +
      '<div class="df-wrap' + (desk ? " is-desk" : "") + '">' +
        '<section class="df-card" aria-label="' + esc(unit.unit + ", " + f.formation.label) + '">' +
          '<div class="df-head"><strong>' + esc(unit.unit) + "</strong><span>" + esc(f.formation.label) + "</span></div>" +
          '<div class="df-scroll">' + svg + "</div>" +
          '<p class="df-legend"><span><i class="df-key"></i>Starter, number on the marker</span><span><b class="df-key-or">OR</b>co-starters</span>' +
            "<span>" + (desk ? "Second team under each name" : "Tap a player for his spot") + "</span></p></section>" +
        '<div class="ro-unit df-list" role="region" aria-label="' + esc(unit.unit + " depth chart") + '">' +
          unit.slots.map(function (s) { return spotCard(s, m.notes, spotOf[s.label + "#" + s.ordinal]); }).join("") + "</div>" +
      "</div>" +
      stList + weeks;
  }

  function depthView(m) {
    if (!m.hasDepth) return quiet("There is no depth chart source for this team yet.");
    if (!m.depth) return quiet(m.failed && m.failed.depth ? "The depth chart didn’t load. It appears when the connection returns." : "Loading the depth chart…");
    var d = m.depth;
    var units = d.units.map(function (u) { return { key: u.key, label: u.unit }; });
    var key = pickUnit(units, m.unit);
    var unit = d.units.filter(function (u) { return u.key === key; })[0];
    // The season over: last season's chart folded to one row, the roster's
    // space kept for the roster (David, 2026-12-12). Its games stay a tap
    // away under it.
    if (m.folded) return '<section class="card ro-folded">' +
        '<a class="ro-folded-row" href="#roster/depth/' + esc(key) + '/full"><span class="ro-folded-title">' + esc(m.folded.season + " final depth chart") + "</span>" +
          (d.game ? '<span class="ro-folded-game">' + esc(d.game) + "</span>" : "") + '<span class="ro-folded-show">Show</span></a>' +
        '<p class="ro-folded-note">Transfers, graduation and the draft will change this chart before next season.</p></section>' +
        history(m.history, key, null);
    var open = [].concat.apply([], d.units.map(function (u) { return u.slots.filter(function (s) { return s.open; }); })).length;
    var back = m.past ? '<p class="ro-meta">Game ' + m.past.n + " of " + m.past.total + ' · <a class="ro-back" href="#roster/depth/' + esc(key) + '">Back to the latest chart</a></p>'
             : m.full ? '<p class="ro-meta"><a class="ro-back" href="#roster/depth/' + esc(key) + '">Fold it away</a></p>' : "";
    var head = '<section class="card ro-head' + (m.past ? " is-past" : "") + '"><h2 class="ro-title">' + esc(d.title || "Depth Chart") + "</h2>" +
               '<p class="ro-meta">Official depth chart · ' + external(d.source.url, d.source.label) + "</p>" + back +
               (open && !m.past ? '<p class="ro-meta">' + open + (open === 1 ? " starting job" : " starting jobs") + " still open</p>" : "") +
               "</section>";
    if (m.field && (m.field.offense || m.field.defense) && Suite.depthField) return fieldView(m, d, head);
    return head + unitSeg("depth", units, key, m.suffix) +
           '<div class="ro-unit" role="region" aria-label="' + esc(unit.unit + " depth chart") + '">' +
             unit.slots.map(function (s) { return spotCard(s, m.notes); }).join("") + "</div>" +
           history(m.history, key, showing(m));
  }

  // ---- Roster ----------------------------------------------------------------

  // Everyone, or one unit, by jersey number, with one box that finds a
  // player by anything a fan might know: name, number, position, hometown.
  // The list is drawn on its own (list()), so typing never loses focus.
  function rosterUnits(m) {
    var groups = (m.roster || []).filter(function (g) { return g.players.length; });
    return [{ key: "all", label: "All" }].concat(groups.length > 1 ? groups.map(function (g) { return { key: fold(g.label), label: g.label }; }) : []);
  }
  function rosterView(m) {
    if (!m.roster) return quiet(m.failed && m.failed.roster ? "The roster didn’t load. It appears when the connection returns." : "Loading the roster…");
    if (!m.roster.some(function (g) { return g.players.length; })) return quiet("No players are listed yet.");
    var units = rosterUnits(m), key = m.unit && units.some(function (u) { return u.key === m.unit; }) ? m.unit : "all";
    return (units.length > 1 ? unitSeg("roster", units, key) : "") +
      '<label class="ro-search"><span class="sr-only">Find a player by name, number, position or hometown</span>' +
      '<input type="search" id="rosterQ" autocomplete="off" spellcheck="false" placeholder="Name, number, position or hometown"></label>' +
      '<section class="card ro-card"><div data-ro="list"></div></section>';
  }
  function list(m) {
    var units = rosterUnits(m), key = m.unit && units.some(function (u) { return u.key === m.unit; }) ? m.unit : "all";
    var players = [];
    (m.roster || []).forEach(function (g) { if (key === "all" || fold(g.label) === key) players = players.concat(g.players); });
    var q = String(m.query || "").trim().toLowerCase();
    if (q) players = players.filter(function (p) {
      return [p.name, p.jersey, p.position, p.positionName, p.hometown && p.hometown.city, p.hometown && p.hometown.state].join(" ").toLowerCase().indexOf(q) > -1;
    });
    players = players.slice().sort(function (x, y) {
      var a = parseInt(x.jersey, 10), b = parseInt(y.jersey, 10);
      return isNaN(a) && isNaN(b) ? 0 : isNaN(a) ? 1 : isNaN(b) ? -1 : a - b;
    });
    var label = (units.filter(function (u) { return u.key === key; })[0] || {}).label || "All";
    return '<div class="ro-card-head"><h2 class="ro-spot">' + esc(key === "all" ? "Full roster" : label) + "</h2>" +
           '<span class="ro-fold-count" role="status">' + players.length + (players.length === 1 ? " player" : " players") + "</span></div>" +
           (players.length ? '<div class="ro-cols roster" aria-hidden="true"><span>#</span><span>Player</span><span>Ht</span><span>Wt</span><span>Class</span></div>' +
             '<ul class="ro-list">' + players.map(function (p) {
               var n = TeamOS.notes.player(m.notes, p.name);
               return '<li class="ro-row roster"><span class="ro-no">' + esc(p.jersey) + "</span>" + photo({ name: p.name, photo: p.photo }) +
                 '<span class="ro-who"><span class="ro-name">' + esc(p.name) + captainMark(n) + outMark(p.out) + "</span>" + sayLine(n) +
                   '<span class="ro-town">' + esc([p.position, town(p.hometown)].filter(Boolean).join(" · ")) + "</span>" + bio(p) + honorsFold(n) + "</span>" +
                 '<span class="ro-ht">' + esc(p.height) + '</span><span class="ro-wt">' + esc(weight(p.weight)) + '</span><span class="ro-cl">' + esc(p.classYear) + "</span></li>";
             }).join("") + "</ul>"
           : quiet("No player matches “" + q + "”."));
  }

  // ---- Availability ------------------------------------------------------------

  // Both teams in the next game (brief §4.5): ours, and this week's
  // opponent's at #roster/availability/them. The switch shows whenever there
  // is a game-week opponent; each side says plainly when it has no report.
  function availView(m) {
    if (!m.opp) return usAvail(m);
    var sides = [["us", m.usAbbr, "#roster/availability"], ["them", m.opp.abbr || m.opp.name, "#roster/availability/them"]];
    var sw = '<nav class="seg-light seg-mini ro-sides" aria-label="Whose availability">' + sides.map(function (x) {
      return '<a href="' + x[2] + '"' + (m.side === x[0] ? ' aria-current="page"' : "") + ">" + esc(x[1]) + "</a>";
    }).join("") + "</nav>";
    return sw + (m.side === "them" ? themAvail(m.opp) : usAvail(m, m.usName ? m.usName + " Availability" : null));
  }

  function usAvail(m, title) {
    var a = m.avail, l = m.availLink;
    title = title || "Availability Report";
    // The conference publishes its reports where Suite cannot read them: say
    // where they are, and nothing about who is out (0019: never inferred).
    if (!a && l) return '<section class="card ro-head"><h2 class="ro-title">' + esc(title) + "</h2>" +
      '<p class="ro-meta">' + esc((l.conference || "The conference") + " posts") +
      " each conference game's availability report on its own site.</p>" +
      '<p class="ro-meta">' + external(l.url, l.label) + "</p></section>";
    // no report of our own anywhere: the view is here for the opponent's
    if (!a && m.ownAvail === false) return '<section class="card ro-head"><h2 class="ro-title">' + esc(title) + "</h2>" +
      '<p class="ro-meta">Suite doesn’t read an official availability report for ' + esc(m.usName || "this team") + ". No status is inferred from that.</p></section>";
    if (!a) return quiet(m.failed && m.failed.avail ? "The availability report didn’t load. No status is inferred from that." : "Loading the availability report…");
    return report(a, title);
  }

  // The opponent's: its own official report, never inferred (0019). No
  // report Suite reads, one for another week, and one that did not load
  // each say so.
  function themAvail(o) {
    var title = esc(o.name) + " Availability";
    if (o.state === "loading") return quiet("Loading " + o.name + "’s availability report…");
    if (o.state === "failed") return quiet(o.name + "’s availability report didn’t load. No status is inferred from that.");
    if (o.state === "none") return '<section class="card ro-head"><h2 class="ro-title">' + title + "</h2>" +
      '<p class="ro-meta">Suite doesn’t read an official availability report for ' + esc(o.name) + ". No status is inferred from that.</p></section>";
    if (!o.avail) return '<section class="card ro-head"><h2 class="ro-title">' + title + "</h2>" +
      '<p class="ro-meta">' + esc(o.name) + " hasn’t published its official availability report for this game yet. No status is inferred from that.</p></section>";
    return report(o.avail, title, true);
  }

  // One official report: who it lists, by status. `safe` marks a title
  // that is already escaped.
  function report(a, title, safe) {
    var head = '<section class="card ro-head"><h2 class="ro-title">' + (safe ? title : esc(title)) + "</h2>";
    // Never inferred from silence (0019): no report says so; a report that
    // lists nobody says everyone is available.
    if (!a.reported) return head + '<p class="ro-meta">No official availability report is out for ' + esc(a.game || "the next game") +
                             " yet. No status is inferred from that.</p></section>";
    var when = a.effectiveAt ? new Date(a.effectiveAt + "T12:00:00") : null;
    var date = when && !isNaN(when) ? when.toLocaleDateString([], { month: "long", day: "numeric" }) : "";
    head += '<p class="ro-meta">' + (date ? esc(date) + " · " : "") + "Official · " + external(a.source.url, a.source.label) + "</p>" +
            (a.game ? '<p class="ro-meta">Game: ' + esc(a.game) + "</p>" : "") + "</section>";
    if (!a.groups.length) return head + '<section class="card ro-card"><p class="ro-all">The report lists nobody: everyone is available.</p></section>';
    return head + a.groups.map(function (g) {
      return '<section class="card ro-card"><div class="ro-card-head"><h3 class="ro-spot">' + esc(g.label) + "</h3>" +
             '<span class="ro-fold-count">' + g.players.length + "</span></div>" +
             '<ul class="ro-list">' + g.players.map(function (p) {
               return '<li class="ro-row avail">' + photo(p) +
                 '<span class="ro-who"><span class="ro-name">' + esc(p.name) + "</span>" +
                   '<span class="ro-town">' + esc([p.pos, p.detail].filter(Boolean).join(" · ")) + "</span></span></li>";
             }).join("") + "</ul></section>";
    }).join("");
  }

  // The recruiting class, then the team's players on the NFL draft board
  // (Suite.prospects, the cards Home shows after the season). Each says why
  // when it has nothing to show.
  function prospectsView(m) {
    var p = m.prospects || {};
    if (!p.loaded) return quiet("Loading recruiting and the draft board\u2026");
    var c = p.recruits, d = p.draft;
    return (Suite.prospects.recruiting(c, "ro") ||
            quiet(c ? "No commitments" + (c.classYear != null ? " in the " + c.classYear + " class" : "") + " yet." : "The recruiting class didn\u2019t load.")) +
           (Suite.prospects.draft(d, "ro") ||
            quiet(d ? "None of the team\u2019s players are on ESPN\u2019s " + (d.year != null ? d.year + " " : "") + "draft board." : "ESPN\u2019s draft board didn\u2019t load."));
  }

  // A player on the field and his card in the list find each other.
  function pick(host, spot, from) {
    [].forEach.call(host.querySelectorAll(".df-p.sel, .ro-card.sel"), function (e) { e.classList.remove("sel"); });
    if (!spot) return;
    var g = host.querySelector('.df-p[data-spot="' + spot + '"]'), card = host.querySelector('.ro-card[data-spot="' + spot + '"]');
    if (g) g.classList.add("sel");
    if (card) {
      card.classList.add("sel");
      if (from === "field") {
        var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
        card.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
      }
    }
  }
  function bind(host) {
    if (host.__dfBound || !host.addEventListener) return;
    host.__dfBound = true;
    host.addEventListener("click", function (e) {
      var g = e.target.closest && e.target.closest(".df-p");
      if (g) return pick(host, g.getAttribute("data-spot"), "field");
      var card = e.target.closest && e.target.closest(".ro-card[data-spot]");
      if (card && !e.target.closest("a, summary, button")) pick(host, card.getAttribute("data-spot"), "list");
    });
    host.addEventListener("keydown", function (e) {
      var g = e.target.closest && e.target.closest(".df-p");
      if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pick(host, g.getAttribute("data-spot"), "field"); }
    });
    // the field is drawn for its width: a new width draws it again
    var t = null, w = 0;
    if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("resize", function () {
      clearTimeout(t);
      t = setTimeout(function () {
        var b = boxOf(host);
        if (host.__ro && Math.abs(b - w) > 24 && host.querySelector(".df")) { w = b; paint(host, host.__ro); }
      }, 160);
    });
  }
  function boxOf(host) {
    var b = host.querySelector && host.querySelector('[data-ro="body"]');
    return Math.round((b && b.clientWidth) || host.clientWidth || 390);
  }

  function paint(host, m) {
    if (!host) return;
    host.__ro = m;
    // the field takes the desktop grid; set before the field is measured
    if (host.classList) host.classList.toggle("ro-wide", (m.view || "depth") === "depth" && !!(m.field && (m.field.offense || m.field.defense)));
    m = Object.assign({}, m, { box: boxOf(host) });
    bind(host);
    if (!host.querySelector("[data-ro]")) {
      // The team's season is one tap away from its players (David,
      // 2026-10-01: Stats lives under More, linked from Roster).
      host.innerHTML = '<div data-ro="fresh" role="status"></div>' +
        '<p class="ro-stats"><a class="sec-link" href="#stats">Season stats' + CHEVRON + "</a></p>" +
        '<div data-ro="strip"></div><div data-ro="body" class="ro-body"></div>';
      last = {};
    }
    var body = m.view === "roster" ? rosterView(m) : m.view === "availability" ? availView(m) :
               m.view === "prospects" ? prospectsView(m) : depthView(m);
    var html = { fresh: ui.freshBanner(m.fresh), strip: strip(m), body: body };
    ["fresh", "strip", "body"].forEach(function (k) {
      if (last[k] === html[k]) return;
      host.querySelector('[data-ro="' + k + '"]').innerHTML = html[k];
      last[k] = html[k];
      if (k === "body") last.list = null;
    });
    if (m.view === "roster") paintList(host, m);
  }
  // The roster list alone - for each keystroke in the search box.
  function paintList(host, m) {
    var box = host && host.querySelector('[data-ro="list"]');
    if (!box) return;
    var q = host.querySelector("#rosterQ");
    if (q && q.value !== (m.query || "") && document.activeElement !== q) q.value = m.query || "";
    var html = list(m);
    if (last.list === html) return;
    box.innerHTML = html;
    last.list = html;
  }

  return { paint: paint, list: paintList };
})();
