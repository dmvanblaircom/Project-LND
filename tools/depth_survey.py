#!/usr/bin/env python3
"""Where does each program publish its depth chart? (F4a, David 2026-12-11:
"let's queue up finding a depth chart source for each team".)

    python3 tools/depth_survey.py [--teams a,b,c] [--workers 8]

Run from the production runner's network (school sites and ESPN are not
reachable from Claude's sessions). For each team in teams/:

  1. ESPN's core API depth chart for the team (sports.core.api.espn.com
     .../teams/{id}/depthcharts): its status and how many positions and
     players it lists. ESPN is the app's own source for everything else, so
     one adapter would cover every team, if it carries college charts.
  2. A depth chart page on the school's own site: the links labelled
     "depth chart" (or "two-deep") on its football page, roster page and
     game-notes page.
  3. The newest game notes document (the same pick as tools/notes_survey.py):
     whether one of its pages is a depth chart (a page that says DEPTH or
     TWO-DEEP and has many lines that start with a position), which page,
     how many such lines, and its first few lines.

Prints a block per team and a one-line-per-team table at the end. Prints a
few lines of a chart, never a whole document; stores and commits nothing.
"""
import argparse
import html
import io
import json
import os
import re
import sys
import traceback
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin, urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "producers"))
sys.path.insert(0, HERE)
import teamconfig  # noqa: E402
from official_depth import fetch, pdf_url, request  # noqa: E402
import notes_survey as ns  # noqa: E402

CHART_EXTRA, NOTES_SEEN, EXTRACTED = {}, {}, {}
EXTRACT = False
ANCHOR = re.compile(r'<a\b[^>]*\bhref="([^"]+)"[^>]*>(.*?)</a>', re.S | re.I)
DEPTH_LINK = re.compile(r"depth[\s_-]*chart|depthchart|two[\s-]*deep", re.I)
POS = re.compile(r"^(?:QB|RB|TB|FB|HB|WR|XWR|ZWR|SWR|TE|Y|LT|LG|C|RG|RT|OT|OG|OL|DE|DT|NT|NG|DL|EDGE|JACK|BUCK|STAR|SPUR|OLB|ILB|MLB|LB|WLB|SLB|MLB|MIKE|WILL|SAM|NICKEL|NB|NKL|CB|LCB|RCB|BC|FS|SS|S|ROV|PK|K|P|LS|SN|KR|PR|KO|H|HOLD|X|Z|SLOT)\b[\s.:/-]", re.I)
ESPN_DEPTH = ["https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/seasons/%(season)d/teams/%(id)s/depthcharts",
              "https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/teams/%(id)s/depthcharts",
              "https://site.web.api.espn.com/apis/site/v2/sports/football/college-football/teams/%(id)s/depthcharts"]


def get_json(url):
    with urllib.request.urlopen(request(url), timeout=30) as r:
        return json.loads(r.read(3_000_000).decode("utf-8", "replace"))


def espn(team_id, season):
    """ESPN's depth chart for the team: (status, positions, players, groups)."""
    tried = []
    for u in ESPN_DEPTH:
        url = u % {"season": season, "id": team_id}
        try:
            d = get_json(url)
            break
        except urllib.error.HTTPError as e:
            body = ""
            try:
                body = re.sub(r"\s+", " ", e.read(300).decode("utf-8", "replace"))[:120]
            except Exception:  # noqa: BLE001
                pass
            tried.append("%s %s" % (e.code, body))
        except Exception as e:  # noqa: BLE001
            tried.append(type(e).__name__)
    else:
        return {"status": " | ".join(tried)}
    items = d.get("items") or []
    groups, positions, players = [], 0, 0
    for it in items:
        if "$ref" in it and len(it) == 1:
            try:
                it = get_json(it["$ref"])
            except Exception:  # noqa: BLE001
                continue
        groups.append(str(it.get("name") or it.get("id") or "?"))
        pos = it.get("positions") or {}
        positions += len(pos)
        for p in pos.values():
            players += len(p.get("athletes") or [])
    return {"status": 200, "count": d.get("count", len(items)), "groups": groups, "positions": positions, "players": players}


