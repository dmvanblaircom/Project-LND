"""Parse an official two-deep and availability report from their PDF text.

Pure functions: text in, data out. No network, no PDF library, and no team
named anywhere - this reads a FORMAT (position, number, name, height, weight,
class), which is what makes it reusable for the next program that publishes
its depth chart the same way. official_depth.py does the fetching.

THE SHAPE, and why it changed (docs/decisions/0019):

    units[] -> { unit: "Defense",
                 slots[] -> { label: "DT", ordinal: 2,
                              levels[] -> { level: 1, players: [Gray, Brewu] },
                                          { level: 2, players: [Sevillano] } } }

  - A SLOT has identity. Notre Dame lists two DTs, two DEs, two CBs and three
    WRs, each under the same label. Keyed by label alone they merged: one
    "DT" card with six players and a false BATTLE badge pairing two
    starters who play side by side.
  - A LEVEL is first team, second team, and so on. It is a number, not a
    fixed pair, because the real chart lists three at some spots.
  - `players` IS the OR relationship. One player: the spot is his. More than
    one: they are listed "or" at that level - at first team a starting job
    still open, at second team a backup battle. Before this, OR was a flag
    on a row whose meaning depended on the row above it, so any sort or
    filter silently broke it.
  - A player listed at two slots appears at both. That is not a duplicate:
    the official chart really lists Francis Brewu second at one DT spot and
    co-first at the other.
"""
import re

ROW = re.compile(
    r"^(?:(?P<tag>or|OR|[A-Z][A-Z0-9/-]*)\s+)?"
    r"(?P<no>\d+[A-Z]?)\s+"
    r"(?P<name>.+?)\s+"
    r"(?P<ht>\d-\d+)\s+"
    r"(?P<wt>\d+)\s+"
    r"(?P<cl>Fr\.|So\.|Jr\.|Sr\.|5th|Gr\.|R-Fr\.|R-So\.|R-Jr\.|R-Sr\.)$"
)

# "NOTRE DAME DEFENSE", "OHIO STATE OFFENSE", or a bare "SPECIAL TEAMS":
# whatever the program's name, the unit is the last words.
UNIT = re.compile(r"^(?:[A-Z][A-Z .'&-]*\s)?(OFFENSE|DEFENSE|SPECIAL TEAMS)$")

LEVEL_WORDS = {1: "first team", 2: "second team", 3: "third team"}


def lines_of(text):
    return [re.sub(r"\s+", " ", x).strip() for x in (text or "").splitlines() if x.strip()]


def _level(levels, n):
    return {"level": n, "players": levels}


def parse_two_deep(text):
    """Official two-deep text -> {"title", "units"}.

    A position label starts a new SLOT (counted per label, so the second DT
    is ordinal 2). A row with no label starts the next LEVEL of the current
    slot. A row tagged "or" joins the current level."""
    rows = lines_of(text)
    title = next((x for x in rows if x.upper().startswith("DEPTH CHART")), None)
    units, unit, slot = [], None, None
    for line in rows:
        um = UNIT.match(line)
        if um:
            name = um.group(1).title()
            unit = next((u for u in units if u["unit"] == name), None)
            if unit is None:
                unit = {"unit": name, "slots": []}
                units.append(unit)
            slot = None
            continue
        if unit is None:
            continue
        m = ROW.match(line)
        if not m:
            continue
        tag = m.group("tag")
        player = {"no": m.group("no"), "name": m.group("name").strip(), "cl": m.group("cl")}
        if tag and tag.lower() != "or":
            ordinal = 1 + sum(1 for s in unit["slots"] if s["label"] == tag)
            slot = {"label": tag, "ordinal": ordinal, "levels": [_level([player], 1)]}
            unit["slots"].append(slot)
        elif tag:                                   # "or": joins the current level
            if slot is not None:
                slot["levels"][-1]["players"].append(player)
        elif slot is not None:                      # no tag: the next level down
            slot["levels"].append(_level([player], len(slot["levels"]) + 1))
    return {"title": title, "units": units}


