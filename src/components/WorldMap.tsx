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
  distanceKm?: number | null | undefined;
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

const PIN_W = 40;
const PIN_H = 52;

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

/** Small caption above a pin — sentence case, never uppercase. */
function chip(label: string, accent: string, flag?: string | null) {
  return `<div class="gd-chip" style="position:absolute;bottom:100%;left:50%;transform:translateX(-50%);margin-bottom:6px;display:flex;align-items:center;gap:6px;background:rgba(12,16,22,.9);color:#fff;font:500 11px/1.35 ui-sans-serif,system-ui;padding:3.5px 9px 3.5px ${flag ? "4px" : "9px"};border-radius:999px;white-space:nowrap;border:1px solid rgba(255,255,255,.16);backdrop-filter:blur(6px);box-shadow:0 4px 14px rgba(0,0,0,.35)">
    ${
      flag
        ? `<img src="${esc(flag)}" alt="" style="width:20px;height:14px;border-radius:2px;object-fit:cover;box-shadow:0 0 0 1px rgba(255,255,255,.25)"/>`
        : `<span style="width:6px;height:6px;border-radius:999px;background:${accent}"></span>`
    }
    <span>${esc(label)}</span>
  </div>`;
}

/**
 * Guess marker: a cartographer's teardrop with the picked country's flag set
 * into the head. Tip sits exactly on the coordinate.
 */
function guessPin(label?: string | undefined, flag?: string | null) {
  const head = flag
    ? `<image href="${esc(flag)}" x="8" y="7" width="24" height="18" preserveAspectRatio="xMidYMid slice" clip-path="url(#gdClip)"/>
       <circle cx="20" cy="16" r="9" fill="none" stroke="rgba(14,18,24,.5)" stroke-width="1.4"/>`
    : `<circle cx="20" cy="16" r="5" fill="rgba(14,18,24,.82)"/>`;
  return L.divIcon({
    className: "",
    html: `<div class="gd-marker" style="width:${PIN_W}px;height:${PIN_H}px">
      ${label ? chip(label, "rgba(232,178,58,.95)", flag) : ""}
      <div class="gd-pin" style="position:absolute;inset:0;filter:drop-shadow(0 6px 8px rgba(8,12,18,.45))">
        <svg width="${PIN_W}" height="${PIN_H}" viewBox="0 0 40 52" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="gdG" x1="8" y1="2" x2="32" y2="46" gradientUnits="userSpaceOnUse">
              <stop stop-color="#F6CE6B"/><stop offset="1" stop-color="#D99A22"/>
            </linearGradient>
            <clipPath id="gdClip"><circle cx="20" cy="16" r="9"/></clipPath>
          </defs>
          <path d="M20 50C20 50 34 30.5 34 17.5A14 14 0 1 0 6 17.5C6 30.5 20 50 20 50Z"
            fill="url(#gdG)" stroke="rgba(14,18,24,.8)" stroke-width="1.7" stroke-linejoin="round"/>
          ${head}
          <path d="M11 10.5a11 11 0 0 1 6-3.8" stroke="rgba(255,255,255,.5)" stroke-width="1.7" stroke-linecap="round"/>
        </svg>
      </div>
      <span style="position:absolute;left:50%;bottom:-2px;transform:translateX(-50%);width:14px;height:5px;border-radius:999px;background:rgba(8,12,18,.3);filter:blur(2px)"></span>
    </div>`,
    iconSize: [PIN_W, PIN_H],
    iconAnchor: [PIN_W / 2, PIN_H - 2],
  });
}

/**
 * Answer marker: an emerald standing-traveller badge on a ground beacon.
 * The beacon rings sit on the coordinate; the badge floats above it.
 */
