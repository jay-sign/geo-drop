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
  /** Restrict the playable map to this box: [[south, west], [north, east]]. */
  bounds?: [[number, number], [number, number]] | null | undefined;
  /** ISO codes of the countries in play; they are lit up, the rest is dimmed. */
  highlightCodes?: string[] | undefined;
};

import { loadBorders, featuresForCountries } from "@/lib/borders";


const esc = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * A floating label above a marker. Absolutely positioned so it never shifts the
 * marker's anchor — the pin tip always sits exactly on its coordinate.
 */
function chip(label: string, flag: string | null | undefined, accent: string) {
  return `<div class="gd-chip" style="position:absolute;left:50%;bottom:100%;transform:translate(-50%,-6px);display:flex;align-items:center;gap:6px;background:rgba(12,16,22,.9);color:#fff;font:500 11px/1.35 ui-sans-serif,system-ui;padding:4px 9px 4px ${flag ? "4px" : "9px"};border-radius:999px;white-space:nowrap;border:1px solid ${accent};backdrop-filter:blur(6px);box-shadow:0 5px 14px rgba(0,0,0,.35)">
    ${flag ? `<img src="${esc(flag)}" alt="" style="width:18px;height:12px;border-radius:2px;object-fit:cover;box-shadow:0 0 0 1px rgba(255,255,255,.22)"/>` : ""}<span>${esc(label)}</span>
  </div>`;
}

/**
 * Guess marker: a cartographer's teardrop, tip anchored exactly on the point.
 */
function guessPin(label?: string | undefined, flag?: string | null | undefined) {
  return L.divIcon({
    className: "",
    iconSize: [30, 40],
    iconAnchor: [15, 38],
    html: `<div class="gd-marker" style="width:30px;height:40px">
      ${label ? chip(label, flag, "rgba(232,178,58,.55)") : ""}
      <span style="position:absolute;left:50%;bottom:0;transform:translateX(-50%);width:13px;height:4px;border-radius:999px;background:rgba(8,12,18,.34);filter:blur(1.6px)"></span>
      <div class="gd-pin" style="position:absolute;left:0;top:0;width:30px;height:38px;filter:drop-shadow(0 6px 8px rgba(8,12,18,.42))">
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
    </div>`,
  });
}

/**
 * Answer marker: "you were standing right here". No pin, no balloon — a small
 * figure standing on an emerald ground disc, with a slow sonar pulse spreading
 * from its feet. The feet sit exactly on the coordinate.
 */
function actualPin(label?: string | undefined, flag?: string | null | undefined) {
  return L.divIcon({
    className: "",
    iconSize: [44, 46],
    iconAnchor: [22, 40],
    html: `<div class="gd-marker" style="width:44px;height:46px;color:#2fbf71">
      ${label ? chip(label, flag, "rgba(47,191,113,.6)") : ""}
      <span class="gd-ring" style="left:8px;bottom:2px;width:28px;height:28px"></span>
      <span class="gd-ring" style="left:8px;bottom:2px;width:28px;height:28px"></span>
      <span style="position:absolute;left:50%;bottom:9px;transform:translate(-50%,50%);width:26px;height:11px;border-radius:999px;background:radial-gradient(closest-side,rgba(47,191,113,.55),rgba(47,191,113,.12));border:1.4px solid rgba(47,191,113,.85);box-shadow:0 0 12px rgba(47,191,113,.35)"></span>
      <span style="position:absolute;left:50%;bottom:12px;transform:translateX(-50%);width:13px;height:4px;border-radius:999px;background:rgba(8,12,18,.32);filter:blur(1.6px)"></span>
      <div class="gd-figure" style="position:absolute;left:50%;bottom:12px;transform:translateX(-50%);width:20px;height:30px;filter:drop-shadow(0 4px 6px rgba(8,18,14,.5))">
        <svg width="20" height="30" viewBox="0 0 20 30" fill="none" xmlns="http://www.w3.org/2000/svg">
          <g stroke="#07130d" stroke-width="1.1" stroke-linejoin="round">
            <circle cx="10" cy="5" r="4" fill="#5FE0A0"/>
            <path d="M10 10.4c-3.2 0-5.4 2-5.9 5l-.6 3.6a1.6 1.6 0 0 0 3.1.6l.7-3.3v3.4l-1.1 7.6a1.7 1.7 0 0 0 3.3.5l1.1-5.3h.6l1.1 5.3a1.7 1.7 0 0 0 3.3-.5l-1.1-7.6v-3.4l.7 3.3a1.6 1.6 0 0 0 3.1-.6l-.6-3.6c-.5-3-2.7-5-5.9-5Z" fill="#34C97E"/>
          </g>
          <path d="M7.3 3a4.2 4.2 0 0 1 2.4-1.4" stroke="rgba(255,255,255,.6)" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
      </div>
    </div>`,
  });
}