# ---- Other programs' charts (F4a): one reader for the layouts their game
# notes use. Surveyed 2026-12-12 (docs/engineering/depth-sources-survey.md);
# each layout has a real page under tools/fixtures/depth/ and a check in
# tools/depthreadcheck.py. Three families, all "position, number, name" then
# the player's measurements in one of these orders:
#   6-5 300 5th [hometown]          height weight class
#   (6-2, 200, Sr.)                 the same in brackets
#   Sr. 6-0 190 [hometown]          class height weight
# "OR" (or "-or-") before a row joins it to the row above; after a row, to
# the row below. A program's own position names (BANDIT, WOLF, WRX, X-WR,
# TE (Y)) are kept as written.

ANY_UNIT = re.compile(r"^(?:[A-Za-z][A-Za-z .'&-]{0,30}\s)?(offense|defense|special teams|specialists)$", re.I)

# A fourth layout (UL Monroe, Wyoming): the spot as a heading in words -
# "QUARTERBACK HT WT YR", "Cornerbacks", "Middle (MIKE) Linebacker" - and the
# players under it in rows with no label. The team's own short name in
# brackets wins; otherwise the words, singular, as the chart's usual label.
HEADING_WORDS = {
    "quarterback": "QB", "running back": "RB", "tailback": "RB", "fullback": "FB", "tight end": "TE", "h-back": "H",
    "wide receiver": "WR", "receiver": "WR", "slot receiver": "SLOT", "left tackle": "LT", "left guard": "LG",
    "center": "C", "right guard": "RG", "right tackle": "RT", "offensive tackle": "OT", "offensive guard": "OG",
    "defensive end": "DE", "defensive tackle": "DT", "nose tackle": "NT", "nose guard": "NG", "defensive line": "DL",
    "edge": "EDGE", "linebacker": "LB", "outside linebacker": "OLB", "inside linebacker": "ILB", "middle linebacker": "MLB",
    "nickel": "NB", "nickel back": "NB", "cornerback": "CB", "safety": "S", "free safety": "FS", "strong safety": "SS",
    "place-kicker": "PK", "placekicker": "PK", "kicker": "PK", "punter": "P", "long snapper": "LS", "snapper": "LS",
    "holder": "H", "kick returner": "KR", "kickoff returner": "KR", "punt returner": "PR", "kickoff specialist": "KO",
}


# a spot's own short name on a line of its own is a heading too (Liberty:
# "JACK", "MLB", "WLB", "SLB")
HEADING_LABELS = {"QB", "RB", "TB", "FB", "HB", "WR", "TE", "LT", "LG", "RG", "RT", "DE", "DT", "NT", "NG", "DL",
                  "EDGE", "JACK", "BUCK", "STAR", "SPUR", "OLB", "ILB", "MLB", "WLB", "SLB", "LB", "MIKE", "WILL",
                  "SAM", "NB", "NICKEL", "CB", "FS", "SS", "ROV", "ROVER", "BANDIT", "WOLF", "HUSKY", "STINGER", "DOG",
                  "PK", "KR", "PR", "LS"}


def _heading(line):
    """A spot named in words on a line of its own, as a label; else None."""
    if re.search(r"\d", line) or len(line.split()) > 7:
        return None
    if line.strip().upper() in HEADING_LABELS and line.strip().isupper():
        return line.strip()
    t = re.sub(r"\s+(?:HT|HT\.|WT|WT\.|YR|YR\.|CL|CL\.|EXP|HOMETOWN|NO\.?|POS\.?)(?=\s|$)", "", line, flags=re.I).strip()
    own = re.search(r"\(([A-Z]{1,5})\)", t)
    words = re.sub(r"\([^)]*\)", "", t).strip().lower()
    words = re.sub(r"[^a-z -]", "", words)
    words = re.sub(r"s$", "", re.sub(r"s(?= )", "", words)) if words else words
    if own:
        return own.group(1) if words and any(k in words for k in ("linebacker", "back", "end", "tackle", "safety", "corner", "receiver")) else None
    if "kickoff" in t.lower() and "kicker" in words:
        return "KO"
    return HEADING_WORDS.get(words.strip())
