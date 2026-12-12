"""Build index.html from the files in src/ plus the student notes spreadsheet.

Run `py build.py` from this folder. Only Python's standard library is needed.
"""

import json
from datetime import date
from pathlib import Path
from textwrap import indent

from student_sheet import apply_student_sheet
from times import DAYS, clock_minutes, day_range, friendly_range

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "src"
SHEET = ROOT / "student-notes.xlsx"
OUTPUT = ROOT / "index.html"

DAY_MINUTES = 24 * 60
RATINGS = {"overall", "seats", "vibe", "warmth", "quiet", "outlets", "light"}
AREAS = {"central", "hill", "north"}
TAGS = {"quiet", "talk", "food"}
OWN_RATINGS = {"founder", "official", "sheet"}
REVIEW_YEARS = 3  # Published reviews older than this stop counting.


def read_source(filename):
    return (SOURCE / filename).read_text(encoding="utf-8")


def compile_rules(rules, label, groups):
    """Turn readable opening rules into [start, end, entry] minutes from Sunday 12am."""
    windows = []
    for rule in rules:
        entry = rule.get("entry", "open")
        if entry not in {"open", "mcard"} and entry not in groups:
            raise ValueError(f"{label}: unknown entry {entry!r}")
        opening = clock_minutes(rule["open"])
        closing = clock_minutes(rule["close"]) + DAY_MINUTES * rule.get("closeDaysLater", 0)
        if opening >= DAY_MINUTES or closing <= opening:
            raise ValueError(f"{label}: closing time is not after opening time in {rule}")
        for day in day_range(rule["days"]):
            offset = day * DAY_MINUTES
            windows.append([offset + opening, offset + closing, entry])
    return sorted(windows)


def compile_hours(hours, label, groups):
    """Compile every schedule, and keep readable rows so the page can't disagree with the math."""
    if not hours:
        return None
    compiled = {}
    for name in ("regular", "finals"):
        if name not in hours:
            continue
        rules = hours[name]
        compiled[name] = {
            "windows": compile_rules(rules, f"{label} ({name})", groups),
            "rows": [
                [rule["days"].replace("Sun-Sat", "Every day").replace("-", "–"),
                 friendly_range(rule), rule.get("entry", "open")]
                for rule in rules
            ],
        }
    if "regular" not in compiled:
        raise ValueError(f"{label}: hours need a 'regular' schedule")
    return compiled


def split_reviews(sources, today):
    """Give each review a readable date and return the ones too old to use."""
    old = set()
    for key, source in sources.items():
        published = date.fromisoformat(source["published"])
        source["date"] = published.strftime("%b %Y")
        age = today.year - published.year - ((today.month, today.day) < (published.month, published.day))
        if age > REVIEW_YEARS or (age == REVIEW_YEARS and (today.month, today.day) != (published.month, published.day)):
            old.add(key)
    return old


def check_spot(spot, sources, old):
    """Validate a spot, and drop ratings and quotes that rest only on old reviews."""
    label = spot["id"]
    ratings = {}
    for key, (score, origin) in spot["ratings"].items():
        if key not in RATINGS or not 1 <= score <= 5:
            raise ValueError(f"{label}: bad rating {key}={score}")
        if origin in OWN_RATINGS:
            ratings[key] = [score, origin]
            continue
        reviews = set(origin.split("+"))  # Several reviews can back one rating: "gems26+themich24".
        if not reviews <= set(sources):
            raise ValueError(f"{label}: unknown rating origin {origin!r}")
        if reviews - old:
            ratings[key] = [score, "reviews"]
    spot["ratings"] = ratings
    unknown = set(spot["tags"]) - TAGS
    if unknown:
        raise ValueError(f"{label}: unknown tags {unknown}")
    for take in spot["takes"]:
        if take["by"] not in {"founder", "sheet"} and take["by"] not in sources:
            raise ValueError(f"{label}: unknown review source {take['by']!r}")
    spot["takes"] = [take for take in spot["takes"] if take["by"] not in old]


def compile_data(data, today, notices):
    seen = set()
    old = split_reviews(data["reviewSources"], today)
    for key in sorted(old):
        source = data["reviewSources"][key]
        notices.append(f"Left out a review that's over {REVIEW_YEARS} years old: {source['label']}, {source['date']}.")
    groups = data["groups"]
    for building in data["buildings"]:
        if building["area"] not in AREAS:
            raise ValueError(f"{building['id']}: unknown area {building['area']!r}")
        building["doors"] = compile_hours(building.get("doors"), building["id"], groups)
        for spot in building["spots"]:
            if spot["id"] in seen:
                raise ValueError(f"Duplicate spot id {spot['id']!r}")
            seen.add(spot["id"])
            check_spot(spot, data["reviewSources"], old)
            for field in ("doors", "hours"):
                if field in spot:
                    spot[field] = compile_hours(spot[field], spot["id"], groups)
    return data, len(seen)


def build():
    data = json.loads(read_source("spots.json"))
    notices = apply_student_sheet(data, SHEET)
    data, count = compile_data(data, date.today(), notices)
    packed = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")

    html = read_source("template.html")
    for marker, content in {
        "@@STYLES@@": indent(read_source("styles.css").rstrip(), "    "),
        "@@ENGINE@@": read_source("engine.js").rstrip(),
        "@@APP@@": read_source("app.js").rstrip(),
        "@@DATA@@": packed,
    }.items():
        if html.count(marker) != 1:
            raise ValueError(f"template.html should contain {marker} exactly once")
        html = html.replace(marker, content)
    OUTPUT.write_bytes(html.encode("utf-8"))

    print(f"Built {OUTPUT.name}: {count} spots in {len(data['buildings'])} buildings.")
    for notice in notices:
        print(" -", notice)


if __name__ == "__main__":
    build()
