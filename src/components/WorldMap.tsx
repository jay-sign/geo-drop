import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export type LatLng = { lat: number; lng: number };

type Props = {
  mode: "guess" | "result";
  guess?: LatLng | null;
  actual?: LatLng | null;
  actualLabel?: string | undefined;
  actualFlag?: string | undefined;
  guessLabel?: string | undefined;
  guessFlag?: string | undefined;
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



/**
 * Guess marker: a classic cartographer's teardrop, tip anchored on the point.
 * Amber shell, ink outline, soft cast shadow so it reads on any terrain.
 */
function guessPin(label?: string | undefined) {
  return L.divIcon({
    className: "",
    html: `<div class="gd-marker" style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;gap:4px">
      ${label ? chip(label, "rgba(232,178,58,.9)") : ""}
      <div class="gd-pin" style="position:relative;width:30px;height:38px;filter:drop-shadow(0 6px 8px rgba(8,12,18,.42))">
        <svg width="30" height="38" viewBox="0 0 30 38" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="gdG" x1="6" y1="2" x2="24" y2="34" gradientUnits="userSpaceOnUse">
              <stop stop-color="#F6CE6B"/><stop offset="1" stop-color="#D99A22"/>
            </linearGradient>
          </defs>
          <path d="M15 37C15 37 27 22.2 27 14.2A12 12 0 1 0 3 14.2C3 22.2 15 37 15 37Z"
            fill="url(#gdG)" stroke="rgba(14,18,24,.78)" stroke-width="1.6" stroke-linejoin="round"/>
          <circle cx="15" cy="14" r="4.6" fill="rgba(14,18,24,.82)"/>
          <path d="M8.4 8.4a9 9 0 0 1 5.2-3.2" stroke="rgba(255,255,255,.55)" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
      </div>
      <span style="width:12px;height:4px;border-radius:999px;background:rgba(8,12,18,.32);filter:blur(1.5px);margin-top:-3px"></span>
    </div>`,
    iconSize: [0, 0],
  });
}

/** Actual location: a surveyor's reticle with slow sonar rings. */
function actualPin(label?: string | undefined) {
  return L.divIcon({
    className: "",
    html: `<div class="gd-marker" style="transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:7px">
      ${label ? chip(label, "rgba(47,191,113,.95)") : ""}
      <div style="position:relative;display:grid;place-items:center;width:46px;height:46px;color:#2fbf71">
        <span class="gd-ring"></span>
        <span class="gd-ring"></span>
        <span style="position:absolute;width:22px;height:22px;border-radius:999px;background:rgba(47,191,113,.18);border:1px solid rgba(47,191,113,.5)"></span>
        <svg width="46" height="46" viewBox="0 0 46 46" style="position:absolute" fill="none">
          <path d="M23 3v6M23 37v6M3 23h6M37 23h6" stroke="rgba(10,26,18,.55)" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
        <span style="position:relative;width:11px;height:11px;border-radius:999px;background:#2fbf71;box-shadow:0 0 0 2.5px #fff,0 1px 5px rgba(0,0,0,.5)"></span>
      </div>
    </div>`,
    iconSize: [0, 0],
  });
}

function chip(label: string, accent: string) {
  return `<div class="gd-chip" style="display:flex;align-items:center;gap:6px;background:rgba(12,16,22,.88);color:#fff;font:600 9.5px/1.4 ui-sans-serif,system-ui;letter-spacing:.11em;text-transform:uppercase;padding:4px 8px;border-radius:999px;white-space:nowrap;border:1px solid rgba(255,255,255,.14);backdrop-filter:blur(6px);box-shadow:0 4px 12px rgba(0,0,0,.3)">
    <span style="width:5px;height:5px;border-radius:999px;background:${accent}"></span>${label}
  </div>`;
}



export default function WorldMap({ mode, guess, actual, actualLabel, onPick }: Props) {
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
