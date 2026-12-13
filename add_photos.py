"""Open a page for adding and removing spot photos.

Run `py add_photos.py` from this folder, and press Ctrl+C to stop it. Only Python's standard library is needed.
The page runs on this computer and nobody else can open it. New photos go in photos/private/ until you say you
took them, and removed ones move to photos/removed/, so a wrong click never loses anything.
"""

import json
import os
import re
import secrets
import subprocess
import sys
import threading
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

import build

PORT = 8124
PHOTOS, PRIVATE, REMOVED = build.PHOTOS, build.PRIVATE, build.PHOTOS / "removed"
CREDITS, SOURCES, REMOVED_LIST = build.CREDITS, build.SOURCES, REMOVED / "removed.json"
BIGGEST = 8_000_000  # Bytes. The page shrinks photos to well under this.
TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
TOKEN = secrets.token_urlsafe(24)  # Proves a change came from our page, not some other open website.
LOCK = threading.Lock()


class Problem(Exception):
    """Something the person can fix. The page shows the message."""


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def key_for(path):
    return path.relative_to(PHOTOS).as_posix()


def state():
    """Every spot with its photos, in the order the site shows them."""
    buildings = json.loads(build.read_source("spots.json"))["buildings"]
    spots = {spot["id"]: {
        "id": spot["id"], "name": spot["name"], "where": spot["where"], "page": spot.get("photoPage"),
        "building": building["name"], "aka": building.get("aka", ""), "photos": [],
    } for building in buildings for spot in building["spots"]}
    for path, details in build.saved_photos():
        spot = build.spot_for(path, spots)
        if spot and path.suffix.lower() in TYPES:
            spot["photos"].append({"key": key_for(path), **details})
    removed = [{"key": key_for(REMOVED / name), "name": name, "spot": (build.spot_for(REMOVED / name, spots) or {}).get("id")}
               for name in build.read_json(REMOVED_LIST) if (REMOVED / name).exists()]
    return {"spots": list(spots.values()), "removed": removed[::-1]}


def find(key, *folders):
    """Turn a key from the page into a file, but only one that's really in our folders."""
    for folder in folders:
        for path in build.photo_files(folder):
            if key_for(path) == key and path.suffix.lower() in TYPES:
                return path
    raise Problem("That photo isn't there anymore. Refresh the page.")


def move(path, folder):
    folder.mkdir(exist_ok=True)
    if (folder / path.name).exists():
        raise Problem(f"There's already a {path.name} in {folder.relative_to(build.ROOT).as_posix()}. Rename or delete that one first.")
    return path.rename(folder / path.name)


def take(record, name):
    """Remove one photo's entry from a JSON file and return it."""
    entries = build.read_json(record)
    details = entries.pop(name, None)
    if details is not None:
        write_json(record, entries)
    return details or {}


def put(record, name, details):
    if details:
        write_json(record, {**build.read_json(record), name: details})


def web_link(text):
    text = text.strip()
    if text and (len(text) > 2000 or not re.match(r"https?://[^\s<>\"]+$", text)):
        raise Problem("That doesn't look like a web link. It should start with https://")
    return text


def add(spot, photo, link):
    if spot not in {entry["id"] for entry in state()["spots"]}:
        raise Problem("That spot isn't in spots.json anymore. Refresh the page.")
    if not photo.startswith(b"\xff\xd8\xff"):
        raise Problem("That didn't arrive as a photo. Try it again.")
    # Count removed photos too, so putting one back never lands on a newer one.
    used = [re.fullmatch(rf"{re.escape(spot)}(?:-(\d+))?", path.stem)
            for folder in (PHOTOS, PRIVATE, REMOVED) for path in build.photo_files(folder)]
    number = max((int(match[1] or 1) for match in used if match), default=0) + 1
    PRIVATE.mkdir(exist_ok=True)
    name = f"{spot}-{number}.jpg"
    (PRIVATE / name).write_bytes(photo)
    put(SOURCES, name, {"page": link} if link else {})


def remove(key):
    path = find(key, PHOTOS, PRIVATE)
    move(path, REMOVED)
    details = take(SOURCES if path.parent == PRIVATE else CREDITS, path.name)
    put(REMOVED_LIST, path.name, {"private": path.parent == PRIVATE, "details": details})


def restore(key):
    path = find(key, REMOVED)
    was = build.read_json(REMOVED_LIST).get(path.name, {"private": True, "details": {}})
    move(path, PRIVATE if was["private"] else PHOTOS)
    take(REMOVED_LIST, path.name)
    put(SOURCES if was["private"] else CREDITS, path.name, was["details"])