function actualPin(label?: string | undefined, flag?: string | null) {
  return L.divIcon({
    className: "",
    html: `<div class="gd-marker" style="width:${PIN_W}px;height:${PIN_H}px;color:#2fbf71">
      ${label ? chip(label, "rgba(47,191,113,.95)", flag) : ""}
      <div class="gd-pin" style="position:absolute;inset:0;filter:drop-shadow(0 7px 9px rgba(6,24,16,.45))">
        <svg width="${PIN_W}" height="${PIN_H}" viewBox="0 0 40 52" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="gdA" x1="8" y1="2" x2="32" y2="40" gradientUnits="userSpaceOnUse">
              <stop stop-color="#5FE0A2"/><stop offset="1" stop-color="#17996A"/>
            </linearGradient>
          </defs>
          <ellipse cx="20" cy="47" rx="8" ry="3" fill="rgba(6,24,16,.28)"/>
          <path d="M20 44 16.5 36h7L20 44Z" fill="#17996A" opacity=".85"/>
          <circle cx="20" cy="20" r="15" fill="url(#gdA)" stroke="rgba(6,24,16,.75)" stroke-width="1.7"/>
          <!-- standing traveller: head, shoulders, legs mid-stride -->
          <circle cx="20" cy="13.6" r="3.1" fill="rgba(6,24,16,.88)"/>
          <path d="M20 17.6c-3.1 0-5 2.1-5.3 5.1-.1.9.5 1.5 1.3 1.5h8c.8 0 1.4-.6 1.3-1.5-.3-3-2.2-5.1-5.3-5.1Z" fill="rgba(6,24,16,.88)"/>
          <path d="M17.6 24.2 15.9 29M22.4 24.2 24.1 29" stroke="rgba(6,24,16,.88)" stroke-width="2.1" stroke-linecap="round"/>
        </svg>
      </div>
      <span class="gd-ring" style="position:absolute;left:50%;bottom:1px;width:30px;height:30px;transform:translateX(-50%)"></span>
      <span class="gd-ring" style="position:absolute;left:50%;bottom:1px;width:30px;height:30px;transform:translateX(-50%)"></span>
    </div>`,
    iconSize: [PIN_W, PIN_H],
    iconAnchor: [PIN_W / 2, PIN_H - 5],
  });
}

/** Distance readout that rides the middle of the guess→answer trail. */
function distanceBadge(text: string) {
  return L.divIcon({
    className: "",
    html: `<div class="gd-chip" style="transform:translate(-50%,-50%);display:inline-flex;align-items:center;gap:6px;background:rgba(12,16,22,.9);color:#fff;font:600 11px/1.35 ui-sans-serif,system-ui;font-variant-numeric:tabular-nums;padding:4px 10px;border-radius:999px;white-space:nowrap;border:1px solid rgba(242,193,78,.45);box-shadow:0 4px 14px rgba(0,0,0,.4)">${esc(text)}</div>`,
    iconSize: [0, 0],
  });
}

function formatKm(km: number) {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 100) return `${km.toFixed(1)} km`;
  return `${Math.round(km).toLocaleString()} km`;
}




export default function WorldMap({
  mode,
  guess,
  actual,
  actualLabel,
  actualFlag,
  guessLabel,
  guessFlag,
  distanceKm,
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
    if (guess)
      L.marker([guess.lat, guess.lng], {
        icon: guessPin(mode === "result" ? "Your guess" : undefined),
        zIndexOffset: 100,
      }).addTo(layer);
    if (actual)
      L.marker([actual.lat, actual.lng], {
        icon: actualPin(actualLabel),
        zIndexOffset: 200,
      }).addTo(layer);

    if (mode === "result" && guess && actual) {
      L.polyline(
        [
          [guess.lat, guess.lng],
          [actual.lat, actual.lng],
        ],
        { color: "#0b1219", weight: 4.5, opacity: 0.32, lineCap: "round" },
      ).addTo(layer);
      L.polyline(
        [
          [guess.lat, guess.lng],
          [actual.lat, actual.lng],
        ],
        { color: "#f2c14e", weight: 2, opacity: 0.95, dashArray: "6 8", lineCap: "round" },
      ).addTo(layer);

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
  }, [guess, actual, mode, actualLabel]);


  return (
    <div
      ref={el}
      className="h-full w-full [&_.leaflet-container]:bg-[#9fc2dd] [&_.leaflet-tile]:saturate-[1.06] [&_.leaflet-tile]:contrast-[1.04] [&_.leaflet-tile]:brightness-[.99]"

    />
  );
}
