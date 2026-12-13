"""Find out which spots need another look.

Run `py check.py` from this folder. It opens every official page the site relies on, compares it to the copy saved
last time, and lists the lines that changed next to the spots and doors they affect. It never edits src/spots.json.

The saved copies live in page-copies/, which stays on this computer and out of git.
"""

import difflib
import hashlib
import html
import json
import re
import ssl
import subprocess
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

from build import saved_photos, spot_for

ROOT = Path(__file__).resolve().parent
COPIES = ROOT / "page-copies"
BROWSER = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) study-spot-checker"}
SHOW_LINES = 8
OPEN_DATA = {"osm", "mguide"}  # Door sources with no page to compare.
STALE_DAYS = 120  # About a term.
WEEKDAY = r"(?:Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day"
CLOSURE = re.compile(r"(?i)until further notice|temporarily closed|closed for (?:renovation|construction|repair)")
DAILY = re.compile(r"(?i)^(?:open until|open 24 hours|closed\b|opens? )|\btoday\b")  # Lines that follow the clock.


def links(data, book):
    """Every official page, with the names of the spots or doors that rely on it."""
    used = {}
    names = {building["id"]: building["name"] for building in data["buildings"]}
    for building, doors in book["buildings"].items():
        for door in doors:
            for source in {door.get("wheelchair"), door.get("source")} - {None, False, *OPEN_DATA}:
                used.setdefault(book["sources"][source]["url"], set()).add(f"{names[building]}, {door['name']}")
    for building in data["buildings"]:
        for source in building["sources"]:
            used.setdefault(source["url"], set()).add(building["name"])
        for spot in building["spots"]:
            for source in spot.get("inside", {}).get("sources", []):
                if "mguide.app" not in source["url"]:  # Its about page changes with every update.
                    used.setdefault(source["url"], set()).add(f"{building['name']}, {spot['name']} (inside)")
            for source in spot.get("sources", []):
                used.setdefault(source["url"], set()).add(f"{building['name']}, {spot['name']}")
    return used


def readable(page):
    """The main text of a page, one idea per line, without menus or code."""
    main = re.search(r"(?is)<main\b.*?</main>", page)
    text = re.sub(r"(?is)<!--.*?-->|<(script|style|svg|nav|footer|noscript)\b.*?</\1>", " ", main[0] if main else page)
    text = re.sub(r"(?i)<(br|/p|/li|/h\d|/div|/td|/dd|/dt|/tr)\b[^>]*>", "\n", text)
    lines = (re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", line))).strip() for line in text.split("\n"))
    return steady([line for line in lines if line])


def steady(lines):
    """Drop what changes by itself, so only real edits show up. Closure notices get the name above them."""
    kept = []
    for index, line in enumerate(lines):
        line = re.sub(r"\s*\bToday\b(?= [A-Z][a-z]{2}\b|$)", "", line)  # A "Today" label that moves along the week.
        if not line:
            continue
        if CLOSURE.search(line) and len(line) < 40:
            kept.append(": ".join([*lines[max(0, index - 2):index], line]))
        elif len(line) < 80 and DAILY.search(line) or re.fullmatch(r"[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2}", line):
            continue
        elif len(set(re.findall(WEEKDAY, line))) == 7:  # Weeks often start from today, so put them in order.
            line = re.sub(r"(?:, )?\b[A-Z][a-z]+ \d{1,2}\b(?! ?[ap:])", "", line)
            kept += sorted(part.strip() for part in re.split(rf"(?={WEEKDAY})", line) if part.strip())
        else:
            kept.append(line)
    return kept


def open_with_curl(url):
    """Some U-M sites leave out part of their certificate. Windows can fill that in, but Python can't."""
    reply = subprocess.run(["curl", "-sSfL", "--max-time", "30", "-A", BROWSER["User-Agent"], "--", url], capture_output=True, check=True)
    return reply.stdout.decode("utf-8", "replace")


def fetch(url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=BROWSER), timeout=30) as reply:
            if "html" not in reply.headers.get("Content-Type", ""):
                return None, "isn't a web page, so check it by hand"
            return readable(reply.read().decode("utf-8", "replace")), None
    except Exception as problem:  # Any failure just means a person has to look.
        if isinstance(getattr(problem, "reason", None), ssl.SSLCertVerificationError):
            try:
                return readable(open_with_curl(url)), None
            except (OSError, subprocess.SubprocessError):
                pass
        return None, f"couldn't open it ({problem})"


