(function(){
"use strict";

// The team this Suite is built around. index.html loads teams/<team>.js and
// teamos/*.js before this file; TeamOS turns the config's `team` section
// into a validated, frozen, provider-neutral Team, and everything ESPN
// knows about it arrives as domain objects (docs/03_DOMAIN_MODEL.md).
var TEAM = TeamOS.createTeam(TEAM_CONFIG.team);
// Season Outlook's odds are ESPN's FPI projections, from the snapshot the
// refresh commits (data/league/fpi.json). Kalshi's markets were removed on
// 2026-11-19 at Kalshi's request until Suite holds its data license (David).

// The season as every screen reads it, and the next game. Whether any of it
// is old is per source (SRC, noteSource) - each screen says so itself.
// odds: the pregame line by game id, from the game's summary (the schedule
// carries none), re-attached each time the schedule is rebuilt.
var S = { games:null, next:null, oddsTried:null, p:null, odds:{} };
// What Home shows beyond the schedule: normalized data only (suite/home.js).
var HOME = { news:null, markets:{}, weather:null, weatherFor:null, weatherKey:null, weatherAt:0, status:null };
function $(id){ return document.getElementById(id); }
function say(msg){ $("live").textContent = msg; }

/* ---------- identity ---------- */
// The selected team's identity INSIDE Suite: the bar's team context and
// the team tokens the stylesheet reads, from the team config, applied once,
// here. The product itself - its installed name, manifest, icons and share
// card - is Suite's, the same for every team, and lives in index.html and
// manifest.json (decision 0024 §11). The one head value a team changes is
// the tab title, "<Program> · Suite", and the browser chrome colour.
var ID = TeamOS.identity.create(TEAM_CONFIG, TEAM);
var DOC_TITLE = TEAM.name + " \u00B7 Suite";
var TEAM_NICK = "";

function paintIdentity(){
  function text(sel, value){
    var el = document.querySelector(sel); if(el) el.textContent = value;
  }

  // ---- the document ----
  document.title = DOC_TITLE;

  // ---- the page ----

  // The team as quiet context in the SUITE bar, on every screen. Its
  // nickname - for Home's hero - is the registry's (the provider's
  // shortDisplayName), not a second copy typed into the team config; its
  // mark is TeamOS's to name.
  var reg = registry().get(TEAM.id);
  text("#barTeam", TEAM.name);
  var bm = $("barMark");
  if(bm) bm.outerHTML = Suite.ui.mark(TeamOS.espn.mark(TEAM_CONFIG.sources.espn.teamId, true),
                                       TEAM.name, TEAM.abbreviation, "bare").replace('class="mark bare"', 'class="mark bare" id="barMark"');
  TEAM_NICK = reg && reg.nick ? reg.nick : "";

  applyStyle();
  paintSwitch();
  fitBarTeam();
  if(document.fonts && document.fonts.ready) document.fonts.ready.then(fitBarTeam);
  window.addEventListener("resize", fitBarTeam);
  window.addEventListener("hashchange", fitBarTeam);
}

// The team's name in the bar, whole: a one-word name too wide for its room
// (NORTHWESTERN in Poppins, with Your Teams' chevron) was cut off, not
// wrapped (David, 2026-10-28). One line first - tighter spacing, then a
// little smaller - because BOSTON COLLEGE broke onto two lines at full size
// while the longer CENTRAL MICHIGAN shrank onto one (sweep, 2026-10-29);
// then two lines at full size; then tighter and smaller again, down to a
// floor; past that, the program's abbreviation, fitted the same way.
function fitBarTeam(){
  var el=$("barTeam"); if(!el || !el.offsetParent) return;
  // The text's own laid-out width against its box: scrollWidth rounds, and a
  // sub-pixel overflow on one line still cuts the last letter off.
  var over=function(){
    var r=document.createRange(); r.selectNodeContents(el);
    return el.scrollWidth>el.clientWidth || r.getBoundingClientRect().width>el.getBoundingClientRect().width+0.01;
  };
  el.textContent=TEAM.name; el.style.whiteSpace="nowrap"; el.style.letterSpacing=""; el.style.fontSize="";
  if(!over()) return;
  el.style.letterSpacing="0";
  for(var lp=15; over() && lp>=13; lp--) el.style.fontSize=lp+"px";
  if(!over()) return;
  el.style.whiteSpace="";
  var names=[TEAM.name].concat(TEAM.abbreviation && TEAM.abbreviation!==TEAM.name ? [TEAM.abbreviation] : []);
  for(var i=0; i<names.length; i++){
    el.textContent=names[i]; el.style.letterSpacing=""; el.style.fontSize="";
    if(!over()) return;
    el.style.letterSpacing="0";
    for(var px=15; over() && px>=11; px--) el.style.fontSize=px+"px";
    if(!over()) return;
  }
}

/* ---------- Your Teams: one tap between favorites (David, 2026-10-27) ---------- */
// Teams starred in the chooser (Suite.favorites, this device only). When
// there is another to switch to, the header's team name is the way to it:
// it opens a sheet of the fan's teams, and one tap opens one. With nothing
// to switch to, the name stays quiet context, as decision 0024 §6 drew it.
// Switching keeps the screen the fan is on (its #route), and is the
// chooser's own way in: the team stored, then ?team=<id>.
// The registry, indexed once (code review, 2026-11-09: it was rebuilt from
// all 138 programs on every Around paint, every live tick, to read one).
var REG=null;
function registry(){
  if(REG) return REG;
  if(typeof TEAM_REGISTRY==="undefined") return TeamOS.registry.create([]);   // not loaded yet: not kept
  return (REG=TeamOS.registry.create(TEAM_REGISTRY));
}
var SWITCH={ open:false };
function yourTeams(){
  var reg=registry();
  return Suite.favorites.list().map(function(id){ return reg.get(id); })
    .filter(function(t){ return t && t.available; });
}
function paintSwitch(){
  var ctx=$("barContext"); if(!ctx) return;
  var others=yourTeams().filter(function(t){ return t.id!==TEAM.id; }).length;
  if(others){
    ctx.setAttribute("role","button"); ctx.setAttribute("tabindex","0"); ctx.setAttribute("aria-haspopup","dialog");
    ctx.setAttribute("aria-label","Switch team. Viewing "+TEAM.name+".");
    if(!ctx.querySelector(".bar-switch")) ctx.insertAdjacentHTML("beforeend",'<svg class="bar-switch" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg>');
    drawSwitchSoon();
  } else {
    ["role","tabindex","aria-haspopup","aria-label"].forEach(function(a){ ctx.removeAttribute(a); });
    var c=ctx.querySelector(".bar-switch"); if(c) c.parentNode.removeChild(c);
  }
}
function switchHost(){
  var h=$("switchHost");
  if(!h){
    h=document.createElement("div"); h.id="switchHost"; h.hidden=true;
    h.addEventListener("click", function(e){
      if(!e.target.closest) return;
      if(e.target.closest("[data-close]")){ closeSwitch(); return; }
      var b=e.target.closest("[data-switch]"); if(b) switchTo(b.getAttribute("data-switch"));
    });
    document.body.appendChild(h);
  }
  return h;
}
// The sheet is drawn ahead of time, hidden, once the page has settled, with
// its marks loading eagerly: a sheet drawn on the tap showed initials for a
// second while its logos loaded (David, 2026-10-28). Redrawn with
// Suite.ui.fill, so a logo already loaded is kept, not fetched again.
function drawSwitch(){
  var list=yourTeams(), mine=list.filter(function(t){ return t.id===TEAM.id; }).length;
  var reg=registry();
  // the team being viewed heads the list, starred or not
  if(!mine){ var cur=reg.get(TEAM.id); if(cur) list.unshift(cur); }
  else list.sort(function(a,b){ return (a.id===TEAM.id ? -1 : 0)-(b.id===TEAM.id ? -1 : 0); });
  var rows=list.map(function(t){
    var here=t.id===TEAM.id, mark=Suite.ui.mark(TeamOS.espn.mark(t.providerId), t.name, t.abbr, "plain", true);
    var inner=mark+'<span class="pick-main"><span class="pick-name">'+esc(t.name)+'</span><span class="pick-nick">'+esc(here ? "Viewing now" : (t.nick||""))+"</span></span>";
    return "<li>"+(here ? '<div class="pick here" aria-current="true">'+inner+"</div>"
                        : '<button type="button" class="pick" data-switch="'+esc(t.id)+'">'+inner+'<svg class="chev" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 5 7 7-7 7"/></svg></button>')+"</li>";
  }).join("");
  var h=switchHost();
  Suite.ui.fill(h, '<div class="sh-scrim" data-close></div>'+
    '<section class="sh" role="dialog" aria-modal="true" aria-labelledby="swTitle" data-no-swipe data-no-pull>'+
      '<div class="sh-top"><h2 class="sh-title" id="swTitle" tabindex="-1">Your Teams</h2>'+
      '<button type="button" class="sh-close" data-close aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>'+
      '<div class="sh-body"><ul class="chooser-list sw-list">'+rows+'</ul>'+
      '<p class="sw-edit"><a href="'+esc(location.pathname+"?change")+'">Edit Your Teams</a></p></div></section>');
  return h;
}
function drawSwitchSoon(){
  if(SWITCH.drawn) return;
  SWITCH.drawn=true;
  var go=function(){ if(!SWITCH.open) drawSwitch(); };
  if(window.requestIdleCallback) requestIdleCallback(go, { timeout:3000 }); else setTimeout(go, 1500);
}
function openSwitch(){
  var h=drawSwitch();
  h.hidden=false; SWITCH.open=true;
  ["appBar","main","navbar"].forEach(function(k){ var el=$(k); if(el) el.setAttribute("inert",""); });
  document.documentElement.classList.add("sheet-open");
  var t=h.querySelector(".sh-title"); if(t) t.focus({ preventScroll:true });
}
function closeSwitch(){
  if(!SWITCH.open) return;
  SWITCH.open=false;
  // hidden, not emptied: its logos stay loaded for the next open
  var h=$("switchHost"); if(h) h.hidden=true;
  ["appBar","main","navbar"].forEach(function(k){ var el=$(k); if(el) el.removeAttribute("inert"); });
  document.documentElement.classList.remove("sheet-open");
  var ctx=$("barContext"); if(ctx) ctx.focus({ preventScroll:true });
}
function switchTo(id){
  if(!/^[a-z0-9-]+$/.test(id||"")) return;
  try{ localStorage.setItem("iw-team", id); }catch(e){}
  location.replace(location.pathname+"?team="+encodeURIComponent(id)+location.hash);
}
document.addEventListener("click", function(e){
  var ctx=e.target.closest && e.target.closest("#barContext[role=button]");
  if(ctx) openSwitch();
});
document.addEventListener("keydown", function(e){
  if(SWITCH.open && e.key==="Escape"){ closeSwitch(); return; }
  var ctx=e.target && e.target.closest && e.target.closest("#barContext[role=button]");
  if(ctx && (e.key==="Enter" || e.key===" ")){ e.preventDefault(); openSwitch(); }
});

/* ---------- App Style (decision 0026) ---------- */
// The fan's choice, not the team's: stored on its own, outside every team's
// keys, so it holds across team changes. Team Style (the default) lets this
// team's colours and type lead; Suite Style uses Suite's own for every team.
// Only the stylesheet's tokens change - the team's name, mark and
// photography are who the team is, not a style, and stay.
var STYLE_KEY="suite-style";
var SUITE_ID=TeamOS.identity.create({ identity: Suite.ui.STYLE }, TEAM);
function appStyle(){
  var v=null; try{ v=localStorage.getItem(STYLE_KEY); }catch(e){}
  return v==="suite" ? "suite" : "team";
}
function applyStyle(){
  var look = appStyle()==="suite" ? SUITE_ID : ID;
  var r = document.documentElement.style, c = look.colors;
  // Start from the stylesheet's own values: what the other style set is
  // taken off first, so nothing of it lingers (a team's optional text tones).
  for(var i=r.length-1;i>=0;i--){ if(r[i].indexOf("--t-")===0) r.removeProperty(r[i]); }
  [["--t-accent",c.accent], ["--t-accent-rgb",c.accentRgb], ["--t-accent-text",c.accentText],
   ["--t-accent-on-light",c.accentOnLight],
   ["--t-accent-ink",c.accentInk], ["--t-action",c.action], ["--t-action-ink",c.actionInk], ["--t-accent-soft",c.accentSoft], ["--t-accent-tint",c.accentTint],
   ["--t-accent-tint-soft",c.accentTintSoft], ["--t-focus",c.focus],
   ["--t-surface",c.surface], ["--t-surface-rgb",c.surfaceRgb],
   ["--t-deep",c.surfaceDeep], ["--t-deep-rgb",c.surfaceDeepRgb],
   ["--t-abyss",c.surfaceAbyss], ["--t-abyss-rgb",c.surfaceAbyssRgb],
   ["--t-raise",c.surfaceRaise], ["--t-raise-rgb",c.surfaceRaiseRgb],
   ["--t-font-ui",look.fonts.ui], ["--t-font-display",look.fonts.display]].forEach(function(p){ r.setProperty(p[0], p[1]); });
  // The browser chrome matches what sits under it: the header.
  var tc = document.querySelector('meta[name="theme-color"]');
  if(tc) tc.setAttribute("content", c.surfaceDeep);
  document.documentElement.setAttribute("data-style", appStyle());

  // Leave this set behind for the next visit's first paint. app.css's :root
  // is team-neutral, so without this every visit would paint neutral for the
  // moment before this function runs. Team Style is stored under the team's
  // own id, so one team's colours can never be replayed onto another
  // (docs/engineering/first-paint-team-tokens.md); Suite Style under a key
  // no team id can take, because it is every team's.
  try{
    var boot={};
    for(var j=0;j<r.length;j++){
      var name=r[j];
      if(name.indexOf("--")===0) boot[name]=r.getPropertyValue(name);
    }
    // the tab title names the team, so only the team's own set carries it
    if(appStyle()!=="suite") boot.title = DOC_TITLE;
    boot.themeColor = c.surfaceDeep;
    localStorage.setItem(appStyle()==="suite" ? "iw-boot:suite" : "iw-boot-"+TEAM.id, JSON.stringify(boot));
  }catch(e){}   // private mode, blocked storage, a full quota: the page is fine without it
}
function setAppStyle(v){
  try{ localStorage.setItem(STYLE_KEY, v==="suite" ? "suite" : "team"); }catch(e){}
  applyStyle();
}
paintIdentity();


// A provider answer: { data, cached } - cached is the worker's X-IW-Cached
// stamp when the network failed and it answered from its last good copy.
// How many requests are out, and since when none have been: the launch
// screen waits for the first load to go quiet before it lifts.
var NET={ busy:0, quietSince:Date.now() };
function fetchJSON(url){
  NET.busy++;
  function done(){ if(--NET.busy===0) NET.quietSince=Date.now(); }
  var p=fetch(url,{cache:"no-store"}).then(function(r){
    if(!r.ok) throw new Error("HTTP "+r.status);
    var cached=r.headers.get("X-IW-Cached");
    return r.json().then(function(d){ return { data:d, cached:cached }; });
  });
  p.then(done, done);
  return p;
}
// The data itself. A source's freshness moves only once its answer is
// usable: parsed, and - where a check is given - the right shape. An answer
// that is not is a failure, not a refresh (catch-up review 1.2).
function get(url, usable){
  return fetchJSON(url).then(function(r){
    if(usable && !usable(r.data)) throw new Error("unusable answer from "+url);
    noteSource(url, r.cached);
    return r.data;
  });
}
function hasEvents(d){ return !!d && Array.isArray(d.events); }
// What a refresh step came to: the network answered, the worker answered
// with its last copy, or nothing usable came back.
function outcomeOf(key){ var x=SRC[key]; return x && x.cached ? "cached" : "network"; }

// Per-source freshness, for the one page-level state each screen shows
// (decision 0024 §13). A copy the worker served because the network failed
// carries X-IW-Cached - the time it was stored - and counts as cached.
var SRC={};
function sourceKey(url){
  if(/schedule\?[^#]*season=/.test(url)) return "offseasonNext";
  if(/scoreboard/.test(url) && /seasontype=3/.test(url) && /week=1/.test(url)) return "postseasonBoard";
  if(url===TeamOS.espn.scheduleUrl(TEAM_CONFIG)) return "schedule";
  if(/scoreboard/.test(url)) return "scoreboard";
  if(url===TeamOS.espn.rankingsUrl()) return "rankings";
  if(url.split("?")[0]==="data/league/fpi.json") return "fpi";
  if(url.split("?")[0]===EDGE+"/v1/cfbd/sp") return "sp-plus";
  if(url===TeamOS.espn.rosterUrl(TEAM_CONFIG)) return "roster";
  if(url===TeamOS.espn.teamUrl(TEAM_CONFIG)) return "team";
  var dep=TeamOS.snapshots.get(TEAM_CONFIG,"depth"), av=TeamOS.snapshots.get(TEAM_CONFIG,"availability"),
      gn=TeamOS.snapshots.get(TEAM_CONFIG,"notes");
  if(dep && url.split("?")[0]===dep.file) return "depth";
  if(av && url.split("?")[0]===av.file) return "availability";
  if(gn && url.split("?")[0]===gn.file) return "notes";
  if(/open-meteo/.test(url)) return "weather";
  var beat=TeamOS.snapshots.get(TEAM_CONFIG,"beatNews");
  if(url===TeamOS.espn.newsUrl(TEAM_CONFIG)) return "news";
  if(beat && url.indexOf(beat.file)===0) return "beatNews";
  return null;
}
function noteSource(url, cached){
  var k=sourceKey(url); if(!k) return;
  var at=cached ? Date.parse(cached) : Date.now();
  // a kept copy of unknown age is old, not "fetched just now"
  SRC[k]={ fetchedAt: isNaN(at) ? (cached ? null : Date.now()) : at, cached: !!cached };
  // Settings' Last Updated, while it is open - not a redraw of News or Stats
  // for every answer that arrives (code review, 2026-11-09)
  if(typeof paintMore==="function" && Suite.nav.current().screen==="settings") paintMore();
}

// Offline shell. sw.js keeps the page itself and the last good copy of every
// data call, so it opens in the stadium with no signal. Registered relative to
// the page, so it works at / on localhost and under /<repo>/ on Pages.
// A returning fan (a worker already controls this page) is checked for an
// update at once - explicitly, because the browser's own check comes about
// two seconds after the page opens - so a new version is found, and swapped
// in by its worker, as early as possible. A first visit waits for load, so
// installing never competes with the first paint.
// An update found on this open reloads the page as soon as its worker takes
// over (sw.js reloadWindows). Until then the launch screen holds, so the fan
// sees one launch across the reload - not the page, then a second launch
// (David, 2026-10-01: the nav flashed up before the launch faded). A first
// install reloads nothing, so only a page a worker already controls waits.
var UPDATING=false, CHECKING=false;
// The launch has lifted while an update was still on its way: the reload it
// brings must not play the launch again (index.html reads this). A failed
// update brings no reload, so it is cleared.
function liftedMarker(on){
  try{ if(on) sessionStorage.setItem("suite-launch-lifted", String(Date.now())); else sessionStorage.removeItem("suite-launch-lifted"); }catch(e){}
}
function watchUpdate(reg){
  if(!reg || !navigator.serviceWorker.controller) return function(){};
  // An activated worker reloads this page; if that never comes, the launch's
  // own cap still lifts it. One update can install twice (the browser's own
  // check racing ours), and the first then turns redundant on being replaced,
  // so the wait ends only when no worker it saw is still alive: a failed
  // install reloads nothing.
  var seen=[];
  function track(w){
    if(!w || seen.indexOf(w)!==-1) return;
    seen.push(w); UPDATING=true;
    w.addEventListener("statechange", function(){
      UPDATING=seen.some(function(x){ return x.state!=="redundant"; });
      if(!UPDATING) liftedMarker(false);
    });
  }
  track(reg.installing || reg.waiting);
  if(reg.addEventListener) reg.addEventListener("updatefound", function(){ track(reg.installing); });
  return track;
}
// The worker's reload, done by the page itself (sw.js reloadWindows), so it
// comes in as a page swap. It waits until that worker is active: a
// navigation during its activation would be checked against the old one and
// install it twice. An ask that arrives after the worker stopped waiting for
// the answer is left alone - the worker reloads this page itself. To this
// same address it would only move to the #screen, so it carries a one-time
// "swap" mark, which index.html takes off.
// Never under a page the fan can already see (David, 2026-11-25: the launch
// "flashes"): once the launch has lifted, the page says no, and the new
// version is used from the next open instead of reloading what is on screen.
function launchUp(){ var l=document.getElementById("launch"); return !!l && !l.classList.contains("done"); }
if("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", function(e){
  if(!e.data || e.data.type!=="reload") return;
  // A page the fan can see says so however late the word came (Codex review,
  // #284): the worker keeps listening, and leaves it alone.
  if(!launchUp()){ if(e.ports && e.ports[0]) e.ports[0].postMessage({ ok:false, seen:true }); return; }
  if(e.data.at && e.data.within && Date.now()-e.data.at > e.data.within-300) return;
  if(e.ports && e.ports[0]) e.ports[0].postMessage({ ok:true });
  var w=e.source;
  function go(){ var u=new URL(location.href); u.searchParams.set("swap", String(Date.now())); location.replace(u.href); }
  if(!w || !w.addEventListener || w.state==="activated") { go(); return; }
  w.addEventListener("statechange", function once(){
    if(w.state!=="activated") return;
    w.removeEventListener("statechange", once); go();
  });
});
if("serviceWorker" in navigator){
  var registerWorker=function(){
    // The check holds the launch too, from before register(): on a slow
    // connection fetching sw.js can outlast the launch's 2.6 seconds - and
    // register() itself can wait on that fetch - and an update found after
    // the launch lifted would reload the page under the fan (Codex review,
    // #80). A first visit has nothing to check against.
    var checking=!!navigator.serviceWorker.controller;
    if(checking) CHECKING=true;
    function checked(){ CHECKING=false; if(!UPDATING) liftedMarker(false); }
    navigator.serviceWorker.register("sw.js").then(function(reg){
      var track=watchUpdate(reg);
      // update() resolves before the browser fires updatefound for the
      // worker it found (Chrome, every time), so the new worker is tracked
      // from the registration first: otherwise, between the check ending
      // and that event, nothing holds the launch and it can lift under the
      // reload to come (CI, 2026-10-20: the launch faded, then reloaded).
      if(checking && reg && reg.update) reg.update().catch(function(){}).then(function(){
        track(reg.installing || reg.waiting); checked();
      });
      else checked();
      return navigator.serviceWorker.ready;
    }).then(tellWorkerOurTeam).catch(function(){ checked(); });
  };
  if(navigator.serviceWorker.controller) registerWorker();
  else window.addEventListener("load", registerWorker);
}

// What this team's offline copy consists of. The worker has no TEAM_CONFIG
// and no localStorage, so it cannot work this out for itself - it precaches
// only the half of the shell that belongs to no team, and the page tells it
// the rest (decision 0015). The manifest and install icons are Suite's and
// precached with the shared shell (decision 0024), so a team's own shell is
// its config; its data is what it declares.
function teamCacheManifest(){
  return { type:"team", team:TEAM.id, shell:["teams/"+TEAM.id+".js"],
           data:TeamOS.snapshots.files(TEAM_CONFIG) };
}

function tellWorkerOurTeam(){
  var sw = navigator.serviceWorker.controller;
  if(!sw) return;                       // first load: no controller yet, the next one has it
  try{ sw.postMessage(teamCacheManifest()); }catch(e){}
}

// The final alert's milestone line (David, 2026-10-25: the 1,000th win in
// the final alert). The alert server knows no team's record, so the page
// tells this device's service worker which game makes the milestone and the
// line its final adds when it is a win; null clears it.
// (undefined until Home has worked it out: a page that never painted Home
// has nothing to say, and must not clear what an earlier one said)
var MILESTONE_TOLD=null, MILESTONE_LAST;
function tellWorkerMilestone(ms){
  MILESTONE_LAST=ms;
  var sw=("serviceWorker" in navigator) && navigator.serviceWorker.controller;
  var line=Suite.home.alertLine(ms, TEAM), say={ type:"milestone", game: line ? String(ms.game.id) : null, line: line };
  var key=JSON.stringify(say);
  if(!sw || key===MILESTONE_TOLD) return;
  try{ sw.postMessage(say); MILESTONE_TOLD=key; }catch(e){}
}

// A worker taking control after an update has not been told anything yet.
if("serviceWorker" in navigator){
  navigator.serviceWorker.addEventListener("controllerchange", function(){
    tellWorkerOurTeam();
    MILESTONE_TOLD=null; if(MILESTONE_LAST!==undefined) tellWorkerMilestone(MILESTONE_LAST);
  });
}
function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g,function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]; }); }