def depth_links(url):
    """Links labelled depth chart on one page: [(label, url)]."""
    try:
        data, final, _ = fetch(url, 3_000_000)
    except Exception as e:  # noqa: BLE001
        return None, "%s" % (getattr(e, "code", None) or type(e).__name__)
    page = data.decode("utf-8", "replace")
    out, seen = [], set()
    for href, text in ANCHOR.findall(page):
        label = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text))).strip()
        href = html.unescape(href)
        if not DEPTH_LINK.search(label + " " + href):
            continue
        u = urljoin(final, href)
        if u in seen:
            continue
        seen.add(u)
        out.append((label[:50] or "(no label)", u))
    return out, "ok"


def chart_page(pdf):
    """The page of a notes PDF that is its depth chart: (page no., position
    lines, first lines, pages) or None."""
    from pypdf import PdfReader
    data, final, _ = fetch(pdf)
    if data[:5] != b"%PDF-":
        raise ValueError("not a PDF")
    pages = PdfReader(io.BytesIO(data)).pages
    best, mentions, most = None, [], (0, None)
    for i, p in enumerate(pages):
        text = p.extract_text() or ""
        lines = [x.strip() for x in text.splitlines() if x.strip()]
        n = sum(1 for x in lines if POS.match(x + " "))
        if n > most[0]:
            most = (n, i + 1)
        if not re.search(r"depth\s*chart|two[\s-]*deep", text, re.I):
            continue
        mentions.append(i + 1)
        if n >= 12 and (not best or n > best[1]):
            best = (i + 1, n, [x[:90] for x in lines[:6]], len(pages))
    if best and EXTRACT:
        # the chart page and the one after it (a chart can run onto a second
        # page), whole: the text a reader is written against
        EXTRACTED[pdf] = ["".join(pg.extract_text() or "") for pg in pages[best[0] - 1:best[0] + 1]]
    elif EXTRACT and mentions:
        # no page read as a chart, but some say "depth chart": where one is a
        # table of contents ("Depth Chart ........ 12"), the page it names and
        # its neighbours (the printed number can be off the PDF's by one);
        # else the pages that say it
        want = []
        for i in mentions[:3]:
            t = pages[i - 1].extract_text() or ""
            for m in re.finditer(r"depth\s*chart[\s.\u2026]*?(\d{1,3})\b", t, re.I):
                n = int(m.group(1))
                want += [k for k in (n - 1, n, n + 1, n + 2) if 1 <= k <= len(pages) and k not in want]
        if want:
            EXTRACTED[pdf] = ["[pdf page %d]\n" % k + (pages[k - 1].extract_text() or "") for k in want[:6]]
        else:
            EXTRACTED[pdf] = ["".join(pages[i - 1].extract_text() or "") for i in mentions[:3]]
    CHART_EXTRA[pdf] = {"mentions": mentions[:8], "most_pos": most}
    return best if best else (None, 0, [], len(pages))


def notes_doc(team, cfg):
    """The newest notes document, as tools/notes_survey.py picks it: (day, url)."""
    link = ((cfg.get("links") or {}).get("gameNotes") or {})
    url = link.get("url")
    if not url:
        return None
    data, final, _ = fetch(url, 3_000_000)
    page = data.decode("utf-8", "replace")
    links = ns.note_links(page, final)
    NOTES_SEEN[team] = "%d notes links on %s" % (len(links), final)
    who = ns.REG.get(team, ())
    season = [x for x in links if not x[0] or ns.SEASON_FROM <= x[0] <= ns.TODAY]
    mine = [x for x in season if ns.own(x[1], who)]
    best = ns.pick(mine) or ns.pick(season)
    if not best and ns.raw_pdfs(page):
        best = ("", "(page source)", ns.raw_pdfs(page)[-1])
    return (best[0], best[2]) if best else None


