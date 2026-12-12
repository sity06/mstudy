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
    return { start: Math.max(door.start, own.start), end: Math.min(door.end, own.end), doorEnd: door.end };
  }

  function entryAt(doors, at, access, finals) {
    const now = pick(doors, finals).filter(([start, end, entry]) =>
      canUse(entry, access) && [at - WEEK, at, at + WEEK].some(moment => moment >= start && moment < end));
    return now.some(([, , entry]) => entry === "open") ? "open" : now.length ? now[0][2] : null;
  }

  function nextOpening(doors, hours, at, access, finals) {
    const starts = [...pick(doors, finals), ...(hours ? pick(hours, finals) : [])]
      .flatMap(([start]) => [start, start + WEEK])
      .filter(start => start > at && start <= at + WEEK)
      .sort((a, b) => a - b);
    return starts.find(start => openSpan(doors, hours, start, access, finals)) ?? null;
  }

  /*
   * What is true of a spot if you walk up at this moment?
   * state: open | closed | locked | restricted | unknown
   *   doorsLock  the last minute you can get in
   *   leaveBy    when you have to go (Infinity means nobody makes you)
   *   staysLate  true when leaveBy comes from a tip about staying past closing
   */
  function availability(spot, building, at, access = new Set(), finals = false) {
    const doors = spot.doors ?? building.doors;
    if (!doors) return { state: "unknown" };
    const hours = spot.hours ?? null;
    const stay = "stay" in spot ? spot.stay : building.stay;

    const span = openSpan(doors, hours, at, access, finals);
    if (span) {
      const limitedByDoors = span.end === span.doorEnd && span.end !== Infinity;
      const staysLate = Boolean(stay) && limitedByDoors;
      return {
        state: "open",
        entry: entryAt(doors, at, access, finals),
        doorsLock: span.end,
        leaveBy: staysLate ? (stay.minutes === null ? Infinity : span.end + stay.minutes) : span.end,
        staysLate,
      };
    }

    const opens = nextOpening(doors, hours, at, access, finals);
    const everyone = new Set(pick(doors, finals).map(([, , entry]) => entry));
    if (openSpan(doors, hours, at, everyone, finals)) {
      const needs = [...everyone].filter(entry => !canUse(entry, access));
      const locked = stay && recentlyClosed(doors, hours, at, access, finals, stay.minutes ?? 5 * 60);
      return { state: locked ? "locked" : "restricted", needs, opens };
    }
    if (stay && recentlyClosed(doors, hours, at, access, finals, stay.minutes ?? 5 * 60)) {
      return { state: "locked", opens };
    }
    return { state: "closed", opens };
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

  // Walk, or take the campus bus when it clearly wins, or when the walk is long and it wins at all.
  function travel(from, to, hubs) {
    const walk = walkMinutes(from, to);
    const { central, north } = hubs;
    const bus = Math.min(
      walkMinutes(from, central) + BUS_MINUTES + walkMinutes(north, to),
      walkMinutes(from, north) + BUS_MINUTES + walkMinutes(central, to),
    );
    return bus + (walk > 20 ? 0 : 5) < walk
      ? { minutes: Math.round(bus), mode: "bus" }
      : { minutes: Math.max(1, Math.round(walk)), mode: "walk" };
  }

  /* ---------- Scoring ---------- */

  const rated = (spot, key) => (spot.ratings[key] ? (spot.ratings[key][0] - 1) / 4 : null);

  /*
   * Score an open spot from 0 to 100.
   * ctx: { at, need, from, hubs, access, finals, priorities }
   * need is in minutes, or null when they don't know how long they'll stay.
   * Returns null if you couldn't get in by the time you arrive.
   */
  function evaluate(spot, building, ctx) {
    const trip = travel(ctx.from, building.pin, ctx.hubs);
    const arrive = (ctx.at + trip.minutes) % WEEK;
    const status = availability(spot, building, arrive, ctx.access, ctx.finals);
    const result = { spot, building, trip, arrive, status, score: null, parts: [] };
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
    const lateNight = days === 1 && moment % DAY <= 5 * 60;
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

  const verdict = score => score >= 80 ? "Great bet" : score >= 65 ? "Solid" : score >= 50 ? "Could work" : "Last resort";

  return {
    DAY, WEEK, DAY_NAMES, OPEN_ENDED,
    availability, travel, milesBetween, evaluate, rank, groupByBuilding,
    clock, clockFrom, span, verdict,
  };
})();
