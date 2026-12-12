#!/usr/bin/env python3
"""A team's depth chart from its own weekly game notes (F4a), for the
programs that publish the chart as a page of their notes rather than on a
media index of their own (Notre Dame's: official_depth.py).

Run through official_depth.py, which hands over to this when the team
declares `sources.official.depthNotes` (its game notes page) instead of a
`depthChartIndex`:

    python3 tools/producers/official_depth.py --team alabama --season 2026

What it does, each run:

  1. reads the declared notes page (its links, and the data a script-drawn
     page keeps them in) for this season's pregame notes and depth chart
     documents on the school's own site - never postgame notes, quotes, box
     scores or stats;
  2. in each document it has not read before, newest first (all of them on
     the first run, so the season's history starts whole), finds the page
     that is the team's depth chart - a page that says "depth chart" or
     "two-deep", has many lines that start with a position, and, where a
     document carries both teams' charts, names this team;
  3. reads it with twodeep.parse_chart and names the game: from the page's
     own heading ("DEPTH CHART AT ALABAMA"), else from the team's schedule
     (the first game after the document's date);
  4. writes the latest chart, the season's history with each week's changes,
     and the season's archive - in the same shape as Notre Dame's, so the app
     reads one format.

If no chart reads, it changes nothing and exits non-zero: the last good
files stay and the failure is loud.
"""
import html
import io
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from urllib.parse import urljoin, urlparse

import teamconfig
import twodeep
from official_depth import MIN_PLAYERS, fetch, load, log, pdf_url, request, write_if_changed

ANCHOR = re.compile(r'<a\b[^>]*\bhref="([^"]+)"[^>]*>(.*?)</a>', re.S | re.I)
DATA_PAIR = re.compile(r'"((?:https?://|/)[^"\s]{6,300}?)"\s*,\s*"([^"]{3,80})"|"title"\s*:\s*"([^"]{3,80})"\s*,\s*"url"\s*:\s*"([^"]{6,300})"')
DATED = re.compile(r"/(\d{4})/(\d{1,2})/(\d{1,2})/")
WANT = re.compile(r"notes|depth|two[\s-]*deep|2[\s-]*deep", re.I)
SKIP = re.compile(r"post[\s-]*game|quotes|box\s*score|final\s*book|stats|results|recap|opponent|\bopp\b|release|media guide|record book", re.I)
POS = re.compile(r"^(?:-or-\s+|or\s+)?(?:QB|RB|TB|FB|HB|WR|TE|LT|LG|C|RG|RT|OT|OG|DE|DT|NT|NG|DL|EDGE|OLB|ILB|MLB|LB|WLB|SLB|MIKE|WILL|SAM|STAR|NB|CB|FS|SS|S|PK|K|P|LS|SN|KR|PR|X|Y|Z|H|F|SLOT|BANDIT|WOLF|BUCK|JACK|SPUR|HUSKY|STINGER|DOG|END|ROV)\b", re.I)
HEADING_GAME = re.compile(r"\bDEPTH CHART\b[^\n]*?\b(VS\.?|AT)\s+([A-Z][A-Za-z.&' -]{2,40})", re.I)
ESPN_ROSTER = "https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/%s/roster"
ESPN_SCHEDULE = "https://site.api.espn.com/apis/site/v2/sports/football/college-football/teams/%s/schedule?season=%s"


def unescape_js(page):
    for a, b in (("\\u002F", "/"), ("\\u003C", "<"), ("\\u003E", ">"), ("\\u0026", "&"), ('\\"', '"'), ("\\/", "/")):
        page = page.replace(a, b)
    return page


def documents(url, season, today):
    """This season's pregame notes and depth chart documents on the school's
    own site, oldest first: [(day or "", label, url)]."""
    data, final, _ = fetch(url, 4_000_000)
    page = unescape_js(data.decode("utf-8", "replace"))
    own = urlparse(final).netloc.split(".")[-2]
    found = []
    for m in ANCHOR.finditer(page):
        aria = re.search(r'aria-label="([^"]+)"', m.group(0).split(">", 1)[0])
        label = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", m.group(2)))).strip()
        found.append((m.group(1), label + " " + (aria.group(1) if aria else "")))
    for m in DATA_PAIR.finditer(page):
        found.append((m.group(1), m.group(2)) if m.group(1) else (m.group(4), m.group(3)))
    out, seen = [], set()
    for href, label in found:
        text = label + " " + href
        if not WANT.search(text) or SKIP.search(text):
            continue
        if not (re.search(r"\.pdf(?:$|\?)", href, re.I) or "/documents/" in href):
            continue
        u = urljoin(final, html.unescape(href))
        if own not in u or u in seen:
            continue
        seen.add(u)
        d = DATED.search(u)
        day = "%s-%02d-%02d" % (d.group(1), int(d.group(2)), int(d.group(3))) if d else ""
        if day and not ("%s-07-01" % season <= day <= today):
            continue
        out.append((day, label.strip()[:60], u))
    dated = sorted(x for x in out if x[0])
    return dated + [x for x in out if not x[0]]          # undated: as listed, after the dated


