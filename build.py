"""Build index.html from the files in src/ plus the student notes spreadsheet.

Run `py build.py` from this folder. Only Python's standard library is needed.
`py build.py --public` leaves out everything in photos/private/, for a version other people can see.
"""

import json
import re
import sys
from datetime import date
from pathlib import Path
from textwrap import indent

from student_sheet import apply_student_sheet
from times import DAYS, clock_minutes, day_range, friendly_range

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "src"
SHEET = ROOT / "student-notes.xlsx"
PHOTOS = ROOT / "photos"
PRIVATE = PHOTOS / "private"  # Photos without permission to publish. Git ignores this folder.
CREDITS = PHOTOS / "credits.json"
SOURCES = PRIVATE / "sources.json"  # Where each private photo came from.
OUTPUT = ROOT / "index.html"

DAY_MINUTES = 24 * 60
RATINGS = {"overall", "seats", "vibe", "warmth", "quiet", "outlets", "light"}
AREAS = {"central", "hill", "north"}
TAGS = {"quiet", "talk", "food"}
OWN_RATINGS = {"official"}  # U-M's own descriptions. Every other rating is a published student review.
PHOTO_TYPES = {".jpg", ".jpeg", ".png", ".webp"}
DOOR_FIELDS = {"name", "at", "osm", "approx", "wheelchair", "steps", "note", "source", "who", "for"}
FAR_DOOR = 0.0025  # Degrees from the building's pin, about 250 meters. Farther is probably a typo.
NEAR_FOOD = 0.009  # Degrees from the building's pin, under a kilometer. Farther isn't close by.
BIG_PHOTO = 600_000  # Bytes. Anything larger is slow to load on a phone.
REVIEW_YEARS = 3  # Published reviews older than this stop counting.


def read_source(filename):
    return (SOURCE / filename).read_text(encoding="utf-8")


GROUP_KINDS = {"dorm", "school", "shared"}  # Shared: a door that several schools' MCards open, never picked itself.


def check_groups(groups):
    for key, group in groups.items():
        if group.get("kind") not in GROUP_KINDS:
            raise ValueError(f"Group {key}: kind must be one of {sorted(GROUP_KINDS)}")
        if group["kind"] != "shared" and not group.get("name"):
            raise ValueError(f"Group {key}: needs its full name, for the list students pick from")
        if group.get("none") and group.get("opens"):
            raise ValueError(f"Group {key}: a 'none' choice like No dorm can't open anything")
        for other in group.get("opens", []):
            if groups.get(other, {}).get("kind") != "shared":
                raise ValueError(f"Group {key}: opens {other!r}, which isn't a shared group")


def compile_rules(rules, label, groups):
    """Turn readable opening rules into [start, end, entry] minutes from Sunday 12am."""
    windows = []
    for rule in rules:
        entry = rule.get("entry", "open")
        if entry not in {"open", "mcard"} and entry not in groups:
            raise ValueError(f"{label}: unknown entry {entry!r}")
        if groups.get(entry, {}).get("none"):
            raise ValueError(f"{label}: {entry!r} means none, so it can't be who gets in")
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
    reviews = {}
    for who, scores in spot["ratings"].items():
        if who not in OWN_RATINGS and who not in sources:
            raise ValueError(f"{label}: unknown review {who!r}")
        for key, score in scores.items():
            if key not in RATINGS or not 1 <= score <= 5:
                raise ValueError(f"{label}: bad rating from {who}, {key}={score}")
        if who not in old:
            reviews[who] = scores
    spot["ratings"], spot["ratedBy"] = average_reviews(reviews)
    unknown = set(spot["tags"]) - TAGS
    if unknown:
        raise ValueError(f"{label}: unknown tags {unknown}")
    for take in spot["takes"]:
        if take["by"] not in sources:
            raise ValueError(f"{label}: unknown review source {take['by']!r}")
    spot["takes"] = [take for take in spot["takes"] if take["by"] not in old]
    if "visited" in spot:
        date.fromisoformat(spot["visited"])
    if not isinstance(spot.get("desks", False), bool):
        raise ValueError(f"{label}: desks is true or false")
    check_lists(spot, label, "limits", "rooms")