// The home field's name, as a feed spells it (TeamOS.espn.homeField). The
// kickoff forecast asks this of a Game's venue; TeamOS.espn asks it of ESPN's.
function isHomeField(venueName){
  return TeamOS.espn.homeField(TEAM.venue.name, venueName);
}
/* ---------- hero ---------- */
// What sits above the tab panels depends on the tab. Home gets the whole
// game-day header. Game keeps the hero only while the next game is still
// upcoming - once it kicks off the Game Center below already has the score.
// Everywhere else the hero collapses to a one-line bar that taps through.
var UI={ tab:"schedule" };


/* ---------- kickoff weather ---------- */
// Open-Meteo: free, no key, CORS-open. The venue is geocoded once and kept in
// localStorage; the forecast is pulled for the kickoff hour. Forecasts run 16
// days out, so a game further away than that simply shows nothing.
var GEO_KEY="iw-geo-v1";

function geoCache(){ try{ return JSON.parse(localStorage.getItem(GEO_KEY)||"{}"); }catch(e){ return {}; } }
function geoRemember(key, pt){
  try{ var c=geoCache(); c[key]=pt; localStorage.setItem(GEO_KEY, JSON.stringify(c)); }catch(e){}
}
function geoSearch(q, state){
  return get(TeamOS.weather.placeUrl(q)).then(function(d){
    var pt=TeamOS.weather.place(d, state);
    if(!pt) throw new Error("no geocode hit for "+q);
    return pt;
  });
}
// Where the game is: the home field from the team config, else zip, else
// city + state.
function venuePoint(g){
  if(isHomeField(g.venue)) return Promise.resolve({lat:TEAM.venue.lat, lon:TEAM.venue.lon});
  if(!g.city && !g.zip) return Promise.reject(new Error("no venue address"));
  var key=[g.zip,g.city,g.venueState].join("|"), hit=geoCache()[key];
  if(hit) return Promise.resolve(hit);
  var first = g.zip ? geoSearch(g.zip) : Promise.reject(new Error("no zip"));
  return first.catch(function(){ return geoSearch(g.city, g.venueState||null); })
    .then(function(pt){ geoRemember(key, pt); return pt; });
}


/* ---------- top 25 ---------- */
// Top 25 is canonical (suite/top25.js; decisions 0024 §5, §6). Its games are
// the shared scoreboard, SB.games - the same LeagueGame[] every live state is
// reconciled against - so a score here cannot disagree with Home or Game.
// The polls move once or twice a week: fetched on entry when an hour old.
// Until the network answers, the last good copies (the worker's) are drawn,
// so the screen opens offline; those are never fed back into the live state.
var T25={ polls:null, seeds:null, failedAt:0, cachedGames:null, at:0, pollsFailed:false, gamesFailed:false };

// W07: predictive ratings, one entry per source, each with its own load,
// saved copy, retry clock and failure (handoff 2026-10-14): SP+ failing never
// touches FPI, and neither changes the AP/CFP default. Only a source's
// successful NETWORK response starts its 30-minute retry clock. A saved copy
// can draw immediately, but stays due on re-entry/reconnect.
//   FPI: the producer's snapshot (data/league/fpi.json).
//   SP+: the edge API (GET /v1/cfbd/sp), the permitted top 25. If this season
//        is not published, last season's table, which the screen labels.
function spUrl(year){ return EDGE+"/v1/cfbd/sp?year="+year; }
var RATINGS={
  fpi: { label:"FPI", url:function(){ return "data/league/fpi.json"; },
         model:function(d){ return TeamOS.ratings.fpi(d, TEAM_CONFIG, seasonYear()); },
         whole:function(m){ return m.ranks.length===25; } },
  "sp-plus": { label:"SP+", url:function(){ return spUrl(seasonYear()); },
         model:function(d){ return TeamOS.ratings.spPlus(d, TEAM_CONFIG, seasonYear(), typeof TEAM_REGISTRY!=="undefined" ? TEAM_REGISTRY : []); },
         whole:function(m){ return m.ranks.length>=25 && m.ranks[0].rank===1; },
         empty:function(d){ return !!d && d.source==="cfbd-sp" && Array.isArray(d.ranks) && !d.ranks.length; },
         earlier:function(){ return spUrl(seasonYear()-1); } }
};
Object.keys(RATINGS).forEach(function(k){
  var x=RATINGS[k]; x.raw=null; x.ok=0; x.p=null; x.tried=false; x.cached=false; x.failed=false;
});
function ratingKey(route){ route=route||Suite.nav.current(); return route.view==="rankings" && RATINGS[route.path[1]] ? route.path[1] : null; }
function ratingModel(key){ var x=RATINGS[key]; return x.raw ? x.model(x.raw) : null; }
function loadRating(key, force){
  var x=RATINGS[key];
  if(x.p) return x.p;
  if(!force && x.ok && !x.failed && Date.now()-x.ok<30*60e3) return Promise.resolve({key:key,outcome:"network"});
  function usable(d){ var m=x.model(d); return !!m && m.season!=null && x.whole(m); }
  // The edge API marks a copy it kept because CFBD failed; the page's
  // worker marks one it kept because the network did. Either is a saved copy.
  function saved(r){ return !!(r.cached || (r.data && r.data.stale)); }
  if(!x.raw) cachedCopy(x.url()).then(function(c){
    if(!x.raw && usable(c.data)){ x.raw=c.data; x.cached=true; paintTop25(); }
  }).catch(function(){});
  x.tried=true;
  var url=x.url(), fell=false;
  x.p=fetchJSON(url).then(function(r){
    // Saved copies too: offline, last season's kept table still answers.
    // If it cannot, this season's answer stands: not published.
    if(x.empty && x.earlier && x.empty(r.data)){
      url=x.earlier();
      return fetchJSON(url).catch(function(){ url=x.url(); return r; });
    }
    return r;
  }, function(e){
    // This season failed outright - offline on the first visit after the
    // rollover, with only last season's table saved (Codex, #142). That
    // table, labelled as last season's, beats "didn't load". It counts as
    // a saved copy: outdated, and this season is asked again on re-entry.
    if(!x.earlier) throw e;
    url=x.earlier(); fell=true;
    return fetchJSON(url);
  }).then(function(r){
    if(x.empty && x.empty(r.data)){
      if(fell) throw new Error(x.label+" failed, and last season has none");
      x.failed="unpublished"; return {key:key,outcome:"network"};
    }
    if(!usable(r.data)) throw new Error("Unusable "+x.label+" answer");
    x.raw=r.data; x.cached=saved(r) || fell; x.failed=false;
    x.ok=x.cached ? 0 : Date.now();
    // An edge copy kept because CFBD failed counts from when the edge read it.
    noteSource(url, r.cached || (r.data.stale ? r.data.fetchedAt || "unknown" : null));
    return {key:key,outcome:x.cached ? "cached" : "network"};
  }).catch(function(){ x.failed=true; return {key:key,outcome:"failed"}; })
    .then(function(result){ x.p=null; paintTop25(); return result; });
  return x.p;
}

// Earlier weeks (David, 2026-10-20: "keep them per week ... default to the
// current/most updated set ... don't lose the old ones"). The kept polls and
// the list of kept FPI weeks are one small file, read on entering Rankings;
// FPI's earlier tables are their own file, read only once an earlier FPI week
// is picked. The current week is always the live source's - the feed's poll,
// fpi.json - never a kept copy of it. SP+'s weeks are kept by the edge API
// (CFBD's data is shown, never published as a file): its answer lists them,
// and an earlier one is read from it only once that week is picked.
var WEEKS={ polls:null, fpiIndex:null, fpi:null, fpiFailed:false, p:null, fp:null, refocus:false, sp:{}, spFailed:{}, spP:{} };
function loadWeeks(){
  if(WEEKS.polls || WEEKS.p) return;
  WEEKS.p=fetchJSON("data/league/rankings-"+seasonYear()+".json").then(function(r){
    WEEKS.polls=TeamOS.espn.rankingsHistory(r.data, TEAM_CONFIG);
    WEEKS.fpiIndex=r.data && Array.isArray(r.data.fpi) ? r.data.fpi : [];
  }).catch(function(){}).then(function(){ WEEKS.p=null; paintTop25(); });
}
function loadFpiWeeks(){
  if(WEEKS.fpi || WEEKS.fp) return;
  WEEKS.fp=fetchJSON("data/league/fpi-history-"+seasonYear()+".json").then(function(r){
    WEEKS.fpi=(r.data && Array.isArray(r.data.weeks)) ? r.data.weeks : []; WEEKS.fpiFailed=false;
  }).catch(function(){ WEEKS.fpiFailed=true; }).then(function(){ WEEKS.fp=null; paintTop25(); });
}
function loadSpWeek(id){
  if(WEEKS.spP[id]) return;
  WEEKS.spP[id]=fetchJSON(EDGE+"/v1/cfbd/sp/week?year="+seasonYear()+"&id="+encodeURIComponent(id)).then(function(r){
    if(r.data && r.data.source==="cfbd-sp" && Array.isArray(r.data.ranks) && r.data.ranks.length) WEEKS.sp[id]=r.data;
    else WEEKS.spFailed[id]=true;
  }).catch(function(){ WEEKS.spFailed[id]=true; }).then(function(){ delete WEEKS.spP[id]; paintTop25(); });
}
function dayOf(iso){ return String(iso||"").slice(0,10); }
// The polls in force: the feed's, with a poll it has stopped carrying (the
// CFP from Sunday to the committee's Tuesday) standing at its newest kept
// week (TeamOS.season.standingPolls; David, 2026-11-17).
function polls(){ return TeamOS.season.standingPolls(T25.polls, WEEKS.polls, new Date()); }
// One source's weeks, oldest first: the kept ones, and the current one from
// the live source - in its kept week's place when it is that week (same
// release day or same name), else after them. `current` marks it.
function weekList(key){
  var list=[];
  if(key==="fpi"){
    var cur=RATINGS.fpi.raw;
    list=(WEEKS.fpiIndex||[]).map(function(w){ return { id:w.id, label:w.label, date:w.updated }; });
    if(cur && cur.season===seasonYear() && cur.week){
      var id=cur.seasonType===1 ? "pre" : cur.seasonType===3 ? "final" : "w"+cur.week;
      list=list.filter(function(w){ return w.id!==id; });
      list.push({ id:id, label:cur.weekText||"Week "+cur.week, date:cur.sourceUpdated, current:true });
    }
  } else if(key==="sp-plus"){
    // This season's kept weeks, the one on screen marked current; a table
    // the edge has not filed yet is the latest, after them.
    var sp=RATINGS["sp-plus"].raw;
    if(sp && sp.year===seasonYear() && Array.isArray(sp.weeks)){
      list=sp.weeks.map(function(w){ return { id:w.id, label:w.label, date:w.seen, current:!!sp.week && w.id===sp.week }; });
      if(!list.some(function(w){ return w.current; })) list.push({ id:"latest", label:"Latest", date:sp.fetchedAt, current:true });
    }
  } else if(!RATINGS[key]){
    var live=(polls()||[]).filter(function(p){ return String(p.key).toLowerCase()===key; })[0]||null;
    list=((WEEKS.polls && WEEKS.polls[key])||[]).map(function(w){ return { id:w.id, label:w.label, date:w.date, poll:w.poll }; });
    if(live){
      var same=list.filter(function(w){ return (live.released && dayOf(w.date)===dayOf(live.released)) || (live.asOf && w.label===live.asOf); })[0];
      if(same){ same.poll=live; same.current=true; }
      else list.push({ id:"latest", label:live.asOf||"Latest", date:live.released||live.updated, poll:live, current:true });
    }
  }
  return list.sort(function(a,b){ return String(a.date).localeCompare(String(b.date)); });
}
// The week the route asks for, put in the model in the current one's place.
// Until the current week is known there is no list: the newest kept week
// is not "latest" while the live one is still on its way.
function pickWeek(m, route){
  var key=Suite.top25.chosenPoll(m), weeks=weekList(key), want=route.path[2]||null;
  if(!weeks.some(function(w){ return w.current; })) weeks=[];
  var pick=weeks.filter(function(w){ return w.id===want; })[0] || weeks[weeks.length-1] || null;
  // A week that is not kept, once the kept ones are known, is a dead
  // address: replaced, never left active (decision 0024 §15).
  if(want && weeks.length && pick && pick.id!==want && WEEKS.polls && !WEEKS.p)
    setTimeout(function(){ Suite.nav.replace("top25", ["rankings", key]); }, 0);
  m.weeks=weeks.slice().reverse().map(function(w){ return { id:w.id, label:w.label, date:w.date }; });
  m.week=pick ? pick.id : null;
  if(!pick || pick.current) return;
  if(key==="sp-plus"){
    var got=WEEKS.sp[pick.id];
    m.ratings=m.ratings.filter(function(r){ return r.key!=="sp-plus"; });
    if(got){ var s=RATINGS["sp-plus"].model(got); if(s) m.ratings.push(s); }
    else if(WEEKS.spFailed[pick.id]){ m.ratingsFailed=Object.assign({}, m.ratingsFailed, { "sp-plus":true }); }
    else loadSpWeek(pick.id);
  } else if(key==="fpi"){
    var kept=(WEEKS.fpi||[]).filter(function(w){ return w.id===pick.id; })[0];
    m.ratings=m.ratings.filter(function(r){ return r.key!=="fpi"; });
    if(kept){ var r=TeamOS.ratings.fpi(kept.snapshot, TEAM_CONFIG, seasonYear()); if(r) m.ratings.push(r); }
    else if(WEEKS.fpiFailed){ m.ratingsFailed=Object.assign({}, m.ratingsFailed, { fpi:true }); }
    else loadFpiWeeks();
  } else {
    m.polls=(m.polls||[]).filter(function(p){ return String(p.key).toLowerCase()!==key; }).concat([pick.poll]);
  }
}

function top25Sources(){
  function s(key, maxAge){
    var x=SRC[key];
    return x ? { key:key, fetchedAt:x.fetchedAt, cached:x.cached, maxAgeMs:maxAge } : { key:key, missing:true };
  }
  var route=Suite.nav.current(), view=route.view;
  var rk=ratingKey(route);
  if(rk){
    var x=RATINGS[rk], rating=ratingModel(rk);
    return [TeamOS.ratings.freshnessSource(rating, x.cached || x.failed===true || !!(rating && !rating.current), rk)];
  }
  return view==="rankings" ? [s("rankings", 8*24*HOUR)]
                           : [s("scoreboard", AUTO.liveElsewhere ? 10*60e3 : 12*HOUR)];
}

// Around's layers (David, 2026-11-05): our conference, the games that matter
// to us, then Top 25 - TeamOS.around decides which game goes where. The
// conference of every FBS program comes from the registry, read once.
var AROUND={ conferences:null, standings:null, standingsP:null };
// Each conference's records, for the Conference Race (Games That Matter,
// Phase 3): the league snapshot the refresh keeps once a day. Read once a
// visit; without it, no game is listed for the race.
function loadStandings(){
  if(AROUND.standings || AROUND.standingsP) return;
  AROUND.standingsP=fetchJSON("data/league/standings.json").then(function(r){
    var d=r && r.data;
    AROUND.standings=(d && d.source==="standings" && Array.isArray(d.conferences) ? d.conferences : []).map(function(c){
      return { name:c.name, teams:(c.teams||[]).map(function(t){
        return { providerId:String(t.espnId), name:t.name||"", wins:(t.conf||{}).wins||0, losses:(t.conf||{}).losses||0, division:t.division||null }; }) };
    });
  }).catch(function(){ AROUND.standings=[]; }).then(function(){ AROUND.standingsP=null; paintTop25(); paintHome(); });
}
function aroundLayers(now){
  if(!AROUND.conferences){
    var list=typeof TEAM_REGISTRY!=="undefined" ? TEAM_REGISTRY : [];
    AROUND.conferences={};
    TeamOS.registry.create(list).all().forEach(function(t){ if(t.providerId) AROUND.conferences[t.providerId]=t.conference; });
  }
  var games=SB.games || T25.cachedGames;
  if(!games) return null;
  var me=registry().get(TEAM.id);
  return TeamOS.around.layers({ games:games, teamId:TEAM_CONFIG.sources.espn.teamId, teamName:TEAM.name,
    conference: me ? me.conference : null, conferences:AROUND.conferences,
    short: window.LEAGUE_CONFERENCES || {}, schedule:S.games||[], series:TEAM_CONFIG.series||[],
    polls:polls()||[], everRanked:everRanked(), ratings:fpiRatings(), standings:AROUND.standings||[],
    cutlines:TeamOS.around.cutlinesFor(window.LEAGUE_PLAYOFF, seasonYear()), now:now });
}
// Every team ranked in any poll week kept this season (Résumé Impact: a team
// we played that was ranked earlier counts; David, 2026-11-18).
function everRanked(){
  var out={}, kept=WEEKS.polls||{};
  Object.keys(kept).forEach(function(k){
    (kept[k]||[]).forEach(function(w){ ((w.poll&&w.poll.ranks)||[]).forEach(function(r){ if(r.providerId) out[String(r.providerId)]=true; }); });
  });
  (polls()||[]).forEach(function(p){ (p.ranks||[]).forEach(function(r){ if(r.providerId) out[String(r.providerId)]=true; }); });
  return out;
}
// Each program's FPI rating, for whether a game with no line could go either
// way (TeamOS.around's matchup test). Read from Rankings' FPI snapshot when
// it is in; without it, no game is ruled out on ratings.
function fpiRatings(){
  var d=RATINGS.fpi && RATINGS.fpi.raw, out={};
  ((d && d.teams)||[]).forEach(function(t){ if(t && t.espnId!=null && typeof t.rating==="number") out[String(t.espnId)]=t.rating; });
  return out;
}
function paintTop25(){
  if(SHEET.id) paintSheet();
  var host=$("screenTop25");
  if(!host || host.hidden) return;
  var route=Suite.nav.current(), now=new Date();
  var hero=S.games ? TeamOS.game.hero(S.games, now, TEAM.timeZone).game : null;
  var m={
    view:   route.view==="rankings" ? "rankings" : route.view==="playoff" && T25.seeds ? "playoff" : "games",
    bracket: route.view==="playoff" ? bracketModel() : null,
    bracketGames: BRACKET.games, bracketFailed: BRACKET.failed, playoff: !!T25.seeds,
    poll:   route.view==="rankings" ? (route.path[1]||null) : null,
    polls:  polls(),
    ratingSources: Object.keys(RATINGS).map(function(k){ return {key:k,label:RATINGS[k].label}; }),
    ratings: Object.keys(RATINGS).map(ratingModel).filter(Boolean),
    ratingsFailed: Object.keys(RATINGS).reduce(function(o,k){ o[k]=RATINGS[k].failed; return o; },{}),
    games:  SB.games || T25.cachedGames,
    pollsFailed: T25.pollsFailed, gamesFailed: T25.gamesFailed,
    heroId: hero ? hero.id : null,
    outlook: TeamOS.outlook.metrics(HOME.markets),   // Season Outlook's card (David, 2026-11-05)
    around: aroundLayers(now),                        // our conference, the games that matter, then Top 25
    mark:   function(id){ return TeamOS.espn.mark(id, false); },
    fresh:  TeamOS.freshness.summary(top25Sources(), { now:now, online: navigator.onLine!==false }),
    calendar: TeamOS.season.calendar(window.LEAGUE_CALENDAR, seasonYear(), now),
    now:    now
  };
  if(m.view==="rankings") pickWeek(m, route);
  Suite.top25.paint(host, m);
  // A week picked from the list: the list is drawn anew, so focus goes back to it.
  if(WEEKS.refocus && $("rkWeek")){ WEEKS.refocus=false; $("rkWeek").focus({ preventScroll:true }); }
}

// One Top 25 game in a sheet (suite/top25.js; David, 2026-10-20):
// #top25/games/<event id>. Its summary is fetched only while it is open -
// before kickoff the board's own facts are all it shows, so nothing is
// fetched - and again every 30 seconds while the game is live. It sits
// outside the page (#sheetHost), so the page under it is inert: focus and a
// screen reader stay in the sheet. Close, Escape or the dimmed page goes
// Back when the board opened it, and replaces the address when a link did.
var SHEET={ id:null, detail:{}, failed:{}, timer:null, fromBoard:false, lastRoute:null };
// A Playoff card opens the same sheet at #top25/playoff/<event id>, over the
// bracket (decision 0051), with the game's matchup below its info.
function sheetId(route){
  return route && route.screen==="top25" && (route.view==="games" || route.view==="playoff") && /^[0-9]+$/.test(route.path[1]||"") ? route.path[1] : null;
}
function sheetGame(id){
  var same=function(g){ return String(g.id)===String(id); };
  // the league board's copy when it has the game (fresher while live), else the playoff board's
  return (SB.games||T25.cachedGames||[]).filter(same)[0] || (BRACKET.games||[]).filter(same)[0] || null;
}
// The playoff game's stage - its round and bowl - and its town, from the
// playoff board, for a sheet opened on a game the league board also carries
function playoffGame(id){ return (BRACKET.games||[]).filter(function(g){ return String(g.id)===String(id); })[0]||null; }