def chart_text(doc, names):
    """(pdf url, the text of the team's depth chart page) in one document,
    or None. Where a document carries more than one chart page (both teams'),
    the one whose top names this team."""
    from pypdf import PdfReader
    pdf = doc if re.search(r"\.pdf(?:$|\?)", doc, re.I) else pdf_url(doc)
    data, final, _ = fetch(pdf)
    if data[:5] != b"%PDF-":
        pdf = pdf_url(doc)
        data, final, _ = fetch(pdf)
        if data[:5] != b"%PDF-":
            return None
    pages = []
    for p in PdfReader(io.BytesIO(data)).pages:
        text = p.extract_text() or ""
        if not re.search(r"depth\s*chart|two[\s-]*deep", text, re.I):
            continue
        lines = [x.strip() for x in text.splitlines() if x.strip()]
        # rows that start with a position, or - where the position is a
        # heading over its rows (Colorado, Liberty, UL Monroe, Wyoming) - a
        # page the reader finds a whole chart on
        if sum(1 for x in lines if POS.match(x)) >= 12 or twodeep.count_players(twodeep.parse_chart(text)["units"]) >= MIN_PLAYERS:
            pages.append(text)
    if not pages:
        return None
    ours = [t for t in pages if any(n and re.search(r"\b" + re.escape(n) + r"\b", t[:400], re.I) for n in names)]
    if len(pages) > 1 and not ours:
        return None                       # charts, but none says whose
    return final, (ours or pages)[0]


def schedule(team_id, season):
    """The team's games, its bowl or Playoff games too: [(day, "vs Auburn"
    / "at Auburn")], from ESPN."""
    events = []
    for kind in ("2", "3"):            # the regular season, then the postseason
        try:
            with urllib.request.urlopen(request(ESPN_SCHEDULE % (team_id, season) + "&seasontype=" + kind), timeout=30) as r:
                events += json.loads(r.read().decode("utf-8", "replace")).get("events") or []
        except Exception as e:  # noqa: BLE001
            log("  schedule (season type %s) not read: %s" % (kind, str(e)[:80]))
    out = []
    for ev in events:
        comp = (ev.get("competitions") or [{}])[0]
        us = next((c for c in comp.get("competitors") or [] if str(c.get("id")) == str(team_id)), None)
        them = next((c for c in comp.get("competitors") or [] if str(c.get("id")) != str(team_id)), None)
        if not us or not them:
            continue
        name = (them.get("team") or {}).get("location") or (them.get("team") or {}).get("displayName") or ""
        where = "at" if us.get("homeAway") == "away" and not comp.get("neutralSite") else "vs"
        out.append(((ev.get("date") or "")[:10], "%s %s" % (where, name)))
    return sorted(out)


def fold(name):
    """A name to compare: lower case, letters only, no Jr./II/III."""
    n = re.sub(r"\b(?:jr|sr|ii|iii|iv)\b\.?", "", (name or "").lower())
    return re.sub(r"[^a-z]", "", n)


def roster(team_id):
    """Every name on the team's ESPN roster: {folded: as ESPN writes it};
    empty when unread."""
    try:
        with urllib.request.urlopen(request(ESPN_ROSTER % team_id), timeout=30) as r:
            d = json.loads(r.read().decode("utf-8", "replace"))
    except Exception as e:  # noqa: BLE001
        log("  roster not read:", str(e)[:80])
        return {}
    out = {}
    for g in d.get("athletes") or []:
        for a in g.get("items") or []:
            n = a.get("fullName") or a.get("displayName")
            if n:
                out[fold(n)] = n
    return out


