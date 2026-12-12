/* Suite service worker.

   The point is the stadium: bad signal, a page that still opens. Three rules:

   1. The shell - this page, its CSS and JS, the manifest, icons and fonts -
      is served from cache the instant it is asked for, then refreshed in the
      background. An update shows up on the next open.
      Since 7B the shell is in two halves: the part that belongs to no team,
      precached at install, and the part that belongs to THIS team, which the
      worker cannot know at install time and is told by the page instead.
   2. Data - the JSON files the Action commits, ESPN, Open-Meteo - is
      fetched live, and the last good copy is kept, stamped X-IW-Stored with
      when it was kept. Offline, that copy comes back with an X-IW-Cached
      header carrying that time, so the page can say the data is old and how
      old. (The stamp is ours because a cross-origin response's Date header
      is hidden from the worker unless the provider chooses to expose it.)
   3. Anything else passes straight through.

   Bump VERSION whenever the shell changes shape enough that an old cached
   copy must not linger; the activate step throws away every other cache.

   AN UPDATE. Rule 1 means the open that finds a new version has already
   drawn the old one. So a worker that replaces an older one reloads the
   windows it takes over, once, as soon as it is active - and makes that
   reload as fast as it can: the fan's team config and the render-blocking
   font stylesheet are precached with the shell, and the previous version's
   data and font files are carried over rather than thrown away, so the
   reloaded page draws from cache with no network wait. A first install
   reloads nothing: that page is already this version. */

var VERSION = "suite-2026-12-12b1";
var SHELL   = VERSION + "-shell";
var DATA    = VERSION + "-data";

// The half of the shell that belongs to no team. A worker has no TEAM_CONFIG
// and no localStorage, so it cannot know which team this browser chose; what
// it can do is precache everything that is the same whichever team is showing
// - and nothing that is not.
var SHELL_FILES = [
  "./", "./index.html", "./app.css", "./app.js", "./chooser.js",
  "./suite/ui.js", "./suite/favorites.js", "./suite/nav.js", "./suite/schedule.js", "./suite/offseason.js", "./suite/prospects.js", "./suite/scoreboard.js", "./suite/home.js", "./suite/game.js", "./suite/top25.js", "./suite/depthfield.js", "./suite/roster.js", "./suite/more.js", "./suite/stats.js", "./suite/outlook.js",
  "./teams/index.js", "./leagues/college-football-art.js",
  "./leagues/college-football.js", "./leagues/college-football-formations.js", "./teamos/registry.js", "./teamos/team.js", "./teamos/snapshots.js", "./teamos/identity.js",
  "./teamos/live.js", "./teamos/season.js", "./teamos/espn.js", "./teamos/ratings.js",
  "./teamos/game.js", "./teamos/art.js", "./teamos/around.js", "./teamos/outlook.js", "./teamos/milestones.js", "./teamos/champions.js", "./teamos/notes.js", "./teamos/wire.js", "./teamos/moments.js", "./teamos/prospects.js", "./teamos/freshness.js", "./teamos/weather.js", "./teamos/roster.js", "./teamos/sources.js", "./teamos/fbs.js", "./teamos/bracket.js", "./teamos/depthfield.js",
  // Suite's install identity, the same for every team (decision 0024 §11).
  // The manifest's own icons are read from it at install; these are the ones
  // only index.html names. tools/identitycheck.js keeps the two lists equal.
  "./manifest.json",
  "./assets/suite/favicon.svg", "./assets/suite/favicon-32.png", "./assets/suite/favicon-64.png",
  "./assets/suite/apple-touch-180.png",
  // the header's wordmark: part of the shell, so the header draws offline
  "./assets/suite/suite-wordmark-pearl.svg",
  "./assets/fonts/instrument-sans/instrument-sans.woff2",
  "./assets/fonts/instrument-sans/instrument-display.woff2"
];

// Where the worker records which team it has cached, inside the shell cache.
var TEAM_MARK = "./__team";

// Revalidate with the server rather than trusting the browser's HTTP cache:
// GitHub Pages sends max-age=600, so a plain fetch here could seed a cache
// with a ten-minute-old app.js and pin it for the life of this version.
function fresh(req) {
  return new Request(req, { cache: "no-cache" });
}

