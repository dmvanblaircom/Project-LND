/* Suite navigation: the in-page router and the primary nav.

   Routes are the page's hash - #home, #top25/rankings, #roster/availability -
   because the Suite is a static page on GitHub Pages: a hash route needs no
   server, the browser's Back walks it, and a link to one opens that view
   (decision 0023). There is ONE route state, location.hash; nothing else
   remembers where the fan is.

     location.hash  ->  Suite.nav.current()  ->  { screen, path, view }
                                   |
                  painted here:    v   the nav's current item, the team context,
                                       the screen's heading, focus
                  handled by app:      Suite.nav.on(fn) - which content shows

   Every screen wears the same header (David, 2026-10-01, superseding the
   three-header rule of decisions 0023 and 0024 section 6): the SUITE bar
   with the selected team as quiet context - its mark and name - as Top 25
   first had it. Under it, a screen names itself with a visible page title,
   except where a hero already leads the page (Home, Game, and a game opened
   from Schedule); there the title is for assistive technology only.
   Schedule has no primary nav item of its own: it is a secondary destination
   owned by More, so More stays selected on every Schedule route - the list,
   Results and a game opened from it (decision 0028). News, Settings,
   Feedback and About Suite follow the same rule as they are rebuilt.

   A screen with peer views (Top 25's Games | Rankings) lists them; the first
   is the default, so #top25 opens Games and #top25/rankings opens Rankings.
   Game's views change with the game's lifecycle, so the app sets them
   (setViews). A route naming a view the screen does not have is corrected in
   place - the history entry is REPLACED, never added to, and the change is
   announced - so no dead route is left active and Back never leads to one
   (decision 0024 §15).

   A horizontal swipe on a screen's content moves to its next or previous
  peer view - the same route a tap on the view's tab makes, so Back walks it
  (David, 2026-10-01: sub-views only, never the primary tabs). See swipe()
  below for what counts as a swipe; the tabs stay, so nothing depends on it.

  Pulling a screen down from its top refreshes it - the same refresh as
  Settings' Refresh Data (David, 2026-10-01). See pull() below; Settings
  keeps the button, so nothing depends on the gesture.

  Selected and live are different things (decision 0024 §1): aria-current
   marks the destination the fan is on; setGameState() raises the Game
   control because a game is under way, wherever the fan is.

   This file names no team and no provider. */

var Suite = Suite || {};

