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

function pin(color: string, label: string, pulse: boolean) {
  return L.divIcon({
    className: "",
    html: `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;filter:drop-shadow(0 4px 6px rgba(0,0,0,.45))">
      <div style="background:${color};color:#0b1220;font:700 10px/1 ui-sans-serif,system-ui;letter-spacing:.04em;padding:5px 9px;border-radius:999px;white-space:nowrap;box-shadow:0 0 0 2px rgba(255,255,255,.65) inset">${label}</div>
      <div style="width:2px;height:16px;background:linear-gradient(${color},rgba(0,0,0,0))"></div>
      <div style="position:relative;width:12px;height:12px;margin-top:-4px;display:grid;place-items:center">
        <div style="position:absolute;inset:0;border-radius:999px;background:${color};opacity:.28;${pulse ? "animation:wm-pulse 1.8s ease-out infinite" : ""}"></div>
        <div style="width:8px;height:8px;border-radius:999px;background:${color};box-shadow:0 0 0 2px rgba(255,255,255,.9)"></div>
      </div>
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
    L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
      maxZoom: 18,
      noWrap: false,
      keepBuffer: 4,
      updateWhenIdle: false,
      updateWhenZooming: true,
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
    if (guess)
      L.marker([guess.lat, guess.lng], {
        icon: pin("#f5d90a", "Your guess", mode === "guess"),
      }).addTo(layer);
    if (actual)
      L.marker([actual.lat, actual.lng], { icon: pin("#3ddc97", "Actual", false) }).addTo(layer);
    if (mode === "result" && guess && actual) {
      const path: [number, number][] = [
        [guess.lat, guess.lng],
        [actual.lat, actual.lng],
      ];
      L.polyline(path, { color: "#0b1220", weight: 5, opacity: 0.35 }).addTo(layer);
      L.polyline(path, {
        color: "#f5d90a",
        weight: 2.5,
        dashArray: "7 9",
        lineCap: "round",
      }).addTo(layer);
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
      className="h-full w-full [&_.leaflet-container]:bg-[#a3ccdd] [&_.leaflet-tile]:saturate-[1.2] [&_.leaflet-tile]:contrast-[1.05] [&_.leaflet-tile]:brightness-[1.02]"
    >
      <style>{`@keyframes wm-pulse{0%{transform:scale(.6);opacity:.5}70%{transform:scale(2.6);opacity:0}100%{opacity:0}}`}</style>
    </div>
  );

}
