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
    html: `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;filter:drop-shadow(0 3px 6px rgba(9,16,28,.45))">
      <div style="background:${color};color:#0b1220;font:700 10px/1 ui-sans-serif;letter-spacing:.04em;padding:5px 8px;border-radius:999px;white-space:nowrap;border:1.5px solid rgba(255,255,255,.85)">${label}</div>
      <div style="width:2px;height:16px;background:${color}"></div>
      <div style="width:9px;height:9px;border-radius:999px;background:${color};border:2px solid rgba(255,255,255,.9);margin-top:-3px"></div>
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
    // Split basemap: soft terrain-like base with labels drawn on a top pane so
    // place names stay crisp and legible over the coloured land/water fills.
    L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager_nolabels/{z}/{x}/{y}{r}.png", {
      maxZoom: 18,
      noWrap: false,
      keepBuffer: 4,
      updateWhenIdle: false,
      updateWhenZooming: true,
      crossOrigin: true,
    }).addTo(map);
    map.createPane("labels");
    const labelPane = map.getPane("labels")!;
    labelPane.style.zIndex = "450";
    labelPane.style.pointerEvents = "none";
    L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/{z}/{x}/{y}{r}.png", {
      pane: "labels",
      maxZoom: 18,
      noWrap: false,
      keepBuffer: 2,
      crossOrigin: true,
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
    <div className="relative h-full w-full">
      <div
        ref={el}
        className="h-full w-full [&_.leaflet-container]:bg-[#9fd0e6] [&_.leaflet-tile]:saturate-[1.08] [&_.leaflet-tile]:contrast-[1.02] [&_.leaflet-tile]:brightness-[1.02]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[600] shadow-[inset_0_0_0_1px_rgba(255,255,255,.22),inset_0_18px_40px_-24px_rgba(9,16,28,.55)]"
      />
    </div>

  );
}
