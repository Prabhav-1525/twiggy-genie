"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { Bike, House, Store, LocateFixed, RotateCcw } from "lucide-react";
import { createPortal } from "react-dom";
import { cities, examples, type Point } from "../locations";

type Delivery = {
  pickup: Point;
  destination: Point;
  city: string;
  name: string;
  address: string;
  center: boolean;
};
type RouteLegs = [Point[], Point[]];
const cache = new Map<string, RouteLegs>();
const approvedPins = new Set<string>();
function readLeg(leg: any): Point[] {
  const line: Point[] = [];
  for (const step of leg.steps) {
    for (const [lng, lat] of step.geometry.coordinates) {
      if (!Number.isFinite(lat) || !Number.isFinite(lng))
        throw Error("Invalid road point");
      const last = line.at(-1);
      if (!last || last[0] !== lat || last[1] !== lng) line.push([lat, lng]);
    }
  }
  if (!line.length) throw Error("Empty route");
  return line;
}
const stages = [
  "Order placed",
  "Restaurant accepted",
  "Preparing your meal",
  "Out for delivery",
  "Delivered",
];
function mix(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
function journey(points: Point[]) {
  const distances = [0];
  for (let i = 1; i < points.length; i++)
    distances.push(
      distances[i - 1] + L.latLng(points[i - 1]).distanceTo(points[i]),
    );
  return (progress: number) => {
    const target = distances.at(-1)! * progress;
    let index = 1;
    while (index < distances.length && distances[index] < target) index++;
    const position =
      index === points.length
        ? points.at(-1)!
        : mix(
            points[index - 1],
            points[index],
            (target - distances[index - 1]) /
              Math.max(0.00001, distances[index] - distances[index - 1]),
          );
    return { position, index };
  };
}
function icon(type: string) {
  return L.divIcon({
    className: "mapPin " + type,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}
function Route({
  d,
  created,
  cancelled,
  delivered,
  sample,
}: {
  d: Delivery;
  created: string;
  cancelled: boolean;
  delivered: boolean;
  sample: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [markers, setMarkers] = useState<HTMLElement[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [replay, setReplay] = useState(0);
  const pin = d.destination.join(",");
  const [allowed, allow] = useState(d.center || approvedPins.has(pin));
  const [attempt, retry] = useState(0);
  const [routing, setRouting] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [offline, setOffline] = useState(false);
  const fit = useRef(() => {});
  const { pickup: a, destination: b } = d;
  const start = useRef(Date.now());
  const origin = useRef(Date.parse(created));
  const clock = useRef(0);
  useEffect(() => {
    const update = () => {
      const fast = sample || !!replay;
      const time = fast
        ? (Date.now() - (replay || start.current)) / 400
        : delivered
          ? 60
          : (Date.now() - origin.current) / 1000;
      clock.current = Math.max(0, Math.min(60, time));
      setSeconds(Math.floor(clock.current));
    };
    update();
    const timer = setInterval(update, 100);
    return () => clearInterval(timer);
  }, [sample, replay, delivered]);
  useEffect(() => {
    const map = L.map(ref.current!, {
      scrollWheelZoom: false,
      attributionControl: true,
    });
    map.attributionControl.setPrefix(false);
    let loaded = false;
    const tiles = L.tileLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 19,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      },
    );
    tiles
      .on("tileload", () => {
        loaded = true;
        setOffline(false);
      })
      .on("tileerror", () => {
        if (!loaded) setOffline(true);
      })
      .addTo(map);
    const from: Point = [
      a[0] + 0.007,
      a[1] +
        (a[1] < b[1] ? -1 : 1) * Math.max(0.022, Math.abs(a[0] - b[0]) * 0.63),
    ];
    let path: Point[] = [];
    let inbound: Point[] = [];
    let toPickup: ReturnType<typeof journey> | undefined;
    let toHome: ReturnType<typeof journey> | undefined;
    setRouting("loading");
    fit.current = () =>
      map.fitBounds(L.latLngBounds([a, b, ...path, ...inbound]), {
        paddingTopLeft: [42, 61],
        paddingBottomRight: [42, 33],
        maxZoom: 16,
        animate: false,
      });
    fit.current();
    const resize = new ResizeObserver(() => {
      map.invalidateSize();
      fit.current();
    });
    resize.observe(ref.current!);
    const outline = L.polyline(path, {
      weight: 10,
      color: "#fff",
      opacity: 0.9,
    }).addTo(map);
    const route = L.polyline(path, {
      weight: 6,
      color: "#ec541b",
      opacity: 1,
    }).addTo(map);
    const approach = L.polyline([], {
      weight: 3,
      color: "#25473e",
      dashArray: "4 7",
    }).addTo(map);
    const pickup = L.marker(a, { icon: icon("shopPin"), title: d.name })
      .addTo(map)
      .bindTooltip("Pickup");
    const drop = L.marker(b, { icon: icon("homePin"), title: "Delivery point" })
      .addTo(map)
      .bindTooltip("Drop-off");
    const rider = L.marker(from, {
      icon: icon("riderPin"),
      zIndexOffset: 900,
      title: "Simulated courier",
    }).addTo(map);
    setMarkers([pickup.getElement()!, drop.getElement()!, rider.getElement()!]);
    const abort = new AbortController();
    function usePath(legs: RouteLegs) {
      if (abort.signal.aborted) return;
      [inbound, path] = legs;
      toPickup = journey(inbound);
      toHome = journey(path);
      outline.setLatLngs(path);
      route.setLatLngs(path);
      setRouting("ready");
      fit.current();
    }
    if (allowed) {
      const key = [from, a, b].map(([lat, lng]) => lng + "," + lat).join(";");
      const hit = cache.get(key);
      if (hit) usePath(hit);
      else
        fetch(
          "https://router.project-osrm.org/route/v1/driving/" +
            key +
            "?overview=false&steps=true&geometries=geojson",
          {
            signal: AbortSignal.any([abort.signal, AbortSignal.timeout(8500)]),
            referrerPolicy: "no-referrer",
            credentials: "omit",
          },
        )
          .then(async (response) => {
            if (!response.ok) throw Error("Routing unavailable");
            const legs = (await response.json()).routes[0].legs;
            const lines: RouteLegs = [readLeg(legs[0]), readLeg(legs[1])];
            if (abort.signal.aborted) return;
            cache.set(key, lines);
            usePath(lines);
          })
          .catch(() => {
            if (!abort.signal.aborted) setRouting("error");
          });
    }
    const move = () => {
      const t = clock.current;
      if (!toPickup || !toHome) {
        rider.setOpacity(0);
        return;
      }
      const { position, index } =
        t < 30 ? toPickup(t / 30) : toHome(Math.max(0, (t - 45) / 15));
      rider.setLatLng(position);
      // Keep the courier icon legible at pickup and drop-off without moving the route.
      const el = rider.getElement();
      if (el) {
        const point = map.latLngToContainerPoint(position);
        const gap = Math.min(
          ...[a, b].map((pin) =>
            point.distanceTo(map.latLngToContainerPoint(pin)),
          ),
        );
        el.style.marginTop = -18 - Math.max(0, 39 - gap) + "px";
      }
      approach.setLatLngs(t < 30 ? [position, ...inbound.slice(index)] : []);
      rider.setOpacity(cancelled || t >= 60 ? 0 : 1);
    };
    move();
    const timer = setInterval(move, 100);
    return () => {
      clearInterval(timer);
      abort.abort();
      resize.disconnect();
      map.remove();
    };
  }, [a[0], a[1], b[0], b[1], cancelled, allowed, attempt]);
  const stage = Math.min(4, Math.floor(seconds / 15));
  return (
    <div className="delivery">
      <div className="row">
        <b>{cancelled ? "Cancelled" : stages[stage]}</b>
        <small>{d.city} · Simulation</small>
      </div>
      <div className="mapFrame">
        <div
          className="routeMap"
          ref={ref}
          aria-label={"Delivery map in " + d.city}
        />
        <button title="Fit route" onClick={() => fit.current()}>
          <LocateFixed />
        </button>
      </div>
      {markers[0] && createPortal(<Store />, markers[0])}
      {markers[1] && createPortal(<House />, markers[1])}
      {markers[2] && createPortal(<Bike />, markers[2])}
      {!cancelled && (
        <>
          <progress value={seconds} max={60} />
          <div className="row">
            <span>
              {seconds < 30
                ? "Courier heading to pickup"
                : seconds < 45
                  ? "Courier waiting at pickup"
                  : seconds < 60
                    ? "Courier heading to you"
                    : "Arrived at drop-off"}
            </span>
            {seconds === 60 ? (
              <button onClick={() => setReplay(Date.now())}>
                <RotateCcw />
                Replay
              </button>
            ) : (
              <b>
                {Math.ceil((60 - seconds) * (sample || replay ? 0.4 : 1))}s left
              </b>
            )}
          </div>
        </>
      )}
      <div className="stops">
        <Store />
        <div>
          <small>Pickup</small>
          {d.name}
        </div>
        <House />
        <div>
          <small>Drop-off</small>
          {d.address}
          {d.center && d.address !== "City centre" ? " (centre pin)" : ""}
        </div>
      </div>
      <small>
        {offline ? "Street tiles unavailable. " : ""}
        {!allowed
          ? "Enable road tracking to share the pickup and custom pin coordinates with OSRM. Your address label is not sent."
          : routing === "ready"
            ? "Road route via OSRM · Nearest accessible road"
            : routing === "error"
              ? "Road route unavailable. Courier position paused."
              : "Finding road route…"}{" "}
        · Simulated courier, not GPS.{" "}
        {sample || replay ? "Accelerated replay." : "One-minute demo."}
      </small>
      {!allowed ? (
        <button
          className="primary"
          onClick={() => {
            approvedPins.add(pin);
            allow(true);
          }}
        >
          Use road route
        </button>
      ) : routing === "error" ? (
        <button onClick={() => retry((n) => n + 1)}>Retry route</button>
      ) : null}
    </div>
  );
}
export default function DeliveryMap({
  order,
  city,
}: {
  order?: any;
  city: string;
}) {
  const [choice, setChoice] = useState(city);
  const demo = useMemo(
    () => ({
      ...examples[choice],
      destination: cities[choice],
      city: choice,
      address: "City centre",
      center: true,
    }),
    [choice],
  );
  const d = order ? (order.summary || order).delivery : demo;
  if (!d) return <p>This order predates map tracking.</p>;
  return (
    <>
      {!order && (
        <label>
          Demo city
          <select value={choice} onChange={(e) => setChoice(e.target.value)}>
            {Object.keys(cities).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      )}
      <Route
        key={order?.id || order?.order_id || choice}
        d={d}
        created={order?.created}
        cancelled={order?.status === "CANCELLED"}
        delivered={order?.status === "DELIVERED"}
        sample={!order}
      />
    </>
  );
}

type Match = { label: string; point: Point };
export function PinPicker({
  initialQuery,
  onAddress,
  city,
  coords,
  onChange,
}: {
  city: string;
  initialQuery: string;
  onAddress: (label: string) => void;
  coords?: Point;
  onChange: (p: Point) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const target = useRef<{ map: L.Map; marker: L.Marker } | null>(null);
  const active = useRef<AbortController | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<Match[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  function resetSearch() {
    active.current?.abort();
    setResults([]);
    setMessage("");
    setBusy(false);
  }
  function select(result: Match) {
    const { point, label } = result;
    target.current?.marker.setLatLng(point);
    target.current?.map.setView(point, 16, { animate: false });
    onChange(point);
    onAddress(label);
    setQuery(label);
    setMessage("Pin moved to " + label + ". Check the location before saving.");
  }
  async function search() {
    if (busy || !query.trim()) return;
    resetSearch();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    const [lat, lon] = cities[city];
    const params = new URLSearchParams({
      q: query.trim(),
      lat: String(lat),
      lon: String(lon),
      bbox: [lon - 0.22, lat - 0.19, lon + 0.22, lat + 0.19].join(","),
      limit: "10",
      lang: "en",
    });
    try {
      const res = await fetch("https://photon.komoot.io/api/?" + params, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]),
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (controller.signal.aborted) return;
      const found: Match[] = [];
      for (const feature of data.features) {
        const [lng, latitude] = feature.geometry.coordinates;
        if (!Number.isFinite(lng) || !Number.isFinite(latitude)) continue;
        const point: Point = [latitude, lng];
        if (L.latLng(point).distanceTo(cities[city]) > 20000) continue;
        const p = feature.properties;
        const label = Array.from(
          new Set(
            [
              p.name,
              [p.housenumber, p.street].filter(Boolean).join(" "),
              p.locality,
              p.district,
              p.city || city,
              p.postcode,
            ].filter(Boolean),
          ),
        )
          .join(", ")
          .slice(0, 300);
        if (!found.some((item) => item.label === label))
          found.push({ point, label });
        if (found.length === 4) break;
      }
      if (!found.length) {
        setMessage(
          "No nearby matches in " +
            city +
            ". Try a street or landmark, or move the pin.",
        );
        return;
      }
      select(found[0]);
      setResults(found);
    } catch {
      if (!controller.signal.aborted)
        setMessage("Search unavailable. Try again or move the pin on the map.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    const map = L.map(root.current!, { scrollWheelZoom: false }).setView(
      coords || cities[city],
      12,
    );
    map.attributionControl.setPrefix(false);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    const marker = L.marker(coords || cities[city], {
      icon: L.divIcon({ className: "destinationPin", iconSize: [20, 20] }),
      draggable: true,
    }).addTo(map);
    target.current = { map, marker };
    let targetPoint = marker.getLatLng();
    marker.on("dragstart", () => {
      targetPoint = marker.getLatLng();
    });
    map.on("preclick", () => {
      targetPoint = marker.getLatLng();
    });
    function place(p: L.LatLng) {
      resetSearch();
      if (p.distanceTo(cities[city]) > 20000) {
        marker.setLatLng(targetPoint);
        setMessage("Choose a pin within 20 km of " + city + ".");
        return;
      }
      marker.setLatLng(p);
      onChange([p.lat, p.lng]);
    }
    map.on("click", (e) => place(e.latlng));
    marker.on("dragend", () => place(marker.getLatLng()));
    return () => {
      active.current?.abort();
      target.current = null;
      map.remove();
    };
  }, [city]);
  return (
    <>
      <div className="addressSearch">
        <input
          type="search"
          aria-label="Search delivery location"
          autoComplete="off"
          maxLength={200}
          placeholder={"Address or landmark in " + city}
          value={query}
          onChange={(e) => {
            resetSearch();
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              search();
            }
          }}
        />
        <button
          type="button"
          className="primary"
          disabled={busy || !query.trim()}
          onClick={search}
        >
          {busy ? "Finding…" : "Search"}
        </button>
      </div>
      <small>
        Search sends your query to Photon. Leave out flat numbers and private
        details.
      </small>
      <small role="status" className="searchStatus">
        {message}
      </small>
      <div className="pinPicker" ref={root} />
      {results.length > 1 && (
        <div className="addressResults">
          <small>Choose a different match</small>
          {results
            .filter((r) => r.label !== query)
            .map((r) => (
              <button key={r.label} type="button" onClick={() => select(r)}>
                {r.label}
              </button>
            ))}
        </div>
      )}
    </>
  );
}