// A playoff game's matchup: seed, record and CFP ranking from what Around
// already holds; points scored and allowed per game from each team's
// schedule (two requests per team, kept for the session); yards allowed
// and turnover margin from the league's season figures (no ESPN request).
// What has not come yet is left out, never shown as 0.
var MATCH={ lines:{}, figures:null, asked:{} };
function seasonLines(pid){
  if(MATCH.lines.hasOwnProperty(pid)) return MATCH.lines[pid];
  var p=Promise.all([get(TeamOS.espn.teamScheduleUrl(pid)), get(TeamOS.espn.teamPostseasonUrl(pid)).catch(function(){ return null; })])
    .then(function(r){ return TeamOS.espn.scoreLines(TeamOS.espn.joinSeason(r[0], r[1]), pid); },
          function(){ delete MATCH.lines[pid]; return null; });       // a failure is asked again next time
  MATCH.lines[pid]=p;
  return p;
}
var MATCH_DONE={};
function matchupSide(pid){
  var seed=(T25.seeds||[]).filter(function(x){ return x.providerId===String(pid); })[0]||null;
  var cfp=(T25.polls||[]).filter(function(p){ return p.key==="CFP"; })[0];
  var row=cfp ? (cfp.ranks||[]).filter(function(r){ return r.providerId===String(pid); })[0] : null;
  var done=MATCH_DONE[pid]||{};
  var fig=MATCH.figures ? TeamOS.fbs.teamRow(MATCH.figures, pid, seasonYear()) : null;
  var ya=fig ? TeamOS.fbs.yardsAllowed(fig) : null, to=fig ? TeamOS.fbs.turnovers(fig) : null;
  return { seed: seed ? seed.seed : null, record: seed ? seed.record : row ? row.record : null,
           cfpRank: row && typeof row.rank==="number" ? row.rank : null,
           ppg: done.ppg!=null ? done.ppg : null, papg: done.papg!=null ? done.papg : null,
           yardsAllowed: ya && ya.rush!=null && ya.pass!=null ? Math.round((ya.rush+ya.pass)*10)/10 : null,
           turnoverMargin: to ? to.margin : null };
}
function loadMatchup(g){
  [g.away.providerId, g.home.providerId].forEach(function(pid){
    if(!pid || MATCH.asked[pid]) return;
    MATCH.asked[pid]=true;
    seasonLines(pid).then(function(lines){
      if(lines) MATCH_DONE[pid]={ ppg:TeamOS.season.pointsPerGame(lines), papg:TeamOS.season.pointsAllowedPerGame(lines) };
      else delete MATCH.asked[pid];
      paintSheet();
    });
  });
  if(!MATCH.figures) seasonFigures().then(function(snap){ if(snap){ MATCH.figures=snap; paintSheet(); } });
}
function sheetMatchup(g){
  var pg=g && playoffGame(g.id);
  if(!pg || !g.away.providerId || !g.home.providerId) return null;
  loadMatchup(g);
  return TeamOS.bracket.matchupRows(matchupSide(g.away.providerId), matchupSide(g.home.providerId));
}
function loadSheet(id){
  var g=sheetGame(id);
  if(g && g.state==="pre") return;
  summaryFor(id, !!g && g.state==="in").then(function(raw){
    SHEET.detail[id]=TeamOS.espn.gameDetail(raw, TEAM, TEAM_CONFIG); SHEET.failed[id]=false;
  }, function(){ SHEET.failed[id]=true; }).then(paintSheet);
}
function sheetHost(){
  var h=$("sheetHost");
  if(!h){
    h=document.createElement("div"); h.id="sheetHost"; h.hidden=true;
    h.addEventListener("click", function(e){ if(e.target.closest && e.target.closest("[data-close]")) closeSheet(); });
    document.body.appendChild(h);
  }
  return h;
}
function paintSheet(){
  var id=SHEET.id;
  var g=id ? sheetGame(id) : null, pg=id ? playoffGame(id) : null;
  Suite.top25.sheet(sheetHost(), id ? { game:g, detail:SHEET.detail[id]||null, failed:!!SHEET.failed[id],
                                       // a playoff game: its round and bowl, its town, and its matchup
                                       stage: pg ? pg.stage : null, city: pg ? pg.city : "", matchup: sheetMatchup(g),
                                       mark:function(pid){ return TeamOS.espn.mark(pid, false); } } : null);
}
function closeSheet(){
  if(!SHEET.id) return;
  var view=Suite.nav.current().view==="playoff" ? "playoff" : "games";
  if(SHEET.fromBoard) history.back(); else Suite.nav.replace("top25", [view]);
}
function syncSheet(route){
  var id=sheetId(route), was=SHEET.id, prev=SHEET.lastRoute;
  SHEET.lastRoute=route;
  if(id===was) return;
  clearInterval(SHEET.timer); SHEET.timer=null;
  SHEET.id=id;
  ["appBar","main","navbar"].forEach(function(k){ var el=$(k); if(el){ if(id) el.setAttribute("inert",""); else el.removeAttribute("inert"); } });
  document.documentElement.classList.toggle("sheet-open", !!id);
  if(id){
    SHEET.fromBoard=!!prev && prev.screen==="top25" && prev.view===route.view && !sheetId(prev);
    paintSheet(); loadSheet(id);
    var t=document.querySelector("#sheetHost .sh-title"); if(t) t.focus({ preventScroll:true });
    SHEET.timer=setInterval(function(){
      var g=sheetGame(id);
      if(!document.hidden && g && g.state==="in") loadSheet(id);
    }, 30000);
  } else {
    paintSheet();
    // Back on the board or the bracket: focus returns to the row or card
    // that opened it (Codex, #311: a Playoff card was never found).
    var row=was && document.querySelector('#screenTop25 a[href="#top25/games/'+was+'"], #screenTop25 a[href="#top25/playoff/'+was+'"]');
    if(row && route && route.screen==="top25") row.focus({ preventScroll:true });
  }
}
document.addEventListener("keydown", function(e){
  if(e.key!=="Escape") return;
  if(STORY.item) closeStory(); else if(SHEET.id) closeSheet();
});

