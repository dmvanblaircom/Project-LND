/* Suite - More, and the destinations it owns (reference 10; decisions 0022,
   0024 §17 §18, 0026, 0028).

     #more       the menu: News, Schedule, Stats, Feedback, Share Suite, About Suite
     #news       every story, newest first; each opens its publisher
     #settings   (the header's gear) Team, Appearance (App Style), Data
     #feedback   an email to the Suite team - the fan's mail app sends it
     #about      what Suite is, and where every piece of data comes from

   Each keeps More selected (0028). This file only draws: app.js gathers the
   stories, the fan's App Style, the refresh state and TeamOS's list of this
   team's sources; nothing here fetches, reads a provider payload or names a
   team.

     Suite.more.menu(host)
     Suite.more.news(host, { items: NewsItem[]|null, failed, fresh, team })
     Suite.more.settings(host, { team:{name,abbr,mark}, changeHref, style,
                                 updatedAt, refreshing, online, result,
                                 alerts:{ support, on, busy, denied, note, opts, pick } })
     Suite.more.feedback(host, { href, address })
     Suite.more.about(host, { version, sources: Source[], photos: TeamOS.art.credits() })  */

var Suite = Suite || {};

Suite.more = (function () {
  "use strict";

  var ui = Suite.ui, esc = ui.esc;
  var last = {};

  var CHEVRON = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 6 6 6-6 6"/></svg>';
  var EXTERNAL = '<svg class="ext" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4"/></svg>';
  var NEW_TAB = '<span class="sr-only"> (opens in a new tab)</span>';

  function icon(paths) {
    return '<svg class="mo-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + paths + "</svg>";
  }
  var ICONS = {
    news:     icon('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M7 8.5h10M7 12h4M7 15.5h4"/><rect x="13" y="11.5" width="4" height="4.5" rx=".6"/>'),
    schedule: icon('<rect x="3.5" y="5.5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3.5v4M16 3.5v4"/><path d="M7.5 13.5h.01M12 13.5h.01M16.5 13.5h.01M7.5 17h.01M12 17h.01"/>'),
    // three rising bars on a baseline
    stats:    icon('<path d="M4 20h16"/><rect x="5.5" y="12" width="3" height="6" rx=".5"/><rect x="10.5" y="8" width="3" height="10" rx=".5"/><rect x="15.5" y="4.5" width="3" height="13.5" rx=".5"/>'),
    feedback: icon('<path d="M4.5 5.5h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H10l-4.5 3.5v-3.5h-1a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z"/>'),
    about:    icon('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6h.01"/>'),
    // the share sheet's own glyph: an arrow up out of an open box
    share:    icon('<path d="M12 14.5V3.5M8 7.5l4-4 4 4"/><path d="M8.5 10.5H6.5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-2"/>')
  };

  // Paint only when something changed, so a background refresh never
  // resets a scroll position. When it does change - Settings' Last Updated
  // minute, a story's "min ago" - the markup is replaced, so the control the
  // fan had focused (a link, a radio, a button) is found again in the new
  // markup and given focus back: a keyboard or VoiceOver user is never
  // dropped to the top of the page by a refresh they did not ask for (code
  // review, 2026-10-01).
  var FOCUSABLE = "a[href],button,input,select,textarea,[tabindex]";
  function focusKey(el) {
    return [el.tagName, el.getAttribute("href") || "", el.getAttribute("name") || "", el.value || "",
            el.hasAttribute("data-refresh") ? "refresh" : "", el.hasAttribute("data-more") ? "more" : "",
            (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60)].join("|");
  }
  function put(host, key, html) {
    if (last[key] === html && host.innerHTML) return false;
    var active = document.activeElement, was = null, at = -1;
    if (active && active !== host && host.contains(active)) {
      was = focusKey(active);
      at = Array.prototype.indexOf.call(host.querySelectorAll(FOCUSABLE), active);
    }
    host.innerHTML = html; last[key] = html;
    if (was) {
      var now = Array.prototype.slice.call(host.querySelectorAll(FOCUSABLE));
      var back = now.filter(function (el) { return focusKey(el) === was; })[0] || now[at];
      if (back) back.focus({ preventScroll: true });
    }
    return true;
  }

  // ---- the menu ------------------------------------------------------------

  var MENU = [
    { id: "news",     href: "#news",     title: "News",        sub: "Latest team and national coverage" },
    { id: "schedule", href: "#schedule", title: "Schedule",    sub: "Season schedule, results, and game details" },
    { id: "stats",    href: "#stats",    title: "Stats",       sub: "The team's season, with national ranks" },
    { id: "feedback", href: "#feedback", title: "Feedback",    sub: "Share your thoughts and help us improve" },
    { id: "share",    action: "share",   title: "Share Suite", sub: "Text a friend a link to join you" },
    { id: "about",    href: "#about",    title: "About Suite", sub: "Product info and data sources" }
  ];

  // A destination is a link; Share Suite is an action (the phone's share
  // sheet, or the link copied), so it is a button, and says what it did in
  // the status line under the list.
  function menu(host) {
    var items = MENU.slice();
    // Saved destinations remain reachable when seasonal primary tabs change.
    // The controller repaints More after setSeasonNav, as on route entry.
    if (Suite.nav && Suite.nav.hasPrimary) {
      if (!Suite.nav.hasPrimary("game")) items.splice(2, 0,
        { id: "schedule", href: "#game", title: "Game", sub: "Your team's game details and recap" });
    }
    put(host, "menu", '<ul class="mo-list card" aria-label="More">' + items.map(function (x) {
      var inner = '<span class="mo-badge">' + ICONS[x.id] + "</span>" +
                  '<span class="mo-text"><span class="mo-title">' + esc(x.title) + "</span>" +
                  '<span class="mo-sub">' + esc(x.sub) + "</span></span>";
      return x.action ? '<li><button type="button" class="mo-row" data-' + x.action + ">" + inner + "</button></li>"
                      : '<li><a class="mo-row" href="' + x.href + '">' + inner + CHEVRON + "</a></li>";
    }).join("") + '</ul><p class="mo-note" role="status" data-share-note></p>');
  }

  // ---- News ----------------------------------------------------------------
  // Stories open the original publisher (0024 §17): a new context, rel
  // protections, a visible cue and a spoken one. The first twenty show; the
  // rest are one tap away.

  var FIRST = 20;

  function story(a, now, extra) {
    var img = ui.newsImage(a, "nw");
    return "<li" + (extra ? " data-extra hidden" : "") + '><a class="nw-row" href="' + esc(a.link) +
           '" target="_blank" rel="noopener noreferrer">' + img +
           '<span class="nw-body"><span class="nw-hl">' + esc(a.title) + "</span>" +
           '<span class="nw-meta">' + esc([ui.ago(a.publishedAt, now), a.source].filter(Boolean).join(" · ")) +
           EXTERNAL + '<span class="sr-only"> (opens the original story in a new tab)</span></span></span></a></li>';
  }

  function news(host, m) {
    var fresh = ui.freshBanner(m.fresh), body;
    if (m.items == null) {
      body = '<p class="sec-quiet">' + (m.failed ? "The stories didn’t load. They appear when the connection returns."
                                                 : "Loading the latest stories…") + "</p>";
    } else if (!m.items.length) {
      body = '<p class="sec-quiet">No stories right now.</p>';
    } else {
      var now = Date.now(), more = m.items.length - FIRST;
      body = '<h2 class="sr-only">Latest ' + esc(m.team.name) + " stories</h2>" +
             '<ul class="nw-list card">' + m.items.map(function (a, i) { return story(a, now, i >= FIRST); }).join("") + "</ul>" +
             (more > 0 ? '<button type="button" class="btn btn-secondary nw-more" data-more>Show ' + more + " more " +
                         (more === 1 ? "story" : "stories") + "</button>" : "");
    }
    // A repaint keeps stories the fan already opened up.
    var open = !!host.querySelector("[data-more-done]");
    if (!put(host, "news", '<div data-mo="fresh" role="status">' + fresh + "</div>" + body) || !open) return;
    reveal(host);
  }
  function reveal(host) {
    [].forEach.call(host.querySelectorAll("li[data-extra]"), function (li) { li.hidden = false; });
    var b = host.querySelector("[data-more]");
    if (b) { b.hidden = true; b.setAttribute("data-more-done", ""); }
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-more]");
    if (!b) return;
    var host = b.parentNode, first = host.querySelector("li[data-extra] a");
    reveal(host);
    if (first) first.focus();                      // continue from the first story revealed
  });

  // ---- Settings (0024 §18, amended by 0026) --------------------------------

  function group(id, title, rows) {
    return '<section class="st-group" aria-labelledby="st-' + id + '"><h2 class="sec-title" id="st-' + id + '">' +
           esc(title) + '</h2><div class="card st-card">' + rows + "</div></section>";
  }

  function when(ms) {
    if (!ms) return "";
    var d = new Date(ms), today = new Date();
    var t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return d.toDateString() === today.toDateString() ? "Today, " + t
         : d.toLocaleDateString([], { month: "short", day: "numeric" }) + ", " + t;
  }

  function settings(host, m) {
    var team = group("team", "Team",
      '<div class="st-row"><span class="st-k">Current Team</span><span class="st-v st-team">' +
        m.team.mark + '<span>' + esc(m.team.name) + "</span></span></div>" +
      '<a class="st-row st-link" href="' + esc(m.changeHref) + '"><span class="st-k">Change Team</span>' + CHEVRON + "</a>");

    // One choice, two options, the fan's own (0026). Native radios: arrow
    // keys move between them and the choice is announced as a group.
    var opts = [["team", "Team Style", "Recommended", "Your team’s colors and type lead."],
                ["suite", "Suite Style", "", "Suite’s standard look, the same for every team."]];
    var style = group("appearance", "Appearance",
      '<fieldset class="st-choice"><legend class="st-k">App Style</legend>' + opts.map(function (o) {
        return '<label class="st-opt"><input type="radio" name="appStyle" value="' + o[0] + '"' +
               (m.style === o[0] ? " checked" : "") + '><span class="st-opt-text"><span class="st-opt-name">' + esc(o[1]) +
               (o[2] ? ' <span class="st-rec">· ' + esc(o[2]) + "</span>" : "") + "</span>" +
               '<span class="st-opt-sub">' + esc(o[3]) + "</span></span></label>";
      }).join("") + "</fieldset>");

    var status = m.refreshing ? "Refreshing…"
               : !m.online ? "Offline" + (m.updatedAt ? " · " + when(m.updatedAt) : "")
               : m.updatedAt ? when(m.updatedAt) : "Not yet";
    // The last Refresh Data's outcome, as it actually came out (catch-up
    // review 1.2); before one, what refreshing on its own means.
    var note = m.result || "Scores, news and rankings refresh on their own.";
    var data = group("data", "Data",
      '<div class="st-row"><span class="st-k">Last Updated</span><span class="st-v" data-st="updated">' + esc(status) + "</span></div>" +
      '<div class="st-row st-action"><span class="st-note" data-st="result">' + esc(note) + "</span>" +
        // aria-disabled, not disabled, while busy: a disabled button drops the
        // keyboard focus the fan left on it
        '<button type="button" class="btn btn-secondary" data-refresh' + (m.refreshing ? ' aria-disabled="true"' : "") + ">Refresh Data</button></div>");

    put(host, "settings", team + style + gameAlerts(m) + data);   // keeps the fan's focus (put)
  }

  // Game alerts (W19; round 2 per the notifications brief §2b, David
  // 2026-10-09): on or off for this team, and once on, the fan's choice of
  // alerts - quick picks that set the switches and step aside, one choice
  // for scoring, a switch for everything else. It says plainly when this
  // device cannot get them, and why. Enabling the master switch is the only
  // action that asks the browser for permission.
  var PICKS = [["everything", "Everything"], ["key", "Key moments"], ["final", "Final only"]];
  var SWITCHES = {
    game: [["kickoff", "Kickoff"], ["final", "Final score"], ["delays", "Delays & postponements"],
           ["timeset", "Kickoff time set", "When a TBA game gets its time, or a set time moves"]],
    updates: [["quarters", "End of each quarter"], ["halftime", "Halftime score"],
              ["close", "Close finish", "One alert when it\u2019s a one-score game late in the 4th, and if it goes to overtime"]],
    // About the season, not a game (brief §1 postseason events).
    season: [["cfp", "CFP rankings", "After each Tuesday rankings show, where your team stands"],
             ["selection", "Selection Day", "The morning the playoff field and bowls are named"],
             ["postseason", "Bowl or playoff set", "When your team's postseason game is named, or called off"],
             ["nopost", "No postseason", "Once the field is set, if your team's season is over"]]
  };
  var SCORING = [["off", "Off"], ["mine", "My team\u2019s scores"], ["all", "Every score"]];
  function alertSwitch(o, sw) {
    return '<label class="al-row"><span class="al-text"><span class="al-name">' + esc(sw[1]) + "</span>" +
           (sw[2] ? '<span class="al-sub">' + esc(sw[2]) + "</span>" : "") + "</span>" +
           '<input type="checkbox" role="switch" class="al-switch" name="alert-' + sw[0] + '" data-alert-opt="' + sw[0] + '"' +
           (o[sw[0]] ? " checked" : "") + "></label>";
  }
  function alertOptions(a) {
    var o = a.opts;
    return '<div class="al-opts"><fieldset class="al-set"><legend class="al-legend">Quick picks</legend>' +
      '<div class="al-picks">' + PICKS.map(function (p) {
        return '<button type="button" class="al-pick" data-alert-pick="' + p[0] + '" aria-pressed="' + (a.pick === p[0]) + '">' + esc(p[1]) + "</button>";
      }).join("") + "</div></fieldset>" +
      '<fieldset class="al-set"><legend class="al-legend">Game</legend>' + SWITCHES.game.map(function (sw) { return alertSwitch(o, sw); }).join("") + "</fieldset>" +
      '<fieldset class="al-set"><legend class="al-legend">Scoring</legend><div class="al-seg">' + SCORING.map(function (c) {
        return '<label class="al-row al-choice"><span class="al-text"><span class="al-name">' + esc(c[1]) + '</span></span>' +
               '<input type="radio" name="alertScoring" value="' + c[0] + '"' + (o.scoring === c[0] ? " checked" : "") + "></label>";
      }).join("") + "</div></fieldset>" +
      '<fieldset class="al-set"><legend class="al-legend">Updates</legend>' + SWITCHES.updates.map(function (sw) { return alertSwitch(o, sw); }).join("") + "</fieldset>" +
      '<fieldset class="al-set"><legend class="al-legend">Season</legend>' + SWITCHES.season.map(function (sw) { return alertSwitch(o, sw); }).join("") + "</fieldset>" +
      '<p class="al-help">If alerts don\u2019t arrive, allow Suite in your Focus settings.</p></div>';
  }
  function gameAlerts(m) {
    var a = m.alerts;
    if (!a) return "";
    var name = m.team.name, body;
    if (a.support === "install") {
      body = '<div class="st-row st-action"><span class="st-note">To get game alerts on iPhone or iPad, add Suite to your Home Screen, then turn them on here.</span></div>';
    } else if (a.support !== "ok") {
      body = '<div class="st-row st-action"><span class="st-note">This browser can\u2019t receive game alerts.</span></div>';
    } else if (a.denied && !a.on) {
      body = '<div class="st-row st-action"><span class="st-note">Notifications are off for Suite in this device\u2019s settings. Allow them there, then come back.</span></div>';
    } else {
      var note = a.note || (a.on ? "Choose which " + name + " alerts this device gets."
                                 : "Notifications for " + name + " games: kickoff and the final to start, and scores, quarters and close finishes if you want them.");
      if (a.busy) note = a.on ? "Turning alerts off…" : "Turning alerts on…";
      body = '<div class="al-overview"><label class="al-row"><span class="al-text"><span class="al-name" id="al-master-name">' + esc(name) + ' alerts</span></span>' +
        '<input type="checkbox" role="switch" class="al-switch" name="alert-master" data-alerts="' + (a.on ? "off" : "on") +
        '" aria-labelledby="al-master-name" aria-describedby="al-note"' + (a.on ? " checked" : "") +
        (a.busy ? ' aria-disabled="true" aria-busy="true"' : "") + '></label>' +
        '<p class="al-note" id="al-note" data-st="alerts-note">' + esc(note) + "</p></div>" +
        (a.on && a.opts ? alertOptions(a) : "");
    }
    return group("alerts", "Game Alerts", body);
  }

  // ---- Feedback (0022 #12) -------------------------------------------------
  // Email, not a form: the fan's mail app owns sending, so there is no
  // "sent" state here to fake.

  function feedback(host, m) {
    put(host, "feedback",
      '<section class="card fb-card" aria-labelledby="fbHead"><h2 class="sec-title" id="fbHead">Send Feedback</h2>' +
      "<p>Tell us what’s working, what isn’t, and what you’d like to see next.</p>" +
      '<a class="btn btn-primary fb-cta" href="' + esc(m.href) + '">Email Feedback</a>' +
      '<p class="fb-note">Your email app opens with a message ready to send. It includes your team, the screen you came from and the app version, so we can follow up. Suite doesn’t send anything itself.</p>' +
      '<p class="fb-note">No email app? Write to <a href="mailto:' + esc(m.address) + '">' + esc(m.address) + "</a>.</p></section>");
  }

  // ---- About Suite ---------------------------------------------------------

  var SUPPLIES = {
    scores: "Scores", schedule: "Schedule", rankings: "Rankings", rosters: "Rosters and player photos",
    news: "News", depth: "Official depth chart", availability: "Availability report",
    outlook: "Season Outlook odds", weather: "Kickoff weather", matchup: "Matchup yards allowed", turnovers: "Turnover margin and turnovers", sp: "SP+ rankings"
  };

  function about(host, m) {
    var product = '<section class="card ab-card" aria-labelledby="abHead"><h2 class="sec-title" id="abHead">Suite</h2>' +
      "<p>Your team’s games, rankings, roster and news, in one place.</p>" +
      (m.version ? '<p class="ab-ver">Version ' + esc(m.version) + "</p>" : "") + "</section>";
    var sources = '<section class="ab-sources" aria-labelledby="abSrc"><h2 class="sec-title" id="abSrc">Data Sources</h2>' +
      '<ul class="card ab-list">' + (m.sources || []).map(function (s) {
        var name = s.url ? '<a class="ab-name" href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' +
                             esc(s.name) + EXTERNAL + NEW_TAB + "</a>"
                         : '<span class="ab-name">' + esc(s.name) + "</span>";
        return "<li>" + name + '<span class="ab-what">' +
               esc(s.supplies.map(function (k) { return SUPPLIES[k] || k; }).join(" · ")) + "</span></li>";
      }).join("") + "</ul></section>";
    // Independence (Product, 2026-09-24): the standard statement independent
    // sports apps carry - no affiliation or endorsement, marks used only to
    // identify, third-party data that can lag. Not legal review.
    var legal = '<section class="ab-legal" aria-labelledby="abLegal"><h2 class="sec-title" id="abLegal">Independent App</h2>' +
      "<p>Suite is an independent app. It is not affiliated with, endorsed by or sponsored by the NCAA, any athletic " +
      "conference, college or university, or any team shown, or by the data sources listed above.</p>" +
      "<p>Team names, logos and other marks are the property of their respective owners and are used only to " +
      "identify the teams.</p>" +
      "<p>Scores, schedules, rankings and news come from the sources above and may be delayed or incomplete. " +
      "Suite is for information and entertainment; projected odds are not betting advice.</p></section>";
    // The photographs' credits: each is freely licensed and carries its
    // author and licence (David, 2026-11-20), listed where a fan can find them.
    // Folded (2026-11-26): with a stadium for nearly every team the list ran
    // About past 12,000 px on a phone; each credit stays one tap away.
    var photos = (m.photos || []).length ? '<section class="ab-sources" aria-labelledby="abPhotos"><h2 class="sec-title" id="abPhotos">Photo Credits</h2>' +
      '<details class="card ab-fold"><summary>Stadium photographs (' + m.photos.length + ')<span class="ro-chev" aria-hidden="true"></span></summary>' +
      '<ul class="ab-list">' + m.photos.map(function (p) {
        var c = p.credit || {}, what = p.name + (p.time ? " (" + p.time + ")" : "");
        var by = [c.author, c.license].filter(Boolean).join(" · ");
        return "<li>" + (c.url ? '<a class="ab-name" href="' + esc(c.url) + '" target="_blank" rel="noopener noreferrer">' + esc(what) + EXTERNAL + NEW_TAB + "</a>"
                               : '<span class="ab-name">' + esc(what) + "</span>") +
               '<span class="ab-what">' + esc(by) + (c.changes ? " · " + esc(c.changes) : "") + "</span></li>";
      }).join("") + "</ul></details></section>" : "";
    put(host, "about", product + sources + photos + legal);
  }

  /* A story, before it leaves Suite (David, 2026-12-19: "make sure there is
     always a path back to Suite while reading a news article"): the
     headline, the photo, the source and its summary in a sheet over the
     page, and Read on <source> to open the original. The fan leaves only
     when they choose to, and closing the original comes back to this
     sheet, over the place they were. Suite cannot put a button on another
     site's page; this is the way back it can give. */
  var CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  function storySheet(host, a, now) {
    if (!host) return;
    if (!a) { host.hidden = true; host.innerHTML = ""; return; }
    var src = a.source || "the source";
    // the source is the sheet's own heading; the line under the headline says when
    var meta = ui.ago(a.publishedAt, now || Date.now()) || "";
    host.hidden = false;
    host.innerHTML = '<div class="sh-scrim" data-close></div>' +
      '<section class="sh sy" role="dialog" aria-modal="true" aria-labelledby="syTitle" data-no-swipe data-no-pull>' +
        '<div class="sh-top"><p class="sy-from">' + esc(src) + "</p>" +
          '<button type="button" class="sh-close" data-close aria-label="Close">' + CLOSE + "</button></div>" +
        '<div class="sh-body sy-body">' +
          (a.image ? '<img class="sy-img" src="' + esc(a.image) + '" alt="" decoding="async" data-fallback>' : "") +
          '<h2 class="sy-title" id="syTitle" tabindex="-1">' + esc(a.title) + "</h2>" +
          (meta ? '<p class="sy-meta">' + esc(meta) + "</p>" : "") +
          (a.summary ? '<p class="sy-sum">' + esc(a.summary) + "</p>" : "") +
          '<a class="btn btn-primary sy-read" href="' + esc(a.link) + '" target="_blank" rel="noopener noreferrer">Read on ' + esc(src) +
            EXTERNAL + '<span class="sr-only"> (opens the original story)</span></a>' +
          '<p class="sy-back">The story opens over Suite. Close it to come back here.</p>' +
        "</div></section>";
  }

  return { menu: menu, news: news, settings: settings, feedback: feedback, about: about, story: storySheet };
})();
