import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export type LatLng = { lat: number; lng: number };

type Props = {
  mode: "guess" | "result";
  guess?: LatLng | null;
  actual?: LatLng | null;
  actualLabel?: string | undefined;
  actualFlag?: string | null | undefined;
  guessLabel?: string | undefined;
  guessFlag?: string | null | undefined;
  distanceLabel?: string | undefined;
  onPick?: (p: LatLng) => void;
};

/** Natural Earth 110m country outlines, fetched once and shared per session. */
const BORDERS_URL = "https://cdn.jsdelivr.net/gh/johan/world.geo.json@master/countries.geo.json";
let bordersPromise: Promise<GeoJSON.GeoJsonObject | null> | null = null;
function loadBorders(): Promise<GeoJSON.GeoJsonObject | null> {
  bordersPromise ??= fetch(BORDERS_URL)
    .then((r) => (r.ok ? (r.json() as Promise<GeoJSON.GeoJsonObject>) : null))
    .catch(() => null);
  return bordersPromise;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Floating caption above a marker: optional flag, then the place name in
 * sentence case. Positioned absolutely so it never shifts the marker anchor.
 */
function chip(label: string, accent: string, flag?: string | null) {
  return `<div class="gd-chip" style="position:absolute;bottom:100%;left:50%;transform:translateX(-50%);margin-bottom:6px;display:flex;align-items:center;gap:6px;background:rgba(12,16,22,.9);color:#fff;font:500 11px/1.35 ui-sans-serif,system-ui;letter-spacing:.005em;padding:4px 9px 4px ${flag ? "5px" : "9px"};border-radius:8px;white-space:nowrap;border:1px solid ${accent};backdrop-filter:blur(6px);box-shadow:0 6px 16px rgba(0,0,0,.35)">
    ${flag ? `<img src="${esc(flag)}" alt="" style="width:17px;height:12px;border-radius:2px;object-fit:cover;box-shadow:0 0 0 1px rgba(255,255,255,.22)"/>` : ""}
    <span>${esc(label)}</span>
  </div>`;
}

/**
 * Guess marker: a cartographer's teardrop, tip exactly on the point.
 * Amber shell, ink outline, soft cast shadow so it reads on any terrain.
 */
function guessPin(label?: string | undefined, flag?: string | null) {
  return L.divIcon({
    className: "",
    html: `<div class="gd-marker" style="position:relative;width:30px;height:40px">
      ${label ? chip(label, "rgba(232,178,58,.55)", flag) : ""}
      <span style="position:absolute;left:50%;bottom:0;transform:translateX(-50%);width:13px;height:5px;border-radius:999px;background:rgba(8,12,18,.35);filter:blur(2px)"></span>
      <div class="gd-pin" style="position:absolute;left:0;bottom:2px;width:30px;height:38px;filter:drop-shadow(0 5px 7px rgba(8,12,18,.4))">
        <svg width="30" height="38" viewBox="0 0 30 38" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="gdG" x1="6" y1="2" x2="24" y2="34" gradientUnits="userSpaceOnUse">
              <stop stop-color="#F6CE6B"/><stop offset="1" stop-color="#D99A22"/>
            </linearGradient>
          </defs>
          <path d="M15 37C15 37 27 22.2 27 14.2A12 12 0 1 0 3 14.2C3 22.2 15 37 15 37Z"
            fill="url(#gdG)" stroke="rgba(14,18,24,.78)" stroke-width="1.6" stroke-linejoin="round"/>
          <path d="M15 8.2l2.1 4.3 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7z"
            fill="rgba(14,18,24,.82)"/>
        </svg>
      </div>
    </div>`,
    iconSize: [30, 40],
    iconAnchor: [15, 40],
  });
}

/**
 * Answer marker: a rounded badge holding a small traveller glyph — "this is
 * where you were standing" — sitting on a tail whose tip lands on the point,
 * with two slow sonar rings radiating from that exact tip.
 */
function actualPin(label?: string | undefined, flag?: string | null) {
  return L.divIcon({
    className: "",
    html: `<div class="gd-marker" style="position:relative;width:46px;height:56px;color:#2fbf71">
      ${label ? chip(label, "rgba(47,191,113,.55)", flag) : ""}
      <span class="gd-ring" style="position:absolute;left:50%;bottom:0;width:44px;height:44px;margin:0 0 -22px -22px"></span>
      <span class="gd-ring" style="position:absolute;left:50%;bottom:0;width:44px;height:44px;margin:0 0 -22px -22px"></span>
      <div class="gd-pin" style="position:absolute;left:3px;bottom:0;width:40px;height:48px;filter:drop-shadow(0 6px 9px rgba(6,26,16,.45))">
        <svg width="40" height="48" viewBox="0 0 40 48" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="gdA" x1="6" y1="2" x2="34" y2="40" gradientUnits="userSpaceOnUse">
              <stop stop-color="#57DA95"/><stop offset="1" stop-color="#189E5C"/>
            </linearGradient>
          </defs>
          <path d="M20 47.5 12.8 33.5h14.4L20 47.5Z" fill="url(#gdA)" stroke="rgba(6,26,16,.7)" stroke-width="1.5" stroke-linejoin="round"/>
          <rect x="1.6" y="1.6" width="36.8" height="33" rx="10" fill="url(#gdA)" stroke="rgba(6,26,16,.7)" stroke-width="1.6"/>
          <g fill="rgba(6,26,16,.85)">
            <circle cx="20" cy="12.6" r="4.1"/>
            <path d="M11.6 27.4c0-4.3 3.8-7.4 8.4-7.4s8.4 3.1 8.4 7.4c0 .9-.8 1.4-1.7 1.4H13.3c-.9 0-1.7-.5-1.7-1.4Z"/>
          </g>
          <path d="M8.5 7.2A9.6 9.6 0 0 1 14.2 3.6" stroke="rgba(255,255,255,.5)" stroke-width="1.8" stroke-linecap="round"/>
        </svg>
      </div>
      <span style="position:absolute;left:50%;bottom:0;width:8px;height:8px;margin:0 0 -4px -4px;border-radius:999px;background:#2fbf71;box-shadow:0 0 0 2px rgba(255,255,255,.9),0 1px 4px rgba(0,0,0,.45)"></span>
    </div>`,
    iconSize: [46, 56],
    iconAnchor: [23, 56],
  });
}

/** Small badge riding the middle of the guess → answer trail. */
function distancePin(text: string) {
  return L.divIcon({
    className: "",
    html: `<div class="gd-chip" style="transform:translate(-50%,-50%);display:inline-flex;align-items:center;gap:5px;background:rgba(12,16,22,.9);color:#f2c14e;font:600 11px/1.3 ui-sans-serif,system-ui;padding:4px 9px;border-radius:999px;white-space:nowrap;border:1px solid rgba(242,193,78,.45);backdrop-filter:blur(6px);box-shadow:0 6px 16px rgba(0,0,0,.35)">${esc(text)}</div>`,
    iconSize: [0, 0],
  });
}

/** Great-circle midpoint, so the badge sits on the drawn line. */
function midpoint(a: LatLng, b: LatLng): LatLng {
  const r = Math.PI / 180;
  const φ1 = a.lat * r;
  const φ2 = b.lat * r;
  const Δλ = (b.lng - a.lng) * r;
  const bx = Math.cos(φ2) * Math.cos(Δλ);
  const by = Math.cos(φ2) * Math.sin(Δλ);
  const lat = Math.atan2(
    Math.sin(φ1) + Math.sin(φ2),
    Math.sqrt((Math.cos(φ1) + bx) ** 2 + by ** 2),
  );
  const lng = a.lng * r + Math.atan2(by, Math.cos(φ1) + bx);
  return { lat: lat / r, lng: lng / r };
}




export default function WorldMap({
  mode,
  guess,
  actual,
  actualLabel,
  actualFlag,
  guessLabel,
  guessFlag,
  distanceLabel,
  onPick,
}: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    if (!el.current || mapRef.current) return;
    const map = L.map(el.current, {
      center: [20, 0],
      zoom: 1,
      minZoom: 1,
      worldCopyJump: true,
      zoomControl: false,
      attributionControl: false,
      // Leaflet's wheel curve produces extremely small changes when zoomSnap is
      // zero (a mouse-wheel notch can become ~0.01 levels). A half-level floor
      // keeps a single gesture useful while retaining finer trackpad control.
      zoomSnap: 0.5,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 45,
      wheelDebounceTime: 30,
      zoomAnimation: true,
      zoomAnimationThreshold: 8,
      fadeAnimation: false,
      inertia: true,
      inertiaDeceleration: 2600,
      easeLinearity: 0.28,
      doubleClickZoom: mode === "guess",

    });
    // National Geographic's atlas raster: saturated relief, strong coloured
    // country fills and crisp political boundaries at every zoom level.
    L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/NatGeo_World_Map/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 18,
        maxNativeZoom: 16,
        noWrap: false,
        keepBuffer: 4,
        updateWhenIdle: false,
        updateWhenZooming: true,
        crossOrigin: true,
      },
    ).addTo(map);

    // NatGeo drops political boundaries at world zoom, which is exactly where a
    // guesser needs them. Overlay our own ink hairlines below z5 and fade them
    // out once the raster's own borders take over.
    let borders: L.GeoJSON | null = null;
    const syncBorders = () => {
      if (!borders) return;
      const z = map.getZoom();
      borders.setStyle({ opacity: z < 5 ? 0.75 : 0, weight: z < 3 ? 0.9 : 1.1 });
    };
    loadBorders().then((geo) => {
      if (!mapRef.current || !geo) return;
      borders = L.geoJSON(geo, {
        interactive: false,
        pane: "overlayPane",
        style: { color: "#1e2b35", weight: 0.9, opacity: 0.75, fill: false, lineJoin: "round" },
      }).addTo(map);
      syncBorders();
    });
    map.on("zoomend", syncBorders);

    map.on("click", (e: L.LeafletMouseEvent) => {
      pickRef.current?.({ lat: e.latlng.lat, lng: ((e.latlng.lng + 540) % 360) - 180 });
    });
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;


    // The container animates (minimap ⇄ expanded). Leaflet only paints tiles for
    // the size it knows about, so keep it in sync or you get half-loaded maps.
    let raf = 0;
    const sync = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => map.invalidateSize({ animate: false }));
    };
    const ro = new ResizeObserver(sync);
    ro.observe(el.current);
    const onTransition = () => sync();
    const parent = el.current.parentElement;
    parent?.addEventListener("transitionend", onTransition);
    window.addEventListener("resize", sync);
    sync();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      parent?.removeEventListener("transitionend", onTransition);
      window.removeEventListener("resize", sync);
      map.remove();
      mapRef.current = null;
    };
  }, [mode]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();

    if (mode === "result" && guess && actual) {
      const path: [number, number][] = [
        [guess.lat, guess.lng],
        [actual.lat, actual.lng],
      ];
      L.polyline(path, { color: "#0b1219", weight: 5, opacity: 0.3, lineCap: "round" }).addTo(
        layer,
      );
      L.polyline(path, {
        color: "#f2c14e",
        weight: 2,
        opacity: 0.95,
        dashArray: "6 8",
        lineCap: "round",
      }).addTo(layer);
    }

    if (guess)
      L.marker([guess.lat, guess.lng], {
        icon: guessPin(
          mode === "result" ? (guessLabel ?? "Your guess") : undefined,
          mode === "result" ? guessFlag : null,
        ),
        zIndexOffset: 100,
        interactive: false,
      }).addTo(layer);

    if (actual)
      L.marker([actual.lat, actual.lng], {
        icon: actualPin(actualLabel, actualFlag),
        zIndexOffset: 200,
        interactive: false,
      }).addTo(layer);

    if (mode === "result" && guess && actual) {
      if (distanceLabel) {
        const mid = midpoint(guess, actual);
        L.marker([mid.lat, mid.lng], {
          icon: distancePin(distanceLabel),
          zIndexOffset: 300,
          interactive: false,
        }).addTo(layer);
      }

      map.whenReady(() => {
        map.invalidateSize({ animate: false });
        map.fitBounds(
          L.latLngBounds([guess.lat, guess.lng], [actual.lat, actual.lng]).pad(0.42),
          { animate: false },
        );
      });
    } else if (mode === "result" && actual) {
      map.whenReady(() => {
        map.invalidateSize({ animate: false });
        map.setView([actual.lat, actual.lng], 4, { animate: false });
      });
    }
  }, [guess, actual, mode, actualLabel, actualFlag, guessLabel, guessFlag, distanceLabel]);

  return (
    <div
      ref={el}
      className="h-full w-full [&_.leaflet-container]:bg-[#9fc2dd] [&_.leaflet-tile]:saturate-[1.06] [&_.leaflet-tile]:contrast-[1.04] [&_.leaflet-tile]:brightness-[.99]"
    />
  );
}
