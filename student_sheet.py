"""Read student-notes.xlsx and lay those notes over the built-in spot data.

Blank cells change nothing. A filled cell always beats what the site already had.
The .xlsx is read with the standard library, so there is nothing to install.
"""

import re
import zipfile
from xml.etree import ElementTree

from times import clock_minutes, day_range, friendly_time, parse_typed_time

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"

RATING_COLUMNS = {
    "Overall": "overall", "Seats": "seats", "Vibe": "vibe", "Warmth": "warmth",
    "Quiet": "quiet", "Outlets": "outlets", "Light": "light",
}
CAN_STAY = "Can stay if already inside"
CLOSES = "Closes on time"
STAY_NOTE = "The doors lock at closing, but you can stay if you’re already inside. Step out and you’re locked out. This is a student tip, not official policy."
ENTRY_CHOICES = {"Anyone": "open", "MCard": "mcard"}
AREAS = {"Central": "central", "The Hill": "hill", "North": "north"}


def read_workbook(path):
    """Return {sheet name: [row, ...]} where each row maps a column letter to its text."""
    with zipfile.ZipFile(path) as book:
        shared = []
        if "xl/sharedStrings.xml" in book.namelist():
            root = ElementTree.fromstring(book.read("xl/sharedStrings.xml"))
            for item in root.findall("m:si", NS):
                # Skip phonetic runs (m:rPh); keep plain text and formatted runs.
                parts = item.findall("m:t", NS) + item.findall("m:r/m:t", NS)
                shared.append("".join(part.text or "" for part in parts))
        rels = ElementTree.fromstring(book.read("xl/_rels/workbook.xml.rels"))
        targets = {rel.get("Id"): rel.get("Target").lstrip("/") for rel in rels}
        workbook = ElementTree.fromstring(book.read("xl/workbook.xml"))
        sheets = {}
        for sheet in workbook.find("m:sheets", NS):
            target = targets[sheet.get(REL)]
            target = target if target.startswith("xl/") else "xl/" + target
            rows = []
            for row in ElementTree.fromstring(book.read(target)).iterfind(".//m:row", NS):
                cells = {}
                for cell in row.findall("m:c", NS):
                    column = re.match(r"[A-Z]+", cell.get("r"))[0]
                    value = cell.find("m:v", NS)
                    if cell.get("t") == "inlineStr":
                        text = "".join(part.text or "" for part in cell.iterfind(".//m:t", NS))
                    elif value is None or value.text is None:
                        continue
                    elif cell.get("t") == "s":
                        text = shared[int(value.text)]
                    else:
                        text = value.text
                    if text.strip():
                        cells[column] = text.strip()
                rows.append(cells)
            sheets[sheet.get("name")] = rows
        return sheets


def table(rows, first_header):
    """Turn rows into dictionaries, starting under the row whose column A is first_header."""
    headers = None
    for cells in rows:
        if headers is None:
            if cells.get("A") == first_header:
                headers = cells
        else:
            record = {headers[column]: text for column, text in cells.items() if column in headers}
            if record:
                yield record


def read_ratings(record, label, notices):
    ratings = {}
    for column, key in RATING_COLUMNS.items():
        if column not in record:
            continue
        try:
            score = round(float(record[column]))
        except ValueError:
            score = 0
        if 1 <= score <= 5:
            ratings[key] = [score, "sheet"]
        else:
            notices.append(f"{label}: {column} should be 1 to 5, not {record[column]!r}. Skipped.")
    return ratings


def usual_close(building, spot):
    """Find the Monday closing time that a 'stays open later' note is measured from."""
    hours = spot.get("doors") or building.get("doors")
    if not hours:
        return None
    closes = [
        clock_minutes(rule["close"]) + 1440 * rule.get("closeDaysLater", 0)
        for rule in hours["regular"]
        if 1 in day_range(rule["days"]) and rule.get("entry", "open") in {"open", "mcard"}
    ]
    return max(closes, default=None)