DOC_ANY = re.compile(r'(?:https?:\\?/\\?/[^"\'\s<>]+?|\\?/documents)\\?/(\d{4})\\?/(\d{1,2})\\?/(\d{1,2})\\?/[^"\'\s<>]+?\.pdf', re.I)


def unescape_js(page):
    """A script-drawn page carries its links in data with escaped slashes
    and brackets: read them as plain HTML."""
    for a, b in (("\\u002F", "/"), ("\\u003C", "<"), ("\\u003E", ">"), ("\\u0026", "&"), ('\\"', '"'), ("\\/", "/")):
        page = page.replace(a, b)
    return page


NOTES_MENU = re.compile(r'"(?:Game Notes|Football Game Notes|Notes)"\s*,\s*"(https?://[^"]+|/[^"]+)"|<a\b[^>]*href="([^"]+)"[^>]*>(?:(?!</a>).){0,200}?Game Notes', re.I | re.S)
SKIP = re.compile(r"post[\s-]*game|quotes|box\s*score|final\s*book|stats|results|recap|opponent|opp\b", re.I)
WANT = re.compile(r"notes|depth|two[\s-]*deep|2[\s-]*deep", re.I)


DATA_PAIR = re.compile(r'"((?:https?://|/)[^"\s]{6,300}?)"\s*,\s*"([^"]{3,80})"|"title"\s*:\s*"([^"]{3,80})"\s*,\s*"url"\s*:\s*"([^"]{6,300})"')


def doc_candidates(page, final, own, notes_page=False):
    """Pregame notes and depth chart documents on a page: [(day, label, url)].
    From its links, and from the page's data, where a script-drawn schedule
    keeps each game's files as an address beside its title. On a school's
    own notes page every document counts: its links name the opponent, not
    the word notes."""
    out, seen = [], set()
    found = []
    for am in ANCHOR.finditer(page):
        href, inner = am.group(1), am.group(2)
        aria = re.search(r'aria-label="([^"]+)"', am.group(0).split(">", 1)[0])
        label = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", inner))).strip()
        found.append((href, label, aria.group(1) if aria else ""))
    for m in DATA_PAIR.finditer(page):
        href, label = (m.group(1), m.group(2)) if m.group(1) else (m.group(4), m.group(3))
        found.append((href, label, ""))
    for href, label, aria in found:
        text = label + " " + aria + " " + href
        if (not notes_page and not WANT.search(text)) or SKIP.search(text):
            continue
        if not (re.search(r"\.pdf(?:$|\?)", href, re.I) or "/documents/" in href):
            continue
        u = urljoin(final, html.unescape(href))
        if own not in u or u in seen:
            continue
        seen.add(u)
        m = DOC_ANY.search(u)
        day = "%s-%02d-%02d" % (m.group(1), int(m.group(2)), int(m.group(3))) if m else ""
        if day and not (ns.SEASON_FROM <= day <= ns.TODAY):
            continue
        out.append((day, label[:50], u))
    return out