// Fetch and keep `files`. An icon, a font sheet or a team file that cannot
// be had now is fetched again later, so by default a failure is skipped.
// The shell's code and page are `required`: an install that could not fetch
// all of them fails, and the browser keeps the working version and tries
// again later - rather than activating half an app and deleting the whole
// one it replaced. Its images (favicons, the wordmark, stadium art) are
// not: a missing icon or photograph never holds back an update or a first
// offline install - the stage draws its own light and field without one.
function essential(f) { return !/\.(png|svg|jpe?g|webp|avif)$/i.test(f); }
function addAll(cacheName, files, required) {
  return caches.open(cacheName).then(function (c) {
    return Promise.all(files.map(function (f) {
      return fetch(fresh(f)).then(function (res) {
        if (res && res.ok) return c.put(f, res).then(function () { return true; });
        return false;
      }).catch(function () { return false; });
    }));
  }).then(function (got) {
    var lost = files.filter(function (f, i) { return !got[i]; });
    if (required && lost.length) throw new Error("could not precache " + lost.join(", "));
    return lost;
  });
}

self.addEventListener("install", function (e) {
  // Take over as soon as installed; asked for up front so activation does
  // not wait on anything after the precache.
  self.skipWaiting();
  e.waitUntil(Promise.all([
    missing(SHELL, SHELL_FILES).then(function (files) {
      return Promise.all([addAll(SHELL, files.filter(essential), true),
                          addAll(SHELL, files.filter(function (f) { return !essential(f); }))]);
    }).then(function () {
      return cacheManifestIcons("./manifest.json");
    }),
    adoptPreviousTeam()
  ]));
});

// The shell files this version's cache does not hold yet. A second install
// of the same VERSION (the browser can start one) finds them all and fetches
// nothing; tools/versioncheck.js makes the same VERSION mean the same shell.
function missing(cacheName, files) {
  return caches.open(cacheName).then(function (c) {
    return Promise.all(files.map(function (f) {
      return c.match(f).then(function (hit) { return hit ? null : f; });
    }));
  }).then(function (list) { return list.filter(Boolean); });
}

// Older versions' caches, under either naming: what an update replaces.
function previousCaches() {
  return caches.keys().then(function (keys) {
    return keys.filter(function (k) { return /^(iw|suite)-20/.test(k) && k !== SHELL && k !== DATA; });
  });
}

// The team an older version was told about is still this browser's team:
// cache its config now, so the reload after the update needs no network to
// draw it. The page confirms the team (and its data files) once it runs.
function adoptPreviousTeam() {
  return previousCaches().then(function (old) {
    var shells = old.filter(function (k) { return /-shell$/.test(k); });
    return shells.reduce(function (found, k) {
      return found.then(function (mark) {
        if (mark) return mark;
        return caches.open(k).then(function (c) { return c.match(TEAM_MARK); })
          .then(function (r) { return r ? r.json() : null; }).catch(function () { return null; });
      });
    }, Promise.resolve(null));
  }).then(function (mark) {
    if (!mark || typeof mark.team !== "string" || !/^[a-z0-9-]+$/.test(mark.team)) return null;
    return addAll(SHELL, ["./teams/" + mark.team + ".js"]).then(function () {
      return writeMark({ team: mark.team, data: Array.isArray(mark.data) ? mark.data : [] });
    });
  }).catch(function () {});
}

// How long a kept data response is worth carrying into a new version. The
// data cache keys every provider URL - each game's summary, each week's
// scoreboard, each opponent's schedule - so without a limit it grows all
// season. Anything the app still asks for is fetched again and kept fresh;
// what is left behind longer than this is a game nobody is looking at.
var DATA_KEEP_MS = 30 * 24 * 3600 * 1000;
function stale(res, now) {
  var at = Date.parse(res.headers.get("X-IW-Stored") || res.headers.get("date") || "");
  return !isNaN(at) && now - at > DATA_KEEP_MS;      // an unstamped copy cannot be judged, so it stays
}