CHART_ROW = re.compile(
    r"^(?P<pre>(?:-or-|or)\s+)?"
    r"(?:(?P<label>(?!or\b)[A-Z][A-Za-z0-9/-]{0,9}(?:\s[A-Z0-9]{1,3})?(?:\s\([A-Z0-9/]{1,4}\))?)\s+)?"
    r"(?P<no>\d{1,2})\s+(?P<rest>\S.*?)"
    r"(?P<post>\s+(?:-or-|or))?$", re.I)
HEIGHT = re.compile(r"\s\(?(?P<ht>[4-7]-\d{1,2})[,.\s]")
CLASS = re.compile(r"\b(?:\d-)?(R-)?(Fr|So|Jr|Sr|Gr|5th|6th|5TH YR|5th Yr)\b\.?", re.I)
# The kicking game's spots: a chart that gives special teams no heading of its
# own (Iowa State, Navy) still lists them after the defense.
KICKING = re.compile(r"^(?:K|PK|P|KO|K/KO|PK/KO|LS|SN|H|HOLD|HLD|PR|KR|KOR|KRS|PRS)$")
HEADER = re.compile(r"^(?:pos\.?|no\.?)\s", re.I)


CLASS_FORM = {"fr": "Fr.", "so": "So.", "jr": "Jr.", "sr": "Sr.", "gr": "Gr.", "5th": "5th", "6th": "6th", "5th yr": "5th"}


def _class(token):
    """A class as the chart printed it ("SO.", "3-Jr.", "5TH YR", "R-Fr.",
    "6Y") in one form: "So.", "Jr.", "5th", "R-Fr.", "6th"."""
    y = re.search(r"\b([5-7])Y\b", token or "")
    if y:
        return y.group(1) + "th"
    m = CLASS.search(token or "")
    if not m:
        return None
    return (m.group(1) or "").upper() + CLASS_FORM.get(m.group(2).lower(), m.group(2))


def _name_case(name):
    """A name a chart prints in capitals (Auburn's starters) in a name's own
    case; a name already in mixed case stays exactly as printed."""
    if name != name.upper():
        return name
    def word(w):
        w = w.capitalize()
        w = re.sub(r"^(Mc)([a-z])", lambda m: m.group(1) + m.group(2).upper(), w)
        w = re.sub(r"([-'’])([a-z])", lambda m: m.group(1) + m.group(2).upper(), w)
        return w.upper() if re.fullmatch(r"(?:I{1,3}|IV|V)", w.upper()) or re.fullmatch(r"[A-Z]{2}", w.upper()) and w.upper() in ("CJ", "DJ", "AJ", "JJ", "TJ", "PJ", "RJ", "KJ", "JT", "JD") else w
    return " ".join(word(w) for w in name.split())


def _chart_player(no, rest):
    """A row's player: its number, its name as printed, and its class.
    None when the row has no height: a statistics or roster line, not a
    chart row."""
    h = HEIGHT.search(" " + rest + " ")
    if not h:
        return None
    name, tail = rest[:max(0, h.start() - 1)], rest[h.start():]
    name = re.sub(r"^\*+", "", name).strip()
    cl = _class(tail.split("(")[-1] if "(" in tail else " ".join(tail.split()[:4]))
    words = name.split()
    # years in the program as an ordinal ("6-1, 180, 2nd"): the row's class
    # is there, so a "Jr." before the height is the name's
    counted = re.search(r"\b\d(?:st|nd|rd|th)\b", tail)
    if not cl and not counted and len(words) > 1 and CLASS.fullmatch(words[-1].rstrip(",")):
        cl, name = _class(words[-1]), " ".join(words[:-1])   # "Sr. 6-0 190": the class before the height
    name = re.sub(r"/([a-z])_", r"\1", name)            # a ligature the PDF spelled out: "Grif/f_in" is Griffin
    name = re.sub(r"\s*\([A-Z/]{1,4}\)$", "", name)      # a note on the spot, not the name: "Trey Young (FG)"
    name = re.sub(r"\s+", " ", name).strip(" ,")
    if not name or not re.search(r"[A-Za-z]", name):
        return None
    return {"no": no, "name": _name_case(name), "cl": cl}