def apply_notes(record, building, spot, label, notices):
    spot["ratings"].update(read_ratings(record, label, notices))
    if "Best time to go" in record:
        spot["bestTime"] = record["Best time to go"]
    if "When it's packed" in record:
        spot["busy"] = record["When it's packed"]
    if "How to find it" in record:
        spot["where"] = record["How to find it"]
    if "Your take" in record:
        spot["takes"].insert(0, {"by": "sheet", "text": record["Your take"]})

    after = record.get("After closing")
    if after == CLOSES:
        spot["stay"] = None
    elif after == CAN_STAY:
        stay = {"minutes": None, "note": STAY_NOTE}
        if "Until about" in record:
            try:
                until = parse_typed_time(record["Until about"])
                closing = usual_close(building, spot)
                if closing is not None:
                    extra = clock_minutes(until) - closing
                    stay["minutes"] = extra if extra > 0 else extra + 1440
                    stay["note"] = f"{STAY_NOTE} Usually usable until about {friendly_time(until)}."
            except ValueError as problem:
                notices.append(f"{label}: {problem}. Counted as open-ended.")
        spot["stay"] = stay


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def typed_hours(record):
    entry = ENTRY_CHOICES.get(record.get("Who can get in", "Anyone"), "open")
    rules = []
    for days, prefix in (("Mon-Fri", "Weekday"), ("Sat-Sun", "Weekend")):
        if f"{prefix} opens" not in record or f"{prefix} closes" not in record:
            continue
        opening = parse_typed_time(record[f"{prefix} opens"])
        closing = parse_typed_time(record[f"{prefix} closes"])
        rule = {"days": days, "open": "00:00" if opening == "24:00" else opening, "close": closing, "entry": entry}
        if clock_minutes(closing) <= clock_minutes(rule["open"]):
            rule["closeDaysLater"] = 1
        rules.append(rule)
    return {"regular": rules} if rules else None


def add_new_spot(record, data, notices):
    building_name, spot_name = record.get("Building"), record.get("Spot")
    if not building_name or not spot_name:
        notices.append(f"New spots: a row needs both a building and a spot name ({building_name or spot_name}).")
        return
    label = f"New spot {spot_name!r}"
    try:
        hours = typed_hours(record)
    except ValueError as problem:
        notices.append(f"{label}: {problem}. Added without its own hours.")
        hours = None

    building = next((item for item in data["buildings"] if item["name"].lower() == building_name.lower()), None)
    spot = {
        "id": slug(f"{building_name} {spot_name}"), "name": spot_name,
        "where": record.get("How to find it", "Not described yet."),
        "about": record.get("What it's like", "Just added. No description yet."),
        "hoursStatus": "unconfirmed", "tags": [], "ratings": {}, "takes": [],
    }
    if building is None:
        numbers = re.findall(r"-?\d+\.\d+", record.get("Map pin", ""))
        if len(numbers) != 2:
            notices.append(f"{label}: {building_name!r} is a new building, so it needs a map pin. Left out for now.")
            return
        building = {
            "id": slug(building_name), "name": building_name,
            "area": AREAS.get(record.get("Campus"), "central"), "address": "",
            "pin": [float(number) for number in numbers], "doors": hours, "sources": [], "spots": [],
        }
        data["buildings"].append(building)
    elif hours:
        spot["doors"] = hours
    building["spots"].append(spot)
    apply_notes(record, building, spot, label, notices)


def apply_student_sheet(data, path):
    """Update data in place. Returns messages about anything that needs a second look."""
    if not path.exists():
        return [f"No {path.name} found, so only the built-in notes were used."]
    notices = []
    try:
        sheets = read_workbook(path)
    except PermissionError:
        raise SystemExit(f"Close {path.name} in Excel, then build again.")

    places = {spot["id"]: (building, spot) for building in data["buildings"] for spot in building["spots"]}
    used = 0
    for record in table(sheets.get("Spots", []), "id"):
        spot_id = record.get("id")
        if spot_id == "example":
            continue
        if spot_id not in places:
            notices.append(f"Spots sheet: no spot has the id {spot_id!r}.")
            continue
        building, spot = places[spot_id]
        if record.get("Show it?") == "Hide":
            building["spots"].remove(spot)
            notices.append(f"Hidden: {building['name']}, {spot['name']}.")
            continue
        before = (dict(spot["ratings"]), len(spot["takes"]), spot.get("where"), spot.get("busy"), spot.get("stay"))
        apply_notes(record, building, spot, spot["name"], notices)
        after = (spot["ratings"], len(spot["takes"]), spot.get("where"), spot.get("busy"), spot.get("stay"))
        used += before != after or "bestTime" in spot
    for record in table(sheets.get("New spots", []), "Building"):
        if record.get("Spot", "").startswith("EXAMPLE"):
            continue
        add_new_spot(record, data, notices)
    data["buildings"] = [building for building in data["buildings"] if building["spots"]]
    notices.insert(0, f"Used your notes on {used} spots from {path.name}.")
    return notices