// An update keeps what the fan already had offline: the last good data, and
// font files (their URLs name their contents, so they are the same bytes).
function carryOver(old) {
  var now = Date.now();
  return Promise.all(old.map(function (k) {
    var into = /-data$/.test(k) ? DATA : /-shell$/.test(k) ? SHELL : null;
    if (!into) return null;
    return Promise.all([caches.open(k), caches.open(into)]).then(function (cs) {
      return cs[0].keys().then(function (reqs) {
        return Promise.all(reqs.map(function (req) {
          if (into === SHELL && !/^https:\/\/fonts\.gstatic\.com\//.test(req.url)) return null;
          return cs[1].match(req).then(function (have) {
            if (have) return null;                     // this version's copy wins
            return cs[0].match(req).then(function (r) {
              if (!r || (into === DATA && stale(r, now))) return null;
              return cs[1].put(req, r);
            });
          });
        }));
      });
    });
  })).catch(function () {});
}

// Reload the windows this worker has just taken over from an older version,
// once it is fully active. Not sooner: the reload's requests wait for the
// activation to finish, and a navigation during it makes the browser compare
// sw.js with the OLD worker and install this version a second time.
function reloadWhenActive() {
  var me = self.registration && self.registration.active;
  if (me && me.state === "activating" && me.addEventListener) {
    me.addEventListener("statechange", function once() {
      if (me.state !== "activated") return;
      me.removeEventListener("statechange", once);
      reloadWindows();
    });
  } else {
    setTimeout(reloadWindows, 0);
  }
}
// Each window is asked to reload itself first: a navigation the page starts
// comes in as a page swap (index.html #page-swap) and one the worker drives
// never does, so the old launch stays up until the new one paints, with no
// blank frame between them (David's iPhone, 2026-10-27: a white flicker
// between two launches). The asking is done during the activation, which
// the browser keeps this worker alive for; a wait after it, on a timer,
// could be cut short (CI, 2026-10-27: an unanswered page never reloaded).
// A page that answers reloads itself once this worker is active; one that
// does not - from before this, or the chooser - is reloaded from here, as
// before, the moment it is.
var SELF_RELOADING = {}, LEFT_ALONE = {};
function askWindows() {
  return self.clients.matchAll({ type: "window" }).then(function (list) {
    return Promise.all(list.map(function (c) {
      return askToReload(c).then(function (yes) { if (yes === "seen") LEFT_ALONE[c.id] = true; else if (yes) SELF_RELOADING[c.id] = true; });
    }));
  }).catch(function () {});
}
function askToReload(c) {
  return new Promise(function (done) {
    var ch = new MessageChannel(), t = setTimeout(function () { done(false); }, ASK_MS);
    // { ok:false, seen:true }: the fan is already looking at that page; it is
    // left as it is and takes this version on its next open
    // A "seen" that comes after the wait has timed out still counts, until the
    // reload is driven: a busy page answers late and must not be reloaded.
    ch.port1.onmessage = function (m) { clearTimeout(t); if (m.data && m.data.seen) LEFT_ALONE[c.id] = true; done(m.data && m.data.seen ? "seen" : true); };
    try { c.postMessage({ type: "reload", at: Date.now(), within: ASK_MS }, [ch.port2]); } catch (e) { clearTimeout(t); done(false); }
  });
}
var ASK_MS = 1500;
function reloadWindows() {
  return self.clients.matchAll({ type: "window" }).then(function (list) {
    return Promise.all(list.map(function (c) {
      if (SELF_RELOADING[c.id] || LEFT_ALONE[c.id] || !c.navigate) return null;
      return c.navigate(c.url).catch(function () {});
    }));
  }).catch(function () {});
}

/* ---- the team, told to the worker by the page ----------------------------

   The page knows which team it is; the worker does not. So after identity is
   applied, the page posts this team's own files: its config and the snapshot
   files the Action commits for it. (Its manifest and artwork used to be in
   that list; since decision 0024 they are Suite's and precached above.) The worker
   caches those and records whose they are.

   Switching teams has to undo the last one. Without that, the data cache
   keeps the previous team's depth chart and odds and serves them, offline, to
   a team that declares no snapshots at all - which is exactly the ownership
   rule decision 0008 exists to enforce. So a message naming a DIFFERENT team
   empties the data cache first. The shared shell is left alone: it is the
   same for every team. */

function readMark() {
  return caches.open(SHELL)
    .then(function (c) { return c.match(TEAM_MARK); })
    .then(function (r) { return r ? r.json() : null; })
    .catch(function () { return null; });
}

function writeMark(mark) {
  return caches.open(SHELL).then(function (c) {
    return c.put(TEAM_MARK, new Response(JSON.stringify(mark),
      { headers: { "Content-Type": "application/json" } }));
  });
}

// The manifest names the install icons and the maskable one. Cache what it
// actually lists, so changing an icon in the manifest is enough and there is
// no second list of install artwork.
function cacheManifestIcons(manifestPath) {
  return caches.open(SHELL).then(function (c) {
    return c.match(manifestPath).then(function (r) {
      if (!r) return null;
      return r.json().catch(function () { return null; });
    }).then(function (m) {
      if (!m || !m.icons || !m.icons.length) return null;
      var base = manifestPath.replace(/[^/]*$/, "");      // icons are relative to the manifest
      return missing(SHELL, m.icons
        .map(function (i) { return i && i.src; })
        .filter(function (src) { return typeof src === "string" && src && !/^https?:/i.test(src); })
        .map(function (src) { return base + src; })).then(function (files) { return addAll(SHELL, files); });
    });
  });
}

function adoptTeam(msg) {
  var id = msg && msg.team;
  if (typeof id !== "string" || !/^[a-z0-9-]+$/.test(id)) return Promise.resolve(false);
  var shell = (msg.shell || []).filter(function (f) { return typeof f === "string" && f; });
  var data  = (msg.data  || []).filter(function (f) { return typeof f === "string" && f; });

  return readMark().then(function (was) {
    // A different team than the one cached. Drop exactly what the PREVIOUS
    // team declared - not the whole data cache, because league-wide files and
    // provider responses in there belong to nobody and a fan who switches
    // teams should not lose the Top 25 odds they already had offline.
    var clear = Promise.resolve();
    if (was && was.team && was.team !== id && was.data && was.data.length) {
      clear = caches.open(DATA).then(function (c) {
        return Promise.all(was.data.map(function (f) {
          return c.delete(f).catch(function () {});
        }));
      });
    }
    // Only what is not cached yet. The page tells the worker on every open,
    // and it fetches those same data files itself, through the worker, which
    // keeps them fresh; downloading them all again here doubled every open.
    return clear
      .then(function () { return Promise.all([missing(SHELL, shell), missing(DATA, data)]); })
      .then(function (todo) { return Promise.all([addAll(SHELL, todo[0]), addAll(DATA, todo[1])]); })
      .then(function () { return writeMark({ team: id, data: data }); })
      .then(function () { return true; });
  });
}

var TEAM_HOLD_MS = 5000;
self.addEventListener("message", function (e) {
  var msg = e.data;
  // The app's version, for About Suite and Feedback: the worker's own.
  if (msg && msg.type === "version") {
    if (e.ports && e.ports[0]) e.ports[0].postMessage({ version: VERSION });
    return;
  }
  if (msg && msg.type === "milestone") {
    var kept = keepMilestone(msg);
    if (e.waitUntil) e.waitUntil(kept);
    return;
  }
  if (!msg || msg.type !== "team") return;
  var done = adoptTeam(msg);
  // Held open for TEAM_HOLD_MS at most. Chrome activates a waiting update
  // only once this worker has no event still open, so a team download with
  // one slow fetch held a fan's update back for as long as it took. The
  // download carries on past the hold; what is not cached by the time the
  // browser stops this worker is fetched again on the next open.
  if (e.waitUntil) e.waitUntil(Promise.race([done, new Promise(function (r) { setTimeout(r, TEAM_HOLD_MS); })]));
  // Reply only to the port that asked, so the page can tell whether its team
  // is actually cached rather than assuming it.
  if (e.ports && e.ports[0]) {
    done.then(function (ok) { e.ports[0].postMessage({ ok: !!ok, team: msg.team }); },
              function ()   { e.ports[0].postMessage({ ok: false, team: msg.team }); });
  }
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    // only this worker's own versioned caches, under either naming; the page
    // keeps its own store of final box scores under a different name
    previousCaches().then(function (old) {
      if (old.length) reloadWhenActive();
      return carryOver(old)
        .then(function () { return self.clients.claim(); })
        // Asked here, inside the activation, so the browser keeps this
        // worker alive while it waits for the answers (reloadWindows).
        .then(function () { return old.length ? askWindows() : null; })
        .then(function () { return Promise.all(old.map(function (k) { return caches.delete(k); })); });
    })
  );
});

