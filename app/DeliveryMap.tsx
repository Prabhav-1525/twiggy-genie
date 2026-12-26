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
const cache = new Map<string, Point[]>();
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
function along(points: Point[], fraction: number) {
  const lengths = points
    .slice(1)
    .map((p, i) => L.latLng(p).distanceTo(points[i]));
  const distance = lengths.reduce((a, b) => a + b, 0);
  let left = distance * fraction;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i])
      return mix(points[i], points[i + 1], left / Math.max(0.001, lengths[i]));
    left -= lengths[i];
  }
  return points.at(-1)!;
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
  const [roads, setRoads] = useState(false);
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
    let path: Point[] = [
      a,
      [a[0], mix(a, b, 0.35)[1]],
      mix(a, b, 0.55),
      [mix(a, b, 0.8)[0], b[1]],
      b,
    ];
    fit.current = () =>
      map.fitBounds(L.latLngBounds([...path, from]), {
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
    const approach = L.polyline([from, a], {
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
    function usePath(line: Point[]) {
      if (abort.signal.aborted) return;
      path = line;
      outline.setLatLngs(path);
      route.setLatLngs(path);
      setRoads(true);
      fit.current();
    }
    // Only public catalogue coordinates and city centres are sent for routing.
    if (d.center) {
      const key = [a, b].map(([lat, lng]) => lng + "," + lat).join(";");
      if (cache.has(key)) usePath(cache.get(key)!);
      else
        fetch(
          "https://router.project-osrm.org/route/v1/driving/" +
            key +
            "?overview=simplified&geometries=geojson",
          {
            signal: AbortSignal.any([abort.signal, AbortSignal.timeout(5500)]),
          },
        )
          .then((r) => r.json())
          .then((data) => {
            const coords = data.routes?.[0]?.geometry?.coordinates;
            if (!coords?.length) return;
            const line: Point[] = [
              a,
              ...coords.map(([lng, lat]: number[]) => [lat, lng]),
              b,
            ];
            cache.set(key, line);
            usePath(line);
          })
          .catch(() => {});
    }
    const move = () => {
      const t = clock.current;
      const position =
        t < 30 ? mix(from, a, t / 30) : along(path, Math.max(0, (t - 45) / 15));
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
      approach.setLatLngs(t < 30 ? [position, a] : []);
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
  }, [a[0], a[1], b[0], b[1], cancelled, d.center]);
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
        {roads ? "Road route via OSRM" : "Illustrative route"} · Simulated
        courier, not GPS.{" "}
        {sample || replay ? "Accelerated replay." : "One-minute demo."}
      </small>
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

export function PinPicker({
  city,
  coords,
  onChange,
}: {
  city: string;
  coords?: Point;
  onChange: (p: Point) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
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
    function place(p: L.LatLng) {
      if (p.distanceTo(cities[city]) > 20000) {
        marker.setLatLng(cities[city]);
        onChange(cities[city]);
        return;
      }
      marker.setLatLng(p);
      onChange([p.lat, p.lng]);
    }
    map.on("click", (e) => place(e.latlng));
    marker.on("dragend", () => place(marker.getLatLng()));
    return () => {
      map.remove();
    };
  }, [city]);
  return <div className="pinPicker" ref={root} />;
}
