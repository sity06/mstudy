"use strict";

/*
 * The live map. Nothing here loads until someone opens a map, so the rest of the page works offline.
 *   Map drawing   MapLibre, from jsDelivr or unpkg. The checksums make browsers refuse a changed file.
 *   Map tiles     OpenFreeMap, built from OpenStreetMap. No account or key.
 *   Walking paths OpenStreetMap Germany's public router. It's shared, so ask it rarely.
 */
const StudyMap = (() => {
  const HOSTS = ["https://cdn.jsdelivr.net/npm/", "https://unpkg.com/"];  // The second is for when the first is down.
  const LIBRARY = "maplibre-gl@5.24.1/dist/maplibre-gl";
  const CHECKSUMS = {
    js: "sha256-qcniqjbU1bY7Ex8nwScvGiiIPu7MDt3R4Nv65AM7x8k=",
    css: "sha256-qx5w1Z7EBGW65+cDDaLzzPKBM/1QLmK9WY7vut/XpzI=",
  };
  const STYLES = { dark: "https://tiles.openfreemap.org/styles/fiord", light: "https://tiles.openfreemap.org/styles/positron" };
  const style = () => STYLES[document.documentElement.dataset.theme] ?? STYLES.dark;
  const ROUTER = "https://routing.openstreetmap.de/routed-foot/route/v1/foot/";
  const GIVE_UP = 15000;

  const lngLat = ([lat, lng]) => [lng, lat];  // Map libraries put longitude first.

  let library = null;
  const maps = new Set();  // Open maps, so they can switch with the theme.

  function within(milliseconds, promise) {
    return Promise.race([promise, new Promise((_, fail) => setTimeout(() => fail(new Error("Took too long")), milliseconds))]);
  }

  function addTag(tag, settings) {
    const node = Object.assign(document.createElement(tag), { crossOrigin: "anonymous", ...settings });
    return new Promise((done, fail) => {
      node.onload = done;
      node.onerror = () => { node.remove(); fail(new Error("The map couldn’t load")); };
      document.head.append(node);
    });
  }

  const loadFrom = host => Promise.all([
    addTag("link", { rel: "stylesheet", href: `${host}${LIBRARY}.css`, integrity: CHECKSUMS.css }),
    addTag("script", { src: `${host}${LIBRARY}.js`, integrity: CHECKSUMS.js }),
  ]);

  function load() {
    library ??= within(GIVE_UP / 2, loadFrom(HOSTS[0])).catch(() => within(GIVE_UP / 2, loadFrom(HOSTS[1]))).catch(error => {
      library = null;  // Let them try again later.
      throw error;
    });
    return library;
  }

  // Resolves once the map is ready to draw on. Rejects if it can't load.
  async function create(holder, center, zoom) {
    await load();
    const map = new maplibregl.Map({
      container: holder, style: style(), center: lngLat(center), zoom, maxPitch: 0, dragRotate: false,
      attributionControl: { compact: true },
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    try {
      await within(GIVE_UP, new Promise(done => map.once("load", done)));
    } catch (error) {
      map.remove();
      throw error;
    }
    maps.add(map);
    map.on("remove", () => maps.delete(map));
    return map;
  }

  const marker = (map, element, pin, options = {}) => new maplibregl.Marker({ element, ...options }).setLngLat(lngLat(pin)).addTo(map);
  const move = (mark, pin) => mark.setLngLat(lngLat(pin));
  const centerOn = (map, pin, zoom) => map.easeTo({ center: lngLat(pin), zoom: zoom ?? map.getZoom(), duration: 500 });

  function fit(map, pins, padding = 50) {
    const bounds = new maplibregl.LngLatBounds();
    for (const pin of pins) bounds.extend(lngLat(pin));
    map.fitBounds(bounds, { padding, maxZoom: 17, duration: 0 });
  }

  const shade = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const PATHS = { path: ["--accent", 1], walked: ["--muted", .5], after: ["--link", .75] };

  // "path" is the walk ahead. "walked" is the part behind them, in grey. "after" is a walk for later, like from the bus stop.
  function drawPath(map, points, source = "path") {
    const shape = { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: points.map(lngLat) } };
    if (map.getSource(source)) {
      map.getSource(source).setData(shape);
      return;
    }
    map.addSource(source, { type: "geojson", data: shape });
    const line = (id, color, width, opacity = 1) => map.addLayer({
      id, type: "line", source, layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": color, "line-width": width, "line-opacity": opacity },
    });
    const [color, opacity] = PATHS[source];
    line(`${source}-edge`, shade("--route-edge"), 9);
    line(source, shade(color), 5, opacity);
  }

  // Swap every open map to the theme's tiles, keeping the paths drawn on it in the new colors.
  function restyle() {
    for (const map of maps) map.setStyle(style(), {
      transformStyle: (before, after) => {
        if (!before) return after;
        const ours = before.layers.filter(layer => layer.source in PATHS).map(layer => ({
          ...layer,
          paint: { ...layer.paint, "line-color": shade(layer.id.endsWith("-edge") ? "--route-edge" : PATHS[layer.source][0]) },
        }));
        const sources = Object.fromEntries(Object.entries(before.sources).filter(([name]) => name in PATHS));
        return { ...after, sources: { ...after.sources, ...sources }, layers: [...after.layers, ...ours] };
      },
    });
  }

  // The real walking path: { points, names, meters, minutes }. `names` has the street for each stretch.
  async function walkingPath(from, to) {
    const ends = [from, to].map(pin => lngLat(pin).map(value => value.toFixed(5)).join(",")).join(";");
    const reply = await fetch(`${ROUTER}${ends}?overview=false&geometries=geojson&steps=true`, { signal: AbortSignal.timeout(GIVE_UP) });
    if (!reply.ok) throw new Error("No walking route");
    const [found] = (await reply.json()).routes ?? [];
    if (!found) throw new Error("No walking route");
    const points = [];
    const names = [];
    for (const step of found.legs.flatMap(leg => leg.steps)) {
      for (const [lng, lat] of step.geometry.coordinates) {
        const last = points[points.length - 1];
        if (last && last[0] === lat && last[1] === lng) continue;
        if (last) names.push(step.name);
        points.push([lat, lng]);
      }
    }
    if (points.length < 2) throw new Error("Already there");
    return { points, names, meters: found.distance, minutes: found.duration / 60 };
  }

  return { create, marker, move, centerOn, fit, drawPath, restyle, walkingPath };
})();