Suite.nav = (function () {
  "use strict";

  var SCREENS = {
    home:     { hero: true,  title: "Home"     },
    // Around (David, 2026-11-05): the route stays #top25.
    top25:    { title: "Around",
                views: [{ id: "games", label: "Games" }, { id: "rankings", label: "Rankings" }] },
    game:     { hero: true,  title: "Game"     },
    roster:   { title: "Roster",
                views: [{ id: "depth", label: "Depth Chart" }, { id: "roster", label: "Roster" },
                        { id: "availability", label: "Availability" }] },
    more:     { title: "More"     },
    // Schedule | Results; #schedule/<game id> opens one game in the Game
    // layout, under its hero, with a way back to the list.
    schedule: { title: "Schedule", owner: "more",
                views: [{ id: "schedule", label: "Schedule" }, { id: "results", label: "Results" }],
                item: /^[0-9]+$/, itemHero: true, itemTitle: "Game" },
    // Season Outlook's full field (W18): Around's since 2026-11-05 (Home's
    // before), reached from its Season Outlook card, so Around stays
    // selected. Playoff | National Title.
    outlook:  { title: "Season Outlook", owner: "top25",
                views: [{ id: "playoff", label: "Playoff" }, { id: "title", label: "National Title" }] },
    // More's other destinations (reference 10), each a secondary destination
    // that keeps More selected (decision 0028).
    news:     { title: "News",        owner: "more" },
    // The team's season (W27): reached from More, Roster and Game's Matchup.
    // Team | Players (W27 Phase 2).
    stats:    { title: "Stats",       owner: "more",
                views: [{ id: "team", label: "Team" }, { id: "players", label: "Players" }] },
    // Settings is the header's gear, not More's: nothing in the nav is
    // selected there. "#more/settings" still opens it (from More's day).
    settings: { title: "Settings",    moreAlias: true },
    feedback: { title: "Feedback",    owner: "more" },
    about:    { title: "About Suite", owner: "more" }
  };
  var DEFAULT = "home";

  // The Game control's states (decision 0024 §14). Raised means a game is
  // under way; only an actually active one pulses. A delay before kickoff,
  // a postponement or a cancellation is not one of these: Game stays normal.
  var GAME_STATES = {
    live:      { raised: true, pulse: true,  say: ", live now",  chip: "Live" },
    delayed:   { raised: true, pulse: false, say: ", delayed",   chip: "Delayed" },
    suspended: { raised: true, pulse: false, say: ", suspended", chip: "Suspended" }
  };

  var listeners = [];
  var last = null;
  var slide = null;                       // "next" | "prev": the view a swipe just asked for
  var primary = ["home", "top25", "game", "roster", "more"];
  var primaryNodes = {};
  var gameState = null;

  function $(id) { return document.getElementById(id); }

  function hasPrimary(screen) { return primary.indexOf(screen) > -1; }

  // The controller supplies league-calendar decisions independently of the
  // team's phase: Game may return before the preseason poll. Around stays
  // all year. No dates or phase inference belong here.
  // Omitted flags safely restore the current in-season destinations.
  function setSeasonNav(model) {
    model = model || {};
    var nav = $("navbar");
    if (!nav) return;
    // Around stays all year (David, 2026-11-05); News lives on Home and More.
    var next = ["home", "top25", model.game === false ? "schedule" : "game", "roster", "more"];
    if (next.join("|") === primary.join("|")) return;
    [].slice.call(nav.querySelectorAll(".nav-item[data-screen]")).forEach(function (a) {
      primaryNodes[a.getAttribute("data-screen")] = a;
    });
    var icons = {
      schedule: '<rect x="3.5" y="5.5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3.5v4M16 3.5v4M7.5 13.5h.01M12 13.5h.01M16.5 13.5h.01M7.5 17h.01M12 17h.01"/>'
    };
    next.forEach(function (screen, i) {
      var node = primaryNodes[screen];
      if (!node && icons[screen]) {
        node = document.createElement("a");
        node.className = "nav-item";
        node.setAttribute("data-screen", screen);
        node.href = "#schedule/results";
        node.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
          icons[screen] + "</svg><span>" + SCREENS[screen].title + "</span>";
        primaryNodes[screen] = node;
      }
      var old = nav.children[i];
      if (node && old !== node) {
        var focused = old && old.contains(document.activeElement);
        nav.replaceChild(node, old);
        if (focused) node.focus({ preventScroll: true });
      }
    });
    primary = next;
    paint(current());
    setGameState(gameState);
  }

  function viewIds(screen) {
    var v = SCREENS[screen] && SCREENS[screen].views;
    return v ? v.map(function (x) { return x.id; }) : null;
  }
  function viewLabel(screen, id) {
    var v = (SCREENS[screen].views || []).filter(function (x) { return x.id === id; })[0];
    return v ? v.label : id;
  }

  // "#top25/rankings/ap" -> { screen: "top25", path: ["rankings", "ap"], view: "rankings" }.
  // A screen that opens items takes one by id: "#schedule/401858453/box" ->
  // { screen: "schedule", item: "401858453", path: [...], view: null }; the
  // item's own views are its opener's to judge.
  // Anything unknown is Home: an old bookmark or a typo still opens the app.
  // A screen with views always has one: the path's, or the default. `invalid`
  // says the path named a view this screen does not have.
  function parse(hash) {
    var parts = String(hash || "").replace(/^#\/?/, "").split("/").filter(Boolean)
      .map(function (p) { return p.toLowerCase(); });
    // "#more/news" is the older spelling of "#news": the same screen, and
    // the address is corrected in place.
    if (parts[0] === "more" && SCREENS[parts[1]] && (SCREENS[parts[1]].owner === "more" || SCREENS[parts[1]].moreAlias)) {
      return { screen: parts[1], path: parts.slice(2), view: null, invalid: false, alias: true };
    }
    var screen = SCREENS[parts[0]] ? parts[0] : DEFAULT;
    var path = SCREENS[parts[0]] ? parts.slice(1) : [];
    var ids = viewIds(screen), view = null, invalid = false;
    var def = SCREENS[screen];
    if (def.item && path.length && def.item.test(path[0])) {
      return { screen: screen, path: path, view: null, item: path[0], invalid: false };
    }
    if (ids) {
      if (path.length && ids.indexOf(path[0]) > -1) view = path[0];
      else { view = ids[0]; invalid = path.length > 0; }
    }
    return { screen: screen, path: path, view: view, invalid: invalid };
  }

  function current() { return parse(location.hash); }

  function href(screen, path) {
    return "#" + [screen].concat(path || []).join("/");
  }

  // Navigate. A new route is a history entry, so Back returns to it; asking
  // for the route already showing does nothing.
  function go(screen, path) {
    var h = href(screen, path);
    if (location.hash === h) return;
    location.hash = h;
  }

  function announce(msg) {
    var live = $("live");
    if (live && msg) live.textContent = msg;
  }

  // Correct the route in place: the same history entry, a different view. No
  // reload, no new Back step, focus left where it is, the change announced.
  function replace(screen, path, note) {
    var h = href(screen, path);
    if (location.hash !== h) history.replaceState(history.state, "", h);
    apply(false, true);
    announce(note);
  }

  // Give a screen a new set of peer views - Game's, as its lifecycle moves.
  // A view that still exists is kept; one that does not moves to the new
  // default. `why` prefixes the announcement ("Final.").
  function setViews(screen, views, why) {
    if (!SCREENS[screen]) return;
    SCREENS[screen].views = views && views.length ? views.slice() : undefined;
    var r = current();
    if (r.screen !== screen) return;
    if (r.invalid) {
      replace(screen, [r.view], [why, "Showing " + viewLabel(screen, r.view) + "."].filter(Boolean).join(" "));
    } else {
      apply(false, true);                 // same route, new meaning: repaint, keep focus
    }
  }

  function paint(route) {
    var def = SCREENS[route.screen];
    var hero = route.item ? !!def.itemHero : !!def.hero;
    var title = route.item && def.itemTitle ? def.itemTitle : def.title;

    // The nav: one current item - the screen's own, or for a secondary
    // destination the primary item that owns it (decision 0028).
    var selected = hasPrimary(route.screen) ? route.screen : def.owner ||
      (route.screen === "game" || route.screen === "top25" ? "more" : route.screen);
    [].slice.call(document.querySelectorAll(".nav-item[data-screen]")).forEach(function (a) {
      if (a.getAttribute("data-screen") === selected) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });

    // One header everywhere; the one heading that names the screen is
    // visible unless a hero leads it.
    var ctx = $("barContext"), gear = $("barGear"), sr = $("screenHead");
    if (ctx) ctx.hidden = false;
    if (gear) {
      gear.hidden = false;
      if (route.screen === "settings") gear.setAttribute("aria-current", "page");
      else gear.removeAttribute("aria-current");
    }
    if (sr) {
      sr.textContent = title;
      sr.hidden = false;
      sr.className = hero ? "sr-only" : "page-title";
    }
  }

  // After a navigation - not on first load, and not after a correction the
  // fan did not ask for - focus moves to the new screen's heading, so
  // keyboard and screen-reader users start there rather than on a nav link
  // that no longer describes what is on screen.
  function focusHeading(route, keepScroll) {
    var h = $("screenHead");
    if (h && h.focus) { h.focus({ preventScroll: true }); }
    if (!keepScroll) window.scrollTo(0, 0);
  }

  function apply(first, quiet) {
    var route = current();
    if (route.alias) { replace(route.screen, route.path); return; }
    if (route.invalid) {
      // A dead view in the address: replace it rather than show it. On first
      // load this is a stale bookmark; later, a lifecycle or a typo.
      replace(route.screen, [route.view], "Showing " + viewLabel(route.screen, route.view) + ".");
      return;
    }
    var changed = !last || last.screen !== route.screen || last.path.join("/") !== route.path.join("/");
    // Opening or leaving an item is a new place, like a new screen.
    var screenChanged = !last || last.screen !== route.screen || (last.item || null) !== (route.item || null);
    // Back from an item to its list: the list's own place is the app's to
    // restore, so the scroll is left alone.
    var backToList = !!(last && last.item && !route.item && last.screen === route.screen);
    last = route;
    paint(route);
    listeners.forEach(function (fn) { fn(route, first); });
    if (!first && !quiet && changed && screenChanged) focusHeading(route, backToList);
    if (slide) { slideIn(slide); slide = null; }
  }

  /* ---- swiping between a screen's peer views ----

     A swipe is a single finger moving at least SWIPE_MIN px sideways, at
     least SWIPE_RATIO times as far as it moved up or down, within
     SWIPE_MS - so a vertical scroll is never taken for one. It is ignored
     when it starts on anything that scrolls sideways itself (the news row,
     the drive tracker, a wide table), on a form control, inside an element
     marked data-no-swipe, or within SWIPE_EDGE px of either screen edge,
     where the system's own gestures live. Left goes to the next view,
     right to the previous; the first and last views stop there. A screen
     with one view, or an item opened from a list, does not swipe. */
  var SWIPE_MIN = 60, SWIPE_RATIO = 1.5, SWIPE_MS = 800, SWIPE_EDGE = 20;
  function scrollsSideways(el, stop) {
    for (; el && el !== stop && el.nodeType === 1; el = el.parentNode) {
      if (el.hasAttribute("data-no-swipe")) return true;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable) return true;
      var ox = getComputedStyle(el).overflowX;
      if ((ox === "auto" || ox === "scroll") && el.scrollWidth > el.clientWidth + 1) return true;
    }
    return false;
  }
  function neighbour(route, dir) {
    var ids = viewIds(route.screen);
    if (!ids || ids.length < 2 || route.item || !route.view) return null;
    var i = ids.indexOf(route.view) + (dir === "next" ? 1 : -1);
    return i >= 0 && i < ids.length ? ids[i] : null;
  }
  function slideIn(dir) {
    var el = document.querySelector("#main > div:not([hidden])");
    if (!el) return;
    el.classList.remove("view-in-next", "view-in-prev");
    void el.offsetWidth;                   // restart the animation if one is running
    el.classList.add("view-in-" + dir);
    el.addEventListener("animationend", function done() {
      el.classList.remove("view-in-" + dir); el.removeEventListener("animationend", done);
    });
  }
  function swipe() {
    var main = $("main"), start = null;
    if (!main) return;
    main.addEventListener("touchstart", function (e) {
      var t = e.touches[0], w = window.innerWidth;
      start = null;
      if (e.touches.length !== 1 || t.clientX < SWIPE_EDGE || t.clientX > w - SWIPE_EDGE) return;
      if (scrollsSideways(e.target, main)) return;
      start = { x: t.clientX, y: t.clientY, t: Date.now() };
    }, { passive: true });
    main.addEventListener("touchend", function (e) {
      if (!start || e.changedTouches.length !== 1) { start = null; return; }
      var t = e.changedTouches[0], dx = t.clientX - start.x, dy = t.clientY - start.y, dt = Date.now() - start.t;
      start = null;
      if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < SWIPE_RATIO * Math.abs(dy) || dt > SWIPE_MS) return;
      var route = current(), dir = dx < 0 ? "next" : "prev", to = neighbour(route, dir);
      if (!to) return;
      slide = dir;
      go(route.screen, [to]);
    }, { passive: true });
    main.addEventListener("touchcancel", function () { start = null; }, { passive: true });
  }

  /* Pull to refresh, as Safari does it (David, 2026-12-12: "I want the
     full page to pull down and the loading icon to sit above the hero and
     then go away once refreshed"). A single finger that starts with the
     page scrolled to its top and moves down at least PULL_ARM px (twice as
     far down as sideways, so a swipe is never taken for one) asks for a
     refresh when it lets go; less than that, or moving back up, and nothing
     happens. Not on a form control or a button, or inside anything scrolled
     down itself, and never while a refresh is already under way.
     The whole page follows the finger, with a little resistance, and the
     indicator sits in the gap it opens under the header - never over the
     hero. Let go past the mark and the page holds the indicator's height
     while the refresh runs, then closes up; a refresh that only partly
     worked, or failed, says so in the gap for a moment first. It is
     aria-hidden: the refresh announces itself through the app's live
     region, and Settings' button is the way in for anyone not pulling.
     onRefresh returns a promise; the browser's own pull-to-reload is turned
     off in app.css so the page is not reloaded under it. */
  var PULL_ARM = 64, PULL_MAX = 160, PULL_RATIO = 2, PULL_MIN_SPIN = 650, PULL_RESULT_MS = 900;
  var PULL_GIVE = 0.5, PULL_HOLD = 52;        // the page moves half the finger's way; held this high while refreshing
  function scrolledInside(el, stop) {
    for (; el && el !== stop && el.nodeType === 1; el = el.parentNode) {
      if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName) || el.isContentEditable) return true;
      if (el.scrollTop > 0) return true;
    }
    return false;
  }

  function pull(onRefresh) {
    var main = $("main"), start = null, busy = false, dist = 0, ind = null, hideTimer = null, settleTimer = null;
    if (!main || typeof onRefresh !== "function") return;
    function indicator() {
      if (ind) return ind;
      ind = document.createElement("div");
      ind.className = "pull";
      ind.id = "pullRefresh";
      ind.setAttribute("aria-hidden", "true");
      ind.innerHTML = '<span class="pull-mark"></span><span class="pull-label"></span>';
      document.body.appendChild(ind);
      return ind;
    }
    function clearTimers() {
      if (hideTimer !== null) { clearTimeout(hideTimer); hideTimer = null; }
      if (settleTimer !== null) { clearTimeout(settleTimer); settleTimer = null; }
    }
    // The page and the gap over it, opened to `px`; `glide` animates there.
    function open(px, glide) {
      var el = indicator(), bar = $("appBar");
      el.style.top = (bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0) + "px";
      el.classList.toggle("is-gliding", !!glide);
      main.classList.toggle("is-gliding", !!glide);
      el.style.height = px + "px";
      main.style.transform = px ? "translateY(" + px + "px)" : "";
      if (!px) {
        // once closed, the page has no transform at all: a transformed page
        // would hold anything fixed inside it
        settleTimer = setTimeout(function () { settleTimer = null; main.style.transform = ""; main.classList.remove("is-gliding"); }, 260);
      }
    }
    function show(d, armed) {
      clearTimers();
      var el = indicator();
      el.classList.remove("is-complete", "is-partial", "is-failed", "is-refreshing");
      el.querySelector(".pull-label").textContent = "";
      el.style.setProperty("--pull", String(Math.min(1, d / PULL_ARM)));
      el.classList.toggle("is-armed", armed);
      el.classList.add("is-pulling");
      open(Math.round(d * PULL_GIVE), false);
    }
    function hide() {
      clearTimers();
      if (!ind) return;
      ind.classList.remove("is-pulling", "is-armed", "is-refreshing", "is-complete", "is-partial", "is-failed");
      ind.querySelector(".pull-label").textContent = "";
      open(0, true);
    }
    function finish(result) {
      var el = indicator();
      var say = result && typeof result.say === "string" ? result.say : "";
      var partial = /^Some data refreshed\./.test(say);
      var failed = /^Couldn.t refresh\./.test(say);
      el.classList.remove("is-refreshing", "is-pulling", "is-armed");
      el.classList.add("is-complete");
      busy = false;
      clearTimers();
      if (!partial && !failed) { hide(); return; }        // refreshed: the gap simply closes, as Safari's does
      if (partial) el.classList.add("is-partial");
      if (failed) el.classList.add("is-failed");
      el.querySelector(".pull-label").textContent = failed ? "Couldn't update" : "Partly updated";
      hideTimer = setTimeout(hide, PULL_RESULT_MS);
    }
    main.addEventListener("touchstart", function (e) {
      start = null; dist = 0;
      if (busy || e.touches.length !== 1 || window.scrollY > 0) return;
      if (scrolledInside(e.target, main)) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }, { passive: true });
    main.addEventListener("touchmove", function (e) {
      if (!start || e.touches.length !== 1) return;
      var dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y;
      if (window.scrollY > 0 || (dy < PULL_RATIO * Math.abs(dx) && Math.abs(dx) > 10)) { start = null; hide(); return; }
      dist = Math.max(0, Math.min(PULL_MAX, dy));
      if (dist > 4) show(dist, dist >= PULL_ARM); else hide();
    }, { passive: true });
    main.addEventListener("touchend", function () {
      if (!start) return;
      var go = dist >= PULL_ARM;
      start = null; dist = 0;
      if (!go) { hide(); return; }
      clearTimers();
      busy = true;
      var el = indicator(), startedAt = Date.now();
      el.classList.remove("is-pulling", "is-armed", "is-complete", "is-partial", "is-failed");
      el.classList.add("is-refreshing");
      el.querySelector(".pull-label").textContent = "";
      open(PULL_HOLD, true);
      var p;
      try { p = onRefresh(); } catch (err) { p = Promise.reject(err); }
      Promise.resolve(p).then(function (result) {
        setTimeout(function () { finish(result); }, Math.max(0, PULL_MIN_SPIN - (Date.now() - startedAt)));
      }, function () {
        setTimeout(function () { finish({ say: "Couldn't refresh." }); }, Math.max(0, PULL_MIN_SPIN - (Date.now() - startedAt)));
      });
    }, { passive: true });
    main.addEventListener("touchcancel", function () { start = null; dist = 0; if (!busy) hide(); }, { passive: true });
  }

  // The Game control's state: null for a normal Game item, or one of
  // GAME_STATES. TeamOS decides which from the game's normalized status and
  // whether play has begun; this only draws and announces it. `score` is the
  // game's score as the app words it ("ND 17-10 MSU"), drawn beside the Live
  // chip in the desktop header only (decision 0042); never read aloud there -
  // navLive carries the state, and the score is the hero's to say.
  function setGameState(state, score) {
    gameState = state;
    var s = hasPrimary("game") && GAME_STATES[state] || null;
    var nav = $("navbar"), note = $("navLive"), chip = $("navState"), sc = $("navScore");
    if (nav) {
      nav.classList.toggle("game-raised", !!(s && s.raised));
      nav.classList.toggle("game-live", !!(s && s.pulse));
      nav.setAttribute("data-game-state", s ? state : "");
    }
    if (note) note.textContent = s ? s.say : "";
    if (chip) chip.textContent = s ? s.chip : "";
    if (sc) sc.textContent = s && score ? score : "";
  }

  // Where the nav sits in the page (decision 0042). On a phone or tablet it is
  // the bar at the foot of the screen, after the content, as it always was.
  // On a desktop screen it is in the header, between the team and Settings -
  // and it moves there in the document too, not only on screen, so the
  // keyboard and a screen reader meet it where a sighted fan sees it.
  var DESK = "(min-width:64rem)";
  function dock() {
    var nav = $("navbar"), bar = $("appBar"), gear = $("barGear");
    if (!nav || !bar || !window.matchMedia) return;
    var home = document.createComment(" the nav's place below 64rem ");
    nav.parentNode.insertBefore(home, nav);
    var mq = window.matchMedia(DESK);
    function place() {
      if (mq.matches) { if (nav.parentNode !== bar) bar.insertBefore(nav, gear && gear.parentNode === bar ? gear : null); }
      else if (nav.previousSibling !== home) home.parentNode.insertBefore(nav, home.nextSibling);
    }
    place();
    if (mq.addEventListener) mq.addEventListener("change", place); else if (mq.addListener) mq.addListener(place);
  }

  function on(fn) { listeners.push(fn); }

  function start() {
    dock();
    window.addEventListener("hashchange", function () { apply(false); });
    swipe();
    apply(true);
  }

  // A screen's name, for copy that mentions one ("Screen: Roster").
  function title(screen) { return SCREENS[screen] ? SCREENS[screen].title : String(screen || ""); }

  return { SCREENS: SCREENS, parse: parse, current: current, href: href, go: go,
           replace: replace, setViews: setViews, on: on, start: start,
           setGameState: setGameState, setSeasonNav: setSeasonNav, hasPrimary: hasPrimary,
           title: title, pull: pull };
})();
