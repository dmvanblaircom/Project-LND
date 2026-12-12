#!/usr/bin/env python3
"""Other programs' depth charts, read by tools/producers/twodeep.py
parse_chart (F4a: docs/engineering/depth-sources-survey.md).

Each fixture in tools/fixtures/depth/ is one real chart page from a
program's game notes, as the PDF's text came out (captured from GitHub's
network with tools/depth_survey.py --extract). For each: the reader finds
an offense and a defense of at least eleven spots, a first-team player at
every spot, and nothing that is not a name in a name; and a few spots are
checked against the page itself, one per layout quirk.

    python3 tools/depthreadcheck.py
"""
import glob
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "producers"))
import twodeep  # noqa: E402

failures = 0


def ok(cond, what):
    global failures
    print(("  ok   " if cond else "  FAIL ") + what)
    if not cond:
        failures += 1


def read(team):
    with open(os.path.join(HERE, "fixtures", "depth", team + ".txt"), encoding="utf-8") as f:
        return twodeep.parse_chart(f.read())


def spot(chart, unit, label, ordinal=1):
    """[[name, ...] per level] at one spot, or None."""
    u = next((x for x in chart["units"] if x["unit"] == unit), None)
    s = next((x for x in (u or {}).get("slots", []) if x["label"] == label and x["ordinal"] == ordinal), None)
    return [[p["name"] for p in lv["players"]] for lv in s["levels"]] if s else None


print("every page: an offense and a defense, a starter at every spot, names that are names")
for path in sorted(glob.glob(os.path.join(HERE, "fixtures", "depth", "*.txt"))):
    team = os.path.basename(path)[:-4]
    c = read(team)
    units = {u["unit"]: u for u in c["units"]}
    off, dfn = units.get("Offense"), units.get("Defense")
    ok(off and len(off["slots"]) >= 11 and dfn and len(dfn["slots"]) >= 11,
       "%s: offense %s spots, defense %s spots" % (team, off and len(off["slots"]), dfn and len(dfn["slots"])))
    players = [p for u in c["units"] for s in u["slots"] for lv in s["levels"] for p in lv["players"]]
    ok(all(s["levels"] and s["levels"][0]["players"] for u in c["units"] for s in u["slots"]), "%s: a first-team player at every spot" % team)
    bad = [p["name"] for p in players if re.search(r"[\d()]|\b(?:OR|or)\b|^\W", p["name"])]
    ok(not bad, "%s: %d players, no stray numbers, brackets or OR in a name%s" % (team, len(players), (" (" + ", ".join(bad[:3]) + ")") if bad else ""))

