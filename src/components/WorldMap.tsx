import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export type LatLng = { lat: number; lng: number };

type Props = {
  mode: "guess" | "result";
  guess?: LatLng | null;
  actual?: LatLng | null;
  onPick?: (p: LatLng) => void;
};

function pin(color: string, label: string) {
  return L.divIcon({
    className: "",
    html: `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;filter:drop-shadow(0 2px 4px rgba(0,0,0,.5))">
      <div style="background:${color};color:#0b1220;font:600 10px/1 ui-sans-serif;padding:4px 6px;border-radius:999px;white-space:nowrap">${label}</div>
      <div style="width:2px;height:14px;background:${color}"></div>
      <div style="width:7px;height:7px;border-radius:999px;background:${color};margin-top:-2px"></div>
    </div>`,
    iconSize: [0, 0],
  });
}

export default function WorldMap({ mode, guess, actual, onPick }: Props) {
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
    // Shaded-relief terrain underneath a clean vector-style basemap gives the
    // map real depth (mountains, deserts, ocean floor) instead of flat fills.
    L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 13, maxNativeZoom: 13, opacity: 1, crossOrigin: true, keepBuffer: 4 },
    ).addTo(map);
    L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
      maxZoom: 18,
      noWrap: false,
      keepBuffer: 4,
      updateWhenIdle: false,
      updateWhenZooming: true,
      crossOrigin: true,
      className: "atlas-basemap",
    }).addTo(map);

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
    if (guess) L.marker([guess.lat, guess.lng], { icon: pin("#f5d90a", "Your guess") }).addTo(layer);
    if (actual) L.marker([actual.lat, actual.lng], { icon: pin("#3ddc97", "Actual") }).addTo(layer);
    if (mode === "result" && guess && actual) {
      L.polyline(
        [
          [guess.lat, guess.lng],
          [actual.lat, actual.lng],
        ],
        { color: "#f5d90a", weight: 2, dashArray: "6 8" },
      ).addTo(layer);
      map.whenReady(() => {
        map.invalidateSize({ animate: false });
        map.fitBounds(
          L.latLngBounds([guess.lat, guess.lng], [actual.lat, actual.lng]).pad(0.35),
          { animate: false },
        );
      });
    }
  }, [guess, actual, mode]);

  return (
    <div
      ref={el}
      className="relative h-full w-full [&_.atlas-basemap]:mix-blend-multiply [&_.leaflet-container]:bg-[#bfe0ef] [&_.leaflet-tile]:saturate-[1.08] [&_.leaflet-tile]:contrast-[1.02] [&_.leaflet-tile-pane]:brightness-[1.03]"
    />
  );
}