def mark_own(key, own):
    """Your own photos can be published, so they live in photos/. Everything else stays private."""
    path = find(key, PHOTOS, PRIVATE)
    if path.name in build.read_json(CREDITS) and path.parent == PHOTOS:
        raise Problem("That photo is credited to someone else.")
    if own != (path.parent == PHOTOS):
        move(path, PHOTOS if own else PRIVATE)
        take(SOURCES, path.name)


def set_source(key, link):
    path = find(key, PRIVATE)
    take(SOURCES, path.name)
    put(SOURCES, path.name, {"page": link} if link else {})


def rebuild():
    """Update index.html. Return what went wrong, if anything."""
    result = subprocess.run([sys.executable, "build.py"], cwd=build.ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return None if result.returncode == 0 else (result.stderr.strip().splitlines() or ["The build stopped."])[-1]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, body, kind="application/json", status=200):
        if not isinstance(body, bytes):
            body = (body if isinstance(body, str) else json.dumps(body, ensure_ascii=False)).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", kind if kind.startswith("image/") else f"{kind}; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def is_local(self):
        """Refuse requests that reached us under another name, which is how a website could sneak in."""
        if self.headers.get("Host") in {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}:
            return True
        self.reply({"problem": "Open this from the address it printed."}, status=403)
        return False

    def do_GET(self):
        if not self.is_local():
            return
        path = unquote(urlsplit(self.path).path)
        if path == "/":
            self.reply(build.read_source("add-photos.html").replace("@@TOKEN@@", TOKEN), "text/html")
        elif path == "/styles.css":
            self.reply(build.read_source("styles.css"), "text/css")
        elif path == "/index.html":
            self.reply(build.OUTPUT.read_bytes(), "text/html")
        elif path == "/state":
            with LOCK:
                self.reply(state())
        elif path == "/ping":
            self.reply("mstudy photos", "text/plain")
        elif path.startswith("/photos/"):
            try:
                photo = find(path.removeprefix("/photos/"), PHOTOS, PRIVATE, REMOVED)
                self.reply(photo.read_bytes(), TYPES[photo.suffix.lower()])
            except (Problem, OSError):
                self.reply({"problem": "Not found"}, status=404)
        else:
            self.reply({"problem": "Not found"}, status=404)

    def do_POST(self):
        if not self.is_local():
            return
        size = int(self.headers.get("Content-Length") or 0)
        if size > BIGGEST:
            self.close_connection = True
            return self.reply({"problem": "That photo is too large."}, status=413)
        body = self.rfile.read(size)
        if not secrets.compare_digest(self.headers.get("X-Token", ""), TOKEN):
            return self.reply({"problem": "This page is from an earlier run. Refresh it."}, status=403)
        address = urlsplit(self.path)
        options = {name: values[0] for name, values in parse_qs(address.query).items()}
        try:
            with LOCK:
                if address.path == "/add":
                    add(options.get("spot", ""), body, web_link(options.get("from", "")))
                elif address.path == "/change":
                    change = json.loads(body)
                    key = str(change["key"])
                    match change["action"]:
                        case "remove":
                            remove(key)
                        case "restore":
                            restore(key)
                        case "own":
                            mark_own(key, change["value"] is True)
                        case "source":
                            set_source(key, web_link(str(change["value"])))
                        case _:
                            raise Problem("That button isn't hooked up.")
                else:
                    return self.reply({"problem": "Not found"}, status=404)
                trouble = rebuild()
                self.reply({**state(), "trouble": trouble and f"Saved, but the site couldn't rebuild: {trouble}"})
        except Problem as problem:
            self.reply({"problem": str(problem)}, status=400)
        except (KeyError, TypeError, ValueError, OSError) as problem:
            self.reply({"problem": f"That didn't work: {problem}"}, status=400)


class Server(ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"  # On Windows this would let two copies share one address.
    daemon_threads = True


def already_open():
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/ping", timeout=2) as reply:
            return reply.read() == b"mstudy photos"
    except OSError:
        return False


def main():
    quiet = "--no-browser" in sys.argv[1:]
    if already_open():
        print(f"The photo page is already running at http://127.0.0.1:{PORT}/")
        if not quiet:
            webbrowser.open(f"http://127.0.0.1:{PORT}/")
        return
    try:
        server = Server(("127.0.0.1", PORT), Handler)
    except OSError:
        server = Server(("127.0.0.1", 0), Handler)  # Something else has that port, so take any free one.
    address = f"http://127.0.0.1:{server.server_port}/"
    print(f"Add photos at {address}\nKeep this window open while you use it. Press Ctrl+C here when you're done.", flush=True)
    if not quiet:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Stopped. Your photos are saved.")


if __name__ == "__main__":
    main()
