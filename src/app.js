"use strict";

(() => {
  const data = JSON.parse(document.getElementById("spot-data").textContent);
  const E = StudyEngine;
  const $ = id => document.getElementById(id);

  const FIRST_RESULTS = 6;
  const SAVED_MOST = 3;            // Saved starting places.
  const PLACES_SHOWN = 5;          // Saved and recent places together in the "from" list. Saved ones come first.
  const MOVED_MILES = 0.03;        // Ignore GPS wobble smaller than about 50 yards.
  const FAR_MILES = 5;             // Farther than this from campus, trip times stop meaning much.
  const PRIORITIES = [
    ["commute", "Short trip"], ["vibe", "Nice vibe"], ["warmth", "Being warm"],
    ["quiet", "Quiet"], ["talk", "Okay to talk"], ["outlets", "Outlets"], ["desks", "Desk space"], ["light", "Daylight"],
    ["food", "Food nearby"],
  ];
  const RATINGS = [
    ["overall", "Overall"], ["seats", "Getting a seat"], ["vibe", "Vibe"], ["warmth", "Warmth"],
    ["quiet", "Quiet"], ["outlets", "Outlets"], ["light", "Daylight"],
  ];
  const PART_LABELS = {
    time: "Open long enough", commute: "Trip", seats: "Getting a seat", vibe: "Vibe", warmth: "Warmth", quiet: "Quiet",
    talk: "Okay to talk", outlets: "Outlets", desks: "Desk space", light: "Daylight", food: "Food nearby", student: "Student rating",
  };
  const GAP_WORDS = { hours: "confirmed hours", limits: "what could get in the way", setup: "what the seating is like", photo: "a photo", ratings: "student ratings", amenities: "amenities like printers and lockers" };
  const TAG_WORDS = { quiet: "Quiet", talk: "Okay to talk", food: "Food nearby" };
  const AREAS = { central: "Central Campus", hill: "The Hill", north: "North Campus" };

  const places = new Map();
  for (const building of data.buildings) {
    for (const spot of building.spots) places.set(spot.id, { spot, building });
  }

  /* ---------- Small helpers ---------- */

  // Build an element. Text always goes in as text, never as HTML.
  function h(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "style") for (const [name, setting] of Object.entries(value)) node.style.setProperty(name, setting);
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? "" : value);
    }
    node.append(...children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false));
    return node;
  }

  const external = (label, url, extra = {}) =>
    h("a", { href: url, target: "_blank", rel: "noopener noreferrer", ...extra }, label);

  const store = {
    read() {
      try { return JSON.parse(localStorage.getItem("mstudy")) ?? {}; } catch { return {}; }
    },
    write(value) {
      try { localStorage.setItem("mstudy", JSON.stringify(value)); } catch { /* Private mode: just don't save. */ }
    },
  };

  function annArborNow() {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Detroit", weekday: "long", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
    return {
      date: `${parts.year}-${parts.month}-${parts.day}`,
      day: E.DAY_NAMES.indexOf(parts.weekday),
      minutes: Number(parts.hour) * 60 + Number(parts.minute),
    };
  }

  function addDays(date, count) {
    const moved = new Date(date + "T12:00:00Z");
    moved.setUTCDate(moved.getUTCDate() + count);
    return moved.toISOString().slice(0, 10);
  }

  const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

  const prettyDate = (date, options = { month: "short", day: "numeric" }) =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(new Date(date + "T12:00:00Z"));

  /* ---------- What the person asked for ---------- */

  const saved = store.read();
  const state = {
    from: "me",           // "me", or "place" for a place they searched for or saved.
    place: null,          // That place: { label, name, address, pin }, plus a nickname if they named it.
    saved: [],
    recent: [],           // Newest first. Never holds a saved place.
    favorites: (saved.favorites ?? []).filter(id => places.has(id)),  // Spot ids, newest first.
    remember: saved.remember !== false,  // Off means nothing is kept on this device.
    need: saved.need === "open" ? null : Number(saved.need) || 180,  // Minutes, or null for "who knows how long".
    theme: saved.theme ?? "system",
    myPin: null,
    // Only buttons that still exist. "Getting a seat" was taken out on December 13, 2026.
    priorities: new Set((saved.priorities ?? []).filter(key => PRIORITIES.some(([known]) => known === key))),
    // Dorms and schools they picked. A shared door, like the Art & Architecture Building's, comes with the school.
    access: new Set((saved.access ?? []).filter(id => data.groups[id] && data.groups[id].kind !== "shared")),
    showAll: false,
    asMap: false,
    expanded: new Set(),  // Cards with their schedule open, so a refresh doesn't close them.
  };

  function save() {
    if (!state.remember) return store.write({ remember: false });
    store.write({
      need: state.need ?? "open", campus: campus(), mapsApp: $("maps-app").value,
      priorities: [...state.priorities], access: [...state.access], theme: state.theme,
      from: state.from === "place" ? `place:${keyOf(state.place)}` : "me", saved: state.saved, recent: state.recent,
      favorites: state.favorites,
    });
  }

  // Ask the browser not to clear the site's storage when space runs low. It may say no, and that's fine.
  const keepStorage = () => navigator.storage?.persist?.().catch(() => {});

  /* Places are known by where they are, so the same building found twice is one place.
     Older versions saved one searched place as "place", so it joins the recent ones. */
  function keyOf(place) { return place.pin.join(","); }
  const without = (list, place) => list.filter(other => keyOf(other) !== keyOf(place));
  {
    const isPlace = place => typeof place?.label === "string" && place.pin?.length === 2 && place.pin.every(Number.isFinite);
    state.saved = (saved.saved ?? []).filter(isPlace).slice(0, SAVED_MOST);
    const recent = [saved.place, ...(saved.recent ?? [])].filter(isPlace);
    state.recent = recent.filter((place, index) => recent.findIndex(other => keyOf(other) === keyOf(place)) === index)
      .filter(place => !state.saved.some(other => keyOf(other) === keyOf(place))).slice(0, PLACES_SHOWN);
    const key = saved.from === "place" ? saved.place && keyOf(saved.place) : saved.from?.startsWith?.("place:") && saved.from.slice(6);
    state.place = key ? [...state.saved, ...state.recent].find(place => keyOf(place) === key) ?? null : null;
    state.from = state.place ? "place" : "me";
  }

  // "system" follows their device, even if it changes while the page is open.
  const deviceLight = matchMedia("(prefers-color-scheme: light)");
  function applyTheme() {
    const shown = state.theme === "system" ? (deviceLight.matches ? "light" : "dark") : state.theme;
    if (document.documentElement.dataset.theme === shown) return;
    document.documentElement.dataset.theme = shown;
    document.querySelector("meta[name=theme-color]").content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
    StudyMap.restyle();
  }

  const campus = () => document.querySelector("[name=campus]:checked").value;

  function leaving() {
    const now = annArborNow();
    if ($("when").value === "now" || !$("time").value) return { ...now, isNow: true };
    const [hour, minute] = $("time").value.split(":").map(Number);
    const ahead = Number($("day").value);
    return { date: addDays(now.date, ahead), day: (now.day + ahead) % 7, minutes: hour * 60 + minute, isNow: false };
  }

  // Where trips are measured from: your location, the place you picked, or the fallback.
  function startPin() {
    if (state.from === "place") return state.place.pin;
    return state.myPin ?? data.fallbackStart.pin;
  }

  function context() {
    const when = leaving();
    return {
      when,
      at: when.day * E.DAY + when.minutes,
      need: state.need,
      from: startPin(),
      hubs: data.busHubs,
      access: new Set([...state.access].flatMap(id => [id, ...(data.groups[id].opens ?? [])])),
      finals: inFinals(when.date) && (when.day + 1 + daysBetween(when.date, data.finals.to)) * E.DAY,
      priorities: state.priorities,
      eventDuring: (spot, building, from, until) => StudyEvents.clash(when.date, building, spot, when.minutes + from, when.minutes + until),
    };
  }

  const inCampus = building => {
    const wanted = campus();
    return wanted === "any" || (wanted === "north") === (building.area === "north");
  };

  /* ---------- Turning results into words ---------- */

  function entryWords(entry) {
    if (entry === "mcard") return "MCard to get in";
    const group = data.groups[entry];
    return group ? `${group.label} ${group.kind === "dorm" ? "residents" : "students"}` : "";
  }

  // [sentence, tone]. `at` is when you'd be at the door. `need` is null for an open-ended session.
  function statusWords(status, at, need) {
    if (status.state === "open") {
      const left = status.leaveBy - at;
      const target = need ?? E.OPEN_ENDED.least;
      const tone = left >= target ? "good" : left >= target / 3 ? "warn" : "bad";
      if (status.staysLate) {
        const after = status.leaveBy === Infinity ? "stay as late as you want" : `stay until about ${E.clock(status.leaveBy)}`;
        return [`Get in by ${E.clock(status.doorsLock)}, then ${after}`, tone];
      }
      if (status.leaveBy === Infinity) return ["Open all day and night", tone];
      const until = E.clockFrom(at, status.leaveBy);
      if (left < target) return [`Closes at ${until}, so you’d get ${E.span(left)}`, tone];
      return [`Open until ${until}${need === null && left <= 12 * 60 ? ` (${E.span(left)})` : ""}`, tone];
    }
    if (status.state === "locked") return ["Doors are locked. Only works if you’re already inside", "off"];
    if (status.state === "restricted") {
      const who = (status.needs ?? []).map(entryWords).filter(Boolean).join(" or ");
      const opens = status.opens === null ? "" : ` Opens to everyone ${E.clockFrom(at, status.opens)}`;
      return [`Only ${who || "certain people"} can get in now.${opens}`, "off"];
    }
    return [status.opens === null ? "Closed" : `Closed. Opens ${E.clockFrom(at, status.opens)}`, "off"];
  }

  const tripWords = trip => `${trip.minutes} min ${trip.mode === "bus" ? "by bus" : "walk"}`;

  // The door they picked on the map, or else the best one from where they're starting.
  const pickedDoors = new Map();
  const doorTo = (spot, building) => pickedDoors.get(spot.id) ?? E.doorFor(spot, building, startPin());

  const placeFor = (spot, building) => encodeURIComponent(doorTo(spot, building).at.join(","));

  // Opens the map app. Starting from "where I am" leaves the start blank, so it uses live GPS.
  function directionsUrl(spot, building, mode) {
    const place = placeFor(spot, building);
    const start = state.from === "me" ? "" : encodeURIComponent(startPin().join(","));
    return $("maps-app").value === "apple"
      ? `https://maps.apple.com/?daddr=${place}${start && `&saddr=${start}`}&dirflg=${mode === "bus" ? "r" : "w"}`
      : `https://www.google.com/maps/dir/?api=1&destination=${place}${start && `&origin=${start}`}&travelmode=${mode === "bus" ? "transit" : "walking"}`;
  }

  /* ---------- Doors ---------- */

  const wheelchair = () => h("span", { class: "wheelchair", role: "img", "aria-label": "Wheelchair accessible" });
  const doorName = door => door.wheelchair ? [door.name, " ", wheelchair()] : door.name;

  // What to know about a door, as sentences.
  const doorFacts = door => [
    door.who && `${sentence(door.who)} only.`,
    door.steps && "There are steps up to it.",
    door.note,
    door.approx && "Its exact spot isn’t mapped, so look around once you’re close.",
  ].filter(Boolean).join(" ");

  const doorLine = door => door.middle ? ["No doors are mapped here yet, so this goes to the building."]
    : [h("strong", {}, "Door: "), doorName(door), doorFacts(door) && `. ${doorFacts(door)}`];

  // Who the student ratings came from. Each review counts once, and the scores are averaged.
  function raters(spot) {
    if (!spot.ratedBy.length) return null;
    const list = spot.ratedBy.map(who => data.reviewSources[who]).flatMap(({ label, url, date }, index, all) =>
      [index === 0 ? "" : index === all.length - 1 ? " and " : ", ", external(label, url), ` (${date})`]);
    const count = spot.ratedBy.length;
    return h("p", { class: "hint" }, count === 1 ? "From one review: " : `From ${count} reviews, each counted once: `, list, ".");
  }

  // Label and value pairs, like "What's there: ...". Pairs with no value are left out.
  function pairs(list) {
    const shown = list.filter(([, value]) => value);
    return shown.length ? h("dl", { class: "pairs" }, shown.map(([label, value]) => h("div", {}, h("dt", {}, label), h("dd", {}, value)))) : null;
  }

  // A row that opens to show more, for anything long.
  const more = (label, ...children) => h("details", { class: "more" }, h("summary", {}, label), children);

  // "A, B and C" as links.
  const linkList = sources => sources.flatMap(({ label, url }, index, all) =>
    [index === 0 ? "" : index === all.length - 1 ? " and " : ", ", external(label, url)]);

  // Steps from the door to the spot, for spots where someone wrote them down. Null for the rest.
  function insideHelp(spot, building, door, open = false) {
    const [way, ...others] = E.insideWays(spot, door);
    if (!way) return null;
    const plan = spot.plan ?? building.plan;
    const named = name => {
      const known = building.entrances?.find(option => option.name === name);
      return known ? doorName(known) : name;
    };
    const steps = ({ steps }) => h("ol", {}, steps.map(step => h("li", {}, step)));
    const walked = spot.inside.walked && new Date(`${spot.inside.walked}T12:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    return h("details", { class: "inside more", open },
      h("summary", {}, "Need help finding the spot?"),
      way.door && way.door !== door?.name ? h("p", { class: "hint" }, "These start from the ", named(way.door), ".") : null,
      steps(way),
      way.elevator ? h("p", {}, h("strong", {}, "Rather take the elevator? "), way.elevator) : null,
      others.map(other => [
        h("p", {}, h("strong", {}, other.stepFree && !door?.wheelchair ? "Need to avoid stairs? " : "", "From the ", named(other.door), ":")),
        steps(other)]),
      h("p", { class: "hint" },
        plan ? [external("Floor plan", plan), " · "] : null,
        walked ? `Walked by a student on ${walked}. ` : null,
        spot.inside.sources?.length ? ["From ", linkList(spot.inside.sources), "."] : null));
  }

  // U-M's own map has every door. Nothing says it can be copied, so link to it.
  function officialDoors({ pin: [lat, lng] }) {
    const near = (value, by) => (value + by).toFixed(5);
    const view = new URLSearchParams({
      layers: "accessibility", minLat: near(lat, -.0009), maxLat: near(lat, .0009), minLon: near(lng, -.0012), maxLon: near(lng, .0012),
    });
    return external("See every door on U-M’s map", `https://map.fo.umich.edu/?${view}`);
  }

  // Every mapped door, with what to know about each, and where the list came from.
  function doorDetails(building) {
    const doors = building.entrances ?? [];
    const told = doors.filter(door => door.wheelchair || doorFacts(door));
    const rest = doors.filter(door => !told.includes(door)).map(door => door.name);
    const from = new Set(doors.flatMap(door => [door.approx ? null : "osm", door.wheelchair, door.source]).filter(Boolean));
    const credits = linkList([...from].map(key => data.doorSources[key]));
    return h("div", { class: "doors" },
      told.length ? h("ul", {}, told.map(door => h("li", {}, h("strong", {}, doorName(door)), doorFacts(door) && ` ${doorFacts(door)}`))) : null,
      rest.length ? h("p", {}, `${told.length ? "Also: " : ""}${rest.join(", ")}`) : null,
      h("p", { class: "hint" }, credits.length ? ["From ", credits, ". "] : null, officialDoors(building), "."));
  }

  /* ---------- Showing the way ---------- */

  const OFF_PATH = 35;         // Meters from the path before it counts as leaving it.
  const ARRIVED = 30;          // Meters from the door that count as being there.
  const STARTED = 20;          // Meters walked before the map starts following along.
  const REROUTE_WAIT = 15000;  // The router is free and shared, so don't ask it often.
  const ROUTE_MARGINS = { top: 50, right: 45, bottom: 105, left: 45 };  // Keeps the door above the Follow me button.
  const ROUTE_WAIT = 1100;     // Its rules allow one request a second, however fast someone taps.
  const TOO_FAR = 5;           // Miles from campus where walking directions stop making sense.
  const METERS = 1609.34;

  const metersBetween = (a, b) => E.milesBetween(a, b) * METERS;
  const sentence = text => text[0].toUpperCase() + text.slice(1);
  const landmarks = data.buildings.map(({ name, pin }) => ({ name, pin }));
  const turnWords = step => `${step.turn ?? `head ${step.heading}`}${step.street ? ` onto ${step.street}` : ""}${step.near ? ` near ${step.near}` : ""}`;

  // Report where they are until the returned function is called.
  function follow(onMove, onLost = () => {}) {
    const id = navigator.geolocation.watchPosition(
      ({ coords }) => onMove([coords.latitude, coords.longitude], coords.accuracy), onLost,
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 });
    return () => navigator.geolocation.clearWatch(id);
  }

  let endRoute = () => {};  // Stops the map and the GPS when the route is hidden or the spot is closed.

  // The two campus bus stops the trip times use.
  const STOPS = {
    central: { name: "CCTC", stop: "the CCTC bus stop" },
    north: { name: "Pierpont Commons", stop: "the bus stops at Pierpont Commons" },
  };
  const NEAR_STOP = 200;  // Meters from the stop where they get off that count as being off the bus.
  const MAGIC_BUS = "https://mbus.ltp.umich.edu/";  // U-M's own live bus map and arrival times.
  const busDoors = new Set();  // Spots whose door was picked for arriving by bus, not by the student.

  /* Walking directions on a live map. It draws the way first, and follows along once they tap Start,
     greying out what they've walked. By bus, it walks them to the stop, waits out the ride, then walks
     them from the stop where they get off to the door. Google Maps and Magic Bus come first; this is the backup. */
  async function walkMap(body, spot, building, onDoor, bus = null) {
    // By bus, the closest door is the one closest to where they get off. Walking goes back to the closest to the start.
    if (bus && !pickedDoors.has(spot.id)) {
      pickedDoors.set(spot.id, E.doorFor(spot, building, bus.off.pin));
      busDoors.add(spot.id);
      onDoor();
    } else if (!bus && busDoors.delete(spot.id)) {
      pickedDoors.delete(spot.id);
      onDoor();
    }
    let door = doorTo(spot, building);
    const cleanups = [];
    let stopped = false;
    let untrack = () => {};
    endRoute = () => {
      stopped = true;
      untrack();
      for (const cleanup of cleanups) cleanup();
      endRoute = () => {};
    };

    const next = h("p", { class: "next", role: "status" }, "Finding the way…");
    const left = h("p", { class: "facts" });
    const startButton = h("button", { class: "button track", type: "button", hidden: true }, "Start");
    const stepList = h("div", {});
    const stepsBox = h("details", { class: "more steps", hidden: true }, h("summary", {}, "Steps"), stepList);
    const aim = h("p", { class: "aim" }, doorLine(door));
    const help = h("div", { class: "help", hidden: true });
    let helpFor = null;  // The door the help was drawn for, so it isn't redrawn on every GPS reading.
    const holder = h("div", { class: "map" });
    const followButton = h("button", { class: "button follow", type: "button", hidden: true }, "Follow me");
    const frame = h("div", { class: "map-frame" }, holder, followButton);
    const others = h("details", { class: "other-doors more", hidden: true });
    body.append(h("div", { class: "now-line" }, h("div", {}, next, left), startButton), stepsBox, help, aim, frame, others);

    // Walking to the door, or by bus: walking to the stop, then riding.
    const STAGES = ["stop", "ride", "door"];
    let stage = bus ? "stop" : "door";
    let path = null;   // The walk they're on now.
    let steps = [];    // Its turns.
    let after = null;  // By bus, before they get off: the walk from the stop to the door.
    let afterFor = null;
    let turnItems = [];  // The list rows for the walk they're on, to mark off as they go.

    const minutes = found => found ? ` · ${Math.max(1, Math.round(found.minutes))} min` : "";
    const turnRow = step => h("li", {}, `${sentence(turnWords(step))}, ${E.distance(step.length)}`);
    const showSteps = () => {
      turnItems = path && stage !== "ride" ? steps.map(step => [turnRow(step), step]) : [];
      const current = h("ol", { class: "turns" }, turnItems.map(([item]) => item));
      const ends = [h("li", { class: "end" }, doorLine(door)), h("li", { class: "end" }, h("strong", {}, "Inside: "), spot.where)];
      if (!bus) {
        current.append(...ends);
        stepList.replaceChildren(current);
      } else {
        const order = name => Math.sign(STAGES.indexOf(name) - STAGES.indexOf(stage));
        const leg = (name, title, list) => h("li", { class: ["done", "now", null][order(name) + 1] }, h("p", { class: "leg" }, title), list);
        const later = h("ol", { class: "turns" }, after && stage !== "door" ? E.directions(after.points, after.names, landmarks).map(turnRow) : []);
        const doorTurns = stage === "door" ? current : later;
        doorTurns.append(...ends);
        stepList.replaceChildren(h("ol", { class: "legs" },
          leg("stop", [`Walk to ${bus.on.stop}`, stage === "stop" ? minutes(path) : null], stage === "stop" ? current : null),
          leg("ride", `Take a campus bus to ${bus.off.name}`, null),
          leg("door", ["Walk to ", door.middle ? building.name : `the door: ${door.name}`, minutes(stage === "door" ? path : after)], doorTurns)));
      }
      stepsBox.hidden = !path && !after;
      markSteps();
    };
    // The turn they're on is marked, and the ones behind them are checked off.
    const markSteps = (done = 0) => {
      const coming = steps.findIndex(step => step.at > done + 4);
      const on = coming === -1 ? steps.length - 1 : Math.max(0, coming - 1);
      turnItems.forEach(([item], index) => {
        item.classList.toggle("done", index < on);
        item.classList.toggle("now", index === on);
      });
    };

    let map;
    try {
      map = await StudyMap.create(holder, door.at, 16);
    } catch {
      if (stopped) return;
      next.textContent = "The map couldn’t load.";
      left.textContent = "Use the maps app above instead.";
      frame.remove();
      return;
    }
    if (stopped) { map.remove(); return; }
    cleanups.push(() => map.remove());

    let useDoor = () => {};
    const doors = building.entrances ?? [door];
    const marks = doors.map(option => {
      const mark = h("button", {
        class: `door${option.approx || option.middle ? " about" : ""}`, type: "button", title: option.name,
        "aria-label": `${option.name}${option.wheelchair ? ", wheelchair accessible" : ""}`, onclick: () => useDoor(option),
      }, option.wheelchair ? wheelchair() : null);
      StudyMap.marker(map, mark, option.at);
      return [option, mark];
    });
    const showDoor = () => {
      for (const [option, mark] of marks) mark.setAttribute("aria-pressed", String(option === door));
      aim.replaceChildren(...doorLine(door).flat().filter(Boolean));
      const rest = doors.filter(option => option !== door);
      others.hidden = rest.length === 0;
      others.replaceChildren(
        h("summary", {}, "Use another door", !door.wheelchair && rest.some(option => option.wheelchair) ? [" ", wheelchair()] : null),
        h("div", { class: "chips" }, rest.map(option => h("button", { type: "button", onclick: () => useDoor(option) }, doorName(option)))));
    };
    showDoor();
    const setDoor = option => {
      door = option;
      pickedDoors.set(spot.id, option);
      busDoors.delete(spot.id);
      others.open = false;
      showDoor();
      onDoor();
    };
    useDoor = setDoor;
    if (bus) {
      for (const [role, stop] of [["Get on", bus.on], ["Get off", bus.off]]) {
        StudyMap.marker(map, h("span", { class: "stop", role: "img", "aria-label": `${role} at ${stop.stop}` }, "Bus"), stop.pin, { anchor: "bottom", offset: [0, -8] });
      }
    }

    const live = state.from === "me";
    let here = startPin();
    if (live && !state.myPin) {
      next.textContent = "Here’s where it is.";
      left.textContent = "Share your location to see the way there.";
      return;
    }
    if (E.milesBetween(here, data.busHubs.central) > TOO_FAR) {
      next.textContent = "You’re too far away to walk this one.";
      left.textContent = "Use the maps app above for the full trip.";
      return;
    }
    const me = StudyMap.marker(map, h("span", { class: live ? "me" : "start", role: "img", "aria-label": live ? "You" : "Start" }), here);

    let gap = 0;       // How far the path starts from where they're standing, like inside a building.
    let asked = 0;
    let queue = Promise.resolve();
    let strays = 0;
    let following = false;
    let tracking = false;
    let origin = here;
    let located = false;  // The first reading can be far from where they last were, so check it once.

    // The router is shared, so ask it at most once a second, one question at a time.
    const route = (from, to) => {
      const turn = queue.then(async () => {
        const wait = asked + ROUTE_WAIT - Date.now();
        if (wait > 0) await new Promise(done => setTimeout(done, wait));
        asked = Date.now();
        return StudyMap.walkingPath(from, to);
      });
      queue = turn.catch(() => {});
      return turn;
    };
    const goal = () => stage === "stop" ? bus.on.pin : door.at;
    const nearStop = () => metersBetween(here, bus.on.pin) < ARRIVED + 20;
    const offTheBus = () => metersBetween(here, bus.off.pin) < NEAR_STOP;

    // The way ahead in full color, and what they've already walked in grey.
    const drawProgress = (done = 0) => {
      const [walked, ahead] = path ? E.splitAt(path.points, done) : [[], []];
      StudyMap.drawPath(map, walked, "walked");
      StudyMap.drawPath(map, ahead);
    };

    const findPath = async () => {
      const target = goal();
      const found = await route(here, target);
      if (stopped || goal() !== target) return;
      path = found;
      origin = here;
      gap = E.progress(path.points, here).away;
      strays = 0;
      steps = E.directions(path.points, path.names, landmarks);
      drawProgress();
      showSteps();
    };

    // By bus, the walk after the ride, shown fainter until they get off.
    const findAfter = async () => {
      if (!bus || stage === "door" || afterFor === door) return;
      const forDoor = door;
      let found = null;
      try { found = await route(bus.off.pin, door.at); } catch { /* The steps just leave out its minutes. */ }
      if (stopped || forDoor !== door || stage === "door") return;
      after = found;
      afterFor = door;
      StudyMap.drawPath(map, after?.points ?? [], "after");
      showSteps();
    };

    const atTheEnd = () => {
      const { left: togo, away } = E.progress(path.points, here);
      return togo < ARRIVED && away < OFF_PATH;
    };

    const describe = () => {
      if (stage === "ride") {
        next.textContent = `Take a campus bus to ${bus.off.name}`;
        left.textContent = tracking ? "Once you get off, the walk to the door shows up here." : "Then walk to the door from there.";
        help.hidden = true;
        return;
      }
      if (tracking && stage === "door" && (metersBetween(here, door.at) < ARRIVED || (path && atTheEnd()))) {
        next.textContent = "You’re here.";
        left.textContent = [spot.where, building.doorNote].filter(Boolean).join(" ");
        if (helpFor !== door) {
          helpFor = door;
          help.replaceChildren(insideHelp(spot, building, door) ?? "");
        }
        help.hidden = !help.firstElementChild;
        drawProgress(Infinity);
        markSteps(Infinity);
        return;
      }
      help.hidden = true;
      if (!path) {
        next.textContent = "Couldn’t get walking directions right now.";
        left.textContent = "The map still works, or use the maps app above.";
        return;
      }
      const { done, left: togo } = E.progress(path.points, here);
      const coming = steps.find(step => step.at > done + 4);
      const until = coming && coming.at - done;
      next.textContent = !coming ? `Keep going for ${E.distance(togo)}`
        : done < STARTED ? `${sentence(turnWords(steps[0]))} for ${E.distance(until)}, then ${turnWords(coming)}`
        : until < 15 ? `${sentence(turnWords(coming))} now`
        : `In ${E.distance(until)}, ${turnWords(coming)}`;
      left.textContent = `${Math.max(1, Math.round(path.minutes * togo / path.meters))} min, ${E.distance(togo)} to go${stage === "stop" ? " to the stop" : ""}`;
      drawProgress(tracking ? done : 0);
      markSteps(done);
    };

    // Keeps the old path if a new one can't be found. Asks again once the wait is up.
    const tryPath = async () => {
      try { await findPath(); } catch { /* describe() explains. */ }
      if (!stopped) describe();
    };

    const showTrip = async () => {
      const later = bus && stage !== "door" ? [bus.off.pin, door.at] : [];
      StudyMap.fit(map, [here, goal(), ...later], ROUTE_MARGINS);
      if (stage === "ride") {
        path = null;
        steps = [];
        drawProgress();
        showSteps();
        describe();
      } else await tryPath();
      await findAfter();
      if (!stopped && !following && (path || after)) {
        StudyMap.fit(map, [here, ...(path?.points ?? []), ...later, ...(after?.points ?? [])], ROUTE_MARGINS);
      }
    };

    // By bus: at the first stop they wait, and once they're off the bus they walk to the door.
    const moveAlong = () => {
      if (stage !== "door" && offTheBus()) {
        stage = "door";
        after = null;
        StudyMap.drawPath(map, [], "after");
        path = null;
        next.textContent = "Finding the way…";
        showTrip();
        return true;
      }
      if (stage === "stop" && (nearStop() || (path && atTheEnd()))) {
        stage = "ride";
        showTrip();
        return true;
      }
      return false;
    };

    useDoor = option => {
      if (option === door) return;
      setDoor(option);
      if (stage !== "door") {
        StudyMap.drawPath(map, [], "after");
        after = null;
        showSteps();
        findAfter();
        return;
      }
      path = null;
      steps = [];
      stepsBox.hidden = true;
      drawProgress();
      next.textContent = "Finding the way…";
      left.textContent = "";
      showTrip();
    };
    if (bus) {  // Starting at the stop means the ride is next. Already across means just the walk is left.
      if (live && (offTheBus() || metersBetween(here, bus.off.pin) < metersBetween(here, bus.on.pin))) stage = "door";
      else if (nearStop()) stage = "ride";
    }
    await showTrip();
    if (stopped || !live) return;

    // Keep the zoom they chose. A reading that lands mid-zoom would otherwise stop it partway.
    let followZoom = 17.5;
    const setFollowing = on => {
      following = on;
      followButton.hidden = !tracking || on;
      if (on) StudyMap.centerOn(map, here, followZoom);
    };
    followButton.addEventListener("click", () => setFollowing(true));
    map.on("dragstart", () => setFollowing(false));
    map.on("zoomend", event => { if (event.originalEvent) followZoom = map.getZoom(); });

    // Following along only starts when they ask, like other map apps.
    const onMove = (pin, accuracy) => {
      here = pin;
      state.myPin = pin;
      StudyMap.move(me, pin);
      if (following) StudyMap.centerOn(map, pin, followZoom);
      if (bus && moveAlong()) return;
      if (stage === "ride") return describe();
      const moved = !located && metersBetween(origin, pin) > OFF_PATH + accuracy;
      located = true;
      if (moved) {
        next.textContent = "Finding the way…";
        showTrip();
        return;
      }
      const canAsk = Date.now() - asked > REROUTE_WAIT;
      if (!path) {
        if (canAsk) tryPath();
        else describe();
        return;
      }
      strays = E.progress(path.points, pin).away > Math.max(OFF_PATH, accuracy, gap + 10) ? strays + 1 : 0;
      if (strays >= 2 && canAsk) {
        next.textContent = "Finding a new way…";
        tryPath();
      } else describe();
    };
    const track = on => {
      untrack();
      tracking = on;
      startButton.textContent = on ? "Stop" : "Start";
      startButton.classList.toggle("primary", !on);
      if (!on) {
        untrack = () => {};
        setFollowing(false);
        describe();
        return;
      }
      const stops = [follow(onMove, () => { if (path) left.textContent = "Lost your location for a moment. Still looking."; })];
      // Keep the screen on while they walk, where the browser allows it.
      navigator.wakeLock?.request("screen").then(lock => {
        if (!tracking || stopped) lock.release();
        else stops.push(() => lock.release());
      }).catch(() => {});
      untrack = () => { for (const stop of stops) stop(); untrack = () => {}; };
      setFollowing(true);
      describe();
    };
    startButton.addEventListener("click", () => track(!tracking));
    startButton.classList.add("primary");
    startButton.hidden = false;
  }

  // Google Maps and Magic Bus first, since they know the live buses. MStudy's own map is the backup.
  function routePanel(spot, building, onDoor) {
    const from = startPin();
    const trip = E.travel(from, building.pin, data.busHubs);
    const ride = E.busTrip(from, building.pin, data.busHubs);
    const bus = { on: { ...STOPS[ride.on], pin: data.busHubs[ride.on] }, off: { ...STOPS[ride.off], pin: data.busHubs[ride.off] } };
    const busHelps = trip.mode === "bus" || ride.minutes < trip.minutes;
    let mode = trip.mode;
    const appName = $("maps-app").selectedOptions[0].textContent;
    const mapsButton = external(`Open in ${appName}`, "", { class: "button primary" });
    const busButton = external("Magic Bus live times", MAGIC_BUS, { class: "button" });
    const doorChanged = () => {
      mapsButton.href = directionsUrl(spot, building, mode);
      onDoor();
    };
    const body = h("div", { class: "way" });
    const choose = chosen => {
      mode = chosen;
      mapsButton.href = directionsUrl(spot, building, mode);
      busButton.hidden = mode !== "bus";
      endRoute();
      body.replaceChildren();
      walkMap(body, spot, building, doorChanged, mode === "bus" ? bus : null);
    };
    const option = (value, label) => h("label", {},
      h("input", { type: "radio", name: "way", value, checked: value === trip.mode, onchange: () => choose(value) }), h("span", {}, label));
    choose(trip.mode);
    return h("div", { class: "route-panel" },
      h("div", { class: "actions handoff" }, mapsButton, busButton),
      h("p", { class: "hint backup" }, "Or follow it on MStudy’s map:"),
      busHelps ? h("div", { class: "segments", role: "radiogroup", "aria-label": "How you’re getting there" }, option("walk", "Walk"), option("bus", "Bus")) : null,
      body);
  }

  function wayThere(spot, building, startOpen, onDoor) {
    const holder = h("div", {});
    const button = h("button", { class: "button primary", type: "button" });
    const knowsStart = () => state.from !== "me" || Boolean(state.myPin);
    const show = open => {
      endRoute();
      holder.replaceChildren(...(open ? [routePanel(spot, building, onDoor)] : []));
      holder.hidden = !open;
      if (open) requestAnimationFrame(() => holder.scrollIntoView({ block: "start" }));
      button.textContent = open ? "Hide the way there" : "Show me the way";
      button.classList.toggle("primary", !open);  // Once it's open, the maps app button is the main one.
      button.setAttribute("aria-expanded", String(open));
    };
    button.addEventListener("click", async () => {
      if (holder.hidden && !knowsStart()) {
        button.disabled = true;
        button.textContent = "Finding you…";
        await locate();
        button.disabled = false;
        if (!button.isConnected) return;  // They moved on while we were looking.
        if (knowsStart()) {               // Redraw so the trip time and score use the real start too.
          renderDetail(spot.id, true).focus();
          return;
        }
      }
      show(holder.hidden);
    });
    show(startOpen && knowsStart());
    if (startOpen && !knowsStart()) queueMicrotask(() => button.click());
    return { button, holder };
  }

  /* ---------- Schedules and photos ---------- */

  const inFinals = date => date >= data.finals.from && date <= data.finals.to;

  function timeWords({ start, end }) {
    if (start <= 0 && end >= E.DAY) return "Open 24 hours";
    if (start <= 0) return `Until ${E.clock(end)}`;
    if (end > E.DAY + 5 * 60) return `From ${E.clock(start)}, then overnight`;
    return `${E.clock(start)} to ${E.clock(end)}`;
  }

  const dayName = (when, ahead = 0) => ahead === 0 && when.isNow ? "Today" : E.DAY_NAMES[(when.day + ahead) % 7];

  // One day's opening times, or why there aren't any.
  function timesFor(spot, building, date, day) {
    if (date > data.term.lastDay) return h("span", {}, "Break hours, not checked yet");
    const times = E.daySchedule(spot, building, day, inFinals(date));
    return !times.length ? h("span", {}, "Closed")
      : times.map(time => h("p", {}, timeWords(time), time.entry === "open" ? null
        : h("span", {}, time.entry === "mcard" ? "MCard" : `${entryWords(time.entry)} only`)));
  }

  const scheduleRow = (label, note, times, today = false) =>
    h("div", { class: today ? "today" : null }, h("dt", {}, label, note ? h("span", {}, note) : null), h("dd", {}, times));

  // Staying late, and how sure the hours are. These go under any schedule.
  function hoursNotes(spot, building) {
    const stay = "stay" in spot ? spot.stay : building.stay;
    return [
      stay ? h("p", {}, h("strong", {}, "Staying past closing: "), stay.note) : null,
      spot.hoursStatus === "unconfirmed" ? h("p", { class: "hint" }, spot.hours || spot.doors ? "Nobody has confirmed these hours yet." : "These are the building’s hours. Nobody has confirmed them for this exact spot.") : null,
      spot.hoursNote ? h("p", { class: "hint" }, spot.hoursNote) : null,
    ];
  }

  // The next seven days, using finals hours on the days they apply.
  const weekSchedule = (spot, building, when) => h("dl", {}, Array.from({ length: 7 }, (_, ahead) => {
    const date = addDays(when.date, ahead);
    return scheduleRow(dayName(when, ahead), prettyDate(date), timesFor(spot, building, date, (when.day + ahead) % 7), ahead === 0);
  }));

  // Just the day they're going, for a result card. The spot's page has the whole week.
  function dayHours(spot, building, when) {
    return h("div", { class: "week" },
      h("dl", {}, scheduleRow(dayName(when), prettyDate(when.date), timesFor(spot, building, when.date, when.day), true)),
      hoursNotes(spot, building));
  }

  /* Photos only ever show the spot itself, so plenty of spots don't have one.
     A spot shows up to three, with "+4" on the last if there are more. Tapping any of them opens the viewer. */
  const TILES = 3;
  const dropBroken = event => event.target.closest("button, figure").remove();

  // Photos without permission name the site they came from and link it.
  const sourceName = page => { try { return new URL(page).hostname.replace(/^www\./, ""); } catch { return ""; } };
  const creditFor = photo => photo.private ? [photo.page ? external(`Photo from ${sourceName(photo.page)}`, photo.page) : `Photo by ${photo.by ?? "unknown"}`]
    : !photo.page ? ["Student photo"]
    : [external(`Photo by ${photo.by}`, photo.page), photo.edit ? `, ${photo.edit}, ` : ", ", external(photo.license, photo.licenseUrl)];

  const captionFor = photo => [photo.shows ? `${photo.shows}${photo.year ? `, ${photo.year}` : ""}. ` : "", ...creditFor(photo)];

  const plusBadge = count => count > 0 ? h("span", { class: "plus", "aria-hidden": "true" }, `+${count}`) : null;

  function photoButton(spot, index, hidden, className) {
    const { photos } = spot;
    return h("button", {
      type: "button", class: className, onclick: event => { event.stopPropagation(); openPhotos(spot, index); },
      "aria-label": `Photo ${index + 1} of ${photos.length}, ${spot.name}${hidden > 0 ? `. ${hidden} more` : ""}`,
    }, h("img", { src: photos[index].src, alt: "", loading: "lazy", decoding: "async", onerror: dropBroken }), plusBadge(hidden));
  }

  const thumbnail = spot => spot.photos ? photoButton(spot, 0, spot.photos.length - 1, "thumb") : null;

  function photoBox(spot) {
    const { photos } = spot;
    if (!photos) return null;
    // One credit line covers several photos by the same person.
    const credited = photos.slice(0, TILES).filter((photo, index, all) => all.findIndex(other => other.by === photo.by && other.private === photo.private) === index);
    return h("div", { class: "photos" },
      h("div", { class: "tiles" }, photos.slice(0, TILES).map((_, index) =>
        photoButton(spot, index, index === TILES - 1 ? photos.length - TILES : 0, "tile"))),
      h("p", { class: "credit" }, photos.length === 1 ? captionFor(photos[0])
        : credited.flatMap((photo, index) => [index ? " · " : "", ...creditFor(photo)])));
  }

  /* The full-size viewer. Swiping is the browser's own sideways scroll, so it works the same everywhere. */
  const viewer = { box: $("viewer"), strip: $("viewer-strip"), at: 0 };

  function showPhoto(index, behavior = "smooth") {
    const figure = viewer.strip.children[Math.min(Math.max(index, 0), viewer.strip.children.length - 1)];
    if (figure) viewer.strip.scrollTo({ left: figure.offsetLeft, behavior });
  }

  function countPhotos() {
    const total = viewer.strip.children.length;
    if (!total) { viewer.box.close(); return; }
    viewer.at = Math.min(total - 1, Math.round(viewer.strip.scrollLeft / viewer.strip.clientWidth));
    $("viewer-count").textContent = total > 1 ? `${viewer.at + 1} of ${total}` : "";
    for (const [id, stuck] of [["viewer-back", viewer.at === 0], ["viewer-next", viewer.at === total - 1]]) {
      $(id).hidden = total === 1;
      $(id).disabled = stuck;
    }
  }

  function openPhotos(spot, index) {
    viewer.strip.replaceChildren(...spot.photos.map((photo, place) => h("figure", {},
      h("img", { src: photo.src, alt: photo.shows ?? spot.name, loading: Math.abs(place - index) > 1 ? "lazy" : "eager", decoding: "async", onerror: event => { dropBroken(event); countPhotos(); } }),
      h("figcaption", {}, captionFor(photo)))));
    $("viewer-title").textContent = spot.name;
    viewer.box.showModal();
    showPhoto(index, "instant");
    countPhotos();
  }

  viewer.strip.addEventListener("scroll", countPhotos, { passive: true });
  $("viewer-back").addEventListener("click", () => showPhoto(viewer.at - 1));
  $("viewer-next").addEventListener("click", () => showPhoto(viewer.at + 1));
  $("viewer-close").addEventListener("click", () => viewer.box.close());
  viewer.box.addEventListener("click", event => { if (event.target === viewer.box || event.target.matches("figure")) viewer.box.close(); });
  viewer.box.addEventListener("keydown", event => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    showPhoto(viewer.at + step);
  });

  // Official photos can't be copied here, but the page that shows the spot can be linked.
  const PHOTO_SITES = { "www.lib.umich.edu": "the library’s site", "tour.umich.edu": "U-M’s campus tour", "alumni.umich.edu": "the Alumni Association’s site" };

  function photoLink(spot) {
    if (!spot.photoPage) return null;
    const site = PHOTO_SITES[new URL(spot.photoPage).hostname] ?? "the official page";
    return h("p", { class: "photo-link" }, external(`See ${spot.photos ? "more" : "what it looks like"} on ${site}`, spot.photoPage));
  }

  // Red at the bottom, amber in the middle, green at the top.
  const heat = fraction => `oklch(76% .15 ${Math.round(25 + 130 * Math.min(1, Math.max(0, fraction)))})`;

  function bar(fraction, color) {
    return h("span", { class: "meter", "aria-hidden": "true" },
      fraction === null ? null : h("span", { style: { "--fill": `${Math.max(4, fraction * 100)}%`, "--heat": color } }));
  }

  // The short case for the top pick: what's good, then the one thing to watch for.
  function pitch(result) {
    const { spot, trip } = result;
    const score = key => spot.ratings[key]?.[0];
    const good = [];
    if (result.coverage >= 1 && state.need === null) {
      good.push(result.usable === Infinity ? "no set time you have to leave"
        : result.usable > 12 * 60 ? "won’t close on you anytime soon"
        : `${Math.floor(result.usable / 60)}+ hours before it closes`);
    } else if (result.coverage >= 1) good.push(`open for your full ${needWords(state.need)}`);
    if (trip.mode === "walk" && trip.minutes <= 8) good.push("a short walk");
    if (score("overall") >= 4) good.push("rated highly by students");
    if (score("seats") >= 4) good.push("usually has seats");
    if (score("vibe") >= 4) good.push("nice to be in");
    if (score("quiet") >= 4 && good.length < 4) good.push("quiet");
    const wantsDesk = state.priorities.has("desks");
    if (wantsDesk && spot.desks === true) good.push("mostly desks and tables");
    // Desk space isn't a rating, so it gets its own heads-up.
    const unrated = result.parts.filter(part => part.value === null && part.key !== "desks" && state.priorities.has(part.key))
      .map(part => PART_LABELS[part.key].toLowerCase());
    const watch = result.coverage < 1 ? `you’d only get ${E.span(result.usable)}`
      : spot.hoursStatus === "unconfirmed" ? "the hours aren’t confirmed"
      : wantsDesk && spot.desks === false ? "it’s mostly lounge seating, not desks"
      : unrated.length ? `nobody has rated ${unrated.join(" or ")} here yet`
      : wantsDesk && spot.desks === undefined ? "we haven’t checked the desk space here yet"
      : score("seats") <= 2 ? "seats go fast"
      : score("outlets") <= 2 ? "outlets are limited" : "";
    const list = good.slice(0, 4).join(", ");
    const sentence = list && list[0].toUpperCase() + list.slice(1) + ".";
    return [sentence, watch && `Heads up: ${watch}.`].filter(Boolean).join(" ");
  }

  /* ---------- What could get in the way ---------- */

  const limitsOf = (spot, building) => [...(spot.limits ?? []), ...(building.limits ?? [])];

  const eventTimes = ({ start, end, knowsEnd, allDay }) =>
    allDay ? "All day" : knowsEnd ? `${E.clock(Math.max(0, start))} to ${E.clock(end)}` : `From ${E.clock(start)}`;

  // The calendar's terms ask for its titles as they are, and for this credit.
  const eventCredit = date => ["From ", external("Happening @ Michigan", `${StudyEvents.HOME}/day/${date}`), ", U-M Student Life’s calendar. Private bookings aren’t on it."];

  // What's left on the calendar that day, in the spot and around it.
  function happening(spot, building, { date, day, minutes, isNow }) {
    if (!StudyEvents.ON || !building.calendar) return [];
    const found = StudyEvents.at(date, building, spot);
    if (!found) {
      return [h("p", { class: "hint" }, StudyEvents.failed(date)
        ? ["U-M’s events calendar didn’t load. ", external("Check it yourself", `${StudyEvents.HOME}/day/${date}`), " in case something’s on."]
        : "Checking U-M’s events calendar…")];
    }
    const when = isNow ? "today" : `on ${E.DAY_NAMES[day]}`;
    const [here, nearby] = [found.inSpot, found.nearby].map(list => list.filter(event => event.allDay || event.end > minutes));
    const rows = list => h("ul", { class: "events" }, list.map(event => h("li", {},
      h("span", {}, eventTimes(event)),
      h("div", {}, external(event.title, event.url), h("span", {}, event.room || "Room not listed")))));
    return [
      here.length ? h("div", { class: "event-here" }, h("p", { class: "status warn" }, `${here.length > 1 ? "Events" : "Event"} in this spot ${when}`), rows(here)) : null,
      nearby.length ? more(`${nearby.length}${here.length ? " other" : ""} event${nearby.length > 1 ? "s" : ""} in the building ${when}`, rows(nearby)) : null,
      h("p", { class: "hint" }, here.length || nearby.length ? "" : `No public events left in the building ${when}. `, eventCredit(date)),
    ].filter(Boolean);
  }

  // Ask for the day's events, then redraw whatever is showing once they're in.
  async function bringEvents(date) {
    if (!await StudyEvents.load(date) || leaving().date !== date) return;
    const open = $("detail").open && places.get(location.hash.split("/")[1]);
    if (open) $("happening")?.replaceChildren(...happening(open.spot, open.building, leaving()));
    else render();
  }

  /* ---------- Find ---------- */

  function resultCard({ best, others }, ctx, isTop) {
    const { spot, building, trip, status, arrive } = best;
    const [words, tone] = statusWords(status, arrive, ctx.need);
    const entry = status.entry === "open" ? "" : entryWords(status.entry);
    const limits = limitsOf(spot, building);
    return h("article", { class: isTop ? "card top" : "card" },
      h("div", { class: "card-head" },
        thumbnail(spot),
        h("div", { class: "card-name" },
          h("p", { class: "building" }, building.name),
          h("h3", {}, h("a", { href: `#spot/${spot.id}` }, spot.name))),
        star(spot)),
      h("p", { class: `status ${tone}` }, words),
      best.event ? h("p", { class: "status warn" }, `Event here, ${eventTimes(best.event).toLowerCase()}: `, external(best.event.title, best.event.url, { class: "above" })) : null,
      h("p", { class: "facts" }, [tripWords(trip), entry].filter(Boolean).join(" · ")),
      h("p", { class: "blurb" }, isTop ? pitch(best) : spot.about),
      limits.length ? h("p", { class: "catch" }, h("strong", {}, "Good to know: "), limits[0]) : null,
      h("div", { class: "card-links" },
        h("a", { href: `#spot/${spot.id}/way`, "aria-label": `Show me the way to ${building.name}` }, "Show me the way"),
        !spot.photos && spot.photoPage ? external("See a photo", spot.photoPage, { "aria-label": `See a photo of ${spot.name}, ${building.name}` }) : null,
        others.length ? h("span", {}, "Also here: ", others.slice(0, 3).flatMap((other, index) => [
          index ? ", " : "", h("a", { href: `#spot/${other.spot.id}` }, other.spot.name)])) : null),
      h("details", {
        class: "more-info", open: state.expanded.has(spot.id),
        ontoggle: event => state.expanded[event.target.open ? "add" : "delete"](spot.id),
      },
        h("summary", {}, "Hours and details"),
        dayHours(spot, building, ctx.when),
        pairs([["Where", spot.where], ["What’s there", spot.setup], ["When it’s packed", spot.busy], ...limits.slice(1).map(limit => ["Also", limit])]),
        isTop ? h("p", {}, spot.about) : null));
  }

  /* ---------- The map of every spot ---------- */

  const finder = { map: null, loading: false, marks: [], chosen: null, stop: null };

  function closedCard(results, ctx) {
    const [{ building }] = results;
    return h("article", { class: "card" },
      h("h3", {}, building.name),
      h("ul", { class: "siblings" }, results.map(({ spot, status, arrive }) => {
        const [words, tone] = statusWords(status, arrive, ctx.need);
        return h("li", {}, h("a", { href: `#spot/${spot.id}` }, spot.name), h("span", { class: `status ${tone}` }, words));
      })));
  }

  async function paintMap(groups, unavailable, ctx) {
    finder.latest = [groups, unavailable, ctx];
    if (finder.loading) return;  // It'll paint the latest results when it's ready.
    if (!finder.map) {
      finder.loading = true;
      $("map").hidden = false;
      $("map-status").textContent = "Loading the map…";
      try {
        finder.map = await StudyMap.create($("map"), data.busHubs.central, 14);
      } catch {
        $("map").hidden = true;
        $("map-status").textContent = "The map couldn’t load. The list still works.";
        return;
      } finally { finder.loading = false; }
      [groups, unavailable, ctx] = finder.latest;
      const near = E.milesBetween(ctx.from, data.busHubs.central) <= TOO_FAR ? [ctx.from] : [];
      const best = groups.slice(0, FIRST_RESULTS).map(({ best: { building } }) => building.pin);
      StudyMap.fit(finder.map, best.length ? [...near, ...best] : data.buildings.map(building => building.pin));
    }
    $("map-status").textContent = "Yellow dots are open for you. Gray dots are closed or need access right now.";

    const shut = new Map();
    for (const result of unavailable) {
      const { id } = result.building;
      if (!groups.some(({ best }) => best.building.id === id)) shut.set(id, [...(shut.get(id) ?? []), result]);
    }
    const cards = new Map([
      ...groups.map(group => [group.best.building.id, () => resultCard(group, ctx, false)]),
      ...[...shut].map(([id, results]) => [id, () => closedCard(results, ctx)]),
    ]);
    if (!cards.has(finder.chosen)) finder.chosen = groups[0]?.best.building.id ?? null;

    for (const mark of finder.marks) mark.remove();
    const choose = id => {
      finder.chosen = id;
      for (const pin of $("map").querySelectorAll(".pin")) pin.setAttribute("aria-pressed", String(pin.dataset.id === id));
      $("map-card").replaceChildren(...(id ? [cards.get(id)()] : []));
    };
    // Better picks sit on top where pins overlap.
    const pinFor = (building, rank) => StudyMap.marker(finder.map, h("button", {
      type: "button", class: rank === null ? "pin off" : "pin", "data-id": building.id,
      style: rank === null ? {} : { "z-index": String(groups.length - rank) },
      "aria-label": rank === null ? `${building.name}, not open to you now` : `${building.name}, open`,
      onclick: () => choose(building.id),
    }), building.pin);
    finder.marks = [
      ...[...shut.values()].map(([{ building }]) => pinFor(building, null)),
      ...groups.map(({ best }, rank) => pinFor(best.building, rank)),
    ];
    const live = state.from === "me" && state.myPin;
    if (live || state.from !== "me") {
      finder.me = StudyMap.marker(finder.map, h("span", { class: live ? "me" : "start", role: "img", "aria-label": live ? "You" : "Start" }), ctx.from);
      finder.marks.push(finder.me);
    }
    choose(finder.chosen);
    if (live && !finder.stop) {
      finder.stop = follow(pin => {
        StudyMap.move(finder.me, pin);
        if (E.milesBetween(state.myPin, pin) <= MOVED_MILES) return;
        state.myPin = pin;
        render();
      });
    }
  }

  function stopFinder() {
    finder.stop?.();
    finder.stop = null;
  }

  function setMap(on) {
    state.asMap = on;
    stopFinder();
    renderFind();
    if (on) finder.map?.resize();
  }

  function unavailableList(title, entries, words, hint = null) {
    if (!entries.length) return null;
    return h("details", { class: "off-list" },
      h("summary", {}, `${title} (${entries.length})`),
      hint,
      h("ul", {}, entries.map(entry => h("li", {},
        h("a", { href: `#spot/${entry.spot.id}` }, `${entry.building.name}, ${entry.spot.name}`),
        h("span", {}, words(entry))))));
  }

  function renderFind() {
    const ctx = context();
    const { when } = ctx;
    bringEvents(when.date);
    const { open, unavailable } = E.rank(data, ctx, (spot, building) => inCampus(building));
    const groups = E.groupByBuilding(open);

    $("results-title").textContent = !groups.length
      ? "Nothing fits right now"
      : when.isNow ? "Best bets right now" : `Best bets for ${E.DAY_NAMES[when.day]} at ${E.clock(when.minutes)}`;

    const note = $("term-note");
    note.hidden = false;
    if (when.date > data.term.lastDay) {
      note.textContent = `These are ${data.term.name} hours, which ended ${prettyDate(data.term.lastDay)}. Breaks and the next term run differently, so check the official link first.`;
    } else if (ctx.finals) {
      note.textContent = `Using finals hours where they’re posted, through ${prettyDate(data.finals.to)}. Expect fuller rooms than usual.`;
    } else note.hidden = true;

    const shown = state.showAll ? groups : groups.slice(0, FIRST_RESULTS);
    $("results").replaceChildren(...shown.map((group, index) => resultCard(group, ctx, index === 0)));
    if (!groups.length) {
      $("results").append(h("p", { class: "empty" }, campus() === "any"
        ? "Try a shorter session or a different time."
        : "Try Anywhere under “Where?” to widen the search."));
    }
    $("more").hidden = state.asMap || shown.length === groups.length;
    $("results").hidden = state.asMap;
    $("map-view").hidden = !state.asMap;
    if (state.asMap) paintMap(groups, unavailable, ctx);
    $("more").textContent = `Show ${groups.length - shown.length} more`;

    const restricted = unavailable.filter(({ status }) => status.state === "restricted");
    const closed = unavailable.filter(({ status }) => status.state === "closed" || status.state === "locked");
    const why = ({ status, arrive, spot, building, trip }) => {
      const stillOpen = E.availability(spot, building, ctx.at, ctx.access, ctx.finals).state === "open";
      return stillOpen ? `Closes before you’d get there (${tripWords(trip)})` : statusWords(status, arrive, ctx.need)[0];
    };
    $("unavailable").replaceChildren(...[
      unavailableList("Closed or locked", closed, why),
      unavailableList("Needs special access", restricted, why,
        h("p", { class: "hint" }, "Your MCard might open some of these. Pick your dorm and school in ", h("a", { href: "#settings" }, "Settings"), ".")),
    ].filter(Boolean));
  }

  /* ---------- All spots ---------- */

  function renderAll() {
    const ctx = context();
    const query = $("filter").value.trim().toLowerCase();
    const matches = text => text.toLowerCase().includes(query);
    const sections = [];
    let count = 0;

    for (const [area, label] of Object.entries(AREAS)) {
      const buildings = data.buildings.filter(building => building.area === area).map(building => {
        const whole = matches(`${building.name} ${building.aka ?? ""} ${building.address} ${amenityWords(building)}`);
        const spots = building.spots.filter(spot => whole
          || matches(`${spot.name} ${spot.where} ${spot.about} ${spot.setup ?? ""} ${spot.tags.join(" ")} ${amenityWords(spot)}`));
        return { building, spots };
      }).filter(({ spots }) => spots.length);
      if (!buildings.length) continue;
      sections.push(h("section", { class: "area" }, h("h2", {}, label), buildings.map(({ building, spots }) => {
        count += spots.length;
        const doors = E.availability({}, building, ctx.at, ctx.access, ctx.finals);
        const [doorWords, doorTone] = statusWords(doors, ctx.at, 0);
        return h("article", { class: "house" },
          h("div", { class: "house-head" },
            h("h3", {}, building.name, building.aka ? h("span", {}, building.aka) : null),
            h("p", { class: `status ${doorTone}` }, "Building: ", doorWords)),
          h("ul", {}, spots.map(spot => {
            const [words, tone] = statusWords(E.availability(spot, building, ctx.at, ctx.access, ctx.finals), ctx.at, 0);
            return h("li", {},
              h("span", {}, h("a", { href: `#spot/${spot.id}` }, spot.name),
                isFavorite(spot.id) ? h("span", { class: "fav-mark", title: "Favorite" }, "★", h("span", { class: "sr-only" }, " Favorite")) : null),
              // Only call out hours that differ from the building's.
              words === doorWords
                ? h("span", { class: "status off" }, spot.tags.map(tag => TAG_WORDS[tag]).join(", "))
                : h("span", { class: `status ${tone}` }, words));
          })));
      })));
    }
    $("directory").replaceChildren(...sections);
    const moment = ctx.when.isNow ? "right now" : `${E.DAY_NAMES[ctx.when.day]} at ${E.clock(ctx.when.minutes)}`;
    $("all-note").textContent = count ? `${count} spots. Status is for ${moment}.` : "No spots match that search.";
  }

  /* ---------- One spot ---------- */

  /* The spot's page is a stack of cards, one kind of detail each. Short facts show right away,
     and anything long waits behind a row that opens. */
  const panel = (title, meta, ...children) => h("section", { class: "panel" },
    h("div", { class: "panel-head" }, h("h3", {}, title), meta ? h("span", {}, meta) : null), children);

  function hoursTable(title, hours, finals) {
    const schedule = finals && hours.finals ? hours.finals : hours.regular;
    return h("div", { class: "hours" },
      h("h4", {}, title + (finals && hours.finals ? " (finals)" : "")),
      h("dl", {}, schedule.rows.map(([days, time, entry]) => h("div", {},
        h("dt", {}, days),
        h("dd", {}, time, entry === "open" ? null : h("span", {}, entry === "mcard" ? "MCard" : entryWords(entry)))))));
  }

  // The day they're going, in full: the spot, the building's doors when they differ, and what's on.
  // The whole week and the posted hours wait behind the "Full schedule" button.
  function schedulePanel(spot, building, when, finals) {
    const ownHours = Boolean(spot.hours || spot.doors);
    const sameAsBuilding = () => JSON.stringify(E.daySchedule(spot, building, when.day, inFinals(when.date)))
      === JSON.stringify(E.daySchedule({}, building, when.day, inFinals(when.date)));
    const showBuilding = ownHours && building.doors && when.date <= data.term.lastDay && !sameAsBuilding();
    const usingFinals = inFinals(when.date) && [spot.hours, spot.doors ?? building.doors].some(hours => hours?.finals);
    const button = h("summary", { class: "button" }, "Full schedule");
    return panel(`${dayName(when)}’s schedule`,
      `${prettyDate(when.date, { weekday: "short", month: "short", day: "numeric" })}${usingFinals ? " · finals hours" : ""}`,
      h("div", { class: "week" }, h("dl", {},
        scheduleRow("This spot", null, timesFor(spot, building, when.date, when.day)),
        showBuilding ? scheduleRow("Building doors", null, timesFor({}, building, when.date, when.day)) : null)),
      hoursNotes(spot, building),
      h("div", { id: "happening" }, happening(spot, building, when)),
      h("details", { class: "full-schedule", ontoggle: event => { button.textContent = event.target.open ? "Hide full schedule" : "Full schedule"; } },
        button,
        h("div", { class: "week" }, weekSchedule(spot, building, when)),
        spot.hours ? hoursTable("This spot, as posted", spot.hours, finals) : null,
        spot.doors ? hoursTable("This spot’s doors, as posted", spot.doors, finals) : null,
        building.doors ? hoursTable("Building doors, as posted", building.doors, finals) : null));
  }

  // Only when something is known to get in the way.
  function catchesPanel(spot, building) {
    const limits = limitsOf(spot, building);
    return limits.length ? panel("Before you go", null, h("ul", { class: "limits" }, limits.map(limit => h("li", {}, limit)))) : null;
  }

  function aboutPanel(spot, building) {
    const has = tag => spot.tags.includes(tag);
    const noise = has("quiet") && has("talk") ? "Some of each" : has("quiet") ? "Quiet" : has("talk") ? "Okay to talk" : "Not known yet";
    const glance = [
      ["Campus", AREAS[building.area]],
      ["Noise", noise],
      building.food ? ["Food", foodGlance(building)] : null,
      spot.bookable ? ["Booking", "Rooms you can book"] : null,
      spot.outdoors ? ["Setting", "Outdoors"] : null,
      spot.desks === undefined ? null : ["Desk space", spot.desks ? "Mostly desks or tables" : "Not much"],
    ].filter(Boolean);
    return panel("What it’s like", null,
      h("p", {}, spot.about),
      h("dl", { class: "glance" }, glance.map(([label, value]) => h("div", {}, h("dt", {}, label), h("dd", {}, value)))),
      pairs([["What’s there", spot.setup], ["When it’s packed", spot.busy], ["Best time to go", spot.bestTime]]),
      foodDetails(building));
  }

  // Where the spot is once you're inside.
  const findingPanel = (spot, insideBox, plan) => panel("Finding it", null,
    h("p", {}, spot.where),
    insideBox,
    plan ? h("p", {}, external("Official floor plan", plan)) : null);

  // Which doors to use, which are accessible, and the elevators.
  function gettingInPanel(building) {
    const doors = building.entrances ?? [];
    const accessible = doors.filter(door => door.wheelchair).map(door => door.name);
    return panel("Getting in", null,
      building.doorNote ? h("p", {}, building.doorNote) : null,
      pairs([
        ["Accessible doors", doors.length ? (accessible.join(", ") || "None confirmed yet") : null],
        ["Elevators", building.elevators ? [building.elevators, " ", h("span", { class: "hint" }, "From ", external("MGuide", "https://mguide.app/about/"), ".")] : null],
      ]),
      doors.length ? more(`Doors (${doors.length})`, doorDetails(building))
        : h("p", { class: "hint" }, "No doors mapped here yet. ", officialDoors(building), "."));
  }

  /* Food is one tile: in the building, or the walk to the closest place. Cafés count. The places
     themselves open from a row, since most people don't need them. From OpenStreetMap, so they can be out of date. */
  const plain = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const foodPerk = (building, place) => building.perks?.find(perk => plain(perk).includes(plain(place.name)));
  // "Mujo Café serves 8am to 4pm" reads as "Serves 8am to 4pm" under Mujo Café.
  const perkAbout = (perk, place) => plain(perk).startsWith(plain(place.name))
    ? sentence(perk.slice(place.name.length).trim()) : perk;
  const walkIcon = () => h("span", { class: "walk", role: "img", "aria-label": "Walk" });
  const walkTo = (building, place) => Math.max(1, Math.round(E.walkMinutes(building.pin, place.at)));
  function foodGlance(building) {
    const { inside, nearby } = building.food;
    return inside.length ? "In the building"
      : nearby.length ? h("span", { class: "walk-time" }, walkIcon(), `${walkTo(building, nearby[0])} min walk`)
      : "None close by";
  }
  function foodDetails(building) {
    if (!building.food) return null;
    const { inside, nearby } = building.food;
    if (!inside.length && !nearby.length) return null;
    const row = (place, close) => h("li", {},
      h("div", {}, h("p", {}, h("strong", {}, place.name), " ", h("span", {}, place.kind)),
        close ? null : foodPerk(building, place) ? h("p", { class: "hint" }, perkAbout(foodPerk(building, place), place)) : null),
      close ? h("span", { class: "walk-time" }, walkIcon(), `${walkTo(building, place)} min`) : null);
    const list = (places, close) => h("ul", { class: "food" }, places.map(place => row(place, close)));
    return more(`Places to eat (${inside.length + nearby.length})`,
      inside.length ? [h("h4", {}, "In the building"), list(inside, false)] : h("p", {}, "Nothing to eat inside."),
      nearby.length ? [h("h4", {}, "Close by"), list(nearby, true)] : null,
      h("p", { class: "hint" }, "From ", external("OpenStreetMap", data.foodSource.url),
        `, ${prettyDate(data.foodSource.checked, { month: "short", year: "numeric" })}. Places close and change hours.`));
  }

  // The overall rating leads, as the sum of it all. Everything else opens from a row.
  function reviewsPanel(spot) {
    const count = n => n === 1 ? "1 review" : `${n} reviews`;
    const from = (origin, n) => origin === "official" ? "from U-M’s description" : `from ${count(n)}`;
    const sources = new Set([...spot.ratedBy, ...spot.takes.map(take => take.by)]);
    const overall = spot.ratings.overall;
    const rated = RATINGS.filter(([key]) => key !== "overall" && spot.ratings[key]);
    const unrated = RATINGS.filter(([key]) => key !== "overall" && !spot.ratings[key]).map(([, label]) => label.toLowerCase());
    const take = item => {
      const review = data.reviewSources[item.by];
      return h("li", {}, h("p", {}, item.text), external(`${review.label}, ${review.date}`, review.url));
    };
    if (!sources.size && !rated.length) return panel("Ratings and reviews", null, h("p", { class: "hint" }, "No student reviews yet."));
    const categories = rated.length ? [
      h("ul", { class: "ratings" }, rated.map(([key, label]) => {
        const [value, origin, n] = spot.ratings[key];
        return h("li", {}, h("span", {}, label), bar(value / 5, heat((value - 1) / 4)), h("span", {}, `${value}/5, ${from(origin, n).replace("from ", "")}`));
      })),
      unrated.length ? h("p", { class: "hint" }, `Not rated yet: ${unrated.join(", ")}.`) : null,
      raters(spot)] : null;
    const rest = spot.takes.length - 1;
    return panel("Ratings and reviews", sources.size ? count(sources.size) : null,
      overall ? h("div", { class: "overall" },
        h("p", {}, h("strong", {}, String(overall[0])), h("span", {}, "/5")),
        h("div", {}, h("p", {}, "Overall"), h("p", { class: "hint" }, from(overall[1], overall[2]))),
        bar(overall[0] / 5, heat((overall[0] - 1) / 4))) : null,
      spot.takes.length ? h("ul", { class: "takes" }, take(spot.takes[0])) : null,
      categories ? (overall || spot.takes.length ? more(`Ratings by category (${rated.length})`, categories) : categories)
        : overall ? raters(spot) : null,
      rest > 0 ? more(`${count(rest).replace("review", "more review")}`, h("ul", { class: "takes" }, spot.takes.slice(1).map(take))) : null);
  }

  function buildingPanel(spot, building, result, ctx) {
    const siblings = building.spots.filter(other => other !== spot);
    const perks = (building.perks ?? []).filter(perk => !building.food?.inside.some(place => foodPerk(building, place) === perk));
    if (!siblings.length && !perks.length) return null;
    return panel(`In ${building.name}`, null,
      perks.length ? h("ul", { class: "perks" }, perks.map(perk => h("li", {}, perk))) : null,
      siblings.length ? h("div", {}, h("h4", {}, "Other study spots"), h("ul", { class: "siblings" }, siblings.map(other => {
        const [text, otherTone] = statusWords(E.availability(other, building, result.arrive, ctx.access, ctx.finals), result.arrive, 0);
        return h("li", {}, h("a", { href: `#spot/${other.id}` }, other.name), h("span", { class: `status ${otherTone}` }, text));
      }))) : null);
  }

  // Computers, printing, lockers and the like, folded shut so they don't crowd the page.
  // Closed, it shows just the names. Open, it says where each one is and how it works.
  const amenityName = amenity => amenity.label ?? data.amenityKinds[amenity.kind];
  // Searching "printing" or "booths" finds the spots that have them.
  const amenityWords = item => [...(item.amenities ?? []).flatMap(amenity => [amenityName(amenity), data.amenityKinds[amenity.kind] ?? ""]),
    item.amenitiesNote?.about ?? ""].join(" ");

  function amenitiesPanel(spot, building) {
    const kinds = Object.keys(data.amenityKinds);
    const order = amenity => amenity.kind === "other" ? kinds.length : kinds.indexOf(amenity.kind);
    const sorted = list => [...(list ?? [])].sort((a, b) => order(a) - order(b));
    const inBuilding = building.amenities ?? [];
    // A spot's feature with no words of its own borrows the building's, when the building describes the same thing.
    const here = sorted((spot.amenities ?? []).map(mine => mine.about || mine.url ? mine
      : { ...(inBuilding.find(other => amenityName(other) === amenityName(mine)) ?? {}), ...mine }));
    const shared = sorted(inBuilding).filter(amenity => !here.some(mine => amenityName(mine) === amenityName(amenity)));
    const note = spot.amenitiesNote;
    if (!here.length && !shared.length && !note) return null;
    const plain = here.filter(amenity => !amenity.about && !amenity.url);
    const described = here.filter(amenity => amenity.about || amenity.url);
    const list = amenities => amenities.length ? h("ul", { class: "amenity-list" }, amenities.map(amenity => h("li", {},
      h("strong", {}, amenityName(amenity)),
      amenity.about ? h("p", {}, amenity.about) : null,
      amenity.url ? external("More about this", amenity.url) : null))) : null;
    const grouped = (here.length || note) && shared.length;
    return h("details", { class: "panel amenities" },
      h("summary", {},
        h("div", {},
          h("h3", {}, "Amenities"),
          h("p", { class: "amenity-preview" }, [...here, ...shared].map(amenityName).join(" · ")))),
      grouped ? h("h4", {}, "At this spot") : null,
      plain.length ? h("p", { class: "amenity-plain" }, plain.map(amenityName).join(" · ")) : null,
      note ? h("p", { class: "amenity-note" }, note.about, note.url ? [" ", external("More about this", note.url)] : null) : null,
      list(described),
      grouped ? h("h4", {}, `Elsewhere in ${building.name}`) : null,
      list(shared));
  }

  // Where the facts came from, and what we still don't know.
  function detailFooter(spot, building) {
    const sources = [...(spot.sources ?? []), ...building.sources];
    const missing = E.gaps(spot, building).map(gap => GAP_WORDS[gap]);
    return h("footer", { class: "detail-foot" },
      sources.length ? h("p", {}, "Official info: ", sources.flatMap((source, index) => [index ? " · " : "", external(source.label, source.url)])) : null,
      spot.visited ? h("p", {}, `A student checked this in person in ${prettyDate(spot.visited, { month: "long", year: "numeric" })}.`) : null,
      missing.length ? h("p", {}, `Not known yet: ${missing.join(", ")}.`) : null);
  }

  // Returns the route button so it can keep focus after a redraw.
  function renderDetail(id, showRoute = false) {
    const { spot, building } = places.get(id);
    const ctx = context();
    const result = E.evaluate(spot, building, ctx);
    bringEvents(ctx.when.date);
    const plan = spot.plan ?? building.plan;
    const [words, tone] = statusWords(result.status, result.arrive, ctx.need);
    const insideBox = h("div", {}, insideHelp(spot, building, doorTo(spot, building)));
    const way = wayThere(spot, building, showRoute, () => {
      const open = Boolean(insideBox.querySelector("details")?.open);
      insideBox.replaceChildren(insideHelp(spot, building, doorTo(spot, building), open) ?? "");
    });

    $("detail-body").replaceChildren(...[
      h("header", {},
        h("div", {},
          h("p", { class: "building" }, building.name),
          h("h2", { id: "detail-title", tabindex: "-1" }, spot.name)),
        h("div", { class: "head-tools" },
          star(spot),
          h("button", { class: "close", type: "button", onclick: () => $("detail").close() }, "Close"))),
      photoBox(spot),
      photoLink(spot),

      h("p", { class: `status ${tone}` }, words),
      h("p", { class: "facts" }, [tripWords(result.trip), building.address].filter(Boolean).join(" · ")),
      h("div", { class: "actions" },
        way.button,
        spot.bookable ? external("Book a room", "https://studyspaces.umich.edu/", { class: "button" }) : null),
      way.holder,

      schedulePanel(spot, building, ctx.when, ctx.finals),
      catchesPanel(spot, building),
      aboutPanel(spot, building),
      findingPanel(spot, insideBox, plan),
      gettingInPanel(building),
      reviewsPanel(spot),
      buildingPanel(spot, building, result, ctx),
      amenitiesPanel(spot, building),
      detailFooter(spot, building),
    ].filter(Boolean));
    return way.button;
  }

  /* ---------- Moving between screens ---------- */

  let view = "home";

  // Settings has nothing that changes with the time, so it's only drawn when it opens or changes.
  function render() {
    if (view === "find") renderFind();
    else if (view === "all") renderAll();
    else if (view === "favorites") renderFavorites();
  }

  function route() {
    const hash = location.hash.slice(1);
    const [, id, extra] = hash.match(/^spot\/([^/]+)(\/way)?$/) ?? [];
    const dialog = $("detail");
    if (viewer.box.open) viewer.box.close();
    if (id && places.has(id)) {
      renderDetail(id, Boolean(extra));
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
      $("detail-title").focus({ preventScroll: true });
      return;
    }
    if (dialog.open) dialog.close();
    const next = ["find", "all", "favorites", "settings"].includes(hash) ? hash : "home";
    const changed = next !== view;
    view = next;
    $("view-find").hidden = !["home", "find"].includes(view);
    $("view-find").classList.toggle("front", view === "home");
    if (view !== "find") stopFinder();
    $("view-all").hidden = view !== "all";
    $("view-favorites").hidden = view !== "favorites";
    $("view-settings").hidden = view !== "settings";
    if (view === "settings") renderSettings();
    else clearing = false;
    for (const link of document.querySelectorAll("[data-view]")) {
      if (link.dataset.view === view) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    render();
    if (changed) window.scrollTo(0, 0);
  }

  // On a phone the results sit under the search, so go straight to them.
  function search() {
    if (view === "home") {
      location.hash = "find";
      route();
    }
    const title = $("results-title");
    title.focus({ preventScroll: true });
    if (title.getBoundingClientRect().top > innerHeight / 2) document.querySelector(".results").scrollIntoView();
  }

  $("detail").addEventListener("close", () => {
    endRoute();
    if (location.hash.startsWith("#spot/")) history.replaceState(null, "", view === "home" ? "#" : "#" + view);
    route();
  });
  // Clicking the dimmed area around the panel closes it.
  $("detail").addEventListener("click", event => { if (event.target === $("detail")) $("detail").close(); });

  /* ---------- Location ---------- */

  // Show a message, plus the button whenever "where I am" is chosen but we don't know where that is.
  function showLocation(message = "") {
    const waiting = state.from === "me" && !state.myPin;
    const far = state.from === "place" && E.milesBetween(state.place.pin, data.busHubs.central) > FAR_MILES;
    const text = message || (waiting ? `Trip times are from ${data.fallbackStart.label} until you share your location.`
      : far ? "That’s pretty far from campus, so trip times won’t mean much." : "");
    $("location-status").textContent = text;
    $("location").hidden = !text;
    $("locate").hidden = !waiting;
  }

  let locating = null;

  // Ask the device where it is. Quiet mode is for refreshing in the background as you move.
  function locate(quiet = false) {
    if (locating) return locating;
    if (!navigator.geolocation) {
      showLocation("This browser can’t share your location. Search for a starting point above instead.");
      return Promise.resolve();
    }
    if (!quiet) showLocation("Finding you…");
    $("locate").disabled = true;
    locating = new Promise(done => {
      navigator.geolocation.getCurrentPosition(({ coords }) => {
        const pin = [coords.latitude, coords.longitude];
        const moved = !state.myPin || E.milesBetween(state.myPin, pin) > MOVED_MILES;
        if (moved) state.myPin = pin;
        const far = E.milesBetween(pin, data.busHubs.central) > FAR_MILES;
        showLocation(state.from !== "me" ? ""
          : far ? "You look pretty far from campus, so trip times won’t mean much. You can search for a starting point above."
          : coords.accuracy > 250 ? "Your location is a little fuzzy, so trip times are rough."
          : "Trip times are from where you are, and update as you move.");
        if (moved && state.from === "me") render();
        done();
      }, error => {
        if (!state.myPin) {
          showLocation(error.code === 1
            ? "Location is blocked for this page. Allow it in your browser’s settings, or search for a starting point above."
            : "Couldn’t find you just now. Try again, or search for a starting point above.");
        } else if (state.from === "me") showLocation("Couldn’t refresh your location, so trip times are from where you were last.");
        done();
      }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 12000 });
    }).finally(() => {
      locating = null;
      $("locate").disabled = false;
    });
    return locating;
  }

  /* ---------- Set up the controls ---------- */

  function fillDays() {
    const now = annArborNow();
    const chosen = $("day").value || "0";
    $("day").replaceChildren(...Array.from({ length: 7 }, (_, ahead) => {
      const name = ahead === 0 ? "Today" : ahead === 1 ? "Tomorrow" : E.DAY_NAMES[(now.day + ahead) % 7];
      return h("option", { value: String(ahead) }, `${name}, ${prettyDate(addDays(now.date, ahead))}`);
    }));
    $("day").value = chosen;
  }

  /* ---------- Their dorm and school ---------- */

  // Who can get in, from every schedule in a building or spot.
  const entriesIn = value => !value || typeof value !== "object" ? []
    : Array.isArray(value.windows) ? value.windows.map(([, , entry]) => entry)
    : Object.values(value).flatMap(entriesIn);

  // How many spots have hours only this dorm or school can use.
  function spotsOpenedBy(id) {
    const keys = [id, ...(data.groups[id].opens ?? [])];
    return [...places.values()].filter(({ spot, building }) =>
      [...entriesIn(building.doors), ...entriesIn(spot.doors), ...entriesIn(spot.hours)].some(entry => keys.includes(entry))).length;
  }

  // Too many to show as checkboxes, so it's a list to search or scroll, with what they picked on top.
  function groupPicker(kind, title, noun) {
    const choices = Object.entries(data.groups).filter(([, group]) => group.kind === kind);
    const listId = `pick-${kind}`;
    const picked = h("div", { class: "picked" });
    const none = h("p", { class: "hint", hidden: true }, `No ${noun} match that.`);
    const boxes = new Map();
    const rows = choices.map(([id, group]) => {
      const box = h("input", { type: "checkbox", value: id });
      boxes.set(id, box);
      box.checked = state.access.has(id);
      const count = spotsOpenedBy(id);
      return h("label", { "data-words": plain([group.name, group.label, ...(group.aka ?? [])].join(" ")) },
        box, h("span", {}, group.name), count ? h("span", { class: "meta" }, `opens ${count} spot${count === 1 ? "" : "s"}`) : null);
    });
    const showPicked = () => picked.replaceChildren(...choices.filter(([id]) => state.access.has(id)).map(([id, group]) =>
      h("button", {
        type: "button", "aria-label": `Remove ${group.name}`,
        onclick: () => {
          state.access.delete(id);
          boxes.get(id).checked = false;
          changed();
        },
      }, group.label, h("span", { "aria-hidden": "true" }, "×"))));
    const changed = () => {
      showPicked();
      state.showAll = false;
      save();
      render();
    };
    const filter = () => {
      const words = plain(search.value).split(/\s+/).filter(Boolean);
      for (const row of rows) row.hidden = !words.every(word => row.dataset.words.includes(word));
      none.hidden = rows.some(row => !row.hidden);
    };
    const search = h("input", {
      type: "search", placeholder: `Search ${choices.filter(([, group]) => !group.none).length} ${noun}`, "aria-label": `Search ${noun}`, "aria-controls": listId,
      autocomplete: "off", spellcheck: "false", enterkeyhint: "done", oninput: filter,
      onchange: event => event.stopPropagation(),  // Searching changes nothing until they pick.
      // Enter picks the first match, so typing "mojo" then Enter is enough.
      onkeydown: event => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        const first = rows.find(row => !row.hidden)?.querySelector("input");
        if (first && !first.checked && search.value.trim()) first.click();
        search.value = "";
        filter();
      },
    });
    const list = h("div", {
      class: "options", id: listId, role: "group", "aria-label": title,
      onchange: event => {
        event.stopPropagation();
        const id = event.target.value;
        if (!event.target.checked) state.access.delete(id);
        else {
          state.access.add(id);
          // "No dorm" and a dorm can't both be picked, so the newest one wins.
          for (const [other, group] of choices) {
            if (other !== id && (data.groups[id].none || group.none) && state.access.delete(other)) boxes.get(other).checked = false;
          }
        }
        changed();
      },
    }, rows, none);
    showPicked();
    return h("div", { class: "picker" }, h("p", {}, title), picked, search, list);
  }

  /* ---------- How long they want to study ---------- */

  const NEED_STEP = 15;  // Minutes, for scrolling and the arrow keys.
  const MOST_NEED = 24 * 60;

  function needWords(minutes) {
    if (minutes === null) return "who knows how long";
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (!hours) return `${rest} minutes`;
    if (!rest) return hours === 1 ? "1 hour" : `${hours} hours`;
    return rest === 30 ? `${hours}.5 hours` : `${hours} hr ${rest} min`;
  }

  /* What they typed, in minutes: null for open-ended, undefined if it can't be read.
     Hours: 2.5, 1:45, 2h 15m, 3 hours. Minutes: 45 min, or a bare number over 12. */
  function readNeed(text) {
    const typed = plain(text).trim().replace(",", ".");
    if (!typed || /^\?+$|who|know|long|open|ever/.test(typed)) return null;
    const number = "(\\d*\\.?\\d+)";
    let match;
    let minutes;
    if ((match = typed.match(/^(\d+):(\d{1,2})$/))) minutes = match[1] * 60 + Number(match[2]);
    else if ((match = typed.match(new RegExp(`^${number}\\s*m(in(ute)?s?)?$`)))) minutes = Number(match[1]);
    else if ((match = typed.match(new RegExp(`^${number}\\s*h(ours?|rs?)?\\s*(?:(\\d+)\\s*(?:m(in(ute)?s?)?)?)?$`)))) minutes = match[1] * 60 + Number(match[3] ?? 0);
    else if ((match = typed.match(new RegExp(`^${number}$`)))) minutes = Number(match[1]) > 12 ? Number(match[1]) : match[1] * 60;
    else return undefined;
    return Math.min(MOST_NEED, Math.max(NEED_STEP, Math.round(minutes / 5) * 5));
  }

  function setUpNeed() {
    const input = $("need");
    const picks = $("need-picks");
    const ruler = $("need-ruler");
    // The field is as wide as its words, like the other choices in the sentence.
    new ResizeObserver(() => { input.style.width = `${Math.ceil(ruler.getBoundingClientRect().width) + 6}px`; }).observe(ruler);
    const show = minutes => {
      input.value = needWords(minutes);
      ruler.textContent = input.value;
      for (const pick of picks.querySelectorAll("button")) {
        pick.setAttribute("aria-pressed", String(String(minutes ?? "open") === pick.dataset.minutes));
      }
    };
    let later = null;
    const set = (minutes, wait = 0) => {
      state.need = minutes;
      show(minutes);
      clearTimeout(later);
      later = setTimeout(() => { state.showAll = false; save(); render(); }, wait);
    };
    const nudge = steps => {
      const from = Math.round((state.need ?? 180) / NEED_STEP) * NEED_STEP;
      set(Math.min(MOST_NEED, Math.max(NEED_STEP, from + steps * NEED_STEP)), 300);
      input.setSelectionRange(0, input.value.length);
    };
    show(state.need);

    input.addEventListener("focus", () => {
      picks.hidden = false;
      setTimeout(() => input.setSelectionRange(0, input.value.length));
    });
    input.addEventListener("input", () => { ruler.textContent = input.value || " "; });
    // Typing counts once they're done. If it can't be read, the last answer stays.
    input.addEventListener("change", event => {
      event.stopPropagation();
      const minutes = readNeed(input.value);
      if (minutes === undefined) show(state.need);
      else set(minutes);
    });
    input.addEventListener("keydown", event => {
      const steps = { ArrowUp: 1, ArrowDown: -1, PageUp: 4, PageDown: -4 }[event.key];
      if (steps) {
        event.preventDefault();
        nudge(steps);
      } else if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault();
        if (event.key === "Escape") show(state.need);
        picks.hidden = true;
        input.blur();
      }
    });
    // Scrolling changes it only once they've tapped in, so the page still scrolls past it.
    let scrolled = 0;
    input.addEventListener("wheel", event => {
      if (document.activeElement !== input) return;
      event.preventDefault();
      scrolled += event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
      while (Math.abs(scrolled) >= 80) {
        nudge(scrolled < 0 ? 1 : -1);
        scrolled -= Math.sign(scrolled) * 80;
      }
    }, { passive: false });

    picks.addEventListener("click", event => {
      const pick = event.target.closest("button");
      if (!pick) return;
      set(pick.dataset.minutes === "open" ? null : Number(pick.dataset.minutes));
      picks.hidden = true;
    });
    const away = target => target !== input && !picks.contains(target);
    document.addEventListener("pointerdown", event => { if (away(event.target)) picks.hidden = true; });
    document.addEventListener("focusin", event => { if (away(event.target)) picks.hidden = true; });
  }

  /* ---------- Starting from somewhere else ---------- */

  /* Campus buildings come from places.json (OpenStreetMap) and our own list, so they show up as you type, by
     nickname or initials too: "IOE" finds the Industrial and Operations Engineering Building. Addresses and
     everything else come from Photon, a free search on OpenStreetMap data run by komoot. */
  const PHOTON = "https://photon.komoot.io/api/";
  const NEAR_ANN_ARBOR = "-83.87,42.17,-83.55,42.37";  // West, south, east, north.
  const SMALL_WORDS = new Set(["and", "of", "the", "for", "at", "in", "on", "a"]);
  const KIND_WORDS = new Set(["building", "bldg", "hall", "center", "centre", "house", "library", "laboratory", "lab", "complex", "structure"]);
  const EXTRA_WORDS = new Set(["building", "bldg", "the", "um", "umich"]);  // "IOE building" still means IOE.
  const SAME_PLACE_MILES = 0.03;
  const wordsIn = text => plain(text).split(/[^a-z0-9]+/).filter(Boolean);
  const initials = words => words.map(word => word[0]).join("");

  const campusPlaces = [
    ...data.buildings.map(building => ({ name: building.name, at: building.pin, address: building.address })),
    ...data.places,
  ].map(place => {
    const names = [place.name, ...(place.aka ?? [])];
    const words = wordsIn(place.name);
    const core = words.filter(word => !SMALL_WORDS.has(word));
    return {
      place,
      starts: names.map(plain),
      words: [...names, place.address ?? ""].flatMap(wordsIn),
      initials: new Set([words, core, core.filter(word => !KIND_WORDS.has(word))].map(initials).filter(letters => letters.length > 1)),
    };
  });

  // Best first: the name starts with what they typed, then the initials match, then every word matches.
  function findCampus(query) {
    const text = plain(query.trim());
    const typed = wordsIn(query);
    const core = typed.filter(word => !EXTRA_WORDS.has(word));
    if (!typed.length) return [];
    const found = [];
    for (const entry of campusPlaces) {
      const rank = entry.starts.some(name => name.startsWith(text)) ? 0
        : core.length === 1 && entry.initials.has(core[0]) ? 1
        : typed.every(word => entry.words.some(known => known.startsWith(word))) ? 2 : null;
      if (rank !== null) found.push({ place: entry.place, rank });
    }
    found.sort((a, b) => a.rank - b.rank || a.place.name.length - b.place.name.length);
    // Our list and OpenStreetMap's can both have the same building. Keep the first.
    const kept = [];
    for (const { place } of found) {
      if (kept.some(other => E.milesBetween(other.at, place.at) < SAME_PLACE_MILES)) continue;
      kept.push(place);
      if (kept.length === 6) break;
    }
    return kept;
  }

  const lookedUp = new Map();
  async function findAddresses(query, signal) {
    const key = plain(query.trim());
    if (!lookedUp.has(key)) {
      const [lat, lon] = data.fallbackStart.pin;
      const response = await fetch(`${PHOTON}?${new URLSearchParams({ q: query, limit: 6, lang: "en", lat, lon, bbox: NEAR_ANN_ARBOR })}`, { signal });
      if (!response.ok) throw new Error(`Photon said ${response.status}`);
      const places = (await response.json()).features.map(({ properties: about, geometry }) => {
        const street = [about.housenumber, about.street].filter(Boolean).join(" ");
        const name = about.name || street || about.city;
        if (!name || geometry?.type !== "Point") return null;
        const address = [about.name ? street : "", about.city === name ? "" : about.city].filter(Boolean).join(", ");
        return { name, address, at: [geometry.coordinates[1], geometry.coordinates[0]] };
      }).filter(Boolean);
      lookedUp.set(key, places.filter((place, index) => places.findIndex(other => other.name === place.name && other.address === place.address) === index));
    }
    return lookedUp.get(key);
  }

  /* ---------- Saved and recent places ---------- */

  const placeName = place => place.nickname ?? place.label;
  const fromValue = () => state.from === "place" ? `place:${keyOf(state.place)}` : "me";

  // "where I am", then saved places, then the newest searches, five places at most, then the search.
  function fillFrom() {
    const option = place => h("option", { value: `place:${keyOf(place)}` }, placeName(place));
    const recent = state.recent.slice(0, PLACES_SHOWN - state.saved.length);
    $("from").replaceChildren(...[
      h("option", { value: "me" }, "where I am"),
      state.saved.length ? h("optgroup", { label: "Saved" }, state.saved.map(option)) : null,
      recent.length ? h("optgroup", { label: "Recent" }, recent.map(option)) : null,
      h("option", { value: "search" }, "manually search instead…"),
    ].filter(Boolean));
    $("from").value = fromValue();
    placeTools();
  }

  // Starting from a place makes it the newest recent one, unless it's saved.
  function startFrom(place) {
    const savedOne = state.saved.find(other => keyOf(other) === keyOf(place));
    if (!savedOne) state.recent = [place, ...without(state.recent, place)].slice(0, PLACES_SHOWN);
    state.place = savedOne ?? place;
    state.from = "place";
    fillFrom();
    state.showAll = false;
    save();
    showLocation();
    render();
  }

  function savePlace(place, nickname) {
    if (state.saved.length >= SAVED_MOST || state.saved.some(other => keyOf(other) === keyOf(place))) return;
    const kept = nickname ? { ...place, nickname } : place;
    state.saved = [...state.saved, kept];
    state.recent = without(state.recent, place);
    if (state.place && keyOf(state.place) === keyOf(place)) state.place = kept;
    fillFrom();
    save();
    keepStorage();
  }

  function renamePlace(place, nickname) {
    const renamed = { ...place };
    delete renamed.nickname;
    if (nickname) renamed.nickname = nickname;
    state.saved = state.saved.map(other => other === place ? renamed : other);
    if (state.place === place) state.place = renamed;
    fillFrom();
    save();
  }

  // A place that's no longer saved goes back to the top of the recent ones, under its own name.
  function forgetPlace(place) {
    const { nickname, ...unnamed } = place;
    state.saved = state.saved.filter(other => other !== place);
    state.recent = [unnamed, ...without(state.recent, place)].slice(0, PLACES_SHOWN);
    if (state.place === place) state.place = unnamed;
    fillFrom();
    save();
  }

  // Asks for a name, like Home or Work. keep gets what they typed.
  function nameForm(title, initial, keep, cancel) {
    const name = h("input", { type: "text", maxlength: 24, value: initial, autocomplete: "off", enterkeyhint: "done", "aria-label": title });
    const done = () => keep(name.value.trim());
    name.addEventListener("change", event => event.stopPropagation());
    name.addEventListener("keydown", event => {
      if (event.key === "Enter") { event.preventDefault(); done(); }  // Not a search for spots.
      if (event.key === "Escape") { event.preventDefault(); cancel(); }
    });
    queueMicrotask(() => { name.focus(); name.select(); });
    return h("div", { class: "naming" },
      h("p", {}, title),
      name,
      h("div", { class: "chips" }, ["Home", "Work"].map(word => h("button", { type: "button", onclick: () => { name.value = word; name.focus(); } }, word))),
      h("div", { class: "naming-actions" },
        h("button", { type: "button", class: "button primary", onclick: done }, "Save"),
        h("button", { type: "button", class: "button", onclick: cancel }, "Cancel")));
  }
  const nicknameFor = (place, typed) => typed && typed !== place.label ? typed : null;

  // Under the sentence while starting from a place: save it, name it, or remove it from saved.
  function placeTools(naming = false) {
    const box = $("place-tools");
    const place = state.from === "place" ? state.place : null;
    box.hidden = !place;
    if (!place) return box.replaceChildren();
    if (state.saved.includes(place)) {
      return box.replaceChildren(h("span", { class: "saved-mark" }, "★ Saved"),
        h("button", { type: "button", class: "text-button", onclick: () => forgetPlace(place) }, "Remove from saved"));
    }
    if (state.saved.length >= SAVED_MOST) {
      return box.replaceChildren(h("p", { class: "hint" },
        `You’ve saved ${SAVED_MOST} places, the most there’s room for. To save this one, remove one in `, h("a", { href: "#settings" }, "Settings"), "."));
    }
    if (!naming) {
      return box.replaceChildren(h("button", { type: "button", class: "button", onclick: () => placeTools(true) }, "☆ Save this place"));
    }
    box.replaceChildren(nameForm("Save as", place.label, typed => savePlace(place, nicknameFor(place, typed)), () => placeTools()));
  }

  /* A search box for places: campus buildings as you type, then addresses from Photon after a pause.
     onPick gets { label, name, address, pin }. Used in the sentence and in Settings. */
  function placeFinder(input, list, note, onPick, onEscape) {
    let shown = [];
    let active = -1;
    let remote = { query: "", places: [], status: "idle" };
    let timer = 0;
    let asking = null;

    function paint() {
      const query = input.value.trim();
      const local = query ? findCampus(query) : [];
      const more = remote.query === query
        ? remote.places.filter(place => !local.some(other => E.milesBetween(other.at, place.at) < SAME_PLACE_MILES)) : [];
      shown = [...local, ...more].slice(0, 8);
      active = Math.min(active, shown.length - 1);
      list.replaceChildren(...shown.map((place, index) => h("li", {
        role: "option", id: `${list.id}-${index}`, "aria-selected": String(index === active), onclick: () => pick(place),
      }, h("span", { class: "place-mark", "aria-hidden": "true" }),
        h("span", {}, h("b", {}, place.name), place.address ? h("small", {}, place.address) : null))));
      note.textContent = !query ? "Campus buildings by name or initials, or any address in Ann Arbor."
        : remote.status === "failed" ? "Couldn’t look up addresses just now. Campus buildings still work."
        : remote.status === "asking" ? "Looking up addresses…"
        : !shown.length ? "Nothing matches. Try the full name or a street address."
        : more.length ? "Addresses are from Photon, with OpenStreetMap data." : "";
      input.setAttribute("aria-expanded", String(shown.length > 0));
      if (active >= 0) input.setAttribute("aria-activedescendant", `${list.id}-${active}`);
      else input.removeAttribute("aria-activedescendant");
    }

    function stop() {
      clearTimeout(timer);
      asking?.abort();
    }

    function pick(place) {
      stop();
      // A long name reads badly in the sentence, so use a short one if OpenStreetMap has it.
      const label = place.name.length <= 32 ? place.name : place.aka?.find(name => name.length > 2) ?? place.name;
      onPick({ label, name: place.name, address: place.address ?? "", pin: place.at.map(value => Math.round(value * 1e5) / 1e5) });
    }

    input.addEventListener("change", event => event.stopPropagation());
    input.addEventListener("input", () => {
      active = -1;
      stop();
      const query = input.value.trim();
      remote = { query, places: [], status: query.length > 2 ? "asking" : "idle" };
      paint();
      if (query.length < 3) return;
      // Wait for a pause in typing, so Photon isn't asked about every letter.
      timer = setTimeout(async () => {
        asking = new AbortController();
        try {
          remote = { query, places: await findAddresses(query, asking.signal), status: "done" };
        } catch (error) {
          if (error.name === "AbortError") return;
          remote = { query, places: [], status: "failed" };
        }
        if (input.value.trim() === query) paint();
      }, 350);
    });
    input.addEventListener("keydown", event => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!shown.length) return;
        event.preventDefault();
        active = event.key === "ArrowDown" ? (active + 1) % shown.length : active <= 0 ? shown.length - 1 : active - 1;
        paint();
        list.children[active].scrollIntoView({ block: "nearest" });
      } else if (event.key === "Enter") {
        event.preventDefault();  // Not a search for spots yet.
        if (shown.length) pick(shown[Math.max(active, 0)]);
      } else if (event.key === "Escape") {
        event.preventDefault();
        onEscape();
      }
    });
    paint();
    return {
      stop,
      reset() {
        input.value = "";
        remote = { query: "", places: [], status: "idle" };
        active = -1;
        paint();
      },
    };
  }

  // "manually search instead" opens a search box under the sentence. Picking a place adds it to the list.
  function setUpPlaceSearch() {
    const box = $("place-search");
    const finder = placeFinder($("place"), $("place-results"), $("place-note"), place => {
      close(true);
      startFrom(place);
    }, () => close(true));

    function open() {
      box.hidden = false;
      $("need-picks").hidden = true;
      finder.reset();
      $("place").focus();
    }

    function close(backToList) {
      box.hidden = true;
      finder.stop();
      if (backToList) $("from").focus();
    }

    // Picking "manually search instead" opens the box, and the list keeps its old answer until they choose.
    $("from").addEventListener("change", event => {
      if ($("from").value !== "search") return;
      event.stopPropagation();
      $("from").value = fromValue();
      open();
    });
    const away = target => !box.contains(target) && target !== $("from");
    document.addEventListener("pointerdown", event => { if (!box.hidden && away(event.target)) close(false); });
    document.addEventListener("focusin", event => { if (!box.hidden && away(event.target)) close(false); });
  }

  /* ---------- Favorites ---------- */

  const isFavorite = id => state.favorites.includes(id);

  function paintStar(button) {
    const { spot } = places.get(button.dataset.spot);
    const on = isFavorite(spot.id);
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", on ? `Remove ${spot.name} from favorites` : `Add ${spot.name} to favorites`);
    button.title = on ? "Remove from favorites" : "Add to favorites";
    button.textContent = on ? "★" : "☆";
  }

  function star(spot) {
    const button = h("button", { type: "button", class: "star", "data-spot": spot.id, onclick: () => toggleFavorite(spot.id) });
    paintStar(button);
    return button;
  }

  // Every star for the spot changes at once. Lists catch up the next time they're drawn,
  // so a spot taken off Favorites by mistake is still there to star again.
  function toggleFavorite(id) {
    state.favorites = isFavorite(id) ? state.favorites.filter(other => other !== id) : [id, ...state.favorites];
    save();
    if (isFavorite(id)) keepStorage();
    for (const button of document.querySelectorAll(".star")) if (button.dataset.spot === id) paintStar(button);
  }

  // Open ones first, newest favorite first within each.
  function renderFavorites() {
    const ctx = context();
    const results = state.favorites.map(id => places.get(id)).map(({ spot, building }) => E.evaluate(spot, building, ctx));
    const shown = [...results.filter(result => result.status.state === "open"), ...results.filter(result => result.status.state !== "open")];
    $("favorite-list").replaceChildren(...shown.map(result => resultCard({ best: result, others: [] }, ctx, false)));
    const moment = ctx.when.isNow ? "right now" : `${E.DAY_NAMES[ctx.when.day]} at ${E.clock(ctx.when.minutes)}`;
    $("favorites-note").replaceChildren(...(shown.length
      ? [`${shown.length} favorite${shown.length === 1 ? "" : "s"}, open ones first. Status and trips are for ${moment}, from your search.`]
      : ["No favorites yet. Tap ☆ on a spot to keep it here, or look through ", h("a", { href: "#all" }, "all spots"), "."]));
  }

  /* ---------- Settings ---------- */

  let clearing = false;  // "Clear everything" asks once more before it does anything.

  function renderSettings() {
    // Saved places: rename or remove each, add one by searching, and clear the recent ones.
    const holder = $("saved-places");
    const row = place => {
      const item = h("li", { class: "saved-row" },
        h("span", { class: "place-mark", "aria-hidden": "true" }),
        h("span", {}, h("b", {}, placeName(place)),
          h("small", {}, [place.nickname ? place.label : "", place.address].filter(Boolean).join(", ") || " ")),
        h("button", {
          type: "button", class: "text-button", "aria-label": `Rename ${placeName(place)}`,
          onclick: () => item.replaceChildren(nameForm("Rename", placeName(place), typed => {
            renamePlace(place, nicknameFor(place, typed));
            renderSettings();
          }, renderSettings)),
        }, "Rename"),
        h("button", {
          type: "button", class: "text-button", "aria-label": `Remove ${placeName(place)}`,
          onclick: () => { forgetPlace(place); renderSettings(); },
        }, "Remove"));
      return item;
    };
    const adding = h("div", { class: "saved-places" });
    const addButton = h("button", {
      type: "button", class: "button",
      onclick: () => {
        const input = h("input", {
          type: "search", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": "add-place-results",
          "aria-label": "Search for a place to save", "aria-describedby": "add-place-note", autocomplete: "off", spellcheck: "false",
          enterkeyhint: "search", placeholder: "A building, like IOE, or an address",
        });
        const results = h("ul", { id: "add-place-results", class: "place-results", role: "listbox", "aria-label": "Places" });
        const note = h("p", { id: "add-place-note", class: "hint", role: "status" });
        placeFinder(input, results, note, place => {
          if (state.saved.some(other => keyOf(other) === keyOf(place))) return renderSettings();
          adding.replaceChildren(nameForm("Save as", place.label, typed => {
            savePlace(place, nicknameFor(place, typed));
            renderSettings();
          }, renderSettings));
        }, renderSettings);
        adding.replaceChildren(h("div", { class: "place-search" }, input, results, note),
          h("button", { type: "button", class: "button", onclick: renderSettings }, "Cancel"));
        input.focus();
      },
    }, "Add a place");
    adding.append(state.saved.length < SAVED_MOST ? addButton : h("p", { class: "hint" }, `That’s ${SAVED_MOST}, the most there’s room for.`));
    holder.replaceChildren(...[
      state.saved.length ? h("ul", {}, state.saved.map(row)) : h("p", {}, "No saved places yet."),
      adding,
      state.recent.length ? h("p", { class: "hint" },
        `${state.recent.length} recent place${state.recent.length === 1 ? "" : "s"} from your searches. `,
        h("button", { type: "button", class: "text-button", onclick: clearRecent }, "Clear recent places")) : null,
    ].filter(Boolean));

    // This device: remembering, and clearing it all.
    $("remember").checked = state.remember;
    $("remember-note").textContent = state.remember
      ? "Your favorites, places, dorm, school and these settings stay in this browser, and nowhere else."
      : "Nothing is kept on this device. Your choices last until you close the page.";
    $("clear-all").replaceChildren(...(clearing ? [
      h("p", {}, "This removes your favorites, saved and recent places, dorm, school and settings from this device. It can’t be undone."),
      h("div", { class: "row" },
        h("button", { type: "button", class: "button primary danger", onclick: clearEverything }, "Clear everything"),
        h("button", { type: "button", class: "button", onclick: () => { clearing = false; renderSettings(); } }, "Cancel")),
    ] : [h("button", { type: "button", class: "button danger", onclick: () => { clearing = true; renderSettings(); } }, "Clear everything on this device")]));
  }

  function clearRecent() {
    state.recent = [];
    if (state.from === "place" && !state.saved.includes(state.place)) {
      state.from = "me";
      state.place = null;
    }
    fillFrom();
    save();
    showLocation();
    renderSettings();
  }

  function clearEverything() {
    try {
      localStorage.removeItem("mstudy");
      if (!state.remember) store.write({ remember: false });
    } catch { /* Nothing was saved. */ }
    location.reload();
  }

  function setUp() {
    fillFrom();
    setUpPlaceSearch();
    $("checked").textContent = prettyDate(data.checked, { month: "long", day: "numeric", year: "numeric" });
    // Every published review the site uses, whether it rated a spot or is quoted on one.
    const reviewSources = new Set([...places.values()].flatMap(({ spot }) => [...spot.ratedBy, ...spot.takes.map(take => take.by)]));
    $("coverage").textContent = `${places.size} study spots · ${reviewSources.size} review sources`;
    fillDays();

    const choose = (element, value) => {
      if ([...element.options].some(option => option.value === value)) element.value = value;
    };
    setUpNeed();
    choose($("maps-app"), saved.mapsApp ?? (/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? "apple" : "google"));
    for (const radio of document.querySelectorAll("[name=campus]")) if (radio.value === saved.campus) radio.checked = true;
    for (const radio of document.querySelectorAll("[name=theme]")) {
      radio.checked = radio.value === state.theme;
      radio.addEventListener("change", () => { state.theme = radio.value; save(); applyTheme(); });
    }
    deviceLight.addEventListener("change", applyTheme);
    applyTheme();

    const opposite = { quiet: "talk", talk: "quiet" };
    const chips = PRIORITIES.map(([key, label]) => h("button", {
      type: "button", "data-key": key,
      onclick: () => {
        if (state.priorities.has(key)) state.priorities.delete(key);
        else {
          state.priorities.add(key);
          state.priorities.delete(opposite[key]);
        }
        paintChips();
        save();
        render();
      },
    }, label));
    const paintChips = () => {
      for (const chip of chips) chip.setAttribute("aria-pressed", String(state.priorities.has(chip.dataset.key)));
    };
    $("priorities").append(...chips);
    paintChips();

    $("access").append(groupPicker("dorm", "I live in", "dorms"), groupPicker("school", "I’m a student in", "schools and colleges"));

    // If this browser already said yes before, find them right away. Otherwise wait for the button.
    if (state.from === "me") {
      navigator.permissions?.query({ name: "geolocation" }).then(({ state: permission }) => {
        if (permission === "granted") locate();
      }).catch(() => {});
    }
    showLocation();
  }

  setUp();

  $("search").addEventListener("submit", event => {
    event.preventDefault();
    search();
  });
  $("search").addEventListener("change", event => {
    if (event.target === $("from")) {
      const place = [...state.saved, ...state.recent].find(other => $("from").value === `place:${keyOf(other)}`);
      if (place) return startFrom(place);  // It saves and redraws.
      state.from = "me";
      state.place = null;
      placeTools();
      locate();
    }
    if (event.target === $("when")) $("later").hidden = $("when").value === "now";
    state.showAll = false;
    save();
    render();
  });
  $("locate").addEventListener("click", () => locate());
  $("maps-app").addEventListener("change", () => { save(); render(); });
  $("remember").addEventListener("change", () => {
    state.remember = $("remember").checked;
    save();  // Turning it off leaves only that choice behind.
    if (state.remember) keepStorage();
    renderSettings();
  });
  $("results-view").addEventListener("change", event => setMap(event.target.value === "map"));
  $("more").addEventListener("click", () => { state.showAll = true; renderFind(); });
  $("filter").addEventListener("input", renderAll);
  window.addEventListener("hashchange", route);

  // Keep "now" honest while the page stays open.
  const tick = () => {
    if (document.hidden) return;
    fillDays();
    if (state.from === "me" && state.myPin) locate(true);
    if ($("when").value === "now" && !$("detail").open) render();
  };
  setInterval(tick, 60000);
  document.addEventListener("visibilitychange", tick);

  // A refresh shouldn't ask for anyone's location by itself, so it opens the spot without the route.
  if (location.hash.endsWith("/way")) history.replaceState(null, "", location.hash.slice(0, -4));
  route();
  document.documentElement.classList.remove("waiting");
})();