// Team marks (TeamOS.espn.mark): ESPN's, which tells the browser to keep one
// for only three to five hours, so a fan's logos were fetched again on most
// opens and arrived after the page (David, 2026-10-27). A mark almost never
// changes, so this worker keeps each one it has fetched, under a name no
// version owns (previousCaches never matches it), and answers from that copy
// first. ESPN allows any origin (access-control-allow-origin: *), so the copy
// is read as CORS, never opaque: it costs only its own few kilobytes of
// storage. At most LOGO_MAX are kept; past that the oldest go first.
var LOGOS = "suite-logos";
var LOGO_MAX = 400;
function isLogo(url) {
  return url.hostname === "a.espncdn.com" &&
         (/^\/i\/teamlogos\//.test(url.pathname) || (url.pathname === "/combiner/i" && /^\/i\/teamlogos\//.test(url.searchParams.get("img") || "")));
}
function logo(url) {
  return caches.open(LOGOS).then(function (c) {
    return c.match(url).then(function (hit) {
      if (hit) return hit;
      return fetch(new Request(url, { mode: "cors", credentials: "omit" })).then(function (res) {
        if (res && res.ok) c.put(url, res.clone()).then(function () { return trimLogos(c); }).catch(function () {});
        return res;
      });
    });
  });
}
function trimLogos(c) {
  return c.keys().then(function (keys) {
    return Promise.all(keys.slice(0, Math.max(0, keys.length - LOGO_MAX)).map(function (k) { return c.delete(k); }));
  });
}

function isShell(url) {
  if (url.origin === self.location.origin) {
    var p = url.pathname;
    return p.endsWith("/") || /\/index\.html$/.test(p) || /\/manifest\.json$/.test(p)
        // and Suite's stadium photographs: kept once seen, so a
        // venue the fan has looked at still shows offline
        || /\.(css|js|png|svg|woff2|webp|jpe?g)$/.test(p);
  }
  return url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
}

function isData(url) {
  if (url.origin === self.location.origin) return /\.json$/.test(url.pathname) && !url.pathname.endsWith("/manifest.json");
  return /(^|\.)espn\.com$/.test(url.hostname)
      || /open-meteo\.com$/.test(url.hostname)
      || /^suite-api\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname);   // Suite's edge API (decision 0030)
}