def average_reviews(reviews):
    """Each student review counts once. U-M's description only fills in what no student rated.

    A review with no overall rating gets one from the average of its other ratings, if it gave
    at least two, so it still counts toward the overall.
    Returns {category: [average, "students" or "official", how many]}, and who the students were."""
    students = {}
    for who, scores in reviews.items():
        if who == "official":
            continue
        if "overall" not in scores and len(scores) >= 2:
            scores = {**scores, "overall": sum(scores.values()) / len(scores)}
        students[who] = scores
    combined = {}
    for key in sorted(RATINGS):
        given = [scores[key] for scores in students.values() if key in scores]
        if given:
            combined[key] = [round(sum(given) / len(given), 1), "students", len(given)]
        elif key in reviews.get("official", {}):
            combined[key] = [reviews["official"][key], "official", 1]
    return combined, list(students)


def check_inside(spot, building):
    """Steps from a door to the spot. Each needs a source, or the date a student walked it."""
    inside = spot.get("inside")
    if inside is None:
        return
    label = f"{spot['id']}, inside"
    if not inside.get("ways") or not (inside.get("sources") or inside.get("walked")):
        raise ValueError(f"{label}: needs ways, and sources or the date someone walked it")
    doors = {door["name"] for door in building.get("entrances", [])}
    for way in inside["ways"]:
        if not set(way) <= {"door", "steps", "elevator", "stepFree"} or not way.get("steps"):
            raise ValueError(f"{label}: each way needs steps, and can only have a door, elevator and stepFree")
        if "door" in way and way["door"] not in doors:
            raise ValueError(f"{label}: no door called {way['door']!r} in src/doors.json")
        check_lists(way, label, "steps")
    if "walked" in inside:
        date.fromisoformat(inside["walked"])


AMENITY_FIELDS = {"kind", "label", "about", "url"}


def check_amenities(item, label, kinds):
    """Computers, printing, lockers and the like. A kind from amenityKinds, or "other" with its own label."""
    amenities = item.get("amenities", [])
    if not isinstance(amenities, list):
        raise ValueError(f"{label}: amenities should be a list")
    seen = set()
    for amenity in amenities:
        if not isinstance(amenity, dict):
            raise ValueError(f"{label}: each amenity looks like {{\"kind\": \"printing\", \"about\": \"...\"}}")
        where = f"{label}, amenity {amenity.get('label') or amenity.get('kind')!r}"
        if not set(amenity) <= AMENITY_FIELDS or "kind" not in amenity:
            raise ValueError(f"{where}: needs a kind, and can only have {sorted(AMENITY_FIELDS)}")
        if amenity["kind"] != "other" and amenity["kind"] not in kinds:
            raise ValueError(f"{where}: unknown kind. Add it to amenityKinds, or use \"other\" with a label")
        if amenity["kind"] == "other" and not amenity.get("label"):
            raise ValueError(f"{where}: \"other\" needs a label")
        if "url" in amenity and not amenity["url"].startswith("https://"):
            raise ValueError(f"{where}: url should start with https://")
        name = amenity.get("label") or amenity["kind"]
        if name in seen:
            raise ValueError(f"{where}: listed twice")
        seen.add(name)
    note = item.get("amenitiesNote")
    if note is not None and (not isinstance(note, dict) or not note.get("about") or not set(note) <= {"about", "url"}
                             or not note.get("url", "https://").startswith("https://")):
        raise ValueError(f"{label}: amenitiesNote looks like {{\"about\": \"...\", \"url\": \"https://...\"}}")


def check_lists(item, label, *fields):
    """A string here would be shown one letter at a time, so catch it now."""
    for field in fields:
        value = item.get(field, [])
        if not isinstance(value, list) or not all(isinstance(entry, str) for entry in value):
            raise ValueError(f"{label}: {field} should be a list of sentences or words")


def photo_order(path):
    """Sort fishbowl-10 after fishbowl-2."""
    name, _, number = path.stem.rpartition("-")
    return (name, int(number)) if number.isdigit() else (path.stem, 0)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def photo_files(folder):
    if not folder.exists():
        return []
    return sorted((path for path in folder.iterdir() if path.is_file() and path.suffix != ".json"), key=photo_order)


