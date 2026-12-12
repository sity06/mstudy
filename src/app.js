"use strict";

(() => {
  const data = JSON.parse(document.getElementById("spot-data").textContent);
  const E = StudyEngine;
  const $ = id => document.getElementById(id);

  const FIRST_RESULTS = 6;
  const FALLBACK_START = "diag";  // Used until someone shares their location.
  const MOVED_MILES = 0.03;        // Ignore GPS wobble smaller than about 50 yards.
  const PRIORITIES = [
    ["seats", "Getting a seat"], ["commute", "Short trip"], ["vibe", "Nice vibe"], ["warmth", "Being warm"],
    ["quiet", "Quiet"], ["talk", "Okay to talk"], ["outlets", "Outlets"], ["light", "Daylight"], ["food", "Food nearby"],
  ];
  const RATINGS = [
    ["overall", "Overall"], ["seats", "Getting a seat"], ["vibe", "Vibe"], ["warmth", "Warmth"],
    ["quiet", "Quiet"], ["outlets", "Outlets"], ["light", "Daylight"],
  ];
  const PART_LABELS = {
    time: "Open long enough", commute: "Trip", seats: "Getting a seat", vibe: "Vibe", warmth: "Warmth", quiet: "Quiet",
    talk: "Okay to talk", outlets: "Outlets", light: "Daylight", food: "Food nearby", student: "Student rating",
  };
  const ORIGINS = { founder: "student-rated", sheet: "student-rated", reviews: "from student reviews", official: "from U-M’s description" };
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
      try { return JSON.parse(localStorage.getItem("trynna-study-2")) ?? {}; } catch { return {}; }
    },
    write(value) {
      try { localStorage.setItem("trynna-study-2", JSON.stringify(value)); } catch { /* Private mode: just don't save. */ }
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

  const prettyDate = (date, options = { month: "short", day: "numeric" }) =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(new Date(date + "T12:00:00Z"));

  /* ---------- What the person asked for ---------- */

  const saved = store.read();
  const state = {
    from: saved.from ?? "me",
    myPin: null,
    priorities: new Set(saved.priorities ?? []),
    access: new Set(saved.access ?? []),
    showAll: false,
  };

  function save() {
    store.write({
      from: state.from, need: $("need").value, campus: campus(), mapsApp: $("maps-app").value,
      priorities: [...state.priorities], access: [...state.access],
    });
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
    if (state.from === "me" && state.myPin) return state.myPin;
    const id = state.from === "me" ? FALLBACK_START : state.from;
    return data.startingPoints.find(point => point.id === id).pin;
  }

  function context() {
    const when = leaving();
    return {
      when,
      at: when.day * E.DAY + when.minutes,
      need: $("need").value === "open" ? null : Number($("need").value),
      from: startPin(),
      hubs: data.busHubs,
      access: state.access,
      finals: when.date >= data.finals.from && when.date <= data.finals.to,
      priorities: state.priorities,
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
    if (status.state === "unknown") return ["Hours not posted. Check before you go", "off"];
    if (status.state === "locked") return ["Doors are locked. Only works if you’re already inside", "off"];
    if (status.state === "restricted") {
      const who = (status.needs ?? []).map(entryWords).filter(Boolean).join(" or ");
      const opens = status.opens === null ? "" : ` Opens to everyone ${E.clockFrom(at, status.opens)}`;
      return [`Only ${who || "certain people"} can get in now.${opens}`, "off"];
    }
    return [status.opens === null ? "Closed" : `Closed. Opens ${E.clockFrom(at, status.opens)}`, "off"];
  }

  const tripWords = trip => `${trip.minutes} min ${trip.mode === "bus" ? "by bus" : "walk"}`;

  const placeFor = building => encodeURIComponent(building.routeByAddress
    ? `${building.name}, ${building.address}, Ann Arbor, MI` : building.pin.join(","));

  // Opens the map app. Starting from "where I am" leaves the start blank, so it uses live GPS.
  function directionsUrl(building, mode) {
    const place = placeFor(building);
    const start = state.from === "me" ? "" : encodeURIComponent(startPin().join(","));
    return $("maps-app").value === "apple"
      ? `https://maps.apple.com/?daddr=${place}${start && `&saddr=${start}`}&dirflg=${mode === "bus" ? "r" : "w"}`
      : `https://www.google.com/maps/dir/?api=1&destination=${place}${start && `&origin=${start}`}&travelmode=${mode === "bus" ? "transit" : "walking"}`;
  }

  // A Google map inside the page. Only loads when asked, because it tells Google the start and end.
  function routeMap(building, mode) {
    const knowsStart = state.from !== "me" || state.myPin;
    const query = knowsStart
      ? `saddr=${encodeURIComponent(startPin().join(","))}&daddr=${placeFor(building)}&dirflg=${mode === "bus" ? "r" : "w"}`
      : `q=${placeFor(building)}`;
    return h("iframe", {
      src: `https://www.google.com/maps?${query}&output=embed`, allowfullscreen: true,
      title: knowsStart ? `Route to ${building.name}` : `Map of ${building.name}`,
    });
  }

  // Newest first, since opinions on a building go stale. New places from the spreadsheet use their name.
  function redditUrl(building) {
    const query = `(${building.reddit ?? `"${building.name}"`}) AND study`;
    return `https://www.reddit.com/r/uofm/search/?q=${encodeURIComponent(query)}&restrict_sr=1&sort=new`;
  }

  function routeButton(spot, building, startOpen) {
    const holder = h("div", { class: "route" });
    const button = h("button", { class: "button", type: "button" });
    const show = open => {
      if (open) holder.replaceChildren(routeMap(building, E.travel(startPin(), building.pin, data.busHubs).mode));
      holder.hidden = !open;
      button.textContent = open ? "Hide the route" : "Show the route here";
      button.setAttribute("aria-expanded", String(open));
    };
    button.addEventListener("click", async () => {
      if (holder.hidden && state.from === "me" && !state.myPin) {
        button.disabled = true;
        await locate();
        button.disabled = false;
        if (!button.isConnected) return;  // They moved on while we were looking.
        if (state.myPin) {                // Redraw so the trip time and score use the real start too.
          renderDetail(spot.id, true).focus();
          return;
        }
      }
      show(holder.hidden);
    });
    show(startOpen);
    return { button, holder };
  }

  // Red at the bottom, amber in the middle, green at the top.
  const heat = fraction => `oklch(76% .15 ${Math.round(25 + 130 * Math.min(1, Math.max(0, fraction)))})`;
  const scoreHeat = score => heat((score - 40) / 50);

  function bar(fraction, color) {
    return h("span", { class: "meter", "aria-hidden": "true" },
      fraction === null ? null : h("span", { style: { "--fill": `${Math.max(4, fraction * 100)}%`, "--heat": color } }));
  }

  // The short case for the top pick: what's good, then the one thing to watch for.
  function pitch(result) {
    const { spot, trip } = result;
    const score = key => spot.ratings[key]?.[0];
    const good = [];
    if (result.coverage >= 1 && $("need").value === "open") {
      good.push(result.usable === Infinity ? "no set time you have to leave"
        : result.usable > 12 * 60 ? "won’t close on you anytime soon"
        : `${Math.floor(result.usable / 60)}+ hours before it closes`);
    } else if (result.coverage >= 1) good.push(`open for your full ${$("need").selectedOptions[0].textContent}`);
    if (trip.mode === "walk" && trip.minutes <= 8) good.push("a short walk");
    if (score("overall") >= 4) good.push("a student favorite");
    if (score("seats") >= 4) good.push("usually has seats");
    if (score("vibe") >= 4) good.push("nice to be in");
    if (score("quiet") >= 4 && good.length < 4) good.push("quiet");
    const unrated = result.parts.filter(part => part.value === null && state.priorities.has(part.key))
      .map(part => PART_LABELS[part.key].toLowerCase());
    const watch = result.coverage < 1 ? `you’d only get ${E.span(result.usable)}`
      : spot.hoursStatus === "unconfirmed" ? "the hours aren’t confirmed"
      : unrated.length ? `nobody has rated ${unrated.join(" or ")} here yet`
      : score("seats") <= 2 ? "seats go fast"
      : score("outlets") <= 2 ? "outlets are limited" : "";
    const list = good.slice(0, 4).join(", ");
    const sentence = list && list[0].toUpperCase() + list.slice(1) + ".";
    return [sentence, watch && `Heads up: ${watch}.`].filter(Boolean).join(" ");
  }

  /* ---------- Find ---------- */

  function resultCard({ best, others }, ctx, isTop) {
    const { spot, building, trip, status, score, arrive } = best;
    const [words, tone] = statusWords(status, arrive, ctx.need);
    const entry = status.entry === "open" ? "" : entryWords(status.entry);
    return h("article", { class: isTop ? "card top" : "card" },
      h("div", { class: "card-head" },
        h("div", {},
          h("p", { class: "building" }, building.name),
          h("h3", {}, h("a", { href: `#spot/${spot.id}` }, spot.name))),
        h("p", { class: "score" }, h("strong", {}, String(score)), h("span", {}, E.verdict(score)))),
      bar(score / 100, scoreHeat(score)),
      h("p", { class: `status ${tone}` }, words),
      h("p", { class: "facts" }, [tripWords(trip), entry].filter(Boolean).join(" · ")),
      h("p", { class: "blurb" }, isTop ? pitch(best) : spot.about),
      h("div", { class: "card-links" },
        external("Directions", directionsUrl(building, trip.mode), { "aria-label": `Directions to ${building.name}` }),
        others.length ? h("span", {}, "Also here: ", others.slice(0, 3).flatMap((other, index) => [
          index ? ", " : "", h("a", { href: `#spot/${other.spot.id}` }, other.spot.name)])) : null));
  }

  function unavailableList(title, entries, words) {
    if (!entries.length) return null;
    return h("details", { class: "off-list" },
      h("summary", {}, `${title} (${entries.length})`),
      h("ul", {}, entries.map(entry => h("li", {},
        h("a", { href: `#spot/${entry.spot.id}` }, `${entry.building.name}, ${entry.spot.name}`),
        h("span", {}, words(entry))))));
  }

  function renderFind() {
    const ctx = context();
    const { when } = ctx;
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
    $("more").hidden = shown.length === groups.length;
    $("more").textContent = `Show ${groups.length - shown.length} more`;

    const unknown = unavailable.filter(({ status }) => status.state === "unknown");
    const restricted = unavailable.filter(({ status }) => status.state === "restricted");
    const closed = unavailable.filter(({ status }) => status.state === "closed" || status.state === "locked");
    const why = ({ status, arrive, spot, building, trip }) => {
      const stillOpen = E.availability(spot, building, ctx.at, ctx.access, ctx.finals).state === "open";
      return stillOpen ? `Closes before you’d get there (${tripWords(trip)})` : statusWords(status, arrive, ctx.need)[0];
    };
    $("unavailable").replaceChildren(...[
      unavailableList("Closed or locked", closed, why),
      unavailableList("Needs special access", restricted, why),
      unavailableList("Worth checking, hours not posted", unknown, entry => tripWords(entry.trip)),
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
        const whole = matches(`${building.name} ${building.aka ?? ""} ${building.address}`);
        const spots = building.spots.filter(spot => whole || matches(`${spot.name} ${spot.where} ${spot.about} ${spot.tags.join(" ")}`));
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
              h("a", { href: `#spot/${spot.id}` }, spot.name),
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

  function hoursTable(title, hours, finals) {
    const schedule = finals && hours.finals ? hours.finals : hours.regular;
    return h("div", { class: "hours" },
      h("h4", {}, title + (finals && hours.finals ? " (finals)" : "")),
      h("dl", {}, schedule.rows.map(([days, time, entry]) => h("div", {},
        h("dt", {}, days),
        h("dd", {}, time, entry === "open" ? null : h("span", {}, entry === "mcard" ? "MCard" : entryWords(entry)))))));
  }

  // Returns the route button so it can keep focus after a redraw.
  function renderDetail(id, showRoute = false) {
    const { spot, building } = places.get(id);
    const ctx = context();
    const result = E.evaluate(spot, building, ctx);
    const [words, tone] = statusWords(result.status, result.arrive, ctx.need);
    const stay = "stay" in spot ? spot.stay : building.stay;
    const ratings = RATINGS.filter(([key]) => key !== "overall" || spot.ratings.overall);
    const siblings = building.spots.filter(other => other !== spot);
    const sources = [...(spot.sources ?? []), ...building.sources];
    const section = (title, ...children) => h("section", {}, h("h3", {}, title), children);
    const route = routeButton(spot, building, showRoute);

    $("detail-body").replaceChildren(...[
      h("header", {},
        h("div", {},
          h("p", { class: "building" }, building.name),
          h("h2", { id: "detail-title", tabindex: "-1" }, spot.name)),
        h("button", { class: "close", type: "button", onclick: () => $("detail").close() }, "Close")),

      result.score === null ? null : h("div", { class: "detail-score" },
        h("p", { class: "score" }, h("strong", {}, String(result.score)), h("span", {}, E.verdict(result.score))),
        bar(result.score / 100, scoreHeat(result.score))),
      h("p", { class: `status ${tone}` }, words),
      h("p", { class: "facts" }, [tripWords(result.trip), AREAS[building.area], building.address].filter(Boolean).join(" · ")),
      h("div", { class: "actions" },
        external("Start directions", directionsUrl(building, result.trip.mode), { class: "button primary" }),
        route.button,
        spot.bookable ? external("Book a room", "https://studyspaces.umich.edu/", { class: "button" }) : null),
      route.holder,

      section("What it’s like", h("p", {}, spot.about),
        spot.busy ? h("p", {}, h("strong", {}, "When it’s packed: "), spot.busy) : null,
        spot.bestTime ? h("p", {}, h("strong", {}, "Best time to go: "), spot.bestTime) : null),
      section("Finding it", h("p", {}, spot.where), building.doorNote ? h("p", {}, building.doorNote) : null),
      stay ? section("Staying past closing", h("p", {}, stay.note)) : null,

      section("Ratings", h("ul", { class: "ratings" }, ratings.map(([key, label]) => {
        const [value, origin] = spot.ratings[key] ?? [null, null];
        return h("li", {}, h("span", {}, label),
          bar(value === null ? null : value / 5, value === null ? null : heat((value - 1) / 4)),
          h("span", {}, value === null ? "Not rated yet" : `${value}/5, ${ORIGINS[origin]}`));
      }))),

      section("What students say", spot.takes.length ? h("ul", { class: "takes" }, spot.takes.map(take => {
        const review = data.reviewSources[take.by];
        return h("li", {}, h("p", {}, take.text),
          review ? external(`${review.label}, ${review.date}`, review.url) : h("span", {}, "Student tip"));
      })) : h("p", { class: "hint" }, "Nothing recent yet."),
        h("p", {}, external("Search r/uofm for this building", redditUrl(building)))),

      section("Hours",
        spot.hoursStatus === "unconfirmed" ? h("p", { class: "hint" }, "Not confirmed for this exact spot.") : null,
        spot.hours ? hoursTable("This spot", spot.hours, ctx.finals) : null,
        spot.doors ? hoursTable("This spot", spot.doors, ctx.finals) : null,
        building.doors ? hoursTable("Building doors", building.doors, ctx.finals) : h("p", {}, "No posted hours found."),
        spot.hoursNote ? h("p", { class: "hint" }, spot.hoursNote) : null),

      result.score === null ? null : h("details", { class: "why" },
        h("summary", {}, "Why this score"),
        h("ul", { class: "ratings" }, result.parts.sort((a, b) => b.weight - a.weight).map(({ key, value, weight }) =>
          h("li", {}, h("span", {}, PART_LABELS[key]), bar(value, value === null ? null : heat(value)),
            h("span", {}, value === null ? "Not rated yet" : ctx.priorities.has(key) ? "Counts extra" : `Worth ${weight}`))))),

      building.perks?.length ? section("While you’re there", building.perks.map(perk => h("p", {}, perk))) : null,
      siblings.length ? section(`Also in ${building.name}`, h("ul", { class: "siblings" }, siblings.map(other => {
        const [text, otherTone] = statusWords(E.availability(other, building, result.arrive, ctx.access, ctx.finals), result.arrive, 0);
        return h("li", {}, h("a", { href: `#spot/${other.id}` }, other.name), h("span", { class: `status ${otherTone}` }, text));
      }))) : null,
      sources.length ? h("p", { class: "sources" }, "Official info: ",
        sources.flatMap((source, index) => [index ? " · " : "", external(source.label, source.url)])) : null,
    ].filter(Boolean));
    return route.button;
  }

  /* ---------- Moving between screens ---------- */

  let view = "find";

  function render() {
    if (view === "find") renderFind();
    else renderAll();
  }

  function route() {
    const hash = location.hash.slice(1);
    const id = hash.startsWith("spot/") ? hash.slice(5) : null;
    const dialog = $("detail");
    if (id && places.has(id)) {
      renderDetail(id);
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
      $("detail-title").focus({ preventScroll: true });
      return;
    }
    if (dialog.open) dialog.close();
    const next = hash === "all" ? "all" : "find";
    if (next !== view) window.scrollTo(0, 0);
    view = next;
    $("view-find").hidden = view !== "find";
    $("view-all").hidden = view !== "all";
    for (const link of document.querySelectorAll("[data-view]")) {
      if (link.dataset.view === view) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    render();
  }

  $("detail").addEventListener("close", () => {
    if (location.hash.startsWith("#spot/")) history.replaceState(null, "", "#" + view);
    route();
  });
  // Clicking the dimmed area around the panel closes it.
  $("detail").addEventListener("click", event => { if (event.target === $("detail")) $("detail").close(); });

  /* ---------- Location ---------- */

  // Show a message, plus the button whenever "where I am" is chosen but we don't know where that is.
  function showLocation(message = "") {
    const waiting = state.from === "me" && !state.myPin;
    const text = message || (waiting ? "Trip times are from the Diag until you share your location." : "");
    $("location-status").textContent = text;
    $("location").hidden = !text;
    $("locate").hidden = !waiting;
  }

  let locating = null;

  // Ask the device where it is. Quiet mode is for refreshing in the background as you move.
  function locate(quiet = false) {
    if (locating) return locating;
    if (!navigator.geolocation) {
      showLocation("This browser can’t share your location. Pick a starting point above instead.");
      return Promise.resolve();
    }
    if (!quiet) showLocation("Finding you…");
    $("locate").disabled = true;
    locating = new Promise(done => {
      navigator.geolocation.getCurrentPosition(({ coords }) => {
        const pin = [coords.latitude, coords.longitude];
        const moved = !state.myPin || E.milesBetween(state.myPin, pin) > MOVED_MILES;
        if (moved) state.myPin = pin;
        const far = E.milesBetween(pin, data.busHubs.central) > 5;
        showLocation(state.from !== "me" ? ""
          : far ? "You look pretty far from campus, so trip times won’t mean much. You can pick a starting point above."
          : coords.accuracy > 250 ? "Your location is a little fuzzy, so trip times are rough."
          : "Trip times are from where you are, and update as you move.");
        if (moved && state.from === "me") render();
        done();
      }, error => {
        if (!state.myPin) {
          showLocation(error.code === 1
            ? "Location is blocked for this page. Allow it in your browser’s settings, or pick a starting point above."
            : "Couldn’t find you just now. Try again, or pick a starting point above.");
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

  function setUp() {
    $("from").append(h("option", { value: "me" }, "where I am"),
      h("optgroup", { label: "Or plan from" }, data.startingPoints.map(point => h("option", { value: point.id }, point.label))));
    $("checked").textContent = prettyDate(data.checked, { month: "long", day: "numeric", year: "numeric" });
    fillDays();

    const choose = (element, value) => {
      if ([...element.options].some(option => option.value === value)) element.value = value;
    };
    $("need").value = "180";
    choose($("need"), saved.need);
    choose($("maps-app"), saved.mapsApp ?? (/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? "apple" : "google"));
    for (const radio of document.querySelectorAll("[name=campus]")) if (radio.value === saved.campus) radio.checked = true;
    if (!data.startingPoints.some(point => point.id === state.from)) state.from = "me";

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

    for (const [kind, title] of [["dorm", "I live in"], ["school", "I’m a student in"]]) {
      $("access").append(h("div", {}, h("p", {}, title), Object.entries(data.groups)
        .filter(([, group]) => group.kind === kind)
        .map(([id, group]) => {
          const box = h("input", {
            type: "checkbox", value: id,
            onchange: event => state.access[event.target.checked ? "add" : "delete"](id),
          });
          box.checked = state.access.has(id);
          return h("label", {}, box, group.label);
        })));
    }

    // If this browser already said yes before, find them right away. Otherwise wait for the button.
    if (state.from === "me") {
      navigator.permissions?.query({ name: "geolocation" }).then(({ state: permission }) => {
        if (permission === "granted") locate();
      }).catch(() => {});
    }
    $("from").value = state.from;
    showLocation();
  }

  setUp();

  $("search").addEventListener("submit", event => event.preventDefault());
  $("search").addEventListener("change", event => {
    if (event.target === $("from")) {
      state.from = $("from").value;
      if (state.from === "me") locate();
      else showLocation();
    }
    if (event.target === $("when")) $("later").hidden = $("when").value === "now";
    state.showAll = false;
    save();
    render();
  });
  $("locate").addEventListener("click", () => locate());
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

  route();
})();