// ---- a story before it leaves Suite (David, 2026-12-19: "make sure there
// is always a path back to Suite while reading a news article") ----
// A tap on a story opens its preview in a sheet (Suite.more.story): Read on
// <source> opens the original, and closing that comes back to the sheet,
// over the place the fan was. A modified click (new tab, new window) still
// goes straight to the original, as a link should.
var STORY={ item:null, from:null };
function storyHost(){
  var h=$("storyHost");
  if(!h){
    h=document.createElement("div"); h.id="storyHost"; h.hidden=true;
    h.addEventListener("click", function(e){ if(e.target.closest && e.target.closest("[data-close]")) closeStory(); });
    document.body.appendChild(h);
  }
  return h;
}
function storyFor(link){
  if(!link) return null;
  var lists=[NEWS.items||[], NEWS_OPP.items||[]];
  for(var i=0;i<lists.length;i++) for(var j=0;j<lists[i].length;j++) if(lists[i][j].link===link) return lists[i][j];
  return null;
}
function storyInert(on){
  ["appBar","main","navbar"].forEach(function(k){ var el=$(k); if(el){ if(on) el.setAttribute("inert",""); else el.removeAttribute("inert"); } });
  document.documentElement.classList.toggle("sheet-open", on);
}
function openStory(a, from){
  STORY.item=a; STORY.from=from||null;
  storyInert(true);
  Suite.more.story(storyHost(), a, Date.now());
  var t=document.querySelector("#storyHost .sy-title"); if(t) t.focus({ preventScroll:true });
  savePlace();
}
// The story's own row on the screen showing, for focus to return to when
// the sheet was opened by a reload rather than a tap (Codex, #329)
function storyOpener(link){
  var rows=document.querySelectorAll("a.news-card, a.wire-row, a.nw-row");
  for(var i=0;i<rows.length;i++) if(rows[i].getAttribute("href")===link && rows[i].offsetParent) return rows[i];
  return null;
}
function closeStory(){
  if(!STORY.item) return;
  var from=STORY.from && document.contains(STORY.from) ? STORY.from : storyOpener(STORY.item.link);
  STORY.item=null; STORY.from=null;
  Suite.more.story(storyHost(), null);
  if(!SHEET.id) storyInert(false);
  if(from && document.contains(from)) from.focus({ preventScroll:true });
  savePlace();
}
document.addEventListener("click", function(e){
  if(e.defaultPrevented || e.button!==0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  var a=e.target.closest && e.target.closest("a.news-card, a.wire-row, a.nw-row");
  if(!a) return;
  var item=storyFor(a.getAttribute("href"));
  if(!item) return;                                  // not one Suite holds: the link as it is
  e.preventDefault();
  openStory(item, a);
});

// ---- the fan's place, kept across a reload ----
// iOS may reload a home-screen app while the fan reads a story outside it;
// it then opened on Home, the place and the story lost (David, 2026-12-19).
// The screen, the scroll and the story open are kept as the app is left,
// and a launch within half an hour opens there again. A link the fan opened
// to somewhere in particular wins over it.
var PLACE_KEY="suite-place", PLACE_FOR=30*60e3;
function savePlace(){
  try{
    localStorage.setItem(PLACE_KEY, JSON.stringify({ team:TEAM.id, hash:location.hash, y:Math.round(window.scrollY||0),
                                                     story: STORY.item ? STORY.item.link : null, at:Date.now() }));
  }catch(e){}
}
document.addEventListener("visibilitychange", function(){ if(document.visibilityState==="hidden") savePlace(); });
window.addEventListener("pagehide", savePlace);
function placeToRestore(){
  var p=null;
  try{ p=JSON.parse(localStorage.getItem(PLACE_KEY)||"null"); }catch(e){ return null; }
  if(!p || p.team!==TEAM.id || typeof p.hash!=="string" || !(Date.now()-p.at>=0 && Date.now()-p.at<PLACE_FOR)) return null;
  var h=location.hash;
  if(h && h!=="#" && h!=="#home") return null;
  return p;
}
// The scroll once the page is long enough to hold it, and the story once
// its list has loaded - each for a few seconds at most, and not at all once
// the fan touches, scrolls or types.
function restorePlace(p){
  if(!p) return;
  var until=Date.now()+8000, scrolled=!(p.y>0), opened=!p.story, stop=false;
  function cancel(){ stop=true; }
  ["touchstart","wheel","keydown","mousedown"].forEach(function(ev){ window.addEventListener(ev, cancel, { once:true, passive:true }); });
  (function tick(){
    if(stop) return;
    if(!scrolled && document.documentElement.scrollHeight >= p.y + innerHeight*0.5){ window.scrollTo(0, p.y); scrolled=true; }
    if(!opened){ var a=storyFor(p.story); if(a){ openStory(a, null); opened=true; } }
    if((!scrolled || !opened) && Date.now()<until) setTimeout(tick, 200);
  })();
}
// A new screen closes the story: Back on Android, a link elsewhere.
Suite.nav.on(function(){ if(STORY.item) closeStory(); });

// The week picker (suite/top25.js): a week is a route, so Back walks the weeks.
document.addEventListener("change", function(e){
  var s=e.target && e.target.closest && e.target.closest("#screenTop25 select[data-week]");
  if(!s) return;
  // A keyboard keeps its place: focus goes back to the redrawn picker, so the
  // next arrow press moves another week. A touch screen does not get it back:
  // focusing a select there opens it again (David, 2026-10-21: "the picker
  // remains open. It should select that week and close").
  WEEKS.refocus=!(window.matchMedia && matchMedia("(pointer: coarse)").matches);
  if(!WEEKS.refocus) s.blur();
  Suite.nav.go("top25", ["rankings", s.getAttribute("data-source")].concat(s.value ? [s.value] : []));
});

function loadTop25(){
  var route=Suite.nav.current();
  // The kept weeks on every visit, not only Rankings': a poll the feed has
  // stopped carrying stands at its newest kept week everywhere Around uses
  // the polls (the games near us in the leading poll included).
  loadWeeks();
  loadStandings();
  if(ratingKey(route)) loadRating(ratingKey(route));
  if(T25.polls==null) cachedJSON(TeamOS.espn.rankingsUrl()).then(function(d){
    if(T25.polls==null && d){ T25.polls=TeamOS.espn.rankings(d, TEAM_CONFIG); takeSeeds(d); paintTop25(); }
  }).catch(function(){});
  if(route.view==="playoff") loadBracket();
  if(!SB.games && !T25.cachedGames) cachedJSON(TeamOS.espn.scoreboardUrl()).then(function(d){
    if(!SB.games && d){ T25.cachedGames=TeamOS.espn.scoreboard(d, TEAM_CONFIG); paintTop25(); }
  }).catch(function(){});
  if(Date.now()-T25.at > HOUR) loadRankings();
  getScoreboard(30000).then(function(){ T25.gamesFailed=false; paintTop25(); })
    .catch(function(){ T25.gamesFailed=true; paintTop25(); });
}

// The polls: one request out at a time, and what it came to.
function loadRankings(){
  if(T25.p) return T25.p;
  T25.p=get(TeamOS.espn.rankingsUrl(), function(d){ return !!d && Array.isArray(d.rankings); }).then(function(d){
    T25.polls=TeamOS.espn.rankings(d, TEAM_CONFIG); takeSeeds(d); T25.at=Date.now(); T25.pollsFailed=false;
    return { key:"rankings", outcome:outcomeOf("rankings") };
  }).catch(function(){ T25.pollsFailed=true; T25.failedAt=Date.now(); return { key:"rankings", outcome:"failed" }; })
    .then(function(r){ T25.p=null; paintTop25(); paintHome(); return r; });
  return T25.p;
}

/* ---------- the playoff bracket ---------- */
// David, 2026-12-06 (decision 0051): from Selection Day, Around has a
// Playoff view - the committee's seeds and every round, scores as they come
// in - and Home a Bracket action when the team is in the field. The seeds
// come with the rankings (TeamOS.espn.cfpSeeds); the games from the league's
// postseason board, read when the view is open. No seeds, no bracket and no
// view: nothing is projected.
var BRACKET={ games:null, at:0, p:null, failed:false };
// A playoff game the source lists against "TBD" names its opponent from the
// bracket, everywhere it shows - Home, Game, Schedule (David, 2026-12-07:
// "TBD - winner of rose bowl (wake forest vs tbd)"): the team once that
// game is decided, else "Winner of Wake Forest\u2013Miami". The short name is
// both sides' abbreviations. true when a game changed.
function undecidedNames(games){
  var b=bracketModel(), changed=false;
  if(!b || !games) return { games:games, changed:false };
  var out=games.map(function(g){
    var raw=g.oppTbd ? Object.assign({}, g, { oppName:g.oppTbd.name, oppAbbr:g.oppTbd.abbr, oppProviderId:g.oppTbd.id }) : g;
    var o=TeamOS.bracket.opponentFor(b, raw);
    if(!o) return g;
    var keep=g.oppTbd || { name:raw.oppName, abbr:raw.oppAbbr, id:raw.oppProviderId };
    var f=o.from, name, abbr, id=null;
    if(o.opp){ name=o.opp.name; abbr=o.opp.abbr||o.opp.name; id=o.opp.providerId; }
    else {
      name=Suite.game.winnerOf(f); name=name.charAt(0).toUpperCase()+name.slice(1);
      abbr=f && !f.bowl && f.aAbbr && f.bAbbr ? f.aAbbr+"/"+f.bAbbr : "TBD";
    }
    if(g.oppName===name && g.oppAbbr===abbr && String(g.oppProviderId)===String(id)) return g;
    changed=true;
    return Object.assign({}, raw, { oppName:name, oppAbbr:abbr, oppProviderId:id, oppTbd:keep });
  });
  return { games:out, changed:changed };
}
function renameUndecided(){
  if(!S.games) return false;
  var r=undecidedNames(S.games);
  if(r.changed) S.games=r.games;
  return r.changed;
}
// the bracket names a TBD opponent: read it whenever such a game is listed
function wantBracketFor(games){
  if(!(games||[]).some(function(g){ return g.oppTbd || TeamOS.bracket.undecided(g); })) return;
  homeNeedsSeeds(new Date()); loadBracket();
}
function takeSeeds(d){
  var seeds=TeamOS.espn.cfpSeeds(d), had=!!T25.seeds;
  T25.seeds=seeds;
  if(seeds && renameUndecided()){ paintHome(); paintGame(); paintScheduleScreen(); }
  if(!!seeds!==had) Suite.nav.setViews("top25", top25Views());
}
function top25Views(){
  return [{ id:"games", label:"Games" }, { id:"rankings", label:"Rankings" }].concat(T25.seeds ? [{ id:"playoff", label:"Playoff" }] : []);
}
function bracketLive(){ return (BRACKET.games||[]).some(function(g){ return g.state==="in"; }); }
function loadBracket(force){
  if(BRACKET.p) return BRACKET.p;
  // while a playoff game is on, the scores move: a minute; otherwise half an hour
  var again=bracketLive() ? 60e3 : 30*60e3;
  if(!force && BRACKET.games && Date.now()-BRACKET.at < again) return Promise.resolve();
  BRACKET.p=get(TeamOS.espn.postseasonBoardUrl(seasonYear()), hasEvents).then(function(d){
    BRACKET.games=TeamOS.espn.playoffGames(d, TEAM_CONFIG); BRACKET.at=Date.now(); BRACKET.failed=false;
  }).catch(function(){ BRACKET.failed=true; }).then(function(){
    BRACKET.p=null; paintTop25();
    if(renameUndecided()){ paintHome(); paintGame(); paintScheduleScreen(); }
  });
  return BRACKET.p;
}
function bracketModel(){
  if(!T25.seeds || !window.LEAGUE_PLAYOFF) return null;
  var games=BRACKET.games || (OFFSEASON.board[seasonYear()]||[]).filter(function(g){ return g.stage && g.stage.kind==="playoff"; });
  return TeamOS.bracket.build(T25.seeds, games, window.LEAGUE_PLAYOFF, TEAM_CONFIG.sources.espn.teamId);
}
// Home's Bracket action needs the seeds: in the playoff months only, the
// rankings are read from Home too (at most hourly, as Around reads them).
// A failed rankings read is asked again in ten minutes, never at once by the
// repaint the failure causes: Home's callers asked on every paint, so an
// unreadable answer became a request loop (Codex, #310; the offseason's
// caller had the same loop before the bracket).
function rankingsFailedLately(){ return Date.now()-(T25.failedAt||0) < 10*60e3; }
function homeNeedsSeeds(now){
  var m=now.getMonth();
  if(!(m===11 || m===0) || T25.p || Date.now()-T25.at < HOUR || rankingsFailedLately()) return;
  loadRankings();
}

/* ---------- season outlook ---------- */
// ESPN's projected odds for every FBS team, from the FPI snapshot; which
// numbers are this team's, and the whole field behind each, is
// TeamOS.outlook's. settled/failed are per view: the full field says
// loading, failed or "no projection" for each on its own.
var OUTLOOK = { title:null, playoff:null, settled:{}, failed:{} };
var OUTLOOK_KEYS = ["playoff", "title"];

// The snapshot is the one Rankings' FPI reads (RATINGS.fpi), fetched through
// it, so the two never ask twice and a fan who opens both waits once.
function loadStrip(force){
  return loadRating("fpi", force).then(function(r){
    var x=RATINGS.fpi, d=x.raw;
    if(!d){
      // A failed refresh keeps the field already drawn; it fails only a
      // field that never loaded.
      OUTLOOK_KEYS.forEach(function(k){ OUTLOOK.failed[k] = !OUTLOOK[k]; });
      paintOutlook();
      return [{ key:"fpi", outcome:"failed" }];
    }
    var mine = TeamOS.ratings.projections(d, TEAM_CONFIG);
    OUTLOOK_KEYS.forEach(function(k){
      OUTLOOK[k] = TeamOS.ratings.projectionField(d, TEAM_CONFIG, k);
      OUTLOOK.settled[k] = { asOf:d.sourceUpdated||d.fetchedAt||null, cached:!!x.cached };
      OUTLOOK.failed[k] = false;
      HOME.markets[k] = mine[k] ? Object.assign({}, mine[k], { cached:!!x.cached }) : null;
    });
    paintHome(); paintOutlook(); paintTop25();
    return [r];
  });
}
// Season Outlook's full field (suite/outlook.js): the view's market, whole.
function paintOutlook(){
  var host=$("screenOutlook");
  if(!host || host.hidden) return;
  var view=Suite.nav.current().view==="title" ? "title" : "playoff";
  var s=OUTLOOK.settled[view];
  Suite.outlook.paint(host, { team:{ name:TEAM.name }, view:view,
    field:OUTLOOK[view], loading:!s && !OUTLOOK.failed[view], failed:!!OUTLOOK.failed[view],
    offline:navigator.onLine===false, asOf:s ? s.asOf : null, stale:!!(s && s.cached) });
}


/* ---------- game view: live line, box score, leaders ---------- */
// Everything here renders a GameDetail (docs/03_DOMAIN_MODEL.md), which
// TeamOS.espn builds from ESPN's summary endpoint. Sections the feed did not
// supply arrive as null and drop out rather than blanking the tab.


// "5-13" is a made/attempted pair, not the number 5. Compare the rate.
// "28:24" is a clock, not 2824. Compare the seconds.

// Which game to show: one in progress, else the most recent finished, else next up.
// How long the Game tab keeps showing a finished game before swapping to the
// next one. ESPN gives kickoff, not the final whistle, so add four hours for
// regulation plus overtime and a long review.
//









/* ---------- roster ---------- */
// Roster is canonical (suite/roster.js; decisions 0019, 0024 §8, §9). Its
// views follow what the team has (TeamOS.roster.views). The official depth
// chart and availability report are the team's snapshots, checked as the
// team's own (0008); the roster is ESPN's, through the adapter. TeamOS joins
// them.
//
// Each source is loaded, and remembered, on its own (RO.s[key]):
//   ok        when the network last answered with usable data
//   fetchedAt when the copy on screen was fetched; cached: it is the last
//             good copy, not the network's answer (0022 #4)
//   failed    the last attempt failed - the copy on screen, if any, stays
//   inflight  a request is out; nothing asks twice
// The last good copy draws first so the screen opens offline. A source that
// has succeeded is not asked again for 30 minutes; one that failed is asked
// again the next time Roster opens, and as soon as the connection returns.
// The one freshness state (0024 §13) is computed from the sources the
// current view actually displays.
var RO={ chart:null, avail:null, hist:null, histRaw:null, roster:null, q:"", s:{}, histAt:0, histLoading:false };
var RO_AGAIN=30*60e3;
function rosterSnap(kind){ return TeamOS.snapshots.get(TEAM_CONFIG, kind); }
// Roster's views: the team's own, plus Availability when only this week's
// opponent has a report Suite reads (decision 0049).
function rosterViews(){ return TeamOS.roster.views(TEAM_CONFIG, { opponent: RO_OPP.state==="ok" && !!oppAvailGame() }); }
function roOurs(d){ return d && TeamOS.snapshots.owned(TEAM, d) ? d : null; }
// What Roster loads, by key: where from, and how a payload becomes state.
function rosterSources(){
  var list=[{ key:"roster", url:TeamOS.espn.rosterUrl(TEAM_CONFIG), fresh:function(u){ return u; }, maxAgeMs:7*24*HOUR,
              take:function(d){ var g=d && TeamOS.espn.roster(d); if(!g) return false; RO.roster=g; return true; } }];
  var depth=rosterSnap("depth"), av=rosterSnap("availability");
  if(depth) list.push({ key:"depth", url:depth.file, fresh:function(u){ return u+"?t="+Date.now(); }, maxAgeMs:8*24*HOUR,
              take:function(d){ d=roOurs(d); if(!d || d.schema!==2) return false; RO.chart=d; return true; } });
  if(av) list.push({ key:"availability", url:av.file, fresh:function(u){ return u+"?t="+Date.now(); }, maxAgeMs:8*24*HOUR,
              take:function(d){ d=roOurs(d); if(!d) return false; RO.avail=d; return true; } });
  return list;
}
function roHas(key){ return key==="roster" ? !!RO.roster : key==="depth" ? !!RO.chart : !!RO.avail; }
function roState(key){ return RO.s[key] || (RO.s[key]={ ok:0, fetchedAt:null, cached:false, failed:false, inflight:false, tried:false, copyAt:null }); }
// One freshness source, as the view shows it. While the first request is
// still out, the copy on screen is not yet called old.
function roSource(src, optional){
  var st=roState(src.key);
  if(!roHas(src.key)) return { key:src.key, missing:true, optional:optional };
  if(st.failed) return { key:src.key, fetchedAt: st.fetchedAt || st.copyAt, cached:true, optional:optional };
  return { key:src.key, fetchedAt: st.fetchedAt, cached: st.cached, maxAgeMs: src.maxAgeMs, optional:optional };
}
function rosterFreshSources(view){
  var by={}; rosterSources().forEach(function(x){ by[x.key]=x; });
  // what each view displays: its own document, and the roster that adds
  // heights, hometowns and photos to it
  var want = view==="depth" ? [["depth",false],["roster",true]]
           : view==="availability" ? [["availability",false],["roster",true]]
           : view==="prospects" ? []                // ESPN's own dates, on each card
           : [["roster",false]];
  return want.filter(function(w){ return by[w[0]]; }).map(function(w){ return roSource(by[w[0]], w[1]); });
}
function paintRoster(){
  var host=$("screenRoster");
  if(!host || host.hidden) return;
  var route=Suite.nav.current(), views=rosterViews();
  var m=rosterModel(route, views);
  if(m.view==="prospects") loadProspects();
  if(m.view==="availability") loadOppAvail();
  Suite.roster.paint(host, m);
}
function rosterModel(route, views){
  var view=views.some(function(v){ return v.id===route.view; }) ? route.view : views[0].id;
  function failed(k){ return !roHas(k) && !!roState(k).failed; }
  var today=TeamOS.game.localDay(new Date(), TEAM.timeZone);   // a report's game day past: it marks nobody out
  // A past game's chart (David, 2026-12-12: "go back to say the ND Miami
  // game and see who the starters were"): #roster/depth/<unit>/game-<n>, the
  // season's n-th chart, read against the one before it. No availability
  // marks on it: the report was that week's.
  var extra=route.path[2]||"", gm=/^game-(\d+)$/.exec(extra);
  var snaps=(RO.histRaw && RO.histRaw.snapshots)||[];
  var past=gm && snaps[+gm[1]-1] ? snaps[+gm[1]-1] : null;
  if(past && RO.chart && past.sourceUrl===RO.chart.sourceUrl && +gm[1]===snaps.length) past=null;   // the current chart
  // Once the season is over, last season's chart takes one row: players
  // transfer, graduate and leave for the draft (David, 2026-12-12). Open in
  // full at #roster/depth/<unit>/full.
  var ph=null; try { ph=S.games && S.games.length ? seasonPhase(new Date()) : null; } catch(e){ ph=null; }
  var over=!!ph && (ph.state==="complete" || ph.state==="next-published");
  var depth=past ? TeamOS.roster.depth(past, RO.roster, null, RO.histRaw, today)
            : RO.chart ? TeamOS.roster.depth(RO.chart, RO.roster, RO.avail, RO.histRaw, today) : null;
  // the chart on the field: each unit in the structure the team's
  // configuration names, where the chart fits it (David, 2026-12-11)
  function onField(k){
    var u=depth && depth.units.filter(function(x){ return x.key===k; })[0];
    return u ? TeamOS.depthField.unit(TEAM_CONFIG, window.LEAGUE_FORMATIONS, u) : null;
  }
  return {
    views: views, view: view, unit: route.path[1] || null, usAbbr: TEAM.abbreviation || TEAM.name, usName: TEAM.name,
    hasDepth: !!rosterSnap("depth"),
    depth: depth,
    past: past ? { n:+gm[1], total:snaps.length, game:past.game||"" } : null,
    // last season's chart, folded to one row unless asked for in full
    folded: !past && over && extra!=="full" ? { season: ph.season } : null,
    full: !past && over && extra==="full",
    // what the unit control keeps when it switches unit
    suffix: past ? "/game-"+gm[1] : over && extra==="full" ? "/full" : "",
    field: depth && TEAM_CONFIG.depthField ? { offense: onField("offense"), defense: onField("defense") } : null,
    history: RO.hist, roster: RO.roster ? TeamOS.roster.withStatus(RO.roster, RO.avail, RO.chart, today) : null, query: RO.q,
    notes: NOTES.model,
    avail: RO.avail ? TeamOS.roster.availability(RO.avail, RO.roster) : null,
    // no report Suite reads: the conference's own page instead
    availLink: rosterSnap("availability") ? null : TeamOS.roster.availabilityLink(TEAM_CONFIG),
    ownAvail: !!rosterSnap("availability") || !!TeamOS.roster.availabilityLink(TEAM_CONFIG),
    // both teams in the next game: #roster/availability/them is theirs
    opp: view==="availability" ? oppAvailModel() : null,
    side: route.path[1]==="them" ? "them" : "us",
    prospects: { recruits:PROSPECTS.recruits, draft:PROSPECTS.draft, loaded:PROSPECTS.loaded },
    failed: { depth: failed("depth"), roster: failed("roster"), avail: failed("availability") },
    fresh: TeamOS.freshness.summary(rosterFreshSources(view), { now:new Date(), online: navigator.onLine!==false })
  };
}
// This week's opponent's availability report (brief §4.5: "Availability,
// covering both teams in the next game"). The opponent's own snapshot,
// read where every team's is (TeamOS.snapshots.of), and taken only when the
// file is stamped with that program's id. A program whose conference
// publishes no report Suite reads has no file: that is "none", not a
// failure. Asked again after RO_AGAIN, or when the game week changes.
var RO_OPP={ key:null, team:null, report:null, state:null, at:0 };
function oppAvailGame(){
  var g=gameWeekGame();
  return g ? { game:g, team:registry().byProvider(g.oppProviderId) } : null;
}
function loadOppAvail(){
  var o=oppAvailGame();
  if(!o) return;
  var key=o.game.id+":"+(o.team ? o.team.id : "");
  if(RO_OPP.key===key && (RO_OPP.state==="loading" || (RO_OPP.state!=="failed" && Date.now()-RO_OPP.at<RO_AGAIN))) return;
  // another game or opponent: nothing of the last one carries over, so a
  // failed request reads as failed, never as that program's "no report"
  // (Codex, #292)
  if(RO_OPP.key!==key){ RO_OPP.report=null; RO_OPP.state=null; }
  RO_OPP.key=key; RO_OPP.team=o.team; RO_OPP.at=Date.now();
  var snap=o.team && TeamOS.snapshots.of(o.team.id, "availability");
  if(!snap){ RO_OPP.state="none"; RO_OPP.report=null; return; }
  RO_OPP.state=RO_OPP.report ? "ok" : "loading";
  fetch(snap.file+"?t="+Date.now(), { cache:"no-store" }).then(function(r){
    if(r.status===404) return null;
    if(!r.ok) throw new Error("HTTP "+r.status);
    return r.json();
  }).then(function(d){
    if(RO_OPP.key!==key) return;
    d=d && TeamOS.snapshots.stampedFor(o.team.id, d) ? d : null;
    RO_OPP.report=d; RO_OPP.state=d ? "ok" : "none";
    Suite.nav.setViews("roster", rosterViews());
    paintRoster(); paintHome();
  }, function(){
    if(RO_OPP.key!==key) return;
    if(!RO_OPP.report) RO_OPP.state="failed";
    paintRoster();
  });
}
// The opponent's side of Availability, as the Roster screen shows it. A
// report for another week is not this game's (TeamOS.roster.forGame).
function oppAvailModel(){
  var o=oppAvailGame();
  if(!o) return null;
  var key=o.game.id+":"+(o.team ? o.team.id : ""), rep=RO_OPP.key===key ? RO_OPP.report : null;
  var thisGame=!!rep && TeamOS.roster.forGame(rep, o.game.date);
  return { name: (o.team && o.team.name) || o.game.oppName || "", abbr: o.game.oppAbbr || (o.team && o.team.abbr) || o.game.oppName || "",
           state: RO_OPP.key===key ? RO_OPP.state : "loading",
           avail: thisGame ? TeamOS.roster.availability(rep, null) : null,
           otherGame: !!rep && !thisGame };
}
// The last good copy the worker kept, with when it was fetched.
// A copy kept before the address gained its `limit` (the roster, 2026-10-11)
// still counts (Codex, #122).
function cachedCopy(url){
  if(typeof caches==="undefined") return Promise.reject(0);
  return caches.match(url).then(function(r){
    if(r || !/[?&]limit=/.test(url)) return r;
    var u=new URL(url, location.href); u.searchParams.delete("limit");
    return caches.match(u.href);
  }).then(function(r){
    if(!r) throw 0;
    var at=Date.parse(r.headers.get("X-IW-Stored")||r.headers.get("date")||"");
    return r.json().then(function(d){ return { data:d, at: isNaN(at) ? null : at }; });
  });
}
// `warm`: the background warm-up at boot, which only fills what has not been
// asked for yet - retries are for re-entry, reconnection and refresh.
function loadRosterScreen(force, warm){
  var work=rosterSources().map(function(src){
    var st=roState(src.key);
    if(st.inflight) return st.p;                              // never asked twice at once: join it
    if(warm && st.tried) return null;
    if(!force && st.ok && !st.failed && Date.now()-st.ok < RO_AGAIN) return null;
    if(!roHas(src.key)) cachedCopy(src.url).then(function(c){
      if(!roHas(src.key) && src.take(c.data)){ st.copyAt=c.at; paintRoster(); }
    }).catch(function(){});
    st.inflight=true; st.tried=true;
    // take() is the usable check, run before the source is noted fresh
    st.p=get(src.fresh(src.url), src.take).then(function(){
      var n=SRC[src.key], copy=!!(n && n.cached);             // noteSource(): the worker's cached copy says so
      st.failed=false; st.cached=copy; st.fetchedAt=n ? n.fetchedAt : Date.now();
      // Only a network answer starts the refresh clock. The worker's last good
      // copy is shown (and called old) but stays due for another try.
      st.ok=copy ? 0 : Date.now();
    }).catch(function(){ st.failed=true; })
      .then(function(){
        st.inflight=false; paintRoster();
        return { key:src.key, outcome: st.failed ? "failed" : st.cached ? "cached" : "network" };
      });
    return st.p;
  });
  loadRosterHistory(force);
  return Promise.all(work.filter(Boolean));
}
// Every chart this season, for Week by week - a bonus: a failure only
// leaves the section out, and it is tried again next time.
function loadRosterHistory(force){
  var depth=rosterSnap("depth"), av=rosterSnap("availability");
  if(!depth || !depth.history || RO.histLoading) return;
  if(!force && RO.histAt && Date.now()-RO.histAt < RO_AGAIN) return;
  RO.histLoading=true;
  Promise.all([get(depth.history+"?t="+Date.now()),
               av && av.history ? get(av.history+"?t="+Date.now()).catch(function(){ return null; }) : null])
    .then(function(r){
      var h=roOurs(r[0]); if(!h || h.schema!==2) return;
      RO.hist=TeamOS.roster.history(h, roOurs(r[1])); RO.histRaw=h; RO.histAt=Date.now();
    }).catch(function(e){ if(window.console) console.warn("depth history:", e); })
    .then(function(){ RO.histLoading=false; paintRoster(); });
}
// Back online: what failed is asked again now, not in half an hour.
window.addEventListener("online", function(){ if(!$("screenRoster").hidden) loadRosterScreen(); });
// The roster search: only the list redraws, so the box keeps focus.
document.addEventListener("input", function(e){
  if(!e.target || e.target.id!=="rosterQ") return;
  RO.q=e.target.value;
  Suite.roster.list($("screenRoster"), rosterModel(Suite.nav.current(), rosterViews()));
});


/* ---------- matchup preview ---------- */
// Season-to-date figures with national ranks for both sides, as SeasonStat[]
// from TeamOS.espn (docs/03_DOMAIN_MODEL.md).
var SEASON_STATS={};              // side key -> SeasonStat[], cached per session

function seasonYear(){
  var d=new Date();
  return d.getMonth()<6 ? d.getFullYear()-1 : d.getFullYear();   // Jan-Jun = last season
}


// Points allowed per game, for one side of the matchup. For the configured
// team the answer is already on the page - S.games is the whole season - so
// nothing is fetched. For the opponent it costs two requests for their
// schedule - regular season and postseason - cached for the session like the
// stats themselves; a missing postseason just counts the regular season. A failure
// resolves to null rather than rejecting: a missing row is better than a
// missing card.
var PTS_ALLOWED={};               // side key -> number|null

function pointsAllowedFor(key, ourGames){
  if(!key) return Promise.resolve(null);
  if(PTS_ALLOWED.hasOwnProperty(key)) return Promise.resolve(PTS_ALLOWED[key]);
  var p = ourGames
    ? Promise.resolve(TeamOS.season.pointsAllowedPerGame(ourGames))
    : Promise.all([
        get(TeamOS.espn.teamScheduleUrl(key)),
        get(TeamOS.espn.teamPostseasonUrl(key)).catch(function(){ return null; })
      ]).then(function(r){
        return TeamOS.season.pointsAllowedPerGame(TeamOS.espn.scoreLines(TeamOS.espn.joinSeason(r[0], r[1]), key));
      });
  // An answer is kept for the session; a failure is not, so the next
  // preview asks again (code review, 2026-10-01).
  return p.then(function(v){ PTS_ALLOWED[key]=v; return v; }, function(){ return null; });
}

var EDGE="https://suite-api.dmvanblaircom.workers.dev";

// The FBS-wide season figures Suite adds up from ESPN's box scores once a
// day (data/league/season-stats.json, TeamOS.fbs): yards allowed (ESPN's own
// figure is an empty stub), turnovers (its season totals miscount them) and
// the two FBS ranks it gets wrong. One file for every team, asked once a
// session; a failure is not kept, so the next ask tries again, and meanwhile
// those rows show a dash and the card stands.
var SEASON_FIG=null;
function seasonFigures(){
  if(SEASON_FIG) return SEASON_FIG;
  var p=get(TeamOS.fbs.PATH).catch(function(){ if(SEASON_FIG===p) SEASON_FIG=null; return null; });
  SEASON_FIG=p;
  return p;
}
// One side's figures from that file, by its ESPN id: { yards, turnovers }
// or null (an FCS opponent, another season, or no file).
function figuresFor(snap, key){
  var row=TeamOS.fbs.teamRow(snap, key, seasonYear());
  return row ? { yards:TeamOS.fbs.yardsAllowed(row), turnovers:TeamOS.fbs.turnovers(row) } : null;
}

// The rows ESPN's season feeds do not fill: points allowed (from results),
// yards allowed and the turnover margin (from its box scores, TeamOS.fbs),
// and the two ranks it gets wrong (`ranks`, TeamOS.fbs.ranksFor). Copies
// rather than writes, because the rows themselves are cached in SEASON_STATS
// and shared between renders.
function withDerived(rows, perGame, fig, ranks){
  var yards=fig && fig.yards, tov=fig && fig.turnovers;
  var fill={ pointsAllowed: perGame==null ? null : perGame.toFixed(1),
             rushDefense: yards && yards.rush!=null ? yards.rush.toFixed(1) : null,
             passDefense: yards && yards.pass!=null ? yards.pass.toFixed(1) : null,
             turnoverMargin: tov ? TeamOS.fbs.signed(tov.margin) : null };
  return rows.map(function(r){
    var v=fill[r.key], rk=ranks && ranks[r.key];
    if(v==null && !rk) return r;
    return { key:r.key, label:r.label, value:v==null ? r.value : v,
             rank:rk ? rk.rank : r.rank, rankText:rk ? rk.rankText : r.rankText };
  });
}

function teamSeasonStats(key){
  if(!key) return Promise.reject(new Error("no team"));
  if(SEASON_STATS[key]) return Promise.resolve(SEASON_STATS[key]);
  return get(TeamOS.espn.seasonStatsUrl(key, seasonYear()))
    .then(function(d){
      var rows=TeamOS.espn.seasonStats(d);
      SEASON_STATS[key]=rows;
      return rows;
    });
}




/* ---------- season stats (W27) ---------- */
// The Stats screen's Team view (docs/product/season-stats-proposal.md). Per
// team, two requests: the core API's season statistics (figures and ranks)
// and the site API's team statistics (what the team allowed). Asked when
// Stats opens and kept for the session; Refresh Data and a pull ask again.
// In game week the next opponent's season sits beside ours (David,
// 2026-10-01). TeamOS decides which figures exist and what they are called.
// `type` is the season type the figures were fetched for: the postseason
// is only known once its schedule has answered, so data fetched before
// that is the regular season's and is asked again when the type changes
// (Codex review, #82). `oppFor` is the opponent the figures were fetched
// for (null outside game week): the schedule, too, can answer after Stats
// opened, and only then is this week's opponent known (David, 2026-10-02).
// `again`: something changed while a request was out; ask once more after.
// `outcome` is what the last ask came to, for Refresh Data's report:
// network, the worker's kept copy, or failed.
var ST={ us:null, them:null, opp:null, oppFor:null, type:null, p:null, again:false, failed:false, outcome:null };
function statsType(){ return TeamOS.espn.seasonTypeFor(POST); }
// The turnover rows come from the season figures (TeamOS.fbs), by the
// team's ESPN id; without that file they are left out.
function teamSeasonFor(key, type){
  var year=seasonYear(), how=[];
  function one(url){
    return fetchJSON(url).then(function(r){ noteSource(url, r.cached); how.push(r.cached ? "cached" : "network"); return r.data; },
                               function(){ how.push("failed"); return null; });
  }
  return Promise.all([one(TeamOS.espn.seasonStatsUrl(key, year, type)), one(TeamOS.espn.teamStatsUrl(key))])
    .then(function(r){
      if(!r[0] && !r[1]) throw new Error("no season stats");
      var outcome=how.every(function(h){ return h==="network"; }) ? "network" : "cached";
      var season=TeamOS.espn.teamSeason(r[0], r[1]);
      return seasonFigures().then(function(snap){
        var f=figuresFor(snap, key), s=TeamOS.fbs.withTurnovers(season, f && f.turnovers);
        return { season: TeamOS.fbs.withRanks(s, TeamOS.fbs.ranksFor(snap, key, year)), outcome: outcome };
      });
    });
}
// This week's opponent: the next game, while it is on or within seven days.
function gameWeekGame(){
  var g=S.next;
  if(!g || !g.oppProviderId) return null;
  var ms=new Date(g.date).getTime()-Date.now();
  return g.state==="in" || (ms>-6*3600e3 && ms<7*86400e3) ? g : null;
}
function loadStats(force){
  if(ST.p){ ST.again=true; return ST.p; }
  var g=gameWeekGame(), type=statsType(), oppFor=g ? g.oppProviderId : null;
  var have=ST.us && ST.type===type && ST.oppFor===oppFor;
  if(have && !force) return Promise.resolve();
  ST.failed=false;
  ST.p=Promise.all([
    teamSeasonFor(TEAM_CONFIG.sources.espn.teamId, type),
    g ? teamSeasonFor(g.oppProviderId, type).catch(function(){ return null; }) : Promise.resolve(null)
  ]).then(function(r){ ST.us=r[0].season; ST.outcome=r[0].outcome; ST.type=type; ST.oppFor=oppFor;
                       ST.them=r[1] ? r[1].season : null; ST.opp=r[1] ? g : null; },
          // a failed refresh keeps what was on screen, and says it failed
          function(){ ST.outcome="failed"; if(!ST.us) ST.failed=true; })
    .then(function(){
      ST.p=null; paintStats();
      if(ST.again){ ST.again=false; if(!$("screenStats").hidden) loadStats(); }
    });
  paintStats();
  return ST.p;
}
// The schedule or the postseason answered: if that moved the season type or
// this week's opponent, the figures held are the wrong ones - ask again
// while Stats is open (loadStats asks only when something differs), or the
// next time it opens.
function statsInputsChanged(){
  if($("screenStats").hidden) return;
  if(statsView()==="players"){ if(PL.tables || PL.p) loadPlayers(); return; }
  if(ST.us || ST.p) loadStats();
}
function statsView(){ return Suite.nav.current().view==="players" ? "players" : "team"; }
function paintStats(){
  var host=$("screenStats");
  if(!host || host.hidden) return;
  var g=ST.them ? ST.opp : null, view=statsView();
  var shownType = view==="players" ? (PL.tables ? PL.type : statsType()) : (ST.us ? ST.type : statsType());
  Suite.stats.paint(host, { team:{ name:TEAM.name, abbr:TEAM.abbreviation },
    opp: g ? { name:g.oppName, abbr:g.oppAbbr } : null,
    season:String(seasonYear()), postseason: shownType===3,
    us:ST.us, them:ST.them, failed:ST.failed, offline:navigator.onLine===false,
    view:view, players:playersModel(), playersFailed:PL.failed });
}

/* ---------- season stats: Players (W27 Phase 2) ---------- */
// The season leaders by category, from the core API, named by athlete id
// from what the app already has: the roster, and the box score of every
// finished game this season - ESPN's roster leaves some players out, and a
// finished game's summary is kept on the device for good (summaryFor), so
// it is asked for once. `named`: every name source has answered, so a row
// still without a name is counted as such rather than as still loading.
// `again`/`nagain`: the season type or the schedule moved while a request
// was out, so ask once more when it settles (as loadStats does).
var PL={ tables:null, type:null, p:null, failed:false, outcome:null, box:{}, named:false, np:null, again:false, nagain:false };
function playerNames(){
  var names={};
  Object.keys(PL.box).forEach(function(id){ var b=PL.box[id]; for(var k in b) if(!names[k]) names[k]=b[k]; });
  (RO.roster||[]).forEach(function(gr){ gr.players.forEach(function(p){ if(p.id && p.name) names[p.id]=p.name; }); });
  return names;
}
function playersModel(){
  if(!PL.tables) return null;
  var m=TeamOS.espn.namedLeaders(PL.tables, playerNames());
  // a table missing a name that may still come is not shown as if complete:
  // the view stays loading until every name source has answered (Codex, #92)
  if(!PL.named && m.unnamed) return null;
  return m;
}
// The names: the roster (joined if it is already being asked for) and each
// finished game's box score not yet read.
function loadPlayerNames(){
  // the schedule answered while names were out: that pass never saw its
  // finished games, so scan again when it settles (Codex, #92)
  if(PL.np){ PL.nagain=true; return PL.np; }
  var scanned=!!S.games;
  var finals=(S.games||[]).filter(function(g){ return g.state==="post" && !PL.box[g.id]; });
  var roster=loadRosterScreen(false, true);
  PL.np=Promise.all([roster.catch(function(){})].concat(finals.map(function(g){
    return summaryFor(g.id).then(function(raw){ PL.box[g.id]=TeamOS.espn.boxNames(raw); paintStats(); }, function(){});
  }))).then(function(){
    PL.np=null; PL.named=PL.named || scanned;
    if(PL.nagain){ PL.nagain=false; return loadPlayerNames(); }
    paintStats();
  });
  return PL.np;
}
function loadPlayers(force){
  if(PL.p){ PL.again=true; return PL.p; }
  var type=statsType();
  if(PL.tables && PL.type===type && !force){ loadPlayerNames(); return Promise.resolve(); }
  var url=TeamOS.espn.leadersUrl(TEAM_CONFIG.sources.espn.teamId, seasonYear(), type);
  PL.failed=false;
  PL.p=fetchJSON(url).then(function(r){
    PL.tables=TeamOS.espn.seasonLeaders(r.data); PL.type=type; PL.outcome=r.cached ? "cached" : "network";
  }, function(){ PL.outcome="failed"; if(!PL.tables) PL.failed=true; })
    .then(function(){
      PL.p=null; paintStats();
      // the season type moved while the leaders were out (Codex, #92)
      if(PL.again){ PL.again=false; if(!$("screenStats").hidden) return loadPlayers(); }
      return loadPlayerNames();
    });
  paintStats();
  return PL.p;
}

/* ---------- news ---------- */
// Two sources merged: ESPN's own feed, which arrives as NewsItem[] from
// TeamOS.espn, and - for a team that declares one - the beat-writer RSS
// that the GitHub Action fetches server-side and commits as the team's
// beat-news snapshot. RSS sites send no CORS header, so the browser can
// never read them directly. A team without beat feeds gets ESPN alone.

// news.json is this project's own snapshot (docs/03_DOMAIN_MODEL.md, NewsItem):
// the same fields, with the date as ISO text and optional article/source art.
function beatItem(i){
  var t=i.published ? Date.parse(i.published) : NaN;
  function picture(u){ return /^https?:\/\/\S+$/i.test(String(u||"")) ? u : ""; }
  return { title:i.title, link:i.link, image:picture(i.image), sourceLogo:picture(i.sourceLogo),
           source:i.source, summary: typeof i.summary==="string" ? i.summary : "", publishedAt: isNaN(t) ? null : t };
}
// Every source's stories -> one NewsItem[], newest first, one story per
// headline. Home and the full News list read the same list. Only a plain
// http(s) link survives: it is written into an href, and a feed's
// javascript: address there would run on a tap (code review, 2026-10-01).
function newsList(items){
  var all=items.filter(function(a){ return a && a.title && /^https?:\/\/\S+$/i.test(String(a.link||"")); });
  var seen={}, list=[];
  all.forEach(function(a){
    var k=a.title.toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,60);
    if(seen[k]) return;
    seen[k]=1; list.push(a);
  });
  list.sort(function(a,b){ return (b.publishedAt||0)-(a.publishedAt||0); });
  return list;
}