/** Small readout that rides the middle of the guess → answer trail. */
function distancePin(text: string) {
  return L.divIcon({
    className: "",
    iconSize: [0, 0],
    html: `<div class="gd-chip" style="position:absolute;left:0;top:0;transform:translate(-50%,-50%);background:rgba(12,16,22,.92);color:#fff;font:600 11px/1.3 ui-sans-serif,system-ui;font-variant-numeric:tabular-nums;padding:4px 9px;border-radius:999px;white-space:nowrap;border:1px solid rgba(242,193,78,.55);box-shadow:0 5px 14px rgba(0,0,0,.4)">${esc(text)}</div>`,
  });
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
  bounds,
  highlightCodes,
}: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const scopeRef = useRef<L.LayerGroup | null>(null);
  const pickRef = useRef(onPick);
  /** Longitude of the last click, on the exact world copy it happened in. */
  const rawLngRef = useRef<number | null>(null);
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
    map.createPane("streetPane");
    const streetPane = map.getPane("streetPane");
    if (streetPane) streetPane.style.zIndex = "210";
    map.createPane("atlasPane");
    const atlasPane = map.getPane("atlasPane");
    if (atlasPane) atlasPane.style.zIndex = "220";

    // Two-layer basemap. NatGeo's atlas raster gives the saturated relief and
    // strong political fills we want at world/continent zoom, but it thins out
    // (and eventually has no tiles) when you push in close. CARTO Voyager has
    // real street-level data through z19. The explicit panes prevent an empty,
    // transparent atlas tile from masking the detailed layer in some browsers.
    L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
      subdomains: "abcd",
      pane: "streetPane",
      maxZoom: 20,
      maxNativeZoom: 19,
      keepBuffer: 4,
      updateWhenIdle: false,
      updateWhenZooming: true,
      crossOrigin: true,
    }).addTo(map);

    const atlas = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/NatGeo_World_Map/MapServer/tile/{z}/{y}/{x}",
      {
        pane: "atlasPane",
        maxZoom: 12,
        maxNativeZoom: 12,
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
    let atlasVisible = true;
    const syncLayers = () => {
      const z = map.getZoom();
      // Fully remove the finite atlas beyond its useful range. Merely setting
      // opacity to zero can leave its blank tile canvas composited above the
      // street map on high-DPI/mobile browsers.
      if (z >= 12 && atlasVisible) {
        map.removeLayer(atlas);
        atlasVisible = false;
      } else if (z < 12 && !atlasVisible) {
        atlas.addTo(map);
        atlasVisible = true;
      }
      if (atlasVisible) atlas.setOpacity(z <= 11 ? 1 : 12 - z);
      if (!borders) return;
      borders.setStyle({ opacity: z < 5 ? 0.75 : 0, weight: z < 3 ? 0.9 : 1.1 });
    };
    loadBorders().then((geo) => {
      if (!mapRef.current || !geo) return;
      borders = L.geoJSON(geo as unknown as GeoJSON.GeoJsonObject, {
        interactive: false,
        pane: "overlayPane",
        style: { color: "#1e2b35", weight: 0.9, opacity: 0.75, fill: false, lineJoin: "round" },
      }).addTo(map);
      syncLayers();
    });
    map.on("zoomend", syncLayers);
    map.on("zoom", syncLayers);
    syncLayers();


    map.on("click", (e: L.LeafletMouseEvent) => {
      // Keep the exact world copy the player clicked on so the pin lands under
      // the cursor, while reporting a canonical [-180,180) longitude upstream.
      rawLngRef.current = e.latlng.lng;
      pickRef.current?.({ lat: e.latlng.lat, lng: ((((e.latlng.lng + 180) % 360) + 360) % 360) - 180 });
    });
    scopeRef.current = L.layerGroup().addTo(map);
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

    // Draw the guess on the world copy the player is actually looking at: the
    // copy they clicked in guess mode, or the copy nearest the answer in result
    // mode, so pin and trail never jump to the other side of the world.
    let guessLng = guess?.lng ?? 0;
    if (guess) {
      const raw = rawLngRef.current;
      const anchor =
        mode === "result" && actual
          ? actual.lng
          : raw !== null && Math.abs((((raw - guess.lng) % 360) + 360) % 360) % 360 < 0.001
            ? raw
            : map.getCenter().lng;
      while (guessLng - anchor > 180) guessLng -= 360;
      while (anchor - guessLng > 180) guessLng += 360;
    }

    // The web mercator world repeats horizontally. Leaflet only renders a marker
    // at the single longitude we give it, so panning one world over makes the
    // pins (and the trail between them) disappear. Draw the whole set on the
    // neighbouring world copies as well: whichever copy is on screen, the
    // markers and the line between them are always right there.
    // Inside a bounded (scoped) map the world never wraps on screen, so one copy
    // is all that can ever be visible.
    const COPIES = bounds ? [0] : [-720, -360, 0, 360, 720];

    for (const o of COPIES) {
      const gLng = guessLng + o;
      const aLng = (actual?.lng ?? 0) + o;

      if (mode === "result" && guess && actual) {
        const path: [number, number][] = [
          [guess.lat, gLng],
          [actual.lat, aLng],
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

        if (distanceLabel) {
          L.marker([(guess.lat + actual.lat) / 2, (gLng + aLng) / 2], {
            icon: distancePin(distanceLabel),
            interactive: false,
            zIndexOffset: 150,
          }).addTo(layer);
        }
      }

      if (guess)
        L.marker([guess.lat, gLng], {
          icon: guessPin(mode === "result" ? (guessLabel ?? "Your guess") : undefined, guessFlag),
          zIndexOffset: 100,
        }).addTo(layer);
      if (actual)
        L.marker([actual.lat, aLng], {
          icon: actualPin(actualLabel, actualFlag),
          zIndexOffset: 200,
        }).addTo(layer);
    }

    if (mode === "result" && guess && actual) {
      map.whenReady(() => {
        map.invalidateSize({ animate: false });
        map.fitBounds(L.latLngBounds([guess.lat, guessLng], [actual.lat, actual.lng]).pad(0.42), {
          animate: false,
          maxZoom: 12,
        });
      });
    } else if (mode === "result" && actual) {
      map.whenReady(() => {
        map.invalidateSize({ animate: false });
        map.setView([actual.lat, actual.lng], 4, { animate: false });
      });
    }
  }, [guess, actual, mode, actualLabel, actualFlag, guessLabel, guessFlag, distanceLabel, bounds]);

  // Frame and fence the map to the chosen play area. Panning out of the region
  // you are guessing inside is pure noise, so it is gently blocked.
  const boundsKey = bounds ? bounds.flat().join(",") : "";
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!bounds) {
      map.setMinZoom(1);
      map.setMaxBounds(undefined as unknown as L.LatLngBoundsExpression);
      return;
    }
    const box = L.latLngBounds(bounds[0], bounds[1]);
    map.setMinZoom(1);
    map.setMaxBounds(box.pad(0.35));
    map.options.maxBoundsViscosity = 0.85;
    map.whenReady(() => {
      map.invalidateSize({ animate: false });
      if (mode === "guess") {
        map.fitBounds(box.pad(0.06), { animate: false });
        map.setMinZoom(Math.max(1, map.getZoom() - 0.5));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boundsKey, mode]);

  // Light up the countries in play and dim the rest of the world around them.
  useEffect(() => {
    const map = mapRef.current;
    const layer = scopeRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (!highlightCodes?.length) return;
    let cancelled = false;
    void featuresForCountries(highlightCodes).then((geo) => {
      if (cancelled || !geo || !mapRef.current) return;
      // A single world-sized polygon whose holes are the selected outlines:
      // the even-odd fill rule turns it into a soft spotlight.
      const holes: [number, number][][] = [];
      for (const f of geo.features ?? []) {
        const g = f.geometry;
        const polys =
          g?.type === "Polygon"
            ? [g.coordinates as [number, number][][]]
            : g?.type === "MultiPolygon"
              ? (g.coordinates as [number, number][][][])
              : [];
        for (const poly of polys) {
          const outer = poly[0];
          if (outer) holes.push(outer.map(([x, y]) => [y, x] as [number, number]));
        }
      }
      const world: [number, number][] = [
        [-89, -179.9],
        [89, -179.9],
        [89, 179.9],
        [-89, 179.9],
      ];
      L.polygon([world, ...holes], {
        interactive: false,
        stroke: false,
        fillColor: "#0b1219",
        fillOpacity: 0.42,
      }).addTo(layer);
      L.geoJSON(geo as unknown as GeoJSON.GeoJsonObject, {
        interactive: false,
        style: { color: "#f2c14e", weight: 1.4, opacity: 0.9, fill: false, lineJoin: "round" },
      }).addTo(layer);
    });
    return () => {
      cancelled = true;
    };
  }, [highlightCodes?.join(",")]);




  return (
    <div
      ref={el}
      className="h-full w-full [&_.leaflet-container]:bg-[#9fc2dd] [&_.leaflet-tile]:saturate-[1.06] [&_.leaflet-tile]:contrast-[1.04] [&_.leaflet-tile]:brightness-[.99]"

    />
  );
}
