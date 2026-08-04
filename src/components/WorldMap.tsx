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



const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Guess marker: a cartographer's teardrop with a crosshair face, tip anchored
 * on the point. Amber shell, ink outline, soft cast shadow.
 */
function guessPin(label?: string | undefined, flag?: string | undefined) {
  return L.divIcon({
    className: "",
    html: `<div class="gd-marker" style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;gap:5px">
      ${label ? chip(label, "#f0c05a", flag) : ""}
      <div class="gd-pin" style="position:relative;width:30px;height:38px;filter:drop-shadow(0 6px 8px rgba(8,12,18,.42))">
        <svg width="30" height="38" viewBox="0 0 30 38" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="gdG" x1="6" y1="2" x2="24" y2="34" gradientUnits="userSpaceOnUse">
              <stop stop-color="#F6CE6B"/><stop offset="1" stop-color="#D99A22"/>
            </linearGradient>
          </defs>
          <path d="M15 37C15 37 27 22.2 27 14.2A12 12 0 1 0 3 14.2C3 22.2 15 37 15 37Z"
            fill="url(#gdG)" stroke="rgba(14,18,24,.78)" stroke-width="1.6" stroke-linejoin="round"/>
          <g stroke="rgba(14,18,24,.85)" stroke-width="1.7" stroke-linecap="round">
            <path d="M15 9.4v9.2M10.4 14h9.2"/>
          </g>
          <path d="M8.4 8.4a9 9 0 0 1 5.2-3.2" stroke="rgba(255,255,255,.55)" stroke-width="1.6" stroke-linecap="round"/>
        </svg>
      </div>
      <span style="width:12px;height:4px;border-radius:999px;background:rgba(8,12,18,.32);filter:blur(1.5px);margin-top:-3px"></span>
    </div>`,
    iconSize: [0, 0],
  });
}

/**
 * Answer marker: "you stood here" — an explorer glyph inside a mint teardrop,
 * with a slow sonar pulse radiating from the anchor point.
 */
function actualPin(label?: string | undefined, flag?: string | undefined) {
  return L.divIcon({
    className: "",
    html: `<div class="gd-marker" style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;gap:5px">
      ${label ? chip(label, "#3fd08a", flag) : ""}
      <div class="gd-pin" style="position:relative;width:36px;height:46px;filter:drop-shadow(0 7px 10px rgba(8,12,18,.45))">
        <svg width="36" height="46" viewBox="0 0 36 46" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="gdA" x1="7" y1="2" x2="29" y2="40" gradientUnits="userSpaceOnUse">
              <stop stop-color="#6EE7A8"/><stop offset="1" stop-color="#189E63"/>
            </linearGradient>
          </defs>
          <path d="M18 44.5C18 44.5 32 26.8 32 17A14 14 0 1 0 4 17C4 26.8 18 44.5 18 44.5Z"
            fill="url(#gdA)" stroke="rgba(10,22,16,.8)" stroke-width="1.8" stroke-linejoin="round"/>
          <g fill="rgba(9,20,14,.88)">
            <circle cx="18" cy="12.6" r="3.5"/>
            <path d="M11.4 23.6c0-3.6 2.9-6 6.6-6s6.6 2.4 6.6 6c0 .6-.5 1-1.1 1H12.5c-.6 0-1.1-.4-1.1-1Z"/>
          </g>
          <path d="M9.4 10.4a10.6 10.6 0 0 1 6.2-3.8" stroke="rgba(255,255,255,.5)" stroke-width="1.8" stroke-linecap="round"/>
        </svg>
      </div>
      <span style="position:relative;display:grid;place-items:center;width:38px;height:38px;margin-top:-21px;color:#3fd08a;pointer-events:none">
        <span class="gd-ring"></span>
        <span class="gd-ring"></span>
      </span>
    </div>`,
    iconSize: [0, 0],
  });
}

function chip(label: string, accent: string, flag?: string | undefined) {
  const img = flag
    ? `<img src="${esc(flag)}" alt="" style="width:17px;height:12px;border-radius:2px;object-fit:cover;box-shadow:0 0 0 1px rgba(255,255,255,.22)"/>`
    : "";
  return `<div class="gd-chip" style="display:flex;align-items:center;gap:7px;max-width:214px;background:rgba(12,16,22,.9);color:${accent};font:500 11.5px/1.35 ui-sans-serif,system-ui;letter-spacing:.005em;padding:5px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.14);backdrop-filter:blur(6px);box-shadow:0 4px 12px rgba(0,0,0,.32)">
    ${img}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(label)}</span>
  </div>`;
}




export default function WorldMap({
  mode,
  guess,
  actual,
  actualLabel,
  actualFlag,
  guessLabel,
  guessFlag,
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
        icon: guessPin(
          mode === "result" ? (guessLabel ?? "Your guess") : undefined,
          mode === "result" ? guessFlag : undefined,
        ),
        zIndexOffset: 100,
      }).addTo(layer);
    if (actual)
      L.marker([actual.lat, actual.lng], {
        icon: actualPin(actualLabel, actualFlag),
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
  }, [guess, actual, mode, actualLabel, actualFlag, guessLabel, guessFlag]);


  return (
    <div
      ref={el}
      className="h-full w-full [&_.leaflet-container]:bg-[#9fc2dd] [&_.leaflet-tile]:saturate-[1.06] [&_.leaflet-tile]:contrast-[1.04] [&_.leaflet-tile]:brightness-[.99]"

    />
  );
}