// The page busts its own cache with ?t=<now>. Strip that so the key is stable;
// leave every other query alone because ESPN's mean something.
function dataKey(url) {
  var u = new URL(url.href);
  u.searchParams.delete("t");
  return u.href;
}

// A copy kept before its address gained a `limit` still answers offline:
// the roster asks for ?limit=200 since 2026-10-11, and a fan's last roster
// was kept without it (Codex, #122).
function legacyKey(key) {
  var u = new URL(key);
  if (!u.searchParams.has("limit")) return null;
  u.searchParams.delete("limit");
  return u.href;
}

// A data request the network has not answered in DATA_WAIT ms is answered
// from the last good copy, when there is one, and the request is dropped.
// Waiting on it kept this worker busy, and the browser does not activate an
// update while the worker it replaces still has a request out: an update
// found on open sat behind one hung request, the launch lifted at its own
// limit and the update's reload came under the fan (launchcheck probe,
// 2026-10-20). The copy says it is one (X-IW-Cached), so the page shows its
// age and asks again. With no copy kept the network is waited on as before.
var DATA_WAIT = 8000;

// The last good copy of a data file, marked with when it was kept
// ("unknown" rather than a made-up time), or null.
function kept(key) {
  return caches.open(DATA).then(function (c) {
    return c.match(key).then(function (hit) { var old = legacyKey(key); return hit || (old ? c.match(old) : hit); });
  }).then(function (hit) {
    if (!hit) return null;
    return withHeader(hit, "X-IW-Cached", hit.headers.get("X-IW-Stored") || hit.headers.get("date") || "unknown");
  });
}

function withHeader(res, name, value) {
  var h = new Headers(res.headers);
  h.set(name, value);
  return res.blob().then(function (b) {
    return new Response(b, { status: res.status, statusText: res.statusText, headers: h });
  });
}

