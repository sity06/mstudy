/* What's on in each building, live from U-M's public events calendar.

   Everything about that calendar is in this file. To turn it off, set ON to false. Nothing else depends on it.
   Its terms (https://events.umich.edu/terms): non-commercial sites only, no ads next to it, credit Student Life
   and U-M, show the listings unedited, and don't suggest U-M endorses the site. */
const StudyEvents = (() => {
  "use strict";

  const ON = true;
  const HOME = "https://events.umich.edu";
  const TERMS = `${HOME}/terms`;
  const FRESH = 30 * 60000;                                          // Ask again after half an hour.
  const ASIDE = new Set(["Exhibition", "Livestream / Virtual"]);     // These don't take up study space.
  const ALL_DAY = 600;                                               // Minutes. Longer listings are more like a drop-in.
  const NO_END = 60;                                                 // Guess for events that don't say when they end.

  const RETRY = 60000;

  const days = new Map();  // date -> { at, list, failed }. list is null until it's loaded.

  // "20261212T143000" as minutes after the start of `date`.
  function minutesFrom(date, stamp) {
    const [, year, month, day, hour, minute] = stamp.match(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)/);
    return Math.round((Date.parse(`${year}-${month}-${day}`) - Date.parse(date)) / 60000) + Number(hour) * 60 + Number(minute);
  }

  function tidy(date, entry) {
    const start = minutesFrom(date, entry.datetime_start);
    const knowsEnd = Boolean(entry.has_end_time) && entry.datetime_end > entry.datetime_start;
    const end = knowsEnd ? minutesFrom(date, entry.datetime_end) : start + NO_END;
    return {
      title: entry.combined_title || entry.event_title,
      url: `${HOME}/event/${String(entry.id).split("-")[0]}`,
      room: entry.room ?? "", places: [entry.building_id, entry.building_name],
      start, end, knowsEnd, allDay: end - start >= ALL_DAY,
    };
  }

  // True once something new is in, or couldn't be loaded. False if that day was already asked for recently.
  async function load(date) {
    const known = days.get(date);
    if (!ON || (known && Date.now() - known.at < (known.failed ? RETRY : FRESH))) return false;
    const day = { at: Date.now(), list: known?.list ?? null, failed: false };
    days.set(date, day);
    try {
      const reply = await fetch(`${HOME}/day/${date}/json?v=2`, { signal: AbortSignal.timeout(15000), credentials: "omit", referrerPolicy: "no-referrer" });
      if (!reply.ok) throw new Error(`The calendar said ${reply.status}`);
      day.list = (await reply.json()).filter(entry => !ASIDE.has(entry.event_type)).map(entry => tidy(date, entry))
        .filter(event => event.start < 1440 && event.end > 0).sort((a, b) => a.start - b.start);
    } catch { day.failed = true; }
    return true;
  }

  const inBuilding = (event, building) => (building.calendar ?? []).some(place => event.places.includes(place));

  // `rooms` are words that only turn up in an event's room when it's in this exact spot.
  function inSpot(event, spot) {
    return (spot.rooms ?? []).some(room =>
      new RegExp(`(^|\\W)${room.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\W|$)`, "i").test(event.room));
  }

  /* Events in a building that day, split into ones in the spot itself and the rest.
     Returns null until they've loaded, or if they can't be. */
  function at(date, building, spot) {
    const list = days.get(date)?.list;
    if (!ON || !list || !building.calendar) return null;
    const here = list.filter(event => inBuilding(event, building));
    return { inSpot: here.filter(event => inSpot(event, spot)), nearby: here.filter(event => !inSpot(event, spot)) };
  }

  // The first event in the spot that overlaps a session. All-day listings are usually drop-in, so they don't count.
  const clash = (date, building, spot, from, until) =>
    at(date, building, spot)?.inSpot.find(event => !event.allDay && event.start < until && event.end > from) ?? null;

  return { ON, HOME, TERMS, load, at, clash, failed: date => Boolean(days.get(date)?.failed) };
})();
