"use strict";

/*
 * Decides which spots work and how well. Nothing here touches the page, storage,
 * or the clock, so the same file can run inside an app later.
 *
 * Times are minutes from Sunday 12am in Ann Arbor (0 to 10079).
 */
const StudyEngine = (() => {
  const DAY = 1440;
  const WEEK = 7 * DAY;
  const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  // Points each category is worth before someone says what matters to them.
  const WEIGHTS = { time: 35, commute: 20, seats: 20, vibe: 15, warmth: 10 };
  const BOOST = 25;           // Extra points for each thing marked as mattering today.
  const DEALBREAKER = 0.75;   // Applied when a spot is rated 1 or 2 on something that matters today.
  const EVENT_HERE = 0.6;     // Applied when an event is listed in the spot while you'd be there.
  const STUDENT_WEIGHT = 30;  // Only counts once a student has rated the spot overall.

  // How long a session has to be to count when someone doesn't know how long they'll stay.
  const OPEN_ENDED = { least: 120, ideal: 360 };

  // Sidewalks are longer than straight lines. Both factors were checked against real walking
  // routes between campus buildings (Dec 2026): usually within a minute, 9 in 10 within two.
  const ROUTE_FACTOR = 1.33;
  const RIVER_FACTOR = 1.7;   // Central to North has to go around to a bridge.
  const RIVER_LATITUDE = 42.286;
  const WALK_MPH = 3;
  const BUS_MINUTES = 20;     // Rough wait plus ride between CCTC and Pierpont.

  const LATE_NIGHT = 5 * 60;  // Closing before 5am still counts as the night before.

  const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));

  /* ---------- Opening windows ---------- */

  // Find the unbroken stretch of open time that contains a moment.
  function spanAt(windows, at) {
    const laid = [];
    for (const shift of [-WEEK, 0, WEEK]) {
      for (const [start, end] of windows) laid.push([start + shift, end + shift]);
    }
    laid.sort((a, b) => a[0] - b[0]);
    let current = null;
    for (const [start, end] of laid) {
      if (current && start <= current[1]) current[1] = Math.max(current[1], end);
      else {
        if (current && at >= current[0] && at < current[1]) break;
        current = [start, end];
      }
    }
    if (!current || at < current[0] || at >= current[1]) return null;
    return current[1] - current[0] >= WEEK ? { start: -Infinity, end: Infinity } : { start: current[0], end: current[1] };
  }

  const pick = (hours, finals) => (finals && hours.finals ? hours.finals : hours.regular).windows;
  const canUse = (entry, access) => entry === "open" || entry === "mcard" || access.has(entry);

  function openSpan(doors, hours, at, access, finals) {
    const usable = pick(doors, finals).filter(([, , entry]) => canUse(entry, access));
    const door = spanAt(usable, at);
    if (!door) return null;
    const own = hours ? spanAt(pick(hours, finals), at) : { start: -Infinity, end: Infinity };
    if (!own) return null;
    return { start: Math.max(door.start, own.start), end: Math.min(door.end, own.end), doorEnd: door.end, ownEnd: own.end };
  }

  function entryAt(doors, at, access, finals) {
    const now = pick(doors, finals).filter(([start, end, entry]) =>
      canUse(entry, access) && [at - WEEK, at, at + WEEK].some(moment => moment >= start && moment < end));
    return now.some(([, , entry]) => entry === "open") ? "open" : now.length ? now[0][2] : null;
  }

  function nextOpening(doors, hours, at, access, finals) {
    const starts = [...pick(doors, finals), ...(hours ? pick(hours, finals) : [])]
      .flatMap(([start]) => [start, start + WEEK])
      .filter(start => start > at && start <= at + WEEK && (!finals || start < finals))
      .sort((a, b) => a - b);
    return starts.find(start => openSpan(doors, hours, start, access, finals)) ?? null;
  }

  /*
   * What is true of a spot if you walk up at this moment?
   * state: open | closed | locked | restricted | unknown
   *   doorsLock  the last minute you can get in
   *   leaveBy    when you have to go (Infinity means nobody makes you)
   *   staysLate  true when you can stay after the doors lock, up to the spot's own closing time
   *
   * finals is false, or the minute finals hours run out. Openings after that aren't known.
   */
  function availability(spot, building, at, access = new Set(), finals = false) {
    const doors = spot.doors ?? building.doors;
    if (!doors) return { state: "unknown" };
    const hours = spot.hours ?? null;
    const stay = "stay" in spot ? spot.stay : building.stay;

    const span = openSpan(doors, hours, at, access, finals);
    if (span) {
      const staysLate = Boolean(stay) && span.doorEnd < span.ownEnd;
      const stayLimit = staysLate && stay.minutes !== null ? span.doorEnd + stay.minutes : Infinity;
      return {
        state: "open",
        entry: entryAt(doors, at, access, finals),
        doorsLock: span.end,
        leaveBy: staysLate ? Math.min(stayLimit, span.ownEnd) : span.end,
        staysLate,
      };
    }

    const opens = nextOpening(doors, hours, at, access, finals);
    const couldBeInside = stay && (!hours || spanAt(pick(hours, finals), at))
      && recentlyClosed(doors, hours, at, access, finals, stay.minutes ?? 5 * 60);
    const everyone = new Set(pick(doors, finals).map(([, , entry]) => entry));
    if (openSpan(doors, hours, at, everyone, finals)) {
      const needs = [...everyone].filter(entry => !canUse(entry, access));
      return { state: couldBeInside ? "locked" : "restricted", needs, opens };
    }
    return { state: couldBeInside ? "locked" : "closed", opens };
  }

  // Join overlapping windows, treating the week as a loop so Saturday night runs into Sunday.
  function joined(windows) {
    const laid = [-WEEK, 0, WEEK].flatMap(shift => windows.map(([start, end]) => [start + shift, end + shift]))
      .sort((a, b) => a[0] - b[0]);
    const whole = [];
    for (const [start, end] of laid) {
      const last = whole[whole.length - 1];
      if (last && start <= last[1]) last[1] = Math.max(last[1], end);
      else whole.push([start, end]);
    }
    return whole;
  }

  /*
   * One day's opening times for a spot, after limiting them to when the building is open.
   * Times are minutes from that day's midnight, so a 2am close is 1560. Each entry has:
   *   start, end   end is past 1440 when it closes after midnight
   *   entry        who can get in: open, mcard, or a group id
   * A start of 0 or less means it was already open when the day began. An early-morning
   * close belongs to the night before, so it isn't listed twice. Returns null if unknown.
   */
  function daySchedule(spot, building, day, finals = false) {
    const doors = spot.doors ?? building.doors;
    if (!doors) return null;
    const own = spot.hours ? joined(pick(spot.hours, finals)) : [[-Infinity, Infinity]];
    const groups = Map.groupBy ? Map.groupBy(pick(doors, finals), window => window[2])
      : pick(doors, finals).reduce((map, window) => map.set(window[2], [...(map.get(window[2]) ?? []), window]), new Map());
    const times = [];
    for (const [entry, windows] of groups) {
      for (const [opens, closes] of joined(windows)) {
        for (const [from, to] of own) {
          const start = Math.max(opens, from) - day * DAY;
          const end = Math.min(closes, to) - day * DAY;
          if (start >= end || start >= DAY || end <= 0) continue;
          if (start < 0 && end <= LATE_NIGHT) continue;
          times.push({ start, end, entry });
        }
      }
    }
    // Hours everyone can use come first, then the ones for a single dorm or school.
    const limited = ({ entry }) => Number(entry !== "open" && entry !== "mcard");
    return times.sort((a, b) => limited(a) - limited(b) || a.start - b.start);
  }

  function recentlyClosed(doors, hours, at, access, finals, within) {
    for (let back = 15; back <= within; back += 15) {
      if (openSpan(doors, hours, at - back, access, finals)) return true;
    }
    return false;
  }

  /* ---------- Getting there ---------- */

  function milesBetween([latA, lonA], [latB, lonB]) {
    const radians = Math.PI / 180;
    const a = Math.sin((latB - latA) * radians / 2) ** 2
      + Math.cos(latA * radians) * Math.cos(latB * radians) * Math.sin((lonB - lonA) * radians / 2) ** 2;
    return 2 * 3958.76 * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function walkMinutes(from, to) {
    const crossesRiver = (from[0] > RIVER_LATITUDE) !== (to[0] > RIVER_LATITUDE);
    return milesBetween(from, to) * (crossesRiver ? RIVER_FACTOR : ROUTE_FACTOR) / WALK_MPH * 60;
  }

  // The campus bus between CCTC and Pierpont: the stop to get on at, the stop to get off at, and the whole trip's minutes.
  function busTrip(from, to, { central, north }) {
    const viaCentral = walkMinutes(from, central) + BUS_MINUTES + walkMinutes(north, to);
    const viaNorth = walkMinutes(from, north) + BUS_MINUTES + walkMinutes(central, to);
    return viaCentral <= viaNorth ? { minutes: viaCentral, on: "central", off: "north" } : { minutes: viaNorth, on: "north", off: "central" };
  }

  // Walk, or take the campus bus when it clearly wins, or when the walk is long and it wins at all.
  function travel(from, to, hubs) {
    const walk = walkMinutes(from, to);
    const bus = busTrip(from, to, hubs).minutes;
    return bus + (walk > 20 ? 0 : 5) < walk
      ? { minutes: Math.round(bus), mode: "bus" }
      : { minutes: Math.max(1, Math.round(walk)), mode: "walk" };
  }

  // The door to aim for: the closest, or the closest meant for this spot. With no doors listed, it's the building itself.
  function doorFor(spot, building, from) {
    const doors = building.entrances ?? [{ name: building.name, at: building.pin, middle: true }];
    const own = doors.filter(door => door.for?.includes(spot.id));
    return (own.length ? own : doors).reduce((best, door) =>
      milesBetween(from, door.at) < milesBetween(from, best.at) ? door : best);
  }

  // Ways from a door to the spot inside, the one from this door first. Then one for any door, then the rest.
  function insideWays(spot, door) {
    const ways = spot.inside?.ways ?? [];
    const best = ways.find(way => way.door === door?.name) ?? ways.find(way => !way.door) ?? ways[0];
    return best ? [best, ...ways.filter(way => way !== best)] : [];
  }

  /* ---------- Following a walking route ---------- */

  // A route is a list of [latitude, longitude] points. Distances here are in meters.
  const METERS_PER_MILE = 1609.34;
  const CORNER_SLACK = 12;       // Ignore wiggles in the path smaller than this.
  const TURN_DEGREES = 35;       // Anything gentler is just the path curving.
  const LANDMARK_METERS = 55;    // How close a building has to be to say "near" it.

  // Flat x/y around a point. Plenty accurate across a campus.
  const flat = ([lat, lng], [lat0, lng0]) =>
    [(lng - lng0) * Math.cos(lat0 * Math.PI / 180) * 111320, (lat - lat0) * 110540];

  // Where the nearest point on the line a-b is, as a fraction along it, and how far away.
  function nearestOnLine(pin, a, b) {
    const [bx, by] = flat(b, a);
    const [px, py] = flat(pin, a);
    const length = bx * bx + by * by;
    const along = length ? clamp((px * bx + py * by) / length) : 0;
    return { along, away: Math.hypot(px - along * bx, py - along * by) };
  }

  function distancesAlong(points) {
    const along = [0];
    for (let i = 1; i < points.length; i += 1) along.push(along[i - 1] + Math.hypot(...flat(points[i], points[i - 1])));
    return along;
  }

  // Find someone on their route: how far they've come, have left, and have strayed.
  function progress(points, pin) {
    const along = distancesAlong(points);
    let best = { away: Infinity, done: 0 };
    for (let i = 1; i < points.length; i += 1) {
      const near = nearestOnLine(pin, points[i - 1], points[i]);
      if (near.away < best.away) best = { away: near.away, done: along[i - 1] + near.along * (along[i] - along[i - 1]) };
    }
    return { ...best, left: along[along.length - 1] - best.done };
  }

  // A path cut where they are: the part already walked, and the part still ahead.
  function splitAt(points, meters) {
    const along = distancesAlong(points);
    const at = along.findIndex(value => value >= meters);
    if (at <= 0) return at === 0 ? [[], points] : [points, []];
    const share = (meters - along[at - 1]) / ((along[at] - along[at - 1]) || 1);
    const [a, b] = [points[at - 1], points[at]];
    const cut = [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
    return [[...points.slice(0, at), cut], [cut, ...points.slice(at)]];
  }

  // Keep only the points that give the path its shape (Douglas-Peucker). Returns their positions.
  function corners(points, first = 0, last = points.length - 1) {
    let widest = 0;
    let at = -1;
    for (let i = first + 1; i < last; i += 1) {
      const { away } = nearestOnLine(points[i], points[first], points[last]);
      if (away > widest) [widest, at] = [away, i];
    }
    if (widest <= CORNER_SLACK) return [first, last];
    return [...corners(points, first, at).slice(0, -1), ...corners(points, at, last)];
  }

  /*
   * Turn a route into the handful of turns a person would describe. Campus paths have no names,
   * so a turn is described by the street if there is one, or else by a building next to it.
   *   names      the street name for each stretch between points, "" if it has none
   *   landmarks  [{ name, pin }]
   * Returns [{ at, length, turn, heading, street, near }], where `at` is meters from the start.
   */
  function directions(points, names = [], landmarks = []) {
    const along = distancesAlong(points);
    const shape = corners(points);
    const bearing = (a, b) => {
      const [x, y] = flat(points[b], points[a]);
      return Math.atan2(x, y) * 180 / Math.PI;
    };
    const steps = [{ index: 0, turn: null, heading: ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][
      Math.round(((bearing(shape[0], shape[1]) + 360) % 360) / 45) % 8] }];
    for (let i = 1; i < shape.length - 1; i += 1) {
      const change = ((bearing(shape[i], shape[i + 1]) - bearing(shape[i - 1], shape[i]) + 540) % 360) - 180;
      if (Math.abs(change) < TURN_DEGREES) continue;
      const side = change < 0 ? "left" : "right";
      steps.push({ index: shape[i], turn: Math.abs(change) < 60 ? `bear ${side}` : Math.abs(change) < 155 ? `turn ${side}` : "turn around" });
    }
    return steps.map(({ index, turn, heading }, i) => {
      const next = steps[i + 1]?.index ?? points.length - 1;
      const named = new Map();
      for (let j = index; j < next; j += 1) if (names[j]) named.set(names[j], (named.get(names[j]) ?? 0) + along[j + 1] - along[j]);
      const length = along[next] - along[index];
      const street = [...named].find(([, meters]) => meters > length / 2)?.[0] ?? "";
      const close = landmarks.map(({ name, pin }) => ({ name, away: Math.hypot(...flat(pin, points[index])) }))
        .sort((a, b) => a.away - b.away)[0];
      return {
        at: along[index], length, turn, heading: heading ?? "", street,
        near: turn && !street && close?.away <= LANDMARK_METERS ? close.name : "",
      };
    });
  }

  /* ---------- Scoring ---------- */

  const rated = (spot, key) => (spot.ratings[key] ? (spot.ratings[key][0] - 1) / 4 : null);

  /*
   * Score an open spot from 0 to 100.
   * ctx: { at, need, from, hubs, access, finals, priorities, eventDuring }
   * need is in minutes, or null when they don't know how long they'll stay.
   * eventDuring(spot, building, from, until) is optional. Both times are minutes after leaving.
   * Returns null if you couldn't get in by the time you arrive.
   */
  function evaluate(spot, building, ctx) {
    const trip = travel(ctx.from, building.pin, ctx.hubs);
    const arrive = (ctx.at + trip.minutes) % WEEK;
    const status = availability(spot, building, arrive, ctx.access, ctx.finals);
    const result = { spot, building, trip, arrive, status, score: null, parts: [], event: null };
    if (status.state !== "open") return result;

    const usable = status.leaveBy - arrive;
    const openEnded = ctx.need === null;
    const target = openEnded ? OPEN_ENDED.least : ctx.need;
    const coverage = clamp(usable / target);
    const extra = openEnded ? OPEN_ENDED.ideal - OPEN_ENDED.least : 120;
    const cushion = usable === Infinity ? 1 : clamp((usable - target) / extra);
    // Not knowing makes staying power matter much more than just clearing the minimum.
    const cushionShare = openEnded ? 0.5 : 0.15;
    const values = {
      time: (1 - cushionShare) * coverage + cushionShare * cushion,
      commute: clamp(1 - (trip.minutes - 3) / 32),
      seats: rated(spot, "seats"),
      vibe: rated(spot, "vibe"),
      warmth: rated(spot, "warmth"),
      quiet: rated(spot, "quiet") ?? (spot.tags.includes("quiet") ? 0.75 : null),
      outlets: rated(spot, "outlets"),
      light: rated(spot, "light"),
      food: spot.tags.includes("food") ? 1 : 0.15,
      // true is mostly desks or tables, false is mostly lounge seating. Not checked yet counts as average.
      desks: typeof spot.desks === "boolean" ? (spot.desks ? 1 : 0.1) : null,
      talk: spot.tags.includes("talk") ? 1 : spot.tags.includes("quiet") ? 0.05 : null,
      student: rated(spot, "overall"),
    };

    const weights = { ...WEIGHTS };
    for (const key of ctx.priorities) weights[key] = (weights[key] ?? 0) + BOOST;
    if (values.student !== null) weights.student = STUDENT_WEIGHT;

    // Unrated categories sit in the middle, nudged toward the overall student rating if there is one.
    const unknown = values.student === null ? 0.5 : 0.25 + values.student / 2;
    let earned = 0;
    let possible = 0;
    for (const [key, weight] of Object.entries(weights)) {
      const value = values[key];
      earned += weight * (value ?? unknown);
      possible += weight;
      result.parts.push({ key, weight, value });
    }
    let score = earned / possible;
    if (coverage < 1) score *= 0.5 + 0.5 * coverage;       // Can't finish the session there.
    for (const key of ctx.priorities) {
      if (values[key] !== null && values[key] <= 0.25) score *= DEALBREAKER;
    }
    if (spot.hoursStatus === "unconfirmed") score *= 0.93; // Might be a wasted walk.
    result.event = ctx.eventDuring?.(spot, building, trip.minutes, trip.minutes + Math.min(usable, target)) ?? null;
    if (result.event) score *= EVENT_HERE;
    result.score = Math.round(100 * score);
    result.usable = usable;
    result.coverage = coverage;
    return result;
  }

  function rank(data, ctx, includes = () => true) {
    const open = [];
    const unavailable = [];
    for (const building of data.buildings) {
      for (const spot of building.spots) {
        if (!includes(spot, building)) continue;
        const result = evaluate(spot, building, ctx);
        (result.score === null ? unavailable : open).push(result);
      }
    }
    open.sort((a, b) => b.score - a.score || a.trip.minutes - b.trip.minutes);
    return { open, unavailable };
  }

  // Keep each building's best spot and tuck the others beneath it.
  function groupByBuilding(results) {
    const groups = new Map();
    for (const result of results) {
      const id = result.building.id;
      if (groups.has(id)) groups.get(id).others.push(result);
      else groups.set(id, { best: result, others: [] });
    }
    return [...groups.values()];
  }

  // What nobody has worked out about a spot yet. An empty limits list means someone looked and found none.
  function gaps(spot, building) {
    const fromStudents = Object.values(spot.ratings).some(([, origin]) => origin !== "official");
    return [
      ["hours", !(spot.doors ?? building.doors) || spot.hoursStatus === "unconfirmed"],
      ["limits", !spot.limits],
      ["setup", !spot.setup],
      ["photo", !spot.photos && !spot.photoPage],
      ["ratings", !fromStudents],
      ["amenities", !spot.amenities?.length && !building.amenities?.length],
    ].filter(([, missing]) => missing).map(([name]) => name);
  }

  /* ---------- Words ---------- */

  function clock(minutes) {
    const time = ((minutes % DAY) + DAY) % DAY;
    if (time === 0) return "midnight";
    if (time === 720) return "noon";
    const hour = Math.floor(time / 60);
    const minute = time % 60;
    return (hour % 12 || 12) + (minute ? ":" + String(minute).padStart(2, "0") : "") + (hour < 12 ? "am" : "pm");
  }

  // "10pm", or "6pm Friday" when it isn't today or tonight.
  function clockFrom(now, moment) {
    const days = Math.floor((moment - 1) / DAY) - Math.floor(now / DAY);
    const lateNight = days === 1 && moment % DAY <= LATE_NIGHT;
    if (days <= 0 || lateNight) return clock(moment);
    return clock(moment) + " " + DAY_NAMES[Math.floor((moment - (moment % DAY === 0 ? 1 : 0)) / DAY) % 7];
  }

  function span(minutes) {
    if (minutes === Infinity) return "no limit";
    const hours = Math.floor(minutes / 60);
    const rest = Math.round(minutes % 60);
    if (!hours) return rest + " min";
    return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
  }

  // "80 ft", "450 ft" or "0.3 mi".
  function distance(meters) {
    const feet = meters * 3.28084;
    if (feet >= 800) return `${(meters / METERS_PER_MILE).toFixed(1)} mi`;
    return `${Math.max(10, feet < 100 ? Math.round(feet / 10) * 10 : Math.round(feet / 50) * 50)} ft`;
  }

  const verdict = score => score >= 80 ? "Great bet" : score >= 65 ? "Solid" : score >= 50 ? "Could work" : "Last resort";

  return {
    DAY, WEEK, DAY_NAMES, OPEN_ENDED,
    availability, daySchedule, travel, busTrip, milesBetween, doorFor, insideWays, evaluate, rank, groupByBuilding, gaps,
    progress, splitAt, directions, walkMinutes, clock, clockFrom, span, distance, verdict,
  };
})();