def saved_photos():
    """Every photo with its credit, in the order the site shows them: students' own, then private, then credited.

    Photos with an "added" date come after the ones without, so new photos never push out the ones already shown."""
    sources, credits = read_json(SOURCES), read_json(CREDITS)
    private = [(path, {"private": True, **sources.get(path.name, {})}) for path in photo_files(PRIVATE)]
    others = [(path, credits.get(path.name, {})) for path in photo_files(PHOTOS)]
    ordered = [photo for photo in others if not photo[1]] + private + [photo for photo in others if photo[1]]
    return sorted(ordered, key=lambda photo: photo[1].get("added", ""))


def spot_for(path, spots):
    """Match fishbowl.jpg or fishbowl-2.jpg to the spot called fishbowl."""
    return spots.get(path.stem) or spots.get(re.sub(r"-\d+$", "", path.stem))


def add_photos(data, notices, public):
    """Attach photos/<spot id>.jpg, or <spot id>-1.jpg, -2.jpg and so on."""
    spots = {spot["id"]: spot for building in data["buildings"] for spot in building["spots"]}
    for name in sorted(set(read_json(CREDITS)) - {path.name for path in photo_files(PHOTOS)}):
        notices.append(f"photos/credits.json mentions {name}, which isn't in the folder.")
    private = len(photo_files(PRIVATE))
    if private:
        notices.append(f"{'Left out' if public else 'Included'} {private} photo{'' if private == 1 else 's'} from photos/private/, which don't have permission to publish.")
    for path, details in saved_photos():
        if public and path.parent == PRIVATE:
            continue
        folder = path.parent.relative_to(ROOT).as_posix()
        spot = spot_for(path, spots)
        if path.suffix.lower() not in PHOTO_TYPES:
            notices.append(f"Skipped {folder}/{path.name}. Photos need to be JPG, PNG or WebP.")
        elif not spot:
            notices.append(f"Skipped {folder}/{path.name}. Its name doesn't match a spot id in src/spots.json.")
        else:
            details = {key: value for key, value in details.items() if key != "added"}
            spot.setdefault("photos", []).append({"src": f"{folder}/{path.name}", **details})
            if path.stat().st_size > BIG_PHOTO:
                notices.append(f"{folder}/{path.name} is {path.stat().st_size / 1e6:.1f} MB. Shrink it so phones load it quickly.")


def add_doors(data, notices):
    """Give each building its doors from src/doors.json. Routes to one without any go to its pin."""
    book = json.loads(read_source("doors.json"))
    buildings = {building["id"]: building for building in data["buildings"]}
    for name, doors in book["buildings"].items():
        if name not in buildings:
            raise ValueError(f"doors.json: no building called {name!r}")
        building = buildings[name]
        spots = {spot["id"] for spot in building["spots"]}
        for door in doors:
            label = f"doors.json, {name}, {door.get('name')}"
            if not {"name", "at"} <= set(door) <= DOOR_FIELDS:
                raise ValueError(f"{label}: needs a name and a place, and can only have {sorted(DOOR_FIELDS)}")
            if ("osm" in door) == ("approx" in door):
                raise ValueError(f"{label}: needs its OpenStreetMap number, or approx if the spot is a guess")
            if any(abs(value - middle) > FAR_DOOR for value, middle in zip(door["at"], building["pin"], strict=True)):
                raise ValueError(f"{label}: too far from the building")
            said = [door[key] for key in ("wheelchair", "source") if door.get(key)]
            if not set(said) <= set(book["sources"]):
                raise ValueError(f"{label}: unknown source in {said}")
            if not set(door.get("for", [])) <= spots:
                raise ValueError(f"{label}: 'for' lists a spot that isn't in this building")
            door.pop("osm", None)
        building["entrances"] = doors
    for building in data["buildings"]:
        if "entrances" not in building:
            notices.append(f"No doors in src/doors.json for {building['name']}, so routes go to the building itself.")
    data["doorSources"] = book["sources"]


FOOD_FIELDS = {"name", "kind", "at", "osm"}
NEARBY_FOOD = 3