def parse_chart(text):
    """A program's depth chart page -> {"units"}, in the same shape as
    parse_two_deep: units -> slots (a label, its ordinal) -> levels ->
    players. Lines that are not chart rows (titles, legends, statistics,
    pronunciations) are passed over."""
    units, unit, slot, joined, pending = [], None, None, False, None
    for line in lines_of(text):
        um = ANY_UNIT.match(line)
        if um and len(line.split()) <= 4:
            name = "Special Teams" if um.group(1).lower() == "specialists" else um.group(1).title()
            unit = next((u for u in units if u["unit"] == name), None)
            if unit is None:
                unit = {"unit": name, "slots": []}
                units.append(unit)
            slot, joined = None, False
            continue
        if unit is None or HEADER.match(line):
            continue
        hd = _heading(line)
        if hd:
            pending, joined = hd, False
            if KICKING.match(hd) and unit["unit"] == "Defense":
                unit = next((u for u in units if u["unit"] == "Special Teams"), None) or {"unit": "Special Teams", "slots": []}
                if unit not in units:
                    units.append(unit)
            continue
        m = CHART_ROW.match(line)
        if not m:
            continue
        # "OR" in the middle of a row, before the measurements (Colorado:
        # "Chauncey Gooden -or- 6-3, 360"; Liberty: "Makai Jackson OR 5th
        # 6-0") joins it to the row below, as one at its end does
        rest, mid_or = m.group("rest"), False
        mo = re.search(r"\s(?:-or-|OR)(?=\s)", rest)
        if mo and HEIGHT.search(" " + rest[mo.end():] + " "):
            rest, mid_or = rest[:mo.start()] + rest[mo.end():], True
        player = _chart_player(m.group("no"), rest)
        if not player:
            continue
        label = m.group("label")
        if not label and pending:
            label, joined = pending, False          # the first row under a heading starts its spot
        pending = None
        with_above = bool(m.group("pre")) or joined
        if label:
            label = re.sub(r"\s+", " ", label).upper()
            if KICKING.match(label) and unit["unit"] != "Special Teams" and unit["unit"] == "Defense":
                unit = next((u for u in units if u["unit"] == "Special Teams"), None)
                if unit is None:
                    unit = {"unit": "Special Teams", "slots": []}
                    units.append(unit)
            ordinal = 1 + sum(1 for x in unit["slots"] if x["label"] == label)
            slot = {"label": label, "ordinal": ordinal, "levels": [_level([player], 1)]}
            unit["slots"].append(slot)
        elif slot is None:
            pass
        elif with_above:
            slot["levels"][-1]["players"].append(player)
        else:
            slot["levels"].append(_level([player], len(slot["levels"]) + 1))
        joined = bool(m.group("post")) or mid_or
    units = [u for u in units if u["slots"]]
    return {"units": units}