// One store, two readers: Home shows the first three, News all of them.
// Each source is kept on its own (catch-up review 1.1): its last good
// stories, when the network last answered it, whether what it holds came
// from the worker's copy or failed to update, and the request it has out.
// A source that failed, or answered from the worker's copy, stays due for
// another try on re-entry and reconnection whatever the other one did; a
// failed update keeps that source's previous stories, called old.
var NEWS={ items:null, s:{} };
var NEWS_AGAIN=30*60e3;
function newsSources(){
  var espnUrl=TeamOS.espn.newsUrl(TEAM_CONFIG), beat=TeamOS.snapshots.get(TEAM_CONFIG,"beatNews");
  var list=[{ key:"news", optional:false, url:espnUrl, fresh:function(){ return espnUrl; },
              take:function(d){ return d && Array.isArray(d.articles) ? TeamOS.espn.news(d) : null; } }];
  if(beat) list.push({ key:"beatNews", optional:true, url:beat.file, fresh:function(){ return beat.file+"?t="+Date.now(); },
              take:function(d){ return TeamOS.snapshots.owned(TEAM,d) && Array.isArray(d.items) ? d.items.map(beatItem) : null; } });
  return list;
}
function newsState(key){
  return NEWS.s[key] || (NEWS.s[key]={ list:null, at:0, fetchedAt:null, cached:false, failed:false, tried:false, p:null });
}
function loadNewsSource(src, force){
  var st=newsState(src.key);
  if(st.p) return st.p;                                         // never asked twice at once: join it
  if(!force && st.at && Date.now()-st.at < NEWS_AGAIN) return Promise.resolve({ key:src.key, outcome:"current" });
  st.tried=true;
  st.p=fetchJSON(src.fresh()).then(function(r){
    var list=src.take(r.data);
    if(list==null) throw new Error("unusable");
    noteSource(src.url, r.cached);
    var n=SRC[src.key];
    st.list=list; st.failed=false; st.cached=!!r.cached;
    st.fetchedAt=n ? n.fetchedAt : Date.now();
    st.at=r.cached ? 0 : Date.now();                            // only the network starts the clock
    return { key:src.key, outcome: r.cached ? "cached" : "network" };
  }).catch(function(){
    st.failed=true; st.at=0;
    return { key:src.key, outcome:"failed" };
  }).then(function(res){
    st.p=null; mergeNews(); return res;
  });
  return st.p;
}
function mergeNews(){
  var srcs=newsSources(), have=srcs.filter(function(x){ return newsState(x.key).list; });
  var settled=srcs.every(function(x){ var st=newsState(x.key); return st.tried && !st.p; });
  var all=[];
  have.forEach(function(x){ all=all.concat(newsState(x.key).list); });
  NEWS.items = have.length ? newsList(all) : null;
  // Home's preview: the stories, or - once every source has answered and
  // none had any - none; still asking, nothing yet.
  HOME.news = NEWS.items ? NEWS.items.slice(0,3) : settled ? [] : null;
  paintHome(); paintNews();
}
function loadNews(force){
  return Promise.all(newsSources().map(function(src){ return loadNewsSource(src, force); }));
}
// The opponent's stories, behind a switch in Home's Latest News (David,
// 2026-12-04: "within the same section but make a toggle to view their
// articles"). Never merged into ours: their ESPN feed by their provider id,
// plus their beat-news snapshot when the file is stamped as theirs (0049's
// rule). Read only once a fan asks for them, for this week's opponent - the
// game-week rule Availability, Matchup and Stats use. It notes no source:
// their freshness is not ours.
var NEWS_OPP={ key:null, items:null, state:null, at:0, p:null };
// The fan's pick holds for the opponent it was made for: next week's opens
// on ours again, and theirs is read only on a new tap (Codex, #305).
HOME.newsSide={ side:"us", key:null };
function oppNewsKey(){
  var o=oppAvailGame();
  return o && o.game.oppProviderId ? o.game.id+":"+o.game.oppProviderId : null;
}
function newsSideShown(){
  var k=oppNewsKey();
  return k && HOME.newsSide.side==="them" && HOME.newsSide.key===k ? "them" : "us";
}
function loadOppNews(force){
  var o=oppAvailGame(), key=oppNewsKey();
  if(!key) return;
  if(NEWS_OPP.key!==key) NEWS_OPP={ key:key, items:null, state:null, at:0, p:null };  // another week: nothing carries over
  var st=NEWS_OPP;
  if(st.p || (!force && st.state==="ok" && Date.now()-st.at < NEWS_AGAIN)) return;
  var espn=TeamOS.espn.newsUrl({ sources:{ espn:{ teamId:String(o.game.oppProviderId) } } });
  var beat=o.team && TeamOS.snapshots.of(o.team.id, "beatNews");
  st.state=st.items ? "ok" : "loading";
  var a=fetchJSON(espn).then(function(r){ return r.data && Array.isArray(r.data.articles) ? TeamOS.espn.news(r.data) : null; }, function(){ return null; });
  var b=beat ? fetchJSON(beat.file+"?t="+Date.now()).then(function(r){
    var d=r.data;
    return d && TeamOS.snapshots.stampedFor(o.team.id, d) && Array.isArray(d.items) ? d.items.map(beatItem) : null;
  }, function(){ return null; }) : Promise.resolve(null);
  st.p=Promise.all([a, b]).then(function(x){
    st.p=null;
    if(x[0]==null && x[1]==null){ if(!st.items) st.state="failed"; }     // a failed update keeps what was shown
    else { st.items=newsList((x[0]||[]).concat(x[1]||[])); st.state="ok"; st.at=Date.now(); }
    if(NEWS_OPP===st) paintHomeKeepingNewsFocus();
  });
}
// The stories arrive after the tap: the redraw keeps the switch's focus.
function paintHomeKeepingNewsFocus(){
  var a=document.activeElement, side=a && a.closest && a.closest("#screenHome") ? a.getAttribute("data-news-side") : null;
  paintHome();
  var b=side && document.querySelector('#screenHome [data-news-side="'+side+'"]');
  if(b && document.activeElement!==b) b.focus({ preventScroll:true });
}
// Home's switch: none without a game-week opponent; ours unless the fan
// picked theirs.
function newsSidesModel(){
  var o=oppAvailGame();
  if(!o || !o.game.oppProviderId) return null;
  var key=o.game.id+":"+o.game.oppProviderId, mine=NEWS_OPP.key===key;
  return { side: newsSideShown(),
           usAbbr: TEAM.abbreviation || TEAM.name,
           abbr: o.game.oppAbbr || (o.team && o.team.abbr) || o.game.oppName || "",
           name: (o.team && o.team.name) || o.game.oppName || "",
           state: mine ? NEWS_OPP.state || "loading" : "loading",
           items: mine && NEWS_OPP.items ? NEWS_OPP.items.slice(0,3) : null };
}
// What News displays, for its one page-level state (0024 §13): a source
// that failed to update but still has stories is old; one that never had
// any is absent, and no age is invented for it.
function newsFreshSources(){
  return newsSources().map(function(x){
    var st=newsState(x.key);
    if(!st.list) return { key:x.key, missing:true, optional:x.optional };
    if(st.failed) return { key:x.key, fetchedAt:st.fetchedAt, cached:true, optional:x.optional };
    return { key:x.key, fetchedAt:st.fetchedAt, cached:st.cached, optional:x.optional, maxAgeMs:24*HOUR };
  });
}

/* ---------- Home (canonical) ---------- */
// Home is drawn by suite/home.js from TeamOS's answers: the hero game and
// why, its three schedule rows, the Season Outlook metrics, and whether what
// this screen shows is fresh. This function only gathers them.
var HOUR=3600e3;
function homeSources(heroLive){
  function s(key, optional, maxAge){
    var x=SRC[key];
    return x ? { key:key, fetchedAt:x.fetchedAt, cached:x.cached, optional:optional, maxAgeMs:maxAge }
             : { key:key, missing:true, optional:optional };
  }
  var list=[s("schedule",false,12*HOUR)].concat(newsFreshSources(),
            [s("fpi",true,48*HOUR), s("weather",true,6*HOUR)]);
  if(heroLive) list.push(s("scoreboard",false,10*60e3));
  return list;
}
/* W16 after-season inputs. The renderer is deliberately fed only TeamOS's
   normalized current/next season, ESPN's postseason selection board, and the
   rankings feed already used by Top 25. */
var OFFSEASON={ next:null, nextSeason:null, nextOutcome:"unknown", nextAskedAt:0,
  selected:{}, selectedAt:{}, board:{}, boardAskedAt:{}, boardPending:{}, nextPending:false };
function loadOffseasonNext(year){
  if(OFFSEASON.nextPending || (OFFSEASON.nextSeason===year && Date.now()-OFFSEASON.nextAskedAt<60*60e3)) return;
  if(OFFSEASON.nextSeason!==year) OFFSEASON.next=null;
  OFFSEASON.nextPending=true; OFFSEASON.nextSeason=year;
  OFFSEASON.nextOutcome="loading"; OFFSEASON.nextAskedAt=Date.now();
  var url=TeamOS.espn.scheduleUrl(TEAM_CONFIG,year);
  get(url,hasEvents).then(function(d){
    OFFSEASON.next=TeamOS.espn.schedule(d,TEAM,TEAM_CONFIG);
    OFFSEASON.nextOutcome=(SRC.offseasonNext&&SRC.offseasonNext.cached)?"retained":(OFFSEASON.next.length?"ready":"empty");
  }).catch(function(){
    OFFSEASON.nextOutcome="failed";
  }).then(function(){
    // Game reads the S5 hero too (heroOf), and may be the screen showing
    OFFSEASON.nextPending=false; paintHome(); paintGame();
  });
}
function loadOffseasonSelection(year){
  if(OFFSEASON.boardPending[year] || (OFFSEASON.boardAskedAt[year] &&
      Date.now()-OFFSEASON.boardAskedAt[year]<60*60e3)) return;
  OFFSEASON.boardAskedAt[year]=Date.now();
  OFFSEASON.boardPending[year]=true;
  get(TeamOS.espn.postseasonBoardUrl(year),hasEvents).then(function(d){
    OFFSEASON.selected[year]=TeamOS.espn.postseasonSelected(d);
    OFFSEASON.selectedAt[year]=Date.now();
    // every bowl and playoff game: where this team is headed before its own
    // schedule lists the game (David, 2026-12-07)
    OFFSEASON.board[year]=TeamOS.espn.postseasonGames(d, TEAM_CONFIG);
  }).catch(function(){
    // Unknown is not the same as an unselected team. Retry on a later paint.
    OFFSEASON.selectedAt[year]=0;
  }).then(function(){
    OFFSEASON.boardPending[year]=false; renameUndecided(); paintHome(); paintGame(); paintScheduleScreen();
  });
}
// This team's next bowl or playoff game on the league's board, still to
// come, or null; true from entered() when that or a playoff seed says the
// team is in the postseason its own schedule does not list yet.
function boardGame(now){ return TeamOS.season.onBoard(OFFSEASON.board[seasonYear()], now); }
function entered(now){
  var me=String(TEAM_CONFIG.sources.espn.teamId);
  if(boardGame(now)) return true;
  if((T25.seeds||[]).some(function(x){ return x.providerId===me; })) return true;
  return null;
}
function seasonPhase(now){
  return TeamOS.season.phase({games:S.games,
    next:OFFSEASON.nextSeason===seasonYear()+1?OFFSEASON.next:null,
    selected:OFFSEASON.selected[seasonYear()], entered:entered(now), now:now});
}
// Where the season stands while nothing is listed to come: one line on
// Game over the last game played, and on Home's stage while the team waits
// on a postseason game (TeamOS.season.between; David, 2026-12-07).
function betweenModel(now){
  if(!S.games || !S.games.length) return null;
  var phase=seasonPhase(now);
  var cal=TeamOS.season.calendar(window.LEAGUE_CALENDAR, phase.season, now);
  return TeamOS.season.between({ phase:phase, next:TeamOS.bracket.next(bracketModel()), board:boardGame(now),
    selection:cal && cal.selection, bowlWins:window.LEAGUE_PLAYOFF ? window.LEAGUE_PLAYOFF.bowlWins : null,
    teamId:TEAM_CONFIG.sources.espn.teamId });
}
function offseasonModel(now){
  if(!S.games || !S.games.length) return null;
  var phase=seasonPhase(now);
  if(phase.askNext && phase.nextSeason!=null) loadOffseasonNext(phase.nextSeason);
  // the league's board: whether selection has happened, and where this team
  // is headed - read while the team waits on it, or reads as not picked
  if(phase.state==="awaiting-postseason" || phase.ended==="not-selected" ||
     (phase.state==="postseason" && !TeamOS.game.hero(S.games, now, TEAM.timeZone).game)){
    loadOffseasonSelection(phase.season);
    homeNeedsSeeds(now);
  }
  var model=TeamOS.season.offseason({phase:phase,polls:T25.polls,
    league:window.LEAGUE_CALENDAR,next:OFFSEASON.nextOutcome,now:now});
  // The nav needs the rankings feed whenever the offseason can be on: from
  // a season card through August, when the preseason poll ends it.
  if((model || now.getMonth()<8) && T25.polls==null && !T25.p && !rankingsFailedLately()) loadRankings();
  if(Suite.nav && Suite.nav.setSeasonNav){
    // The nav follows the league's calendar, not this team or the season
    // year (offseason UI contract, "Seasonal navigation"): Game stays
    // through the title game, so the offseason starts with the final AP
    // poll - ESPN's own last-edition mark - and ends with the next preseason
    // poll, which is not marked last. Game comes back no later than 14 days
    // before a confirmed opener. Around stays all year (David, 2026-11-05).
    var off=(T25.polls||[]).some(function(p){
      return String(p.key||"").toLowerCase()==="ap" && p.last===true;
    });
    var opener=(model && model.phase.opener) || S.next;
    var gameBack=!!(opener && Date.parse(opener.date)>=now.getTime() &&
      Date.parse(opener.date)-now.getTime()<=14*24*60*60e3);
    Suite.nav.setSeasonNav({game:!off||gameBack});
    var route=Suite.nav.current();
    if(route && route.screen==="more") paintMore();
  }
  return model;
}
// The Wire on Home (decision 0043; measured at 92.1% on fresh headlines,
// 2026-11-19): the team's stories whose headline reports a status change
// (TeamOS.wire.classify), at most three from the last 72 hours, newest first;
// the rest are Latest News, never the same story in both. Only the team's own
// feed: the opponent's stories are behind Latest News' switch, never in the wire.
var WIRE_SHOWN=3, WIRE_HOURS=72;
function splitWire(now){
  var all=NEWS.items, out={ items:[], news:HOME.news };
  if(!all || !TeamOS.wire) return out;
  var since=now.getTime()-WIRE_HOURS*HOUR, keys={};
  all.forEach(function(a){
    if(out.items.length>=WIRE_SHOWN || !a || !a.title || !a.link) return;
    // Undated stories are not current updates: the wire needs to know a story is recent (Codex, #273)
    if(a.publishedAt==null || a.publishedAt<since) return;
    var w=TeamOS.wire.item(a, TeamOS.wire.classify(a.title), "team");
    if(w){ out.items.push(w); keys[w.key]=1; }
  });
  out.news=all.filter(function(a){ return !keys[TeamOS.wire.key(a.link)]; }).slice(0,3);
  return out;
}
// Home's two quick actions (Home review, 2026-11-11): Matchup opens Game,
// where the comparison is; Availability opens the team's report when Suite
// reads one, or the program's published page when it only links one.
// Availability covers both teams in the next game (brief §4.5): it opens
// Roster's Availability, ours and the opponent's, whenever Suite reads either
// report; a team with neither keeps the conference's own page.
function homeActions(){
  var a={ matchup:"#game" };
  loadOppAvail();
  var theirs=RO_OPP.state==="ok" && !!oppAvailGame();
  if(rosterSnap("availability") || theirs) a.availability={ href:"#roster/availability" };
  else { var l=TeamOS.roster.availabilityLink(TEAM_CONFIG); if(l) a.availability={ href:l.url, external:true, sub:l.label }; }
  // In the playoff field: the bracket, with the team's seed (decision 0051)
  homeNeedsSeeds(new Date());
  var seed=TeamOS.bracket.seedOf(T25.seeds, TEAM_CONFIG.sources.espn.teamId);
  if(seed) a.bracket={ href:"#top25/playoff", sub:"No. "+seed+" seed" };
  return a;
}
// The next game on the schedule: the one Home's schedule shows first.
function nextGameId(games, now){
  var t=now.getTime(), next=(games||[]).filter(function(x){ return x && (x.status==="scheduled" || x.status==="delayed") && Date.parse(x.date)>=t-4*HOUR; })
    .sort(function(a,b){ return Date.parse(a.date)-Date.parse(b.date); })[0];
  return next ? next.id : null;
}
// Season Context (desktop): the record and rank Suite already shows, with
// ESPN's projected odds (decision 0045).
function homeSeason(g){
  var st=HOME.status||{}, rec=st.record || (g && g.usRecord) || null, rank=st.rank || (g && g.usRank) || null;
  var metrics=TeamOS.outlook.metrics(HOME.markets) || [];
  if(!rec && !rank && !metrics.length) return null;
  return { record:rec, rank:rank, rankLabel:"Rank", metrics:metrics };
}
// Conference Standing (desktop): the team's conference from the league's
// standings snapshot - the top five, and the team's own row when it is lower.
function homeStanding(){
  var list=AROUND.standings, me=String(TEAM_CONFIG.sources.espn.teamId);
  if(!list || !list.length) return null;
  var conf=list.filter(function(c){ return c.teams.some(function(t){ return t.providerId===me; }); })[0];
  if(!conf) return null;
  var rows=conf.teams.map(function(t,i){ return { place:i+1, name:t.name||"", wins:t.wins, losses:t.losses, division:t.division, us:t.providerId===me }; });
  var top=rows.slice(0,5), mine=rows.filter(function(r){ return r.us; })[0];
  if(mine && top.indexOf(mine)<0){ mine.gap=true; top.push(mine); }
  return { conference:conf.name.replace(/ Conference$/,""), rows:top };
}
// A score the refresh just brought, on Home's stage (brief §4.2; spec §3.5,
// §7): a brief lift of the figure that rose, once, and the new score said
// through the live region. Only for the same live game, seen rising between
// two looks while the page was visible, no more than two polls apart
// (TeamOS.moments.allow) - never on the first look, a return from the
// background, or a repaint of the same score.
var HOME_SEEN=null, HOME_HIDDEN=null;
document.addEventListener("visibilitychange", function(){ if(document.visibilityState!=="visible") HOME_HIDDEN=Date.now(); });
function homeScoreMoment(host, g){
  var now=Date.now(), was=HOME_SEEN, live=g && g.status==="live";
  HOME_SEEN=g ? { id:String(g.id), us:Number(g.us)||0, them:Number(g.them)||0, at:now } : null;
  if(!live || !was || was.id!==String(g.id)) return;
  var up={ us:(Number(g.us)||0)>was.us, them:(Number(g.them)||0)>was.them };
  if(!up.us && !up.them) return;
  // a scoreboard the worker served from its store after a network failure is
  // not a new moment, however the score moved (Codex, #273)
  if(!TeamOS.moments.allow({ first:false, fromNetwork:outcomeOf("scoreboard")==="network", visible:document.visibilityState==="visible",
                             hiddenSince:HOME_HIDDEN, lastLookAt:was.at, now:now })) return;
  ["us","them"].forEach(function(k){
    var el=up[k] && host.querySelector(".sb-score-"+k);
    if(!el) return;
    el.classList.remove("is-new"); void el.offsetWidth; el.classList.add("is-new");
    setTimeout(function(){ el.classList.remove("is-new"); }, 1400);
  });
  say("Score update. "+TEAM.name+" "+(g.us||0)+", "+g.oppName+" "+(g.them||0)+".");
}
function paintHome(){
  var host=$("screenHome"), now=new Date();
  // The season decides the nav on every screen, not only Home: a fan who
  // opens a saved Schedule or News address in the offseason gets the
  // offseason nav at once (Codex, #161).
  var offseason=S.games ? offseasonModel(now) : null;
  if(!host || host.hidden || !S.games) { if(host && !host.hidden && !S.games) paintHomeLoading(host); return; }
  var h=heroOf(now), g=h.game;
  // Our rank and record now, from the team feed, when the game's own
  // competitor entry does not carry them - never on next season's opener.
  if(g && HOME.status && !h.nextSeason){
    g=Object.assign({}, g);
    if(g.usRank==null && HOME.status.rank) g.usRank=HOME.status.rank;
    if(!g.usRecord && HOME.status.record) g.usRecord=HOME.status.record;
  }
  // asked first: a new game or kickoff clears the last answer for this paint
  if(g) loadHomeWeather(g);
  var wx = weatherOf(g);
  var zone = (wx && wx.zone) || TeamOS.game.venueZone(g||{}, TEAM.timeZone);
  var espnId=TEAM_CONFIG.sources.espn.teamId;
  var complete=!!(offseason && offseason.phase.state==="complete");
  if(complete) loadProspects();
  var milestone=TeamOS.milestones.wins(TEAM_CONFIG, S.games, seasonYear(), now);
  tellWorkerMilestone(milestone);
  loadChampion();
  loadStandings();
  var homeWire=splitWire(now);
  Suite.home.paint(host, {
    team:{ id:TEAM.id, name:TEAM.name, nick:TEAM_NICK, abbr:TEAM.abbreviation, timeZone:TEAM.timeZone, venueName:TEAM.venue && TEAM.venue.name,
           markUrl:TeamOS.espn.mark(espnId, true) },
    now: now,
    oppMark:function(id){ return TeamOS.espn.mark(id, true); },
    art:{ photo:ID.art, name:TEAM.name, abbr:TEAM.abbreviation, markUrl:TeamOS.espn.mark(espnId, true, true),
          atmosphere: g ? TeamOS.game.atmosphere(g, zone) : null, zone: zone },
    hero:{ game:g, reason:h.reason, weather:wx },
    // nothing listed to come: where the season stands (David, 2026-12-07)
    between: !g && h.reason==="season-over" ? betweenModel(now) : null,
    offseason: offseason,
    heroId: g ? g.id : null,
    recruits: complete ? PROSPECTS.recruits : null,
    draft: complete ? PROSPECTS.draft : null,
    schedule: TeamOS.game.schedulePreview(S.games, now, TEAM.timeZone),
    outlook: TeamOS.outlook.metrics(HOME.markets),
    // the next round number of all-time wins, when one is near (W: 1,000th)
    milestone: milestone,
    // a banner for the defending national champions, whoever they are
    champion: TeamOS.champions.defending(CHAMP.snap, TEAM_CONFIG, seasonYear()),
    // The Wire and Latest News: the wire's stories are not repeated in the news
    wire: homeWire.items,
    news: homeWire.news,
    newsSides: newsSidesModel(),
    actions: homeActions(),
    nextId: nextGameId(S.games, now),
    season: homeSeason(g),
    standing: homeStanding(),
    fresh: TeamOS.freshness.summary(homeSources(TeamOS.game.underWay(g)),
                                    { now:now, online: navigator.onLine!==false })
  });
  homeScoreMoment(host, g);
}
// The recruiting class and the draft board (offseason proposal §7, rows 4
// and 6), read for Home once the season is complete and for Roster's
// Prospects view all year, then at most hourly. The producer refreshes both
// daily; a failed read keeps what was shown.
var PROSPECTS={ recruits:null, draft:null, askedAt:0, pending:false, loaded:false };
function loadProspects(){
  if(PROSPECTS.pending || Date.now()-PROSPECTS.askedAt<60*60e3) return;
  PROSPECTS.pending=true; PROSPECTS.askedAt=Date.now();
  var snap=TeamOS.snapshots.get(TEAM_CONFIG,"recruits"), t="?t="+Date.now();
  Promise.all([
    snap ? get(snap.file+t).then(function(d){ PROSPECTS.recruits=TeamOS.prospects.recruits(roOurs(d), TEAM_CONFIG); }, function(){}) : null,
    get("data/league/draft.json"+t).then(function(d){ PROSPECTS.draft=TeamOS.prospects.draft(d, TEAM_CONFIG); }, function(){})
  ]).then(function(){ PROSPECTS.pending=false; PROSPECTS.loaded=true; paintHome(); paintRoster(); });
}
// The defending national champion (TeamOS.champions; David, 2026-10-27):
// the league's file, which the refresh writes from ESPN's postseason, read
// with Home and then at most hourly. A failed read keeps what was shown.
var CHAMP={ snap:null, askedAt:0 };
function loadChampion(){
  if(Date.now()-CHAMP.askedAt<60*60e3) return;
  CHAMP.askedAt=Date.now();
  get("data/league/champion.json?t="+Date.now()).then(function(d){ CHAMP.snap=d; paintHome(); }, function(){});
}
function paintHomeLoading(host){
  var want=SC.failed ? "failed" : "1";
  if(host.dataset.loading===want) return;
  host.dataset.loading=want;
  host.innerHTML=SC.failed ? scheduleFailed() : '<p class="sec-quiet home-loading">Loading '+esc(TEAM.name)+'\u2026</p>';
}
// Home, Game and a game opened from Schedule all wait on the schedule. When
// its first load failed and nothing is cached, they say so - the words the
// Schedule screen uses - instead of "Loading" forever; retrySchedule() keeps
// that promise.
function scheduleFailed(){
  return '<p class="sec-quiet home-loading">The schedule didn\u2019t load. Check your connection; it fills in when the connection returns.</p>';
}
// Weather is tertiary (0024 §2): a kickoff forecast before a game, current
// conditions during one, nothing when there is no answer. One request per
// game per half hour.
// Weather is for the conditions the game is played in (David, 2026-12-06:
// "it could be a tornado and pouring rain ... and the game would be perfect
// conditions inside"). A venue the scoreboard calls indoor gets none: not
// asked for, not shown. Unknown (null) is not indoor.
function weatherOf(g){
  return g && g.indoor!==true && HOME.weatherFor===g.id ? HOME.weather : null;
}
function loadHomeWeather(g){
  if(g.indoor===true) return;
  var ms=new Date(g.date)-Date.now(), live=TeamOS.game.underWay(g);
  if(!g.timeSet && !live) return;
  if(!live && (ms<-3*HOUR || ms>16*24*HOUR)) return;
  if(g.status==="final" || g.status==="canceled" || g.status==="postponed") return;
  // A forecast and the conditions once under way are different answers: a
  // new game, or kickoff, asks again and shows nothing until it answers -
  // never one game's weather under another, nor a forecast as "now"; and an
  // answer that comes back after either has changed is dropped (code
  // review, 2026-10-25).
  var key=g.id+(live?":now":":kickoff");
  if(HOME.weatherKey===key && Date.now()-HOME.weatherAt<30*60e3) return;
  if(HOME.weatherKey!==key) HOME.weather=null;
  HOME.weatherFor=g.id; HOME.weatherKey=key; HOME.weatherAt=Date.now();
  venuePoint(g).then(function(pt){ return get(TeamOS.weather.url(pt.lat, pt.lon)); })
    .then(function(d){
      if(HOME.weatherKey!==key) return;
      HOME.weather = live ? TeamOS.weather.current(d) : TeamOS.weather.at(d, g.date);
      // When these conditions were read: the network's answer is now; a copy
      // the worker kept when the network failed is as old as it says, and
      // one of unknown age counts as stale (Codex, #302: cached rain is not
      // rain now). noteSource has just recorded this answer.
      HOME.weatherOk = SRC.weather ? SRC.weather.fetchedAt : null;
      paintHome(); paintGame();
    }).catch(function(){ if(HOME.weatherKey===key) HOME.weather=null; });
}
// The connection changes what an open screen says (catch-up review 1.3).
window.addEventListener("online",  function(){
  if(typeof OFFSEASON!=="undefined"){
    OFFSEASON.nextAskedAt=0;
    PROSPECTS.askedAt=0;
    Object.keys(OFFSEASON.boardAskedAt||{}).forEach(function(y){ OFFSEASON.boardAskedAt[y]=0; });
  }
  retrySchedule();
  // A Matchup card that failed offline is asked for again now.
  [GV, SV].forEach(function(V){ if(V && V.previewFailed) V.at=0; });
  paintGame(); paintScheduleScreen();
  paintHome(); paintTop25(); paintRoster(); paintMore();
  if(!$("screenTop25").hidden && ratingKey()) loadRating(ratingKey());
  loadNews();                              // each source that failed, or came from the worker's copy, is asked again
  // Stats said it would load when the connection returned: it does - and
  // so does a season that came from the worker's copy, or one missing this
  // week's opponent (Codex review, #84).
  if(!$("screenStats").hidden && statsView()==="team" && (ST.outcome!=="network" || (ST.oppFor && !ST.them))) loadStats(true);
  if(!$("screenStats").hidden && statsView()==="players" && PL.outcome!=="network") loadPlayers(true);
  // So did the full field: a view that never loaded is asked again
  // (Codex review, #109).
  if(OUTLOOK.failed.title || OUTLOOK.failed.playoff) loadStrip();
  paintOutlook();
});
window.addEventListener("offline", function(){ paintHome(); paintTop25(); paintRoster(); paintMore(); paintOutlook(); });