def gaps(data):
    """What each spot is still missing, most gaps first."""
    spots = {spot["id"]: spot for building in data["buildings"] for spot in building["spots"]}
    photos = {spot["id"] for path, _ in saved_photos() if (spot := spot_for(path, spots))}
    found = []
    for building in data["buildings"]:
        for spot in building["spots"]:
            missing = [label for label, absent in {
                "hours": not (building.get("doors") or spot.get("doors")) or spot.get("hoursStatus") == "unconfirmed",
                "student ratings": not set(spot["ratings"]) - {"official"},
                "what's there": not spot.get("setup"),
                "limits": not spot.get("limits"),
                "photo": spot["id"] not in photos,
            }.items() if absent]
            if missing:
                found.append((len(missing), f"{building['name']}, {spot['name']}", missing))
    return sorted(found, key=lambda item: (-item[0], item[1]))


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    data = json.loads((ROOT / "src" / "spots.json").read_text(encoding="utf-8"))
    book = json.loads((ROOT / "src" / "doors.json").read_text(encoding="utf-8"))
    used = links(data, book)
    COPIES.mkdir(exist_ok=True)
    print(f"Opening {len(used)} official pages...\n")
    with ThreadPoolExecutor(4) as pool:
        results = list(pool.map(fetch, used))

    changed = first = 0
    trouble = []
    for url, (lines, problem) in zip(used, results):
        if problem:
            trouble.append(f"{url}\n    {problem}. Used by: {'; '.join(sorted(used[url]))}")
            continue
        copy = COPIES / f"{hashlib.sha256(url.encode()).hexdigest()[:16]}.txt"
        if copy.exists():
            before = copy.read_text(encoding="utf-8").split("\n")[1:]
            edits = [line for line in difflib.ndiff(before, lines) if line[:2] in ("- ", "+ ")]
            if edits:
                changed += 1
                print(f"CHANGED  {url}\n    Used by: {'; '.join(sorted(used[url]))}")
                for line in edits[:SHOW_LINES]:
                    print("   ", "was" if line[0] == "-" else "now", line[2:160])
                if len(edits) > SHOW_LINES:
                    print(f"    and {len(edits) - SHOW_LINES} more lines")
                print()
        else:
            first += 1
            for line in filter(CLOSURE.search, lines):
                print(f"CLOSURE  {url}\n    {line[:200]}\n")
        copy.write_text("\n".join([url, *lines]), encoding="utf-8")

    if trouble:
        print(f"NEEDS A PERSON ({len(trouble)})")
        print(*(f"  {item}" for item in trouble), sep="\n", end="\n\n")
    print(f"{changed} changed, {first} saved for the first time, {len(used) - changed - first - len(trouble)} the same, {len(trouble)} to open by hand.")

    today = date.today()
    age = (today - date.fromisoformat(data["checked"])).days
    if age > STALE_DAYS:
        print(f"Hours were last checked {age} days ago.")
    if today.isoformat() > data["term"]["lastDay"]:
        print(f"{data['term']['name']} is over. Update term, finals and checked in src/spots.json.")

    missing = gaps(data)
    if missing:
        print(f"\nSPOTS WITH GAPS ({len(missing)})")
        for _, name, parts in missing:
            print(f"  {name}: {', '.join(parts)}")


if __name__ == "__main__":
    main()