def from_flat(groups):
    """The previous schema's flat rows -> units, losslessly.

    Old rows ran in chart order as {pos, depth, or, no, name, cl}. A slot
    began wherever the label changed or a new depth-1 row appeared that was
    not an "or"; that is exactly where the parser above starts one, so the
    conversion can be checked against a fresh parse of the same PDF."""
    units = []
    for unit_name, rows in (groups or {}).items():
        unit = {"unit": unit_name, "slots": []}
        slot = None
        for r in rows:
            player = {"no": r.get("no", ""), "name": r["name"], "cl": r.get("cl", "")}
            starts = (slot is None or r["pos"] != slot["label"] or
                      (r.get("depth") == 1 and not r.get("or")))
            if starts:
                ordinal = 1 + sum(1 for s in unit["slots"] if s["label"] == r["pos"])
                slot = {"label": r["pos"], "ordinal": ordinal, "levels": [_level([player], 1)]}
                unit["slots"].append(slot)
            elif r.get("or"):
                slot["levels"][-1]["players"].append(player)
            else:
                slot["levels"].append(_level([player], len(slot["levels"]) + 1))
        units.append(unit)
    return units


def battles(units):
    """Every level listing more than one player - a job the chart leaves open.
    Scoped to one slot, so two starters at different spots are never paired."""
    out = []
    for u in units:
        for s in u["slots"]:
            for lv in s["levels"]:
                if len(lv["players"]) > 1:
                    out.append({"unit": u["unit"], "label": s["label"], "ordinal": s["ordinal"],
                                "level": lv["level"], "names": [p["name"] for p in lv["players"]]})
    return out


def _slot_name(units, unit_name, label, ordinal):
    unit = next((u for u in units if u["unit"] == unit_name), None)
    many = unit and sum(1 for s in unit["slots"] if s["label"] == label) > 1
    return label + (" " + str(ordinal) if many else "")


def _where(units):
    """name -> {(unit, label, ordinal): level}"""
    out = {}
    for u in units:
        for s in u["slots"]:
            for lv in s["levels"]:
                for p in lv["players"]:
                    out.setdefault(p["name"], {})[(u["unit"], s["label"], s["ordinal"])] = lv["level"]
    return out


def level_word(n):
    return LEVEL_WORDS.get(n, "level %d" % n)


def diff(new_units, old_units, limit=40):
    """Week-over-week movement, per slot. Each change is structured, with a
    `text` for display, so the Suite can render it without parsing prose."""
    if not old_units:
        return []
    a, b = _where(old_units), _where(new_units)
    out = []

    def at(units, key):
        return _slot_name(units, *key)

    for name in b:
        if name not in a:
            first = sorted(b[name].items(), key=lambda kv: kv[1])[0]
            out.append({"kind": "enters", "name": name,
                        "text": "%s enters the depth chart at %s, %s" %
                                (name, at(new_units, first[0]), level_word(first[1]))})
            continue
        for key, lv in b[name].items():
            if key not in a[name]:
                out.append({"kind": "added", "name": name,
                            "text": "%s now also listed at %s, %s" %
                                    (name, at(new_units, key), level_word(lv))})
            elif lv < a[name][key]:
                out.append({"kind": "up", "name": name,
                            "text": "%s moves up to %s at %s" % (name, level_word(lv), at(new_units, key))})
            elif lv > a[name][key]:
                out.append({"kind": "down", "name": name,
                            "text": "%s drops to %s at %s" % (name, level_word(lv), at(new_units, key))})
        for key in a[name]:
            if key not in b[name]:
                out.append({"kind": "removed", "name": name,
                            "text": "%s no longer listed at %s" % (name, at(old_units, key))})
    for name in a:
        if name not in b:
            out.append({"kind": "leaves", "name": name, "text": "%s is off the depth chart" % name})
    return out[:limit]


def count_players(units):
    return sum(len(lv["players"]) for u in units for s in u["slots"] for lv in s["levels"])


# ---- availability --------------------------------------------------------