/* ---------- Game (canonical) ---------- */
// The Game screen is the hero game - the one TeamOS rule Home and the nav
// use - drawn by suite/game.js from its GameDetail. Its views follow the
// game's lifecycle (TeamOS.game.lifecycle); the route says which one shows.
// One game on screen, wherever it is drawn: its summary, its pregame
// matchup, the fan's team toggle and open disclosures. GV is the hero game
// on Game; SV a game opened from Schedule (#schedule/<id>).
function gameState(id){ return { id:id, gd:null, preview:undefined, side:"us", at:0, loading:false, open:{}, behind:false }; }
var GV=gameState(null);
// The hero, with one addition to TeamOS's rule: in S5 - this season over and
// next season's schedule out - the opener is the hero (offseason UI contract:
// S5 reuses the upcoming-game card; an empty band before, redesign audit
// 2026-11-06). Only then: while the postseason is undecided the season card
// owns Home and Game has nothing to show yet.
function heroOf(now){
  var h=TeamOS.game.hero(S.games||[], now, TEAM.timeZone);
  if(h.game || h.reason!=="season-over") return h;
  var next=OFFSEASON.nextSeason===seasonYear()+1 ? OFFSEASON.next : null;
  if(!next || !next.length) return h;
  var p=TeamOS.season.phase({games:S.games, next:next, selected:OFFSEASON.selected[seasonYear()], entered:entered(now), now:now});
  if(p.state!=="next-published") return h;
  var n=TeamOS.game.hero(next, now, TEAM.timeZone);
  return n.game ? { game:n.game, reason:n.reason, nextSeason:true } : h;
}
function heroGame(){
  var h=heroOf(new Date()), g=h.game;
  // last season's rank and record are not the new season's
  if(g && HOME.status && !h.nextSeason){
    g=Object.assign({}, g);
    if(g.usRank==null && HOME.status.rank) g.usRank=HOME.status.rank;
    if(!g.usRecord && HOME.status.record) g.usRecord=HOME.status.record;
  }
  return g;
}
// Whether the play-by-play is behind the game clock (TeamOS.game.feedState;
// creative direction 2026-11-08). One state per game view, so the Last Play
// and drive cards never disagree; it remembers where it was, for the rule's
// two thresholds and so that going behind is announced once - politely,
// never again on the refreshes that follow, and nothing when it catches up.
// A catch-up is reconciliation: the plays it brings appear as plays, no more.
// Behind is judged only against a summary fetched in the last 45 seconds
// (a live game's is refreshed every 25): coming back to Game after a while,
// the summary on hand is minutes old while the scoreboard moved on, and that
// gap is ours, not the record's (code review, 2026-11-09). Until a fresh one
// arrives the state stays as it was - never newly behind, never announced.
var FEED_FRESH_MS=45e3;
function feedOf(V, g){
  var f=TeamOS.game.feedState(g, V.gd, V.behind);
  if(!(V.gdAt && Date.now()-V.gdAt < FEED_FRESH_MS)){
    f.behind=!!V.behind && f.behind;
    return f;
  }
  if(f.behind && !V.behind) say("Play-by-play is catching up. The game clock is ahead of the latest recorded play.");
  V.behind=f.behind;
  return f;
}
function gameModel(V, g, lc, view, base){
  var espnId=TEAM_CONFIG.sources.espn.teamId;
  return {
    feed: feedOf(V, g),
    team:{ id:TEAM.id, name:TEAM.name, abbr:TEAM.abbreviation, timeZone:TEAM.timeZone, venueName:TEAM.venue && TEAM.venue.name, markUrl:TeamOS.espn.mark(espnId, true) },
    oppMark:function(id){ return TeamOS.espn.mark(id, true); },
    photo:ID.art, game:g, detail:V.gd, lifecycle:lc, base:base,
    view: view || lc.defaultView, preview:V.preview, side:V.side, open:V.open,
    weather: weatherOf(g), now:new Date(),
    // rain or snow on the header, only from fresh conditions at an open venue (brief §6.2)
    weatherFx: weatherOf(g) ? TeamOS.weather.effect(HOME.weather, g, HOME.weatherOk, Date.now()) : null,
    // this game's facts from the week's notes: only the game they were written for
    notes: TeamOS.notes.forGame(NOTES.model, g),
    // where the program posts its game notes, for the fan to read them there
    // (David, 2026-10-30: a link for every school, readers to follow)
    gameNotes: (TEAM_CONFIG.links && TEAM_CONFIG.links.gameNotes) || null
  };
}
function paintGame(){
  var host=$("screenGame");
  if(!host || host.hidden) return;
  if(!S.games){ host.innerHTML=SC.failed ? scheduleFailed() : '<p class="sec-quiet home-loading">Loading the game\u2026</p>'; return; }
  var g=heroGame(), noNext=false;
  // Nothing to come yet (the season over, or a bowl or the Playoff not yet
  // picked): the last game played, as it stood after the final, under a
  // note that the next is not scheduled - never an empty tab (David,
  // 2026-12-07: "Feels very incomplete"). The bowl's listing takes over.
  if(!g){
    var h=heroOf(new Date());
    if(h.reason==="season-over" && h.last && h.last.status==="final"){ g=h.last; noNext=true; }
  }
  var between=noNext ? betweenModel(new Date()) : null;
  if(g && GV.id!==g.id) GV=gameState(g.id);
  var lc=TeamOS.game.lifecycle(g), route=Suite.nav.current();
  if(g && !noNext) loadHomeWeather(g);       // before the model reads it, as on Home
  var gm=gameModel(GV, g, lc, route.view, "#game");
  gm.noNext=noNext; gm.between=between;
  Suite.game.paint(host, gm);
  if(g) loadGameDetail(GV, g, lc, paintGame);
}
// A game's summary: every 25 seconds while it is under way, every five
// minutes otherwise, never two requests at once. While one is out, V.p is
// its promise, resolving to how it came out ("network" or "failed"), so a
// refresh can wait for it and report it.
function loadGameDetail(V, g, lc, repaint){
  var live=TeamOS.game.underWay(g);
  if(V.loading || (V.at && Date.now()-V.at < (live ? 25e3 : 5*60e3))){
    // The summary is fresh, but a Matchup preview that failed is asked
    // again on re-entry - at most every 30 seconds, not on every paint.
    if(V.previewFailed && V.gd && lc.phase==="pregame" && Date.now()-(V.previewAt||0) > 30e3) loadGamePreview(V, g, repaint);
    return;
  }
  V.loading=true;
  V.p=summaryFor(g.id, live).then(function(raw){
    V.gd=TeamOS.espn.gameDetail(raw, TEAM, TEAM_CONFIG);
    // the summary's own age: the worker's kept copy is as old as when it was
    // stored, not fresh (Codex, #247), so it never judges the record behind
    var kept=SUM.mem[String(g.id)];
    V.gdAt=kept && kept.keptAt!=null ? kept.keptAt : Date.now();
    if(learnOpening(g.id, V.gd) && SB.games) SB.games=TeamOS.live.withOpening(SB.games, OPENING);
    if(lc.phase==="pregame" && (V.preview===undefined || V.previewFailed)) loadGamePreview(V, g, repaint);
    return "network";
  }).catch(function(){ return "failed"; }).then(function(outcome){
    V.at=Date.now(); V.loading=false; V.p=null; repaint();
    return outcome;
  });
}
// Pregame Matchup: both teams' season figures, with national ranks. One
// request set out at a time. A failed set leaves no card but is tried again
// at the next summary refresh, or as soon as the connection returns - never
// given up on for the session (code review, 2026-10-01).
function loadGamePreview(V, g, repaint){
  var s=Suite.game.sides(V.gd, g);
  if(!s){ V.preview=null; return; }
  if(V.previewLoading) return;
  V.previewLoading=true; V.previewAt=Date.now();
  Promise.all([teamSeasonStats(s.us.key), teamSeasonStats(s.them.key),
               pointsAllowedFor(s.us.key, S.games), pointsAllowedFor(s.them.key, null),
               seasonFigures()])
    .then(function(r){
      var year=seasonYear(), snap=r[4];
      V.preview={ us:withDerived(r[0], r[2], figuresFor(snap, s.us.key), TeamOS.fbs.ranksFor(snap, s.us.key, year)),
                  them:withDerived(r[1], r[3], figuresFor(snap, s.them.key), TeamOS.fbs.ranksFor(snap, s.them.key, year)) };
      V.previewFailed=false; })
    .catch(function(){ if(V.preview===undefined) V.preview=null; V.previewFailed=true; })
    .then(function(){ V.previewLoading=false; repaint(); });
}
// Which game state a control belongs to, by the host it sits in.
function gameAt(el){
  if(el.closest("#screenGame")) return { V:GV, repaint:paintGame, host:"#screenGame" };
  if(el.closest("#scheduleGameHost")) return { V:SV, repaint:paintScheduleScreen, host:"#scheduleGameHost" };
  return null;
}
// A Box Score category or a drive the fan opened or closed stays that way
// through the live refresh. toggle does not bubble, so listen in capture.
document.addEventListener("toggle", function(e){
  var d=e.target, at=d && d.matches && d.matches("details[data-key]") ? gameAt(d) : null;
  if(at) at.V.open[d.getAttribute("data-key")]=d.open;
}, true);
// The Leaders and Box Score team toggle. The card is redrawn under the
// fan's finger, so the toggle they pressed keeps its place on screen and
// its focus. Focus moves without scrolling: with the page's scroll padding,
// a plain focus() scrolled a toggle near the bottom nav away (David,
// 2026-10-10: "it jumped me back to the top").
document.addEventListener("click", function(e){
  var b=e.target.closest ? e.target.closest("[data-side]") : null;
  var at=b ? gameAt(b) : null;
  if(!at) return;
  var toggles=function(){ return [].slice.call(document.querySelectorAll(at.host+' [role="group"]')).filter(function(g){ return g.querySelector("[data-side]"); }); };
  var i=toggles().indexOf(b.parentNode), top=b.getBoundingClientRect().top;
  at.V.side=b.getAttribute("data-side")==="them" ? "them" : "us";
  at.repaint();
  var g=toggles()[i], again=g && g.querySelector('[data-side="'+at.V.side+'"]');
  if(!again) return;
  again.focus({ preventScroll:true });
  var dy=again.getBoundingClientRect().top-top;
  if(dy) window.scrollBy(0, dy);
});
// Latest News' switch on Home: ours or this week's opponent's stories. As
// with the toggle above, the pressed button keeps its place and its focus.
document.addEventListener("click", function(e){
  var b=e.target.closest ? e.target.closest("#screenHome [data-news-side]") : null;
  if(!b) return;
  var side=b.getAttribute("data-news-side")==="them" ? "them" : "us", top=b.getBoundingClientRect().top;
  HOME.newsSide={ side:side, key:oppNewsKey() };
  if(side==="them") loadOppNews();
  paintHome();
  var again=document.querySelector('#screenHome [data-news-side="'+side+'"]');
  if(!again) return;
  again.focus({ preventScroll:true });
  var dy=again.getBoundingClientRect().top-top;
  if(dy) window.scrollBy(0, dy);
});

/* ---------- schedule ---------- */
// Schedule is canonical (suite/schedule.js; decision 0022 #8): the season in
// date order and its results, from the same S.games every other surface
// reads. A row opens its game - the hero on Game, any other here, drawn by
// suite/game.js at #schedule/<id> (Product, 2026-09-24). Coming back to the
// list returns the fan to where they were in it.
var SC={ failed:false, listY:0, wasItem:false, from:"schedule" };
var SV=gameState(null);
function scheduleSources(){
  var x=SRC.schedule, list=[x ? { key:"schedule", fetchedAt:x.fetchedAt, cached:x.cached, maxAgeMs:12*HOUR }
                                : { key:"schedule", missing:true }];
  if(S.games && S.games.some(TeamOS.game.underWay)){
    var sb=SRC.scoreboard;
    list.push(sb ? { key:"scoreboard", fetchedAt:sb.fetchedAt, cached:sb.cached, maxAgeMs:10*60e3 } : { key:"scoreboard", missing:true });
  }
  return list;
}
function paintScheduleScreen(){
  var host=$("screenSchedule");
  if(!host || host.hidden) return;
  var route=Suite.nav.current();
  $("scheduleList").hidden=!!route.item;
  $("scheduleGame").hidden=!route.item;
  if(route.item){ paintScheduleGame(route); return; }
  SC.from = route.view==="results" ? "results" : "schedule";
  var season=S.games ? TeamOS.game.season(S.games) : null, hero=S.games ? heroGame() : null;
  Suite.schedule.paint($("scheduleList"), {
    view: SC.from, season: season, failed: SC.failed && !season,
    results: season ? TeamOS.game.results(season) : [],
    heroId: hero ? hero.id : null,
    record: HOME.status && HOME.status.record || null,
    oppMark: function(id){ return TeamOS.espn.mark(id, false); },
    fresh: TeamOS.freshness.summary(scheduleSources(), { now:new Date(), online: navigator.onLine!==false }),
    postseason: schedulePostseason(season)
  });
}
// Selection Day at the schedule's foot, until it is over or this team's
// postseason game is listed (leagues/, TeamOS.season.calendar).
function schedulePostseason(season){
  if(!season || season.some(function(g){ return g.postseason; })) return null;
  var c=TeamOS.season.calendar(window.LEAGUE_CALENDAR, seasonYear(), new Date());
  return c.selection ? { day: c.selection.start.slice(0,10) } : null;
}
function paintScheduleGame(route){
  var host=$("scheduleGameHost"), back=$("scheduleBack");
  back.setAttribute("href", SC.from==="results" ? "#schedule/results" : "#schedule");
  back.querySelector("span").textContent = SC.from==="results" ? "Results" : "Schedule";
  if(!S.games){ host.innerHTML=SC.failed ? scheduleFailed() : '<p class="sec-quiet home-loading">Loading the game\u2026</p>'; return; }
  var g=S.games.filter(function(x){ return x.id===route.item; })[0] || null;
  if(!g){ Suite.game.paint(host, { game:null }); return; }
  if(SV.id!==g.id) SV=gameState(g.id);
  var lc=TeamOS.game.lifecycle(g), want=route.path[1];
  // A view this game does not have is corrected in place (0024 §15).
  if(want && !lc.views.some(function(v){ return v.id===want; })){
    var def=lc.views.filter(function(v){ return v.id===lc.defaultView; })[0];
    Suite.nav.replace("schedule", [g.id, lc.defaultView], "Showing "+(def ? def.label : lc.defaultView)+".");
    return;
  }
  Suite.game.paint(host, gameModel(SV, g, lc, want, "#schedule/"+g.id));
  loadGameDetail(SV, g, lc, paintScheduleScreen);
}
// Where the fan was in the list, kept while a game is open.
Suite.nav.on(function(route){
  var item=route.screen==="schedule" && !!route.item;
  if(item && !SC.wasItem) SC.listY=window.scrollY;
  var backToList=!item && SC.wasItem && route.screen==="schedule";
  SC.wasItem=item;
  if(backToList) setTimeout(function(){ window.scrollTo(0, SC.listY); }, 0);
});
// The finger is down before the tap completes: start fetching the summary.
$("scheduleList").addEventListener("pointerdown", function(e){
  var a=e.target.closest ? e.target.closest('a[href^="#schedule/"]') : null;
  var id=a && (a.getAttribute("href").match(/^#schedule\/([0-9]+)$/)||[])[1];
  if(id) summaryFor(id).catch(function(){});
}, {passive:true});

/* ---------- screens: which content each route shows ---------- */
// The route itself is suite/nav.js's (one state: location.hash). This is the
// other half: which host a screen shows, and what it loads on entry. UI.tab
// names the screen's family, for what Refresh Data reloads.
var PANEL_FOR={ home:"home", top25:"top25", game:"game", roster:"roster", more:"more", schedule:"schedule",
                news:"more", stats:"more", settings:"more", feedback:"more", about:"more", outlook:"top25" };
// More and the destinations it owns, each its own host (suite/more.js).
var MORE_HOSTS={ more:"screenMore", news:"screenNews", stats:"screenStats", settings:"screenSettings", feedback:"screenFeedback", about:"screenAbout" };
function showScreen(route){
  var name=PANEL_FOR[route.screen]||"schedule";
  // Home, Game, Top 25, Schedule and Roster are canonical; More is still
  // its pre-canonical panel.
  var home=route.screen==="home", game=route.screen==="game", top25=route.screen==="top25",
      sched=route.screen==="schedule", roster=route.screen==="roster";
  Object.keys(MORE_HOSTS).forEach(function(k){ $(MORE_HOSTS[k]).hidden = k!==route.screen; });
  // Where Feedback says the fan came from: the last destination they were
  // on - News, Settings and About included - never the More menu or
  // Feedback itself (Product, 2026-09-25, on the catch-up review's advice).
  if(route.screen!=="more" && route.screen!=="feedback") MORE.from=route.screen;
  $("screenHome").hidden=!home;
  $("screenGame").hidden=!game;
  $("screenTop25").hidden=!top25;
  $("screenSchedule").hidden=!sched;
  $("screenRoster").hidden=!roster;
  $("screenOutlook").hidden=route.screen!=="outlook";
  if(home){ paintHome(); loadNews(); if(newsSideShown()==="them") loadOppNews(); }
  if(route.screen==="outlook") paintOutlook();
  if(MORE_HOSTS[route.screen]){ askVersion(); paintMore(); if(route.screen==="news") loadNews(); if(route.screen==="stats"){ if(route.view==="players") loadPlayers(); else loadStats(); } }
  if(game) paintGame();
  if(top25){ paintTop25(); loadTop25(); }
  if(sched) paintScheduleScreen();
  if(roster){ paintRoster(); loadRosterScreen(); }
  UI.tab=name;
}
Suite.nav.on(function(route){ showScreen(route); syncSheet(route); });
// A first load that failed is asked again when the fan opens a screen that
// needs it, so the failure message is never the last word while online.
Suite.nav.on(function(route){
  if(route.screen==="home" || route.screen==="game" || route.screen==="schedule") retrySchedule();
});

/* ---------- boot ---------- */
/* ---------- background warm-up ---------- */
// Every tab already guards against re-fetching once loaded, so the cost of a
// tab switch is entirely the first fetch. Do those quietly after first paint,
// staggered, and rendering into hidden panels — the bytes are the same, they
// just happen before you ask rather than while you wait.
function warmTabs(){
  if(document.hidden) return;
  var c=navigator.connection;
  if(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType||""))) return;  // respect data saver

  // The scoreboard goes first: Top 25 draws from it, and it decides whether
  // the live poller should run. It is 95KB on the wire, which is why it is
  // here and not in load() competing with the schedule for first paint.
  var jobs=[function(){ getScoreboard().then(scoreboardArrived).catch(function(){}); },
            warmGame, function(){ loadRosterScreen(false, true); }, loadNews, prefetchSummaries];
  jobs.forEach(function(fn,i){
    setTimeout(function(){
      if(document.hidden) return;
      try{ fn(); }catch(e){}
    }, 700 + i*500);
  });
}

// Game, the screen a fan opens next, is ready before the tap: its summary
// and the pregame Matchup load into the state Game itself reads, so it opens
// drawn, never on "Loading the matchup" (sweep, 2026-10-29).
function warmGame(){
  if(!S.games) return;
  var g=heroGame(); if(!g) return;
  if(GV.id!==g.id) GV=gameState(g.id);
  loadGameDetail(GV, g, TeamOS.game.lifecycle(g), paintGame);
}

/* ---------- automatic refresh ---------- */
// Polls only while a game is actually in progress, only when the page is
// visible, and only the things that change during a game. Odds, depth, roster
// and news are left alone.
var AUTO={ timer:null, every:30000, liveElsewhere:false };

// One scoreboard fetch serves two jobs: telling us whether anything is live
// (needed on first paint, before any tab is opened) and filling the Top 25 tab
// instantly when it is opened. The payload is kept as fetched so the tab's
// build sees the same input from here as from the worker's cache; the
// LeagueGame[] beside it is what the page actually reads.
var SB={ data:null, games:null, at:0 };

function getScoreboard(maxAgeMs){
  var age=Date.now()-SB.at;
  if(SB.data && age < (maxAgeMs==null?30000:maxAgeMs)) return Promise.resolve(SB.data);
  if(SB.p) return SB.p;                    // one request out at a time: join it
  SB.p=get(TeamOS.espn.scoreboardUrl(), hasEvents).then(function(d){
    SB.data=d; SB.at=Date.now();
    // Who has the ball carries over from the last scoreboard where the feed
    // names no one (a timeout, the end of a quarter, a safety).
    SB.games=TeamOS.live.withOpening(TeamOS.live.carryBall(TeamOS.espn.scoreboard(d, TEAM_CONFIG), SB.games), OPENING);
    askOpenings(SB.games);
    AUTO.liveElsewhere = SB.games.some(function(lg){ return lg.state==="in"; });
    startAuto();
    return d;
  });
  SB.p.then(function(){ SB.p=null; }, function(){ SB.p=null; });
  return SB.p;
}