print("one spot per layout, against the page")
al, ia, nv, tt, ga, au, sm = (read(t) for t in ("alabama", "iowa-state", "navy", "texas-tech", "georgia", "auburn", "smu"))
ok(spot(al, "Defense", "BANDIT") == [["Devan Thompkins"], ["Fatutoa Henry"]], "Alabama: the program's own spot names (BANDIT), height weight class hometown")
ok(spot(al, "Defense", "NT") == [["Terrance Green"], ["London Simmons", "Isaia Faga"]], "Alabama: OR after a row joins the row below")
ok(spot(al, "Offense", "TE (Y)") == [["Kaleb Edwards", "Danny Lewis Jr."]], "Alabama: TE (Y) as printed; 'Jr.' stays in a name when the class is elsewhere")
ok(spot(ia, "Offense", "Y") == [["Tyler Fortenberry", "Vince Benetti"], ["Christian Greenlaw"]], "Iowa State: '-or-' before a row; measurements in brackets")
ok(spot(ia, "Offense", "RB") == [["Aiden Flora"], ["Cameron Pettaway"]], "Iowa State: the chart's asterisks are not part of a name")
ok("Special Teams" in [u["unit"] for u in ia["units"]] and spot(ia, "Defense", "P") is None, "Iowa State: the kicking game is special teams, with no heading of its own")
ok(spot(nv, "Offense", "SNIPE Z") == [["Charles Robinson"], ["Isaiah Bryant"], ["Landon Walker"]], "Navy: a two-word spot name (Snipe Z); class before height")
ok(spot(nv, "Offense", "SNIPE A")[2] == ["Andre Gilbert Jr."], "Navy: 'Jr. Jr.' is a name's Jr. and the class")
ok(spot(nv, "Offense", "RG") == [["Hoke Smith II", "Jake Polito"], ["Will Hampton"]], "Navy: OR before a row joins the row above")
ok(spot(tt, "Offense", "RB")[0] == ["J’Koby Williams", "Cameron Dickey"], "Texas Tech: '-or-'; the year-in-program class (3-Jr.)")
ok(spot(ga, "Offense", "WR")[2] == ["Will Taylor", "CJ Wiley", "Ryan Mosley"], "Georgia: a chain of ORs is one level")
ok(spot(au, "Offense", "WR", 3) == [["Christian Neptune", "Deshawn Spencer", "Bryce Cain"]], "Auburn: starters printed in capitals read in a name's own case")
wy, ul = read("wyoming"), read("ul-monroe")
ok(spot(wy, "Defense", "MIKE") == [["Ethan Stuhlsatz"], ["Dash Bauman"]], "Wyoming: the spot as a heading, the team's own name in brackets (Middle (MIKE) Linebacker)")
ok(spot(wy, "Defense", "WILL") == [["Gary Rutherford"], ["Steven Perez", "Parker Moore"]], "Wyoming: Or after a row under a heading")
ok("Special Teams" in [u["unit"] for u in wy["units"]] and spot(wy, "Special Teams", "KO") == [["Erik Sandvik"], ["Bart Edmiston"]], "Wyoming: Specialists are special teams; kickoffs are their own spot")
ok(spot(ul, "Offense", "QB") == [["Austin Carlisle"], ["Aidan Armenta"]], "UL Monroe: QUARTERBACK HT WT YR heads its rows")
ok(spot(ul, "Offense", "RG")[1] == ["Quentis Griffin Jr."], "UL Monroe: a ligature the PDF spelled out (Grif/f_in) reads as the name")
co, lb = read("colorado"), read("liberty")
ok(spot(co, "Offense", "LG")[0] == ["Chauncey Gooden", "Yahya Attia"], "Colorado: -or- in the middle of a row, before the measurements")
ok(spot(co, "Offense", "WR", 3)[0] == ["Quanell Farrakhan Jr."], "Colorado: years as an ordinal (2nd) - the Jr. before them is the name's")
ok(spot(co, "Special Teams", "LS")[1] == ["Trey Young"], "Colorado: a note on the spot in brackets, (FG), is not part of the name")
ok([s["label"] for s in [u for u in lb["units"] if u["unit"] == "Defense"][0]["slots"]][3:7] == ["JACK", "MLB", "WLB", "SLB"],
   "Liberty: a spot's own short name on a line of its own heads its rows (JACK, MLB, WLB, SLB)")
ok(spot(lb, "Offense", "WR", 2)[0] == ["Mak ai Jackson", "Ra shawn Cunningham"], "Liberty: OR before the class (the PDF's split names are put back by the producer, against the roster)")
ok(all(p["cl"] in ("Fr.", "So.", "Jr.", "Sr.", "Gr.", "5th", "6th", "R-Fr.", "R-So.", "R-Jr.", "R-Sr.", None)
       for c in (al, ia, nv, tt, ga, au, sm) for u in c["units"] for s in u["slots"] for lv in s["levels"] for p in lv["players"]),
   "every class in one form (Fr. So. Jr. Sr. Gr. 5th 6th)")

print("a name split in one week takes its spelling from another (Codex, #323)")
import notes_depth  # noqa: E402
def one(name):
    return {"units": [{"unit": "Offense", "slots": [{"label": "RT", "ordinal": 1, "levels": [{"level": 1, "players": [{"no": "56", "name": name}]}]}]}]}
weeks = [one("Christian Williams"), one("Chris tian Williams")]
ok(notes_depth.reconcile(weeks) == 1 and weeks[1]["units"][0]["slots"][0]["levels"][0]["players"][0]["name"] == "Christian Williams",
   "\"Chris tian Williams\" in a later week is the Christian Williams of an earlier one")
import json as _json
_lib = _json.load(open(os.path.join(HERE, "..", "data", "liberty", "depth-history.json")))
_split = [p["name"] for c in _lib["snapshots"] for u in c["units"] for s_ in u["slots"] for lv in s_["levels"] for p in lv["players"] if notes_depth.SPLIT.search(p["name"])]
ok(not _split, "Liberty's season as committed has no name split apart%s" % (" (" + ", ".join(_split[:3]) + ")" if _split else ""))

print("\n" + ("%d check(s) FAILED" % failures if failures else "every surveyed layout reads into the depth chart's shape"))
sys.exit(1 if failures else 0)