// Game alerts (W19): the edge API pushes the alerts the fan chose for
// their team (worker/src/push.js). Show it as sent - the Worker wrote the words
// from TeamOS's names and ESPN's status - and open Suite when it is tapped.
// A kickoff time set or moved arrives as ISO (the Worker never formats a
// clock time): written here in this device's own time zone, decision 0022 -
// "Notre Dame vs. BYU: Sat, Oct 17, 7:30 PM on NBC".
function alertTitle(d) {
  var t = d.title || "Suite", at = typeof d.kickoff === "string" ? new Date(d.kickoff) : null;
  if (!at || isNaN(at.getTime())) return t;
  var when = at.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return t + ": " + when + (typeof d.network === "string" && d.network ? " on " + d.network : "");
}
// A program milestone the next game can make - the 1,000th win (David,
// 2026-10-25). The alert server knows no team's record; the page says which
// game makes it and the line its final adds when the team wins. Kept outside
// this version's caches, so an update carries it.
var MILESTONE_CACHE = "suite-milestone", MILESTONE_KEY = "./__milestone";
function keepMilestone(msg) {
  return caches.open(MILESTONE_CACHE).then(function (c) {
    if (!msg.game || typeof msg.line !== "string" || !msg.line) return c.delete(MILESTONE_KEY);
    return c.put(MILESTONE_KEY, new Response(JSON.stringify({ game: String(msg.game), line: msg.line }),
                                             { headers: { "Content-Type": "application/json" } }));
  }).catch(function () {});
}
// The line for this alert: only a final, only a win, only that game.
function milestoneLine(d) {
  var m = /^(\d+)-final$/.exec(d.tag || "");
  if (!m || d.won !== true) return Promise.resolve(null);
  return caches.open(MILESTONE_CACHE)
    .then(function (c) { return c.match(MILESTONE_KEY); })
    .then(function (hit) { return hit ? hit.json() : null; })
    .then(function (x) { return x && x.game === m[1] && typeof x.line === "string" ? x.line : null; })
    .catch(function () { return null; });
}
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(milestoneLine(d).then(function (line) {
    return self.registration.showNotification(alertTitle(d), {
      body: line ? (d.body ? d.body + " " : "") + line : d.body || "", tag: d.tag || undefined, icon: "assets/suite/icon-192.png",
      // a score replaces the last one on the lock screen, and still sounds
      renotify: !!(d.renotify && d.tag),
      data: { url: d.url || "" }
    });
  }));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var scope = self.registration.scope, want = (e.notification.data && e.notification.data.url) || "";
  // Only ever Suite's own pages: anything else opens Suite's front page.
  var url = want.indexOf(scope) === 0 ? want : scope;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c.url.indexOf(scope) === 0 && "focus" in c) {
        // Focus inside the tap, then move: a focus() after the navigation
        // has finished may no longer count as the fan's gesture, and the
        // app would stay behind (code review, 2026-11-09).
        return c.focus().then(function (w) {
          w = w || c;
          return w.navigate && w.url !== url ? w.navigate(url).catch(function () { return w; }) : w;
        });
      }
    }
    return self.clients.openWindow ? self.clients.openWindow(url) : null;
  }));
});

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url;
  try { url = new URL(e.request.url); } catch (err) { return; }

  if (isLogo(url)) {
    // the kept copy first; the network only for a mark not yet kept, and
    // the browser's own fetch if that fails (an offline first sight)
    e.respondWith(logo(url.href).catch(function () { return fetch(e.request); }));
    return;
  }

  if (isShell(url)) {
    // stale-while-revalidate
    e.respondWith(
      caches.open(SHELL).then(function (c) {
        // Google's font stylesheet varies on request headers the worker's
        // own precache fetch does not share with the page's <link>.
        return c.match(e.request, { ignoreSearch: true, ignoreVary: url.origin !== self.location.origin }).then(function (hit) {
          var refresh = fetch(fresh(e.request)).then(function (res) {
            if (res && res.ok) c.put(e.request, res.clone());
            return res;
          }).catch(function () { return hit; });
          return hit || refresh;
        });
      })
    );
    return;
  }

  if (isData(url)) {
    // network-first, last good copy as the fallback - and as the answer to a
    // network that has not replied in DATA_WAIT (below)
    var key = dataKey(url);
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var answered = false, timer;
    var net = fetch(e.request, ctl ? { signal: ctl.signal } : undefined).then(function (res) {
      // Answered: the wait stands down, so it never aborts a body still on its way.
      answered = true; clearTimeout(timer);
      if (res && res.ok) {
        e.waitUntil(withHeader(res.clone(), "X-IW-Stored", new Date().toUTCString()).then(function (copy) {
          return caches.open(DATA).then(function (c) { return c.put(key, copy); });
        }).catch(function () {}));
        return res;
      }
      // An error answer (a 503, a rate limit) is no fresher than nothing: the
      // last good copy, marked as kept, when there is one; else the error
      // itself, so the page can say so (code review, 2026-10-25).
      return kept(key).then(function (copy) { return copy || res; }, function () { return res; });
    });
    net.catch(function () { answered = true; clearTimeout(timer); });
    var slow = new Promise(function (resolve) {
      timer = setTimeout(function () {
        kept(key).then(function (copy) {
          if (!copy || answered) return;       // nothing better, or no longer needed: the network's answer stands
          if (ctl) ctl.abort();
          resolve(copy);
        }).catch(function () {});
      }, DATA_WAIT);
    });
    e.respondWith(Promise.race([net, slow]).catch(function () {
      return kept(key).then(function (copy) {
        if (!copy) throw new Error("offline and nothing cached for " + key);
        return copy;
      });
    }));
  }
});