// Who received each game's opening kickoff ({ gameId: "home" / "away" }), so
// halftime can say who gets the ball to start the second half
// (TeamOS.live.receives). Learned from any game summary the page already
// has; for a live game at the half that it does not - a ranked game, or
// this team's - the summary is asked for once.
var OPENING={}, OPENING_ASKED={};
function learnOpening(id, gd){
  var side=TeamOS.live.openingSide(gd);
  if(side && OPENING[id]!==side){ OPENING[id]=side; return true; }
  return false;
}
function askOpenings(games){
  (games||[]).forEach(function(lg){
    if(!TeamOS.live.atHalf(lg) || OPENING[lg.id] || OPENING_ASKED[lg.id]) return;
    if(!(lg.mine || lg.home.rank || lg.away.rank)) return;
    OPENING_ASKED[lg.id]=true;
    summaryFor(lg.id, true).then(function(raw){
      if(!learnOpening(lg.id, TeamOS.espn.gameDetail(raw, TEAM, TEAM_CONFIG))) return;
      SB.games=TeamOS.live.withOpening(SB.games, OPENING);
      scoreboardArrived(); paintTop25();
    }).catch(function(){});
  });
}

// The first scoreboard of a visit lands after the schedule has painted. It
// is the only source of this week's opponent's record and rank (a team's
// schedule has them only for games already played), so reconcile and
// repaint the surfaces that show them.
function scoreboardArrived(){
  if(!S.games || !SB.games) return;
  S.games=undecidedNames(TeamOS.live.reconcileAll(S.games, SB.games)).games;
  if(S.next) S.next=S.games.filter(function(g){ return g.id===S.next.id; })[0] || S.next;
  // The scoreboard can be first to say a game is under way (the schedule
  // lags): the Game screen's views follow, so Drive Tracker, not Details.
  applyGameRules();
  paintHome(); paintGame(); paintScheduleScreen();
}

function somethingLive(){
  if(S.games && S.games.some(function(g){ return g.state==="in"; })) return true;
  return AUTO.liveElsewhere;
}

// The team's game rules, from TeamOS, applied to the shell (decisions 0022,
// 0024). The nav's Game control follows the ONE hero game: raised while it is
// under way, pulsing only while it is actively live - a delay before kickoff
// leaves it normal. And the Game screen's views follow that game's
// lifecycle, so a Drive Tracker route that stops existing at the final moves
// to Box Score in place.
var GAME_PHASE=null;
// The hero game's score in the desktop header's Game control (decision
// 0042): our abbreviation and score first, as Home's scoreboard reads, from
// the normalized game alone - nothing until there is a score to show.
function navScore(g){
  if(!g || !TeamOS.game.scored(g)) return "";
  return TEAM.abbreviation+" "+g.us+"\u2013"+g.them+" "+(g.oppAbbr||g.oppName||"");
}
function applyGameRules(){
  var h=TeamOS.game.hero(S.games||[], new Date(), TEAM.timeZone);
  Suite.nav.setGameState(TeamOS.game.navState(h.game), navScore(h.game));
  var lc=TeamOS.game.lifecycle(h.game);
  if(lc.phase!==GAME_PHASE){
    var was=GAME_PHASE; GAME_PHASE=lc.phase;
    Suite.nav.setViews("game", lc.views, was==="live" && lc.phase==="final" ? "Final." : null);
  }
}

function startAuto(){
  var on=somethingLive();
  var btn=$("refresh");
  if(btn) btn.classList.toggle("polling", on);
  applyGameRules();
  if(!on){
    if(AUTO.timer){ clearInterval(AUTO.timer); AUTO.timer=null; }
    return;
  }
  if(AUTO.timer) return;
  AUTO.timer=setInterval(autoTick, AUTO.every);
}

function autoTick(){
  if(document.hidden) return;
  if(!somethingLive()){ startAuto(); return; }   // everything finished, stand down

  // One tick, one live state. The scoreboard is refreshed first because the
  // schedule is reconciled against it, so the hero, the schedule rows, the
  // Top 25 row and the Game Center all move together rather than each on
  // their own clock.
  getScoreboard(0).catch(function(){ return null; }).then(function(){
    return refreshSchedule(false);
  }).then(function(r){
    // A schedule poll that failed reconciled nothing: the tick's scoreboard
    // still reaches Home and Game, or their live score froze while Top 25's
    // moved on (code review, 2026-11-09).
    if(r && r.outcome==="failed" && SB.games) scoreboardArrived();
    paintGame();                         // the Game screen refreshes itself on its own clock
    paintTop25();
  }).catch(function(){});
  // Top 25 redraws only the parts that changed (suite/top25.js), so scroll
  // and focus stay. The tick's own scoreboard is also what lets polling
  // stand down once the last game ends.
}

// Coming back to the app should feel current immediately, not in 30 seconds.
document.addEventListener("visibilitychange", function(){
  if(document.hidden) return;
  if(somethingLive()) autoTick();
});

// The countdown ticks on Home and Game. It reads the schedule already loaded,
// so it fetches nothing; going live is still the pollers' job.
setInterval(function(){
  if(document.hidden) return;
  Suite.scoreboard.tick(document, S.games, new Date());
}, 1000);

// The team's rank and record now, for Home's hero.
function loadTeamStatus(){
  var url=TeamOS.espn.teamUrl(TEAM_CONFIG);
  return get(url, function(d){ return !!d && !!d.team; }).then(function(d){
    HOME.status=TeamOS.espn.teamStatus(d); paintHome();
    return { key:"team", outcome:outcomeOf("team") };   // the worker's copy is not a refresh
  }).catch(function(){ return { key:"team", outcome:"failed" }; });
}
/* ---------- the week's game notes (David, 2026-10-09) ---------- */
// Pronunciations, captains and honors for Roster; the series facts and By
// the Numbers for Home and Game, from the team's own notes snapshot
// (TeamOS.notes). A team that declares none has none; a failed fetch keeps
// what was shown.
var NOTES={ model:null, p:null };
function loadNotes(){
  var snap=TeamOS.snapshots.get(TEAM_CONFIG, "notes");
  if(!snap) return Promise.resolve(null);
  if(NOTES.p) return NOTES.p;
  // An answer that is not this team's notes is a failure, and the worker's
  // kept copy is "cached", not a refresh (Codex, #114).
  function model(d){ return TeamOS.notes.model(roOurs(d), TEAM_CONFIG); }
  NOTES.p=get(snap.file+"?t="+Date.now(), model).then(function(d){
    NOTES.model=model(d); paintHome(); paintGame(); paintRoster();
    return { key:"notes", outcome:outcomeOf("notes") };
  }, function(){ return { key:"notes", outcome:"failed" }; });
  NOTES.p.then(function(){ NOTES.p=null; });
  return NOTES.p;
}
function load(){
  loadTeamStatus();
  loadNotes();

  loadStrip();
  return refreshSchedule(true);
}

// What the service worker last stored for a URL, if anything. Lets the page
// paint from the previous visit's data before the network answers.
function cachedJSON(url){
  if(typeof caches==="undefined") return Promise.reject(0);
  return caches.match(url).then(function(r){ if(!r) throw 0; return r.json(); });
}


// Pulled out of load() so the auto-refresh can reuse it without re-fetching
// team info, odds or anything else that does not change during a game.
// Only after a first load failed with nothing to show; one request at a time.
function retrySchedule(){
  if(S.games || !SC.failed || SC.retrying) return;
  SC.retrying=true;
  refreshSchedule(true).then(function(){ SC.retrying=false; });
}
// The last postseason answer. The postseason is a second request that is
// usually empty; when it fails, the games it last returned stay on screen
// rather than a bowl game vanishing until the next poll.
var POST=null;
// One schedule request out at a time; a second caller joins it. Returning to
// the app mid-game wakes two handlers at once (the live tick and the stale
// refresh), and a slow answer outlasts the live poller's interval: each used
// to fetch the schedule and the postseason again (W10).
function refreshSchedule(first){
  if(S.p) return S.p;
  var url=TeamOS.espn.scheduleUrl(TEAM_CONFIG), postUrl=TeamOS.espn.postseasonUrl(TEAM_CONFIG);
  var announce=first && !S.games;      // only the very first paint is news

  // Everything that turns a schedule payload into pixels. Runs twice on a
  // repeat visit: once from the worker's cache the instant the page opens,
  // then again when ESPN answers.
  function apply(d){
    var games=TeamOS.espn.schedule(TeamOS.espn.joinSeason(d, POST), TEAM, TEAM_CONFIG);
    // The scoreboard is the league's live feed and the schedule is a season
    // list; where they describe the same game, the scoreboard is what is
    // happening now. Reconciling here means every surface fed by S.games -
    // Home's hero, Game, the schedule rows and Top 25 -
    // reads one state (docs/decisions/0010-one-live-state-per-game.md).
    games=TeamOS.live.reconcileAll(games, SB.games);
    // The line came from the summary, not the schedule: carry it onto the
    // rebuilt games, or it vanished at the next refresh (code review,
    // 2026-10-01) and oddsTried kept it from being asked for again.
    games.forEach(function(g){ if(!g.odds && S.odds[g.id]) g.odds=S.odds[g.id]; });
    games=undecidedNames(games).games;
    wantBracketFor(games);
    S.games=games;
    var live=games.filter(function(g){return g.state==="in";})[0];
    var up=games.filter(function(g){return g.state==="pre";})[0];
    S.next=live||up||null;
    SC.failed=false;
    // Game's views and the nav's live state follow the hero game from the
    // first paint - the saved copy too - so a reload onto #game/plays opens
    // Plays, not the lifecycle's default (code review, 2026-10-01).
    applyGameRules();
    paintScheduleScreen();
    paintHome();
    paintGame();
    paintTop25();                        // which game #game opens rides on the schedule
    statsInputsChanged();                // and Stats' opponent column, in game week
    return games;
  }
  var painted=false;
  if(first){
    // Until 2026-09 the regular season was fetched without a season type;
    // a fan's offline copy from then is under that URL. Bridges one update.
    var kept=cachedJSON(url).catch(function(){ return cachedJSON(url.split("?")[0]); });
    Promise.all([kept, cachedJSON(postUrl).catch(function(){ return null; })]).then(function(r){
      if(S.games) return;              // the network beat the cache; nothing to do
      if(!POST) POST=r[1];
      apply(r[0]); painted=true;
    }).catch(function(){});
  }

  var post=get(postUrl, hasEvents).then(function(d){ POST=d; statsInputsChanged(); }).catch(function(){});
  S.p=Promise.all([get(url, hasEvents), post]).then(function(r){
    var games=apply(r[0]);
    // A game under way before the first scoreboard tick: fetch it now, so
    // Home's hero has the clock, the ball and the down from the start.
    if(!SB.games && games.some(TeamOS.game.underWay)){
      getScoreboard(0).then(scoreboardArrived).catch(function(){});   // the next game, the rules and Game too
    }
    if(announce) say("Schedule loaded, "+games.length+" games."+
      (S.next?" Next game is "+(S.next.home?"versus ":"at ")+S.next.oppName+".":""));
    startAuto();
    if(first){
      if(window.requestIdleCallback) window.requestIdleCallback(warmTabs, {timeout:2500});
      else setTimeout(warmTabs, 900);
    }

    if(S.next && !S.next.odds && S.oddsTried!==S.next.id){
      var oddsFor=S.next.id;
      S.oddsTried=oddsFor;            // ESPN often has no line for these; ask once
      summaryFor(oddsFor).then(function(sm){
        var o=TeamOS.espn.gameOdds(sm); if(!o) return;
        // the line belongs to the game it was asked for, even if the
        // schedule has moved on to another next game meanwhile
        S.odds[oddsFor]=o;
        (S.games||[]).forEach(function(x){ if(x.id===oddsFor) x.odds=o; });
        if(S.next && S.next.id===oddsFor) S.next.odds=o;
        paintHome(); paintGame(); paintScheduleScreen();
      }).catch(function(){});
    }
    return { key:"schedule", outcome:outcomeOf("schedule") };
  }).catch(function(){
    if(first && !painted){               // a failed poll, or a cached paint, keeps what is there
      SC.failed=true; paintScheduleScreen(); paintHome(); paintGame();
      say("Schedule failed to load.");
    }
    return { key:"schedule", outcome:"failed" };
  });
  S.p.then(function(){ S.p=null; });
  return S.p;
}

/* ---------- summaries: one fetch per game, finals kept for good ---------- */
// ESPN's summary is the box score, and every call to ESPN costs about half a
// second of latency whatever its size. A finished game's summary never
// changes, so it is stored in the Cache API and never fetched twice on this
// device. A live game is always fetched fresh. In-flight requests are shared,
// so a prefetch and a tap on the same row make one call between them.
var SUM={ mem:{}, inflight:{} };
var SUM_CACHE="iw-final-summaries";

function gameById(id){
  return (S.games||[]).filter(function(g){ return String(g.id)===String(id); })[0]||null;
}
function summaryFor(id, live){
  id=String(id);
  var url=TeamOS.espn.summaryUrl(id);
  var g=gameById(id), isFinal=!!g && g.state==="post";
  var hit=SUM.mem[id];
  if(!live && hit && (hit.final || Date.now()-hit.at<60000)) return Promise.resolve(hit.d);
  if(SUM.inflight[id]) return SUM.inflight[id];

  // A finished game's summary is kept for good - but only one that is
  // itself complete (ESPN's own flag) and came from the network, never the
  // worker's offline copy: either could be a mid-game copy that would then
  // stand as the final forever (code review, 2026-10-01). A stored copy is
  // checked again on the way out, so one kept before this rule is dropped.
  var stored = (isFinal && !live && typeof caches!=="undefined")
    ? caches.open(SUM_CACHE).then(function(c){
        return c.match(url).then(function(r){ if(!r) throw 0; return r.json(); }).then(function(d){
          if(TeamOS.espn.summaryFinal(d)) return { d:d, final:true };
          c.delete(url).catch(function(){});
          throw 0;
        });
      })
    : Promise.reject(0);

  var p = stored.catch(function(){
    return fetch(url,{cache:"no-store"}).then(function(r){
      if(!r.ok) throw new Error("HTTP "+r.status);
      var kept=r.headers.get("X-IW-Cached"), fromWorker=!!kept;
      return r.json().then(function(d){
        var done=isFinal && !fromWorker && TeamOS.espn.summaryFinal(d);
        if(done && typeof caches!=="undefined"){
          caches.open(SUM_CACHE).then(function(c){
            return c.put(url, new Response(JSON.stringify(d), { headers:{ "content-type":"application/json" } }));
          }).catch(function(){});
        }
        // when the worker's copy was stored, so its age is its own, not now's
        return { d:d, final:done, keptAt: fromWorker ? (Date.parse(kept) || 0) : null };
      });
    });
  }).then(function(x){
    SUM.mem[id]={ d:x.d, at:Date.now(), final:x.final, keptAt:x.keptAt==null ? null : x.keptAt };
    return x.d;
  });
  SUM.inflight[id]=p;
  p.then(function(){ delete SUM.inflight[id]; }, function(){ delete SUM.inflight[id]; });
  return p;
}

// After the page has settled: the box scores people actually tap - finished
// games, newest first - and the next game. Staggered so it never competes
// with anything the reader asked for, and skipped on a data-saver connection.
function prefetchSummaries(){
  if(document.hidden || !S.games) return;
  var c=navigator.connection;
  if(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType||""))) return;
  var ids=S.games.filter(function(g){ return g.state==="post"; })
    .map(function(g){ return g.id; }).reverse();
  if(S.next) ids.unshift(S.next.id);
  ids.forEach(function(id,i){
    setTimeout(function(){ if(!document.hidden) summaryFor(id).catch(function(){}); }, 350*i);
  });
}


// Everything Refresh Data and a pull down do, and the silent refresh on
// return to a tab left in the background. Its scope (Product, 2026-09-25, on
// the catch-up review's recommendation): this team's shared data - its
// status, schedule, news and Season Outlook markets - and the data of screens
// already loaded this visit (the scoreboard, the polls, the roster, the game
// open on Game or from Schedule unless it is final); never unopened games or
// another team's. Work already under way is joined, not repeated. It resolves
// once every step has settled, to what each came to: "network", "cached"
// (the worker's last copy) or "failed" (catch-up review 1.2).
function refreshAll(silent){
  T25.at=0;
  if(!silent) say("Refreshing…");
  var steps=[loadTeamStatus(), refreshSchedule(false), loadStrip(true), loadNews(true)];
  if(TeamOS.snapshots.get(TEAM_CONFIG, "notes")) steps.push(loadNotes());
  if(SB.data || SB.p) steps.push(getScoreboard(0).then(function(){ return { key:"scoreboard", outcome:outcomeOf("scoreboard") }; },
                                                       function(){ return { key:"scoreboard", outcome:"failed" }; }));
  if(T25.polls || T25.p) steps.push(loadRankings());
  Object.keys(RATINGS).forEach(function(k){ if(RATINGS[k].tried) steps.push(loadRating(k,true)); });
  if(Object.keys(RO.s).some(function(k){ return RO.s[k].tried; })) steps.push(loadRosterScreen(true));
  if(ST.us || ST.p || ST.failed) steps.push(loadStats(true).then(function(){ return { key:"stats", outcome: ST.outcome || "failed" }; }));
  if(PL.tables || PL.p || PL.failed) steps.push(loadPlayers(true).then(function(){ return { key:"players", outcome: PL.outcome || "failed" }; }));
  // An open game's summary is otherwise kept up to five minutes before
  // kickoff: drop that, so a refresh refreshes what the fan is looking at.
  [GV, SV].forEach(function(V){
    var g=V.id && gameById(V.id);
    if(g && g.state!=="post"){ V.at=0; delete SUM.mem[String(V.id)]; }
  });
  if(UI.tab==="game") paintGame();
  if(UI.tab==="schedule") paintScheduleScreen();
  // ...and the refresh is not done until that game's summary is: it waits
  // for it and reports it with the rest.
  [UI.tab==="game" && GV, UI.tab==="schedule" && SV].forEach(function(V){
    if(V && V.p) steps.push(V.p.then(function(o){ return { key:"summary", outcome:o }; }));
  });
  FRESH.at=Date.now();
  return Promise.all(steps).then(function(r){
    // The schedule and the scoreboard answer in either order, and the
    // schedule reconciles only with the scoreboard it found: so once both
    // are in, reconcile again - this week's opponent's record and rank, and
    // a game the scoreboard already calls under way (W10).
    if(SB.games) scoreboardArrived();
    var flat=[]; (function add(x){ if(Array.isArray(x)) x.forEach(add); else if(x && x.outcome) flat.push(x); })(r);
    return flat;
  });
}

/* ---------- More (canonical) ---------- */
// More and what it owns are drawn by suite/more.js; this gathers what they
// show. Settings' Refresh Data is the manual refresh (decision 0022 #13);
// Change Team opens the chooser in its CHANGE mode (0022 #7), which keeps the
// current team until another is picked and offers Cancel back to it.
// from: the last screen the fan was on, for Feedback - null until there is
// one (a direct entry names none). result: what the last Refresh Data did.
var MORE={ from:null, refreshing:false, p:null, version:null, result:null };
var FEEDBACK_TO="suiteappfeedback@gmail.com";
function paintMore(){
  var r=Suite.nav.current(), host=$(MORE_HOSTS[r.screen]);
  if(!host) return;
  if(r.screen==="more") Suite.more.menu(host);
  if(r.screen==="news") paintNews();
  if(r.screen==="stats") paintStats();
  if(r.screen==="settings") Suite.more.settings(host, {
    team:{ name:TEAM.name, abbr:TEAM.abbreviation,
           mark:Suite.ui.mark(TeamOS.espn.mark(TEAM_CONFIG.sources.espn.teamId), TEAM.name, TEAM.abbreviation) },
    changeHref: location.pathname+"?change", style: appStyle(),
    updatedAt: lastUpdated(), refreshing: MORE.refreshing, online: navigator.onLine!==false, result: MORE.result,
    alerts: alertsModel() });
  if(r.screen==="feedback") Suite.more.feedback(host, { href: feedbackHref(), address: FEEDBACK_TO });
  if(r.screen==="about") Suite.more.about(host, { version: MORE.version, sources: TeamOS.sources.list(TEAM_CONFIG), photos: TeamOS.art ? TeamOS.art.credits() : [] });
}
function paintNews(){
  var host=$("screenNews");
  if(!host || host.hidden) return;
  var failed=newsSources().every(function(x){ var st=newsState(x.key); return st.tried && !st.p && !st.list; });
  Suite.more.news(host, { items: NEWS.items, failed: failed, team:{ name:TEAM.name },
    fresh: TeamOS.freshness.summary(newsFreshSources(), { now:new Date(), online:navigator.onLine!==false }) });
}
// The newest time the network - not the worker's copy - answered.
function lastUpdated(){
  return Object.keys(SRC).reduce(function(max, k){
    var x=SRC[k]; return x && !x.cached && x.fetchedAt > max ? x.fetchedAt : max;
  }, 0) || null;
}
// Share Suite: a line of text and the link to Suite, handed to the phone's
// share sheet (Messages is one tap from there). Where there is no share
// sheet, the text is copied to paste into a message; where that is refused
// too, it opens as a new text message. It shares the app, not the fan's
// team: no team in the words or the link, so a friend picks their own
// (David, 2026-10-02: "sharing the app isn't dependent on liking the same
// team").
var SHARE={ t:0 };
function shareSuite(){
  var url=location.origin+location.pathname;
  var text="Join me on Suite";
  var note=document.querySelector("[data-share-note]");
  // Said twice: in the status line (announced) and on the row itself, which
  // is where the eye is when the status line sits below the fold. The row's
  // own words are kept on it the first time, so a second tap while the
  // first's message shows never makes that message the row's words.
  var sub=document.querySelector("[data-share] .mo-sub");
  if(sub && !sub.hasAttribute("data-words")) sub.setAttribute("data-words", sub.textContent);
  var was=sub && sub.getAttribute("data-words");
  function say(t){
    if(note) note.textContent=t;
    if(sub && t){ sub.textContent=t; clearTimeout(SHARE.t); SHARE.t=setTimeout(function(){ sub.textContent=was; }, 4000); }
  }
  say("");
  if(navigator.share){
    navigator.share({ title:"Suite", text:text, url:url }).catch(function(){});
    return;
  }
  var both=text+": "+url;
  function sms(){ location.href="sms:?&body="+encodeURIComponent(both); }
  if(navigator.clipboard && navigator.clipboard.writeText)
    navigator.clipboard.writeText(both).then(function(){ say("Link copied. Paste it into a text."); }, sms);
  else sms();
}
document.addEventListener("click", function(e){
  if(e.target.closest && e.target.closest("[data-share]")) shareSuite();
});
function feedbackHref(){
  var body=["", "", "—", "Team: "+TEAM.name,
            "Screen: "+(MORE.from ? Suite.nav.title(MORE.from) : "opened Feedback directly"),
            "Version: "+(MORE.version||"unknown")].join("\n");
  return "mailto:"+FEEDBACK_TO+"?subject="+encodeURIComponent("Suite feedback · "+TEAM.name)+"&body="+encodeURIComponent(body);
}
// The app's version is the worker's: one number, where the shell is cached.
// Asked for as soon as a worker controls the page - and again if one takes
// over later - so Feedback and About both have it (catch-up review 1.4).
function askVersion(){
  if(MORE.version || !navigator.serviceWorker || !navigator.serviceWorker.controller || typeof MessageChannel==="undefined") return;
  var ch=new MessageChannel();
  ch.port1.onmessage=function(e){
    if(e.data && typeof e.data.version==="string"){ MORE.version=e.data.version.replace(/^[a-z]+-/,""); paintMore(); }
  };
  try{ navigator.serviceWorker.controller.postMessage({ type:"version" }, [ch.port2]); }catch(e){}
}
document.addEventListener("change", function(e){
  if(e.target && e.target.name==="appStyle"){
    setAppStyle(e.target.value);
    say(e.target.value==="suite" ? "Suite Style on." : "Team Style on.");
    paintMore();
  }
});
if(navigator.serviceWorker){
  askVersion();
  navigator.serviceWorker.addEventListener("controllerchange", askVersion);
  if(navigator.serviceWorker.ready) navigator.serviceWorker.ready.then(function(){ setTimeout(askVersion, 0); });
}
// What a refresh came to, in one word (David, 2026-12-14: "The app should
// just say updated or not updated and make the decision for what's needed to
// be updated behind the scenes. Partly updated reads as something broke").
// Updated: what the screen in front of the fan shows is fresh. Where the
// screen keeps its own freshness - the "may be outdated" line under the
// header - its verdict decides, so the two can never disagree (Codex, #325:
// Home's headlines, Around's selected rating); elsewhere, the sources the
// screen is about (REFRESH_NEEDS). A source that only feeds another screen
// refreshes quietly; if it misses, that screen says so when the fan gets
// there, not this one.
var REFRESH_NEEDS={
  game: ["schedule", "summary", "scoreboard"],
  outlook: ["fpi", "schedule"],
  stats: ["stats", "players"]
};
function freshSourcesFor(screen){
  try {
    if(screen==="home"){ var g=heroGame(); return homeSources(!!(g && TeamOS.game.underWay(g))); }
    if(screen==="top25") return top25Sources();
    if(screen==="schedule") return scheduleSources();
    if(screen==="news") return newsFreshSources();
    if(screen==="roster"){ var v=Suite.nav.current().view || (rosterViews()[0] || {}).id; return rosterFreshSources(v); }
  } catch(e){ /* a screen not yet drawn: judged by its sources below */ }
  return null;
}
function refreshResult(outcomes, screen){
  var sources=screen ? freshSourcesFor(screen) : null;
  var needs=(sources ? sources.filter(function(x){ return !x.optional; }).map(function(x){ return x.key; })
                     : (REFRESH_NEEDS[screen] || ["team", "schedule"])).concat(["refresh"]);   // "refresh": the refresh itself failed
  var missed=outcomes.some(function(o){
    return needs.indexOf(o.key)>-1 && !(o.outcome==="network" || o.outcome==="current");
  });
  var stale=sources ? TeamOS.freshness.summary(sources, { now:new Date(), online:true }).state!=="fresh" : false;
  var t=new Date().toLocaleTimeString([],{hour:"numeric",minute:"2-digit"});
  if(!missed && !stale) return { ok:true, say:"Data refreshed.", note:"Refreshed at "+t+"." };
  return { ok:false, say:"Couldn\u2019t refresh. Showing the last data this device saw.",
           note:"Couldn\u2019t refresh at "+t+". Showing the last data this device saw." };
}
// The manual refresh. Settings' Refresh Data and a pull down on any screen
// are one action (David, 2026-10-01), so they can never drift apart: either
// one shows as under way on the other, and Settings reports how the last one
// came out, whichever started it. A second ask while one runs joins it.
function manualRefresh(){
  if(MORE.p) return MORE.p;
  MORE.refreshing=true; paintMore();
  // A step that throws while drawing must not leave the refresh running for
  // the rest of the visit, Refresh Data dead and every pull joining it (code
  // review, 2026-11-09): it ends, and says it could not refresh.
  MORE.p=refreshAll(false).catch(function(){ return [{ key:"refresh", outcome:"failed" }]; }).then(function(outcomes){
    // judged by the screen the fan is on when it finishes
    var nav=typeof Suite!=="undefined" && Suite.nav && Suite.nav.current ? Suite.nav.current() : null;
    var r=refreshResult(outcomes, nav ? nav.screen : null);
    if(typeof window!=="undefined") window.__refreshOutcomes=outcomes;   // each source's outcome, for the checks: the words say only updated or not
    MORE.refreshing=false; MORE.p=null; MORE.result=r.note; paintMore();
    return r;
  });
  return MORE.p;
}
document.addEventListener("click", function(e){
  var b=e.target.closest && e.target.closest("[data-refresh]");
  if(!b || MORE.refreshing) return;
  manualRefresh().then(function(r){
    // Back to the button the fan pressed - unless they have moved on.
    var btn=document.querySelector("#screenSettings [data-refresh]"), a=document.activeElement;
    if(btn && !$("screenSettings").hidden && (!a || a===document.body || a===btn)) btn.focus();
    say(r.say);
  });
});
// the outcome back to the pull too, so a refresh that only partly worked or
// failed says so in the gap (it resolved to nothing before: every pull read
// as a success)
Suite.nav.pull(function(){ return manualRefresh().then(function(r){ say(r.say); return r; }); });