def repair(units, names):
    """Names a PDF's letter spacing broke apart ("J on Monteiro", "Ra shawn
    Cunningham") or a stray word broke into ("Gideon ESPN Lampron"), as the
    roster writes them, where the letters match one name on it exactly."""
    fixed = 0
    for u in units:
        for s in u["slots"]:
            for lv in s["levels"]:
                for p in lv["players"]:
                    f = fold(p["name"])
                    if f in names and names[f] != p["name"] and " " in p["name"]:
                        p["name"], fixed = names[f], fixed + 1
                    elif f not in names:
                        bare = fold(" ".join(w for w in p["name"].split() if not (len(w) > 2 and w.isupper())))
                        if bare in names:
                            p["name"], fixed = names[bare], fixed + 1
                        else:
                            # not on the roster (a walk-on, a freshman ESPN
                            # lacks): a capital and a letter or two split off
                            # the rest of its word ("Z eke", "Br enton") joined
                            joined = re.sub(r"\b([A-Z][a-z]?) ([a-z]{2,})\b", r"\1\2", p["name"])
                            if joined != p["name"]:
                                p["name"], fixed = joined, fixed + 1
    return fixed


def ours(units, names):
    """The share of a chart's players on the team's roster: a school's site
    carries its opponents' notes too, and their charts are someone else's."""
    ps = {fold(p["name"]) for u in units for s in u["slots"] for lv in s["levels"] for p in lv["players"]}
    return len(ps & set(names)) / float(len(ps) or 1)


SPLIT = re.compile(r"\b[A-Z][a-z]* [a-z]")


def reconcile(charts):
    """A name still split in one chart ("Chris tian Williams") takes the
    spelling the same player has, whole, in another chart of the season - so
    the history never counts one player as two (Codex, #323). Returns how
    many it put back."""
    good = {}
    for c in charts:
        for u in c["units"]:
            for s in u["slots"]:
                for lv in s["levels"]:
                    for p in lv["players"]:
                        if not SPLIT.search(p["name"]):
                            good.setdefault(fold(p["name"]), p["name"])
    fixed = 0
    for c in charts:
        for u in c["units"]:
            for s in u["slots"]:
                for lv in s["levels"]:
                    for p in lv["players"]:
                        if SPLIT.search(p["name"]) and good.get(fold(p["name"])):
                            p["name"], fixed = good[fold(p["name"])], fixed + 1
    return fixed


def game_of(text, day, games, us):
    """The game a chart is for: its own heading (in the schedule's spelling
    where the schedule has that opponent), else the first game on the
    schedule after the document's date."""
    m = HEADING_GAME.search(text[:600])
    if m:
        who = re.sub(r"\s+", " ", m.group(2)).strip(" .")
        if any(n and fold(n) == fold(who) for n in us):
            return None                                   # a chart "at <us>" is the opponent's
        g = next((x for x in games if fold(x[1].split(" ", 1)[1]) == fold(who)), None)
        if g:
            return g[1]
        return ("at " if m.group(1).upper() == "AT" else "vs ") + who.title()
    if day:
        nxt = next((g for g in games if g[0] >= day), None)
        if nxt:
            return nxt[1]
    return None