def deep(team, cfg, tries=5):
    """For a page whose links are drawn by script: its data read as HTML,
    and the site's own Game Notes page beside it; the pregame notes and
    depth chart documents there, newest first; the first of the newest few
    with a depth chart page."""
    link = ((cfg.get("links") or {}).get("gameNotes") or {})
    url = link.get("url")
    if not url:
        return None
    data, final, _ = fetch(url, 4_000_000)
    page = unescape_js(data.decode("utf-8", "replace"))
    own = urlparse(final).netloc.split(".")[-2]
    pages, menus = [(final, page)], []
    for m in NOTES_MENU.finditer(page):
        u = urljoin(final, html.unescape(m.group(1) or m.group(2)))
        if m.group(2) and re.search(r"post[\s-]*game", m.group(0), re.I):
            continue
        if own in u and u != final and u not in menus and not SKIP.search(u) and not re.search(r"\.pdf(?:$|\?)", u, re.I):
            menus.append(u)
    for u in menus[:2]:
        try:
            d2, f2, _ = fetch(u, 4_000_000)
            pages.append((f2, unescape_js(d2.decode("utf-8", "replace"))))
        except Exception:  # noqa: BLE001
            continue
    docs = []
    for i, (f, pg) in enumerate(pages):
        for x in doc_candidates(pg, f, own, notes_page=i > 0):
            if x[2] not in [d[2] for d in docs]:
                docs.append(x)
    depth_first = [d for d in docs if re.search(r"depth|deep", d[1] + d[2], re.I)]
    dated = sorted([d for d in docs if d[0] and d not in depth_first], reverse=True)
    undated = [d for d in reversed(docs) if not d[0] and d not in depth_first]
    order = sorted(depth_first, reverse=True)[:2] + dated + undated
    seen = []
    for day, label, u in order[:tries]:
        try:
            try:
                c = chart_page(u)
            except ValueError:
                u = pdf_url(u)   # a wrapper page around the PDF
                c = chart_page(u)
        except Exception as e:  # noqa: BLE001
            seen.append("%s %s %s" % (day or "-", label[:20], type(e).__name__))
            continue
        seen.append("%s %s p%s" % (day or "-", label[:20], c[0]))
        if c[0]:
            return {"day": day, "url": u, "chart": c, "docs": len(docs), "seen": seen, "menus": menus[:2], "extract": EXTRACTED.get(u)}
    return {"docs": len(docs), "seen": seen, "menus": menus[:2]}


def survey(team, season):
    cfg = teamconfig.load(team)
    row = {"team": team}
    tid = (((cfg.get("sources") or {}).get("espn") or {}).get("teamId"))
    row["espn"] = espn(tid, season) if tid else {"status": "no id"}
    links = cfg.get("links") or {}
    pages = []
    for k in ("roster", "gameNotes"):
        u = (links.get(k) or {}).get("url")
        if u:
            pages.append(u)
    if pages:
        host = urlparse(pages[0])
        pages.insert(0, "%s://%s/sports/football" % (host.scheme, host.netloc))
    found, statuses = [], []
    for u in pages:
        got, st = depth_links(u)
        statuses.append(st)
        for x in got or []:
            if x[1] not in [f[1] for f in found]:
                found.append(x)
    row["site"] = found[:6]
    row["site_status"] = ",".join(statuses)
    try:
        doc = notes_doc(team, cfg)
    except Exception as e:  # noqa: BLE001
        doc, row["notes_error"] = None, "%s" % (getattr(e, "code", None) or type(e).__name__)
    if doc:
        row["notes_day"], row["notes_url"] = doc
        try:
            pdf = doc[1] if re.search(r"\.pdf(?:$|\?)", doc[1], re.I) else pdf_url(doc[1])
            try:
                row["notes_chart"] = chart_page(pdf)
            except ValueError:
                pdf = pdf_url(doc[1])
                row["notes_chart"] = chart_page(pdf)
            row["notes_extra"] = CHART_EXTRA.get(pdf)
            row["extract"] = EXTRACTED.get(pdf)
        except Exception as e:  # noqa: BLE001
            row["notes_error"] = "%s: %s" % (type(e).__name__, str(e)[:80])
    row["notes_seen"] = NOTES_SEEN.get(team)
    if DEEP and not (row.get("notes_chart") or [None])[0]:
        try:
            row["deep"] = deep(team, cfg)
        except Exception as e:  # noqa: BLE001
            row["deep"] = {"error": "%s" % (getattr(e, "code", None) or type(e).__name__)}
    return row


DEEP = False

SIGNS = [("sidearm", r"sidearm"), ("nextgen", r"sidearm\.nextgen|nextgen\.sites"), ("nuxt", r"__NUXT__|_nuxt/"),
         ("next.js", r"__NEXT_DATA__|/_next/"), ("wordpress", r"wp-content|wp-json"), ("wmt", r"wmt\.digital|wmtdigital|wmt-"),
         ("learfield", r"learfield"), ("prestosports", r"prestosports|presto"), ("streamline", r"streamlinetechnologies")]