/* ---------- Game alerts (W19) ---------- */
// This team's alerts, pushed by the edge API (worker/src/push.js) to this
// device. Nothing is asked of the browser until the fan enables the master switch in
// Settings (notifications brief §3). Whether this device turned them on for
// this team, and its choice of alerts (round 2, §2b), are kept here; the
// Worker keeps the subscription and a copy of the choice.
var ALERTS={ busy:false, note:null, sync:null, chain:Promise.resolve() };
var ALERT_KEY="iw-alerts-"+TEAM.id, ALERT_OPTS_KEY="iw-alert-opts-"+TEAM.id;
// This device has had its one test alert (any team): turning alerts on again
// confirms on screen only (notifications brief §3; David, 2026-11-11).
var ALERT_CONFIRMED_KEY="iw-alerts-confirmed";
function alertsConfirmed(){ try{ return localStorage.getItem(ALERT_CONFIRMED_KEY)==="1"; }catch(e){ return false; } }
// A device that had alerts on for any team before this was kept has had its
// test alert too (Codex, #254). Marked once, at load - before turning alerts
// off could remove the team's "iw-alerts-<team>" flag it is known by.
(function(){
  try{
    if(alertsConfirmed()) return;
    for(var i=0;i<localStorage.length;i++){
      var k=localStorage.key(i);
      if(/^iw-alerts-(?!confirmed$)[a-z0-9-]+$/.test(k||"") && localStorage.getItem(k)==="1"){ localStorage.setItem(ALERT_CONFIRMED_KEY,"1"); return; }
    }
  }catch(e){}
})();
var ALERT_DEFAULTS={ kickoff:true, final:true, delays:true, scoring:"off", quarters:false, halftime:false, close:false, timeset:false, cfp:false,
                     selection:true, postseason:true, nopost:false };
// Kinds of alert added after a fan may already have chosen: a choice saved
// before one existed has it off until the fan turns it on (the noise rule,
// brief §3), whatever a fan choosing now starts with. The postseason events
// (brief §1; David, 2026-10-20) - the Worker reads a missing one as off too.
var ALERTS_ADDED_LATER={ selection:true, postseason:true, nopost:true };
// Quick picks set the switches, then step aside (§2b): one shows as chosen
// only while every switch matches it. Final only keeps delays, because a
// postponed game has no final. Kickoff time set is about the schedule, not
// the game: only Everything includes it (notifications brief §2b, 12). So
// are the CFP rankings, about the season (brief §1 postseason events).
var ALERT_PICKS={
  everything:{ kickoff:true, final:true, delays:true, scoring:"all", quarters:true, halftime:true, close:true, timeset:true, cfp:true,
               selection:true, postseason:true, nopost:true },
  key:{ kickoff:true, final:true, delays:true, scoring:"off", quarters:false, halftime:true, close:true, timeset:false, cfp:false,
        selection:true, postseason:true, nopost:false },
  final:{ kickoff:false, final:true, delays:true, scoring:"off", quarters:false, halftime:false, close:false, timeset:false, cfp:false,
          selection:false, postseason:false, nopost:false } };
function alertOpts(){
  var o={}, saved=null;
  try{ saved=JSON.parse(localStorage.getItem(ALERT_OPTS_KEY)||"null"); }catch(e){}
  // Alerts turned on before there were choices: what that device has had
  // all along - kickoff, final, and word of a postponement - with the new
  // in-game Delays off until the fan turns them on (the noise rule; Codex,
  // #116). `outcomes` keeps the postponement alerts it already had.
  var base=!saved && alertsOnHere() ? Object.assign({}, ALERT_DEFAULTS, { delays:false, outcomes:true }) : ALERT_DEFAULTS;
  var chosenBefore=!!saved || alertsOnHere();
  Object.keys(ALERT_DEFAULTS).forEach(function(k){
    o[k]=saved && saved[k]!=null ? saved[k] : chosenBefore && ALERTS_ADDED_LATER[k] ? false : base[k];
  });
  if((saved ? saved.outcomes : base.outcomes)===true) o.outcomes=true;
  if(["off","mine","all"].indexOf(o.scoring)<0) o.scoring="off";
  return o;
}
function saveAlertOpts(o){ try{ localStorage.setItem(ALERT_OPTS_KEY, JSON.stringify(o)); }catch(e){} }
function alertsAnyOn(o){ return o.kickoff||o.final||o.delays||o.quarters||o.halftime||o.close||o.timeset||o.cfp||o.selection||o.postseason||o.nopost||o.scoring!=="off"; }
function alertPick(o){
  return Object.keys(ALERT_PICKS).filter(function(k){
    var p=ALERT_PICKS[k]; return Object.keys(p).every(function(x){ return p[x]===o[x]; });
  })[0]||null;
}
function alertSupport(){
  var ios=/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1);
  var installed=navigator.standalone===true || (window.matchMedia && matchMedia("(display-mode: standalone)").matches);
  if(!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
    return ios && !installed ? "install" : "unsupported";      // iOS offers push only to an installed app
  return "ok";
}
function alertsOnHere(){ try{ return localStorage.getItem(ALERT_KEY)==="1"; }catch(e){ return false; } }
function alertsModel(){
  var support=alertSupport(), granted=support==="ok" && Notification.permission==="granted";
  // On only while this device can still get them: permission taken back in
  // the device's settings reads Off, not a promise nothing will keep.
  var opts=alertOpts();
  return { support:support, on:granted && alertsOnHere(), busy:ALERTS.busy, note:ALERTS.note,
           denied: support==="ok" && Notification.permission==="denied", opts:opts, pick:alertPick(opts) };
}
// A subscription the browser has dropped on its own (iOS can, even while
// the installed app sits suspended) is not on: checked at start, each time
// Settings is shown and each time the app comes back (Codex, PR #103).
function alertsRecheck(){
  if(!alertsOnHere() || alertSupport()!=="ok" || ALERTS.busy || !navigator.serviceWorker.ready) return;
  navigator.serviceWorker.ready.then(function(reg){ return reg.pushManager.getSubscription(); }).then(function(sub){
    if(!sub && !ALERTS.busy){ try{ localStorage.removeItem(ALERT_KEY); }catch(e){} paintMore(); }
  }).catch(function(){});
}
alertsRecheck();
document.addEventListener("visibilitychange", function(){ if(!document.hidden) alertsRecheck(); });
window.addEventListener("hashchange", function(){ if(Suite.nav.current().screen==="settings") alertsRecheck(); });
function keyBytes(b64){
  var s=atob(b64.replace(/-/g,"+").replace(/_/g,"/")+"===".slice((b64.length+3)%4)), out=new Uint8Array(s.length);
  for(var i=0;i<s.length;i++) out[i]=s.charCodeAt(i);
  return out;
}
function sameKey(sub, key){
  var k=sub && sub.options && sub.options.applicationServerKey;
  if(!k) return true;                                    // the browser does not say: keep it
  var a=new Uint8Array(k);
  return a.length===key.length && a.every(function(v,i){ return v===key[i]; });
}
function postEdge(path, body){
  return fetch(EDGE+path, { method:"POST", headers:{ "content-type":"application/json" }, body:JSON.stringify(body) })
    .then(function(r){ return r.json().catch(function(){ return {}; }).then(function(b){ return { status:r.status, body:b }; }); });
}
function alertsDone(note, on){
  if(on!=null){ try{ on ? localStorage.setItem(ALERT_KEY,"1") : localStorage.removeItem(ALERT_KEY); }catch(e){} }
  ALERTS.busy=false; ALERTS.note=note; paintMore(); say(note);
  var btn=document.querySelector("#screenSettings [data-alerts]");
  if(btn && !$("screenSettings").hidden) btn.focus();
}
function alertsTurnOn(){
  ALERTS.busy=true; ALERTS.note=null; paintMore();
  // First thing in the tap: iOS grants permission only from the tap itself.
  var asked=Notification.requestPermission();
  Promise.resolve(asked).then(function(perm){
    if(perm!=="granted") throw { why:"denied" };
    return Promise.all([navigator.serviceWorker.ready, fetch(EDGE+"/v1/push/key").then(function(r){ return r.json(); })]);
  }).then(function(x){
    var reg=x[0], key=keyBytes(x[1].key);
    return reg.pushManager.getSubscription().then(function(old){
      // A subscription made with another key cannot be reused: replace it.
      if(old && !sameKey(old, key)) return old.unsubscribe().then(function(){ return null; });
      return old;
    }).then(function(old){ return old || reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:key }); });
  }).then(function(sub){
    // Turning on with nothing chosen starts from the defaults again.
    // Kept here now, so this device is never mistaken for one from before
    // there were choices.
    var o=alertOpts(); if(!alertsAnyOn(o)) o=Object.assign({}, ALERT_DEFAULTS);
    saveAlertOpts(o);
    return postEdge("/v1/push/subscribe", { subscription:sub.toJSON(), team:alertTeam(), options:o, confirm:!alertsConfirmed() });
  }).then(function(r){
    if(r.status!==200) throw { why:"server" };
    var c=r.body.confirmation;
    if(c==="sent"){ try{ localStorage.setItem(ALERT_CONFIRMED_KEY,"1"); }catch(e){} }
    alertsDone(c==="sent" ? "Game alerts are on. A test alert is on its way."
             : c==="updated" || c==="quiet" ? "Game alerts are on."
             : "Game alerts are on, but the test alert didn’t go through. Try switching alerts off, then on.", true);
  }).catch(function(e){
    alertsDone(e && e.why==="denied" ? "Notifications weren’t allowed, so game alerts are off."
                                     : "Couldn’t turn on game alerts. Check your connection and try again.", false);
  });
}
function alertsTurnOff(why){
  ALERTS.busy=true; ALERTS.note=null; paintMore();
  // A choice not yet sent is dropped, and one already on its way is let
  // finish first, so it can never sign the device up again after this
  // (Codex, #116).
  clearTimeout(ALERTS.sync); ALERTS.sync=null;
  ALERTS.chain.catch(function(){}).then(function(){ return navigator.serviceWorker.ready; })
  .then(function(reg){ return reg.pushManager.getSubscription(); }).then(function(sub){
    if(!sub) return { status:200 };
    return postEdge("/v1/push/unsubscribe", { endpoint:sub.endpoint, team:{ id:String(TEAM_CONFIG.sources.espn.teamId) } });
  }).then(function(r){
    if(r.status!==200) throw new Error("server");
    alertsDone(typeof why==="string" ? why : "Game alerts are off.", false);
  }).catch(function(){
    alertsDone("Couldn’t turn off game alerts. Check your connection and try again.", null);
  });
}
document.addEventListener("change", function(e){
  var b=e.target;
  if(!b || !b.matches || !b.matches("#screenSettings input[data-alerts]")) return;
  // Keep the confirmed state while a request is pending. aria-disabled
  // preserves focus, so a repeated tap must also restore the native switch.
  if(ALERTS.busy || alertSupport()!=="ok"){ b.checked=alertsModel().on; return; }
  if(b.checked) alertsTurnOn(); else alertsTurnOff();
});
function alertTeam(){ return { id:String(TEAM_CONFIG.sources.espn.teamId), name:TEAM.name }; }
// A change of choice: kept here at once, sent to the Worker a moment later
// (one request for a run of taps), and said when it is saved. Everything
// switched off is alerts off (§2b), and the screen says so.
function alertsChoose(o){
  saveAlertOpts(o);
  if(!alertsAnyOn(o)){
    clearTimeout(ALERTS.sync); ALERTS.sync=null;
    alertsTurnOff("No alerts selected, so Game Alerts are off.");
    return;
  }
  ALERTS.note=null; paintMore();
  clearTimeout(ALERTS.sync);
  ALERTS.sync=setTimeout(function(){
    ALERTS.sync=null;
    if(ALERTS.busy || !alertsOnHere()) return;             // turned off meanwhile: nothing to save
    // One save at a time, in order, and Turn Off waits for all of them, so
    // an older save can never arrive after the unsubscribe (Codex, #116).
    var saving=ALERTS.chain=ALERTS.chain.catch(function(){}).then(function(){
      if(ALERTS.busy || !alertsOnHere()) return { skipped:true };
      return navigator.serviceWorker.ready.then(function(reg){ return reg.pushManager.getSubscription(); }).then(function(sub){
        if(!sub) throw new Error("gone");
        return postEdge("/v1/push/subscribe", { subscription:sub.toJSON(), team:alertTeam(), options:alertOpts() });
      });
    });
    saving.then(function(r){
      if(r && r.skipped) return;
      if(ALERTS.busy || !alertsOnHere()) return;           // the fan has turned them off since: say nothing
      if(r.status!==200) throw new Error("server");
      ALERTS.note="Saved. "+alertsSummary(alertOpts()); paintMore(); say(ALERTS.note);
    }).catch(function(){
      if(ALERTS.busy || !alertsOnHere()) return;
      ALERTS.note="Couldn’t save your choice. Check your connection and change it again."; paintMore(); say(ALERTS.note);
    });
  }, 600);
}
function alertsSummary(o){
  var n=["kickoff","final","delays","quarters","halftime","close","timeset","cfp","selection","postseason","nopost"].filter(function(k){ return o[k]; }).length+(o.scoring!=="off"?1:0);
  return n+(n===1?" kind of alert":" kinds of alerts")+" on.";
}
document.addEventListener("change", function(e){
  var t=e.target; if(!t || !t.closest || !t.closest("#screenSettings .al-opts")) return;
  var o=alertOpts();
  if(t.getAttribute("data-alert-opt")){
    o[t.getAttribute("data-alert-opt")]=!!t.checked;
    // Delays & postponements off means postponements too, for a device
    // that kept them from before there were choices (Codex, #116).
    if(t.getAttribute("data-alert-opt")==="delays") delete o.outcomes;
  }
  else if(t.name==="alertScoring") o.scoring=t.value;
  else return;
  alertsChoose(o);
});
document.addEventListener("click", function(e){
  var b=e.target.closest && e.target.closest("[data-alert-pick]");
  if(!b || ALERTS.busy) return;
  var p=ALERT_PICKS[b.getAttribute("data-alert-pick")]; if(!p) return;
  alertsChoose(Object.assign({}, p));
});

// How long data may sit before a silent refresh: on return to a tab that was
// hidden this long, and on a timer while it stays visible. Ten minutes either
// way (David, 2026-11-02: news early): the data behind it refreshes every 30
// minutes, and half an hour on top of that left an open app up to an hour
// behind.
var FRESH={ at:Date.now(), hiddenAt:null, afterHidden:10*60e3, whileVisible:10*60e3 };
document.addEventListener("visibilitychange", function(){
  if(document.hidden){ FRESH.hiddenAt=Date.now(); return; }
  var away=FRESH.hiddenAt ? Date.now()-FRESH.hiddenAt : 0;
  FRESH.hiddenAt=null;
  if(away>FRESH.afterHidden || Date.now()-FRESH.at>FRESH.whileVisible) refreshAll(true);
});
// Kickoff has come and gone but our snapshot still calls the game upcoming.
// Nothing else would notice for up to half an hour: startAuto() only runs
// after a fetch, and without a fetch there is no fetch. So look - every
// minute for the first ten minutes past kickoff, when the game is most
// likely starting, then every five while a delay drags on (a weather hold
// can be hours: a minute's poll for all of it is wasted requests, W10), and
// after eight hours stop: the half-hour refresh covers a game that never
// started. Pure, so pollcheck can ask it.
var LATE_KICKOFF={ at:0 };
function lateKickoffDue(next, now, lastAt){
  if(!next || next.state!=="pre" || !next.timeSet) return false;
  var past=now-new Date(next.date).getTime();
  if(!(past>=0) || past>8*3600e3) return false;
  var every=past<10*60e3 ? 60e3 : 5*60e3;
  return now-lastAt >= every-1000;                 // a tick's jitter never skips a turn
}
setInterval(function(){
  if(document.hidden) return;
  // The Playoff view keeps its own board fresh while it is open: a minute
  // while a playoff game is on, half an hour otherwise (loadBracket decides;
  // Codex, #310: it was read only on entering the view).
  if(!$("screenTop25").hidden && Suite.nav.current().view==="playoff") loadBracket();
  if(somethingLive()) return;                      // the live poller is already refreshing

  if(lateKickoffDue(S.next, Date.now(), LATE_KICKOFF.at)){
    LATE_KICKOFF.at=Date.now();
    refreshSchedule(false);
    return;
  }
  // Reading the Top 25 while the league starts playing: the same blind spot,
  // one endpoint over.
  if(!$("screenTop25").hidden && Date.now()-SB.at > 60000){
    getScoreboard(0).then(paintTop25).catch(function(){});
    return;
  }
  if(Date.now()-FRESH.at>FRESH.whileVisible) refreshAll(true);
}, 60e3);

// Roster's views follow what this team has (TeamOS.roster.views): a team
// without a depth chart or an availability report has no empty tabs.
Suite.nav.setViews("roster", rosterViews());
var PLACE=placeToRestore();
if(PLACE && PLACE.hash && PLACE.hash!==location.hash) history.replaceState(history.state, "", location.pathname+location.search+PLACE.hash);
Suite.nav.start();
load();
liftLaunchWhenReady();
restorePlace(PLACE);

// The launch screen (index.html; David 2026-10-01: "about 3 seconds and
// clean") lifts when two things are true. Its animation has played - MIN
// from when this launch began, which an update's reload carries over - and
// the screen the fan opened is complete: Home has the season (or says it
// could not load it), no request has been out for QUIET ms (the schedule,
// rank, odds, news, weather and line all answered or failed), and every
// image in view has loaded or failed. So nothing fills in once it lifts.
// Never later than MAX: a slow network shows what it has. Reduced motion
// has no animation to wait for, so its minimum is short; so does a later
// open the same day, whose wordmark is drawn from the start (index.html). While an update is
// installing it holds too (UPDATING), up to UPD_MAX - an update comes once a
// release, and its reload is only ever done under the launch: an install
// slower than that lifts the launch and the page is not reloaded under the
// fan, the new version coming on the next open (David, 2026-11-25: the
// launch "flashes or hangs"; this wait was 10 seconds) -
// and keeps its start time, so the reloaded page carries on this launch
// rather than playing a second one; a page reloaded late in the launch still
// gets OWN ms to finish its screen.
function liftLaunchWhenReady(){
  var el=$("launch"); if(!el) return;
  if(document.documentElement.hasAttribute("data-launched")){
    el.parentNode.removeChild(el);
    try{ sessionStorage.removeItem("suite-launch-at"); }catch(e){}
    return;
  }
  // From here this decides when it lifts; the inline 7-second lift is only
  // for an app.js that never runs, and must not cut an update's wait short.
  el.style.animation="none";
  var reduce=window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var short=document.documentElement.getAttribute("data-launch")==="short";
  var start=Date.now(), at=Math.min(window.SUITE_LAUNCH_AT||start, start), MIN=reduce?600:short?800:2600, MAX=6000, UPD_MAX=5000, OWN=3000, QUIET=300;
  var cap=Math.max(at+MAX, start+OWN);
  function screen(){ return document.querySelector("#main > div:not([hidden])"); }
  function inView(img){
    var r=img.getBoundingClientRect();
    return r.width>0 && r.height>0 && r.bottom>0 && r.top<innerHeight && r.right>0 && r.left<innerWidth;
  }
  function ready(){
    var sc=screen(); if(!sc || !sc.firstChild) return false;
    if(sc.id==="screenHome" && !S.games && !SC.failed) return false;
    if(UPDATING || CHECKING) return false;
    if(NET.busy>0 || Date.now()-NET.quietSince<QUIET) return false;
    return Array.prototype.every.call(sc.querySelectorAll("img"), function(i){ return !inView(i) || i.complete; });
  }
  (function tick(){
    var age=Date.now()-at;
    var limit=UPDATING || CHECKING ? Math.max(cap, at+UPD_MAX) : cap;
    if(Date.now()>=limit || (age>=MIN && ready())){
      el.classList.add("done");
      // Lifting while an update installs: its reload is still to come, and
      // must not play the launch a second time over a page already seen.
      try{ sessionStorage.removeItem("suite-launch-at"); }catch(e){}
      if(UPDATING || CHECKING) liftedMarker(true);
      setTimeout(function(){ if(el.parentNode) el.parentNode.removeChild(el); }, 500);
      return;
    }
    setTimeout(tick, 50);
  })();
}
})();