def main(args):
    cfg = teamconfig.load(args.team)
    off = (cfg.get("sources") or {}).get("official") or {}
    page, label = off.get("depthNotes"), off.get("depthChartLabel") or ""
    dsnap = teamconfig.snapshot(cfg, "depth")
    if not page or not dsnap or not dsnap.get("history"):
        sys.exit("teams/%s.js declares no depthNotes page with a depth snapshot and history" % args.team)
    DEPTH, DHIST = dsnap["file"], dsnap["history"]
    ARCHIVE = re.sub(r"\.json$", "-%s.json" % args.season, DHIST)
    now = datetime.now(timezone.utc)
    stamp, today = now.isoformat(), now.strftime("%Y-%m-%d")
    team = cfg.get("team") or {}
    # what the team's own chart page calls it: its name and its nickname
    # (teams/index.js), to tell its chart from an opponent's
    reg = open(teamconfig.path("teams/index.js"), encoding="utf-8").read()
    nick = re.search(r'id:\s*"%s".*?nick:\s*"([^"]*)"' % re.escape(args.team), reg, re.S)
    names_us = [x for x in (team.get("name"), team.get("abbreviation"), nick.group(1) if nick else None) if x and len(x) > 2]

    old_depth = load(DEPTH, None)
    old_hist = load(DHIST, {"snapshots": []})
    if old_hist.get("season") not in (None, int(args.season)):
        old_hist = {"snapshots": []}                 # a new season starts its own history
    known = {s.get("pdf") or s.get("sourceUrl"): s for s in old_hist.get("snapshots", []) if s.get("schema") == 2}
    espn_id = ((cfg.get("sources") or {}).get("espn") or {}).get("teamId")
    games = schedule(espn_id, args.season)
    names = roster(espn_id)

    docs = documents(page, args.season, today)
    log("notes depth: %d documents this season on %s" % (len(docs), page))
    charts, tried = [], 0
    for day, doc_label, url in docs:
        prev = next((s for s in known.values() if s.get("sourceUrl") == url), None)
        if prev is not None:
            charts.append(prev)
            continue
        tried += 1
        try:
            got = chart_text(url, names_us)
        except Exception as e:  # noqa: BLE001
            log("  %s: not read (%s)" % (url.rsplit("/", 1)[-1][:60], str(e)[:80]))
            continue
        if not got:
            continue
        pdf, text = got
        parsed = twodeep.parse_chart(text)
        if names:
            n_fixed = repair(parsed["units"], names)
            if n_fixed:
                log("  %d names put back together from the roster" % n_fixed)
        share = ours(parsed["units"], names) if names else 1.0
        # an opponent's chart shares no one with the roster (0%); a team's
        # own runs well above a quarter even where ESPN's roster lags the
        # program's (Navy's: 46-60%)
        if share < 0.25:
            log("  %s: a chart, but only %d%% of it is on the team's roster - another team's" % (url.rsplit("/", 1)[-1][:60], share * 100))
            continue
        units = {u["unit"]: u for u in parsed["units"]}
        n = twodeep.count_players(parsed["units"])
        if n < MIN_PLAYERS or len((units.get("Offense") or {}).get("slots", [])) < 11 or len((units.get("Defense") or {}).get("slots", [])) < 11:
            log("  %s: a chart page, but only %d players / too few spots read" % (url.rsplit("/", 1)[-1][:60], n))
            continue
        game = game_of(text, day, games, names_us)
        if game is None and HEADING_GAME.search(text[:600]):
            log("  %s: the opponent's chart (its heading names us)" % url.rsplit("/", 1)[-1][:60])
            continue
        game = game or doc_label or "Week of " + (day or today)
        log("  %s: %s, %d players" % (day or "undated", game, n))
        charts.append({"schema": 2, "team": args.team, "capability": "depth", "tier": "official",
                       "sourceUrl": url, "pdf": pdf, "sourceLabel": label, "publishedAt": day or None,
                       "title": "Depth chart - " + game, "game": game, "fetchedAt": stamp,
                       "units": parsed["units"], "battles": twodeep.battles(parsed["units"])})
    # a week already recorded stays, even if the school took its document down
    have = {c["sourceUrl"] for c in charts}
    charts += [s for s in known.values() if s.get("sourceUrl") not in have]
    charts.sort(key=lambda c: (c.get("publishedAt") or "9999", c.get("fetchedAt") or ""))
    if not charts:
        sys.exit("no depth chart read from %s (%d documents tried) - leaving files alone" % (page, tried))

    # one chart per game: a later document for the same game replaces it
    by_game = {}
    for c in charts:
        by_game[c["game"]] = c
    charts = [c for c in charts if by_game[c["game"]] is c]
    n_fixed = reconcile(charts)
    if n_fixed:
        log("  %d split names given the spelling they have elsewhere in the season" % n_fixed)
    for c in charts:
        c["battles"] = twodeep.battles(c["units"])
    for i, c in enumerate(charts):
        c["changes"] = twodeep.diff(c["units"], charts[i - 1]["units"] if i else None)

    hist = {"schema": 2, "team": args.team, "season": int(args.season), "updated": stamp, "snapshots": charts}
    wrote = []
    if write_if_changed(DEPTH, charts[-1], old_depth):
        wrote.append(DEPTH)
    if write_if_changed(DHIST, hist, old_hist):
        wrote.append(DHIST)
    if write_if_changed(ARCHIVE, hist, load(ARCHIVE, None)):
        wrote.append(ARCHIVE)
    log("charts:", len(charts), "| latest:", charts[-1]["title"], "|", twodeep.count_players(charts[-1]["units"]), "players")
    log("wrote:", ", ".join(wrote) if wrote else "nothing - no change")