API = re.compile(r'["\'](/(?:api|services|wp-json)[^"\'\s<>]{2,120}|https?://[^"\'\s<>]*(?:/api/|/services/|wp-json|\.json)[^"\'\s<>]{0,120})["\']', re.I)


def platform(team, cfg):
    """What the schedule page is built with, and the data addresses its
    scripts name: where a script-drawn page gets each game's documents."""
    link = ((cfg.get("links") or {}).get("gameNotes") or {})
    url = link.get("url")
    out = {"page": url}
    try:
        data, final, _ = fetch(url, 4_000_000)
    except Exception as e:  # noqa: BLE001
        out["error"] = "%s" % (getattr(e, "code", None) or type(e).__name__)
        return out
    page = data.decode("utf-8", "replace")
    out["bytes"] = len(page)
    out["signs"] = [k for k, rx in SIGNS if re.search(rx, page, re.I)]
    gen = re.search(r'<meta[^>]+name="generator"[^>]+content="([^"]+)"', page, re.I)
    out["generator"] = gen.group(1)[:60] if gen else ""
    apis = []
    for m in API.finditer(page):
        u = m.group(1).replace("\\/", "/")
        if re.search(r"\.(?:js|css|png|jpg|svg|woff2?)(?:\?|$)", u, re.I) or u in apis:
            continue
        apis.append(u)
    out["apis"] = apis[:12]
    out["notes_words"] = len(re.findall(r"game\s*notes", page, re.I))
    out["snips"] = [re.sub(r"\s+", " ", page[max(0, m.start() - 220):m.end() + 120]) for m in list(re.finditer(r"game\s*notes", page, re.I))[-3:]]
    out["pdf_snips"] = [re.sub(r"\s+", " ", page[max(0, m.start() - 160):m.end() + 20]) for m in list(re.finditer(r"\.pdf", page, re.I))[-3:]]
    out["pdfs"] = len(re.findall(r"\.pdf", page, re.I))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--teams", default="")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--extract", action="store_true", help="print each chart page found, whole, between markers (to write a reader against)")
    ap.add_argument("--platform", action="store_true", help="only report what each notes page is built with and the data addresses it names")
    ap.add_argument("--deep", action="store_true", help="where no chart was found, read every dated document in the notes page's source")
    a = ap.parse_args()
    global DEEP, EXTRACT
    DEEP, EXTRACT = a.deep, a.extract
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc)
    season = now.year if now.month >= 7 else now.year - 1
    ns.TODAY = now.strftime("%Y-%m-%d")
    ns.SEASON_FROM = "%d-07-01" % season
    ns.REG = ns.registry()
    teams = [t for t in a.teams.split(",") if t] or teamconfig.teams()
    if a.platform:
        with ThreadPoolExecutor(max_workers=a.workers) as pool:
            got = list(pool.map(lambda t: (t, platform(t, teamconfig.load(t))), teams))
        for t, p in got:
            print("\n== %s  %s" % (t, p.get("page")))
            if p.get("error"):
                print("   error   %s" % p["error"])
                continue
            print("   built   %s %s; %s bytes; 'game notes' x%s; .pdf x%s" % (",".join(p["signs"]) or "?", p["generator"], p["bytes"], p["notes_words"], p["pdfs"]))
            for u in p["apis"]:
                if "/promotions/" in u:
                    continue
                print("      api %s" % u[:150])
            for x in p.get("snips") or []:
                print("      notes~ %s" % x[:340])
            for x in p.get("pdf_snips") or []:
                print("      pdf~ %s" % x[:200])
        print("\n==== platforms")
        from collections import Counter
        c = Counter(",".join(p.get("signs") or ["?"]) for _, p in got)
        for k, n in c.most_common():
            print("   %3d  %s" % (n, k))
        return

    def one(t):
        try:
            return survey(t, season)
        except Exception as e:  # noqa: BLE001 - one school's failure is a finding
            traceback.print_exc(limit=1)
            return {"team": t, "error": "%s: %s" % (type(e).__name__, str(e)[:120])}

    with ThreadPoolExecutor(max_workers=a.workers) as pool:
        rows = list(pool.map(one, teams))

    for r in rows:
        print("\n== %s" % r["team"])
        if r.get("error"):
            print("   error    %s" % r["error"])
            continue
        e = r["espn"]
        print("   espn     %s" % (("200 count=%s positions=%s players=%s groups=%s" % (e["count"], e["positions"], e["players"], "/".join(e["groups"])))
                                  if e.get("status") == 200 else e.get("status")))
        print("   site     [%s] %s" % (r["site_status"], "; ".join("%s -> %s" % x for x in r["site"]) or "no depth chart link"))
        if r.get("notes_url"):
            c = r.get("notes_chart") or (None, 0, [], None)
            print("   notes    %s %s" % (r.get("notes_day") or "(undated)", r["notes_url"]))
            print("   chart    %s" % ("page %s of %s, %s position lines" % (c[0], c[3], c[1]) if c[0] else "none found in %s pages" % c[3]))
            x = r.get("notes_extra") or {}
            if x:
                print("   pages    'depth chart' on %s; most position lines: %s on page %s" % (x.get("mentions") or "none", x["most_pos"][0], x["most_pos"][1]))
            for line in c[2]:
                print("      | %s" % line)
        elif r.get("notes_seen"):
            print("   notes    none picked (%s)" % r["notes_seen"])
        if r.get("notes_error"):
            print("   notes!   %s" % r["notes_error"])
        dp = r.get("deep")
        if dp:
            if dp.get("url"):
                c = dp["chart"]
                print("   deep     %s %s: page %s of %s, %s position lines (%s documents in the source)" % (dp["day"], dp["url"], c[0], c[3], c[1], dp["docs"]))
                for line in c[2]:
                    print("      | %s" % line)
            else:
                print("   deep     no chart: %s" % (dp.get("error") or "%s documents; read %s" % (dp.get("docs"), ", ".join(dp.get("seen") or []) or "none")))
            if dp.get("menus"):
                print("   menus    %s" % " ".join(dp["menus"]))

    if EXTRACT:
        for r in rows:
            got = r.get("extract") or (r.get("deep") or {}).get("extract")
            for k, t in enumerate(got or []):
                print("\n<<<< %s page+%d" % (r["team"], k))
                print(t)
                print(">>>>")
    print("\n==== table: team | espn | site link | notes chart")
    for r in rows:
        if r.get("error"):
            print("%s | error | | %s" % (r["team"], r["error"][:60]))
            continue
        e = r["espn"]
        es = "%s pos/%s pl" % (e["positions"], e["players"]) if e.get("status") == 200 else str(e.get("status"))
        site = r["site"][0][1] if r["site"] else "-"
        c = r.get("notes_chart")
        nc = ("p%s (%s lines) %s" % (c[0], c[1], r.get("notes_day") or "")) if c and c[0] else ("no chart" if c else ("notes error" if r.get("notes_error") else "no notes"))
        dp = r.get("deep") or {}
        if dp.get("url"):
            nc = "deep p%s (%s lines) %s %s" % (dp["chart"][0], dp["chart"][1], dp["day"], dp["url"])
        elif dp:
            nc += "; deep: none (%s docs)" % dp.get("docs", "?")
        print("%s | %s | %s | %s" % (r["team"], es, site, nc))
    espn_ok = [r for r in rows if (r.get("espn") or {}).get("status") == 200 and r["espn"]["players"]]
    print("\n==== summary: %d teams; ESPN chart with players %d; site link %d; chart in notes %d; none of the three %d" % (
        len(rows), len(espn_ok), sum(1 for r in rows if r.get("site")),
        sum(1 for r in rows if (r.get("notes_chart") or [None])[0]),
        sum(1 for r in rows if not r.get("site") and not (r.get("notes_chart") or [None])[0] and r not in espn_ok)))


if __name__ == "__main__":
    main()