def add_food(data, notices):
    """Give each building its places to eat from src/food.json: the ones inside, and up to three close by."""
    book = json.loads(read_source("food.json"))
    buildings = {building["id"]: building for building in data["buildings"]}
    for name, food in book["buildings"].items():
        if name not in buildings:
            raise ValueError(f"food.json: no building called {name!r}")
        if set(food) != {"inside", "nearby"} or len(food["nearby"]) > NEARBY_FOOD:
            raise ValueError(f"food.json, {name}: needs inside and nearby lists, with at most {NEARBY_FOOD} nearby")
        for place in food["inside"] + food["nearby"]:
            if set(place) != FOOD_FIELDS:
                raise ValueError(f"food.json, {name}, {place.get('name')}: needs exactly {sorted(FOOD_FIELDS)}")
            if any(abs(value - middle) > NEAR_FOOD for value, middle in zip(place["at"], buildings[name]["pin"], strict=True)):
                raise ValueError(f"food.json, {name}, {place['name']}: too far from the building")
            place.pop("osm")
        buildings[name]["food"] = food
    missing = [building["name"] for building in data["buildings"] if "food" not in building]
    if missing:
        notices.append(f"No food in src/food.json for {', '.join(missing)}.")
    data["foodSource"] = {**book["source"], "checked": book["checked"]}


PLACE_FIELDS = {"name", "aka", "at", "address", "osm"}
NEAR_ANN_ARBOR = ((42.15, 42.40), (-83.90, -83.55))


def add_places(data):
    """Named buildings from src/places.json, so a starting point can be found by name or nickname."""
    book = json.loads(read_source("places.json"))
    places = []
    for place in book["places"]:
        if set(place) != PLACE_FIELDS:
            raise ValueError(f"places.json, {place.get('name')}: needs exactly {sorted(PLACE_FIELDS)}")
        if not all(low <= value <= high for value, (low, high) in zip(place["at"], NEAR_ANN_ARBOR, strict=True)):
            raise ValueError(f"places.json, {place['name']}: not in Ann Arbor")
        # Empty nicknames and addresses stay out of the page.
        places.append({key: value for key, value in place.items() if key != "osm" and value})
    data["places"] = places
    data["placesSource"] = {**book["source"], "checked": book["checked"]}


def compile_data(data, today, notices):
    seen = set()
    old = split_reviews(data["reviewSources"], today)
    for key in sorted(old):
        source = data["reviewSources"][key]
        notices.append(f"Left out a review that's over {REVIEW_YEARS} years old: {source['label']}, {source['date']}.")
    groups = data["groups"]
    check_groups(groups)
    for building in data["buildings"]:
        if building["area"] not in AREAS:
            raise ValueError(f"{building['id']}: unknown area {building['area']!r}")
        check_lists(building, building["id"], "limits", "calendar", "perks")
        check_amenities(building, building["id"], data["amenityKinds"])
        building["doors"] = compile_hours(building.get("doors"), building["id"], groups)
        for spot in building["spots"]:
            if spot["id"] in seen:
                raise ValueError(f"Duplicate spot id {spot['id']!r}")
            seen.add(spot["id"])
            check_spot(spot, data["reviewSources"], old)
            check_inside(spot, building)
            check_amenities(spot, spot["id"], data["amenityKinds"])
            for field in ("doors", "hours"):
                if field in spot:
                    spot[field] = compile_hours(spot[field], spot["id"], groups)
            # The page has no place for a spot without hours, so find them first.
            if not (spot.get("doors") or building["doors"]):
                raise ValueError(f"{spot['id']}: no hours. Add doors to {building['id']} or to the spot.")
    listed = sum(bool(building.get("amenities")) for building in data["buildings"])
    if listed < len(data["buildings"]):
        notices.append(f"Amenities are listed for {listed} of {len(data['buildings'])} buildings.")
    desks = sum("desks" in spot for building in data["buildings"] for spot in building["spots"])
    if desks < len(seen):
        notices.append(f"Desk space is marked on {desks} of {len(seen)} spots.")
    return data, len(seen)


def build(public=False):
    data = json.loads(read_source("spots.json"))
    notices = apply_student_sheet(data, SHEET)
    add_doors(data, notices)
    add_food(data, notices)
    add_places(data)
    add_photos(data, notices, public)
    data, count = compile_data(data, date.today(), notices)
    packed = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")

    html = read_source("template.html")
    for marker, content in {
        "@@STYLES@@": indent(read_source("styles.css").rstrip(), "    "),
        "@@ENGINE@@": read_source("engine.js").rstrip(),
        "@@MAP@@": read_source("map.js").rstrip(),
        "@@EVENTS@@": read_source("events.js").rstrip(),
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
    build(public="--public" in sys.argv[1:])