REPORT = re.compile(r"^AVAILABILITY UPDATE\s*\((?P<date>[^)]*)\)", re.I)
STATUSES = [
    (re.compile(r"^Out for the Season$", re.I), "out-season"),
    (re.compile(r"^Out for the Game$", re.I), "out-game"),
    (re.compile(r"^Doubtful(?: for the Game)?$", re.I), "doubtful"),
    (re.compile(r"^Questionable(?: for the Game)?$", re.I), "questionable"),
    (re.compile(r"^Probable(?: for the Game)?$", re.I), "probable"),
]
# The notes are typed by hand and the punctuation drifts week to week: the
# Oct. 5 report has "CB Leonard Moore- Concussion" and "LB- Kyngstonn
# Viliamu-Asa- Left Thumb" beside "OL Matty Augustine – Right Foot". So a
# position may carry a dash, and a dash with a space on EITHER side
# separates the name from the ailment. A hyphen with no space on either side
# is part of a name (Viliamu-Asa) - unless the line has no other separator,
# as in Sept.'s "No. 47 DL Jason Onye-Left Ankle": then the LAST such hyphen
# before a capital is the separator, which keeps a hyphenated name whole.
ITEM = re.compile(r"^[•*]\s*(?:No\.?\s*(?P<no>\d+)\s+)?(?P<pos>[A-Z][A-Z/]*)\s*[-–—:]?\s+(?P<body>.+)$")
SEPARATOR = re.compile(r"\s+[-–—]\s*|[-–—]\s+|\s*[–—]\s*")
TIGHT = re.compile(r"^(.*\S)-(?=[A-Z])(.+)$")
# Bumped whenever the reading above changes, so a report recorded by an
# older reading is read again from its PDF rather than reused as it was.
AVAILABILITY_PARSER = 2
MONTHS = {"jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6, "jul": 7,
          "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12}


def report_date(heading_date, season):
    """"SEPT. 21" in the 2026 season -> "2026-09-21". January and February
    belong to the following calendar year: the bowl games."""
    m = re.match(r"\s*([A-Za-z]+)\.?\s*(\d{1,2})", heading_date or "")
    if not m:
        return None
    month = MONTHS.get(m.group(1)[:3].lower())
    if not month:
        return None
    year = int(season) + (1 if month <= 2 else 0)
    return "%04d-%02d-%02d" % (year, month, int(m.group(2)))


def parse_availability(text, season):
    """Game-notes text -> the LAST dated availability report in it.

    The notes open with policy prose headed "AVAILABILITY UPDATES"; only a
    dated heading - "AVAILABILITY UPDATE (SEPT. 21)" - is a report, so the
    prose can never be read as players. `reported` means a report EXISTS,
    not that someone is hurt: a report listing nobody is a report that
    everyone is available, and no report at all is unknown. Those must never
    be confused (docs/decisions/0018)."""
    rows = lines_of(text)
    heads = [i for i, x in enumerate(rows) if REPORT.match(x)]
    if not heads:
        return {"reported": False, "effectiveAt": None, "heading": None, "players": []}
    start = heads[-1]
    heading = rows[start]
    out = {"reported": True,
           "effectiveAt": report_date(REPORT.match(heading).group("date"), season),
           "heading": heading, "players": [], "unread": []}
    status = None
    for line in rows[start + 1:]:
        if (UNIT.match(line) or line.startswith("Pos. No.") or line.upper().startswith("DEPTH CHART")
                or line.lower().startswith("pronunciation guide") or REPORT.match(line)):
            break
        hit = next((st for rx, st in STATUSES if rx.match(line)), None)
        if hit:
            status = hit
            continue
        if status is None:
            continue
        m = ITEM.match(line)
        parts = SEPARATOR.split(m.group("body"), maxsplit=1) if m else []
        if m and len(parts) != 2:
            tight = TIGHT.match(m.group("body"))
            parts = list(tight.groups()) if tight else parts
        if len(parts) != 2:
            # A bullet under a status that is not a player line. The policy
            # note ("Only new additions ...") is expected; anything else is a
            # player this reading missed, and the producer says so out loud.
            if line[:1] in "•*":
                out["unread"].append(line)
            continue
        out["players"].append({"no": m.group("no") or "", "pos": m.group("pos"),
                               "name": parts[0].strip(), "status": status,
                               "detail": parts[1].strip()})
    return out
