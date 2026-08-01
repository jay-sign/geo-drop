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
    html: `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center">
      <div style="background:${color};color:#0b1220;font:600 10px/1 ui-sans-serif;padding:4px 6px;border-radius:6px;white-space:nowrap">${label}</div>
      <div style="width:2px;height:14px;background:${color}"></div>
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
      worldCopyJump: true,
      zoomControl: true,
      attributionControl: false,
    });
    L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
      maxZoom: 18,
      noWrap: false,
    }).addTo(map);
    map.on("click", (e: L.LeafletMouseEvent) => {
      pickRef.current?.({ lat: e.latlng.lat, lng: ((e.latlng.lng + 540) % 360) - 180 });
    });
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 60);
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (guess) L.marker([guess.lat, guess.lng], { icon: pin("#f5d90a", "Your guess") }).addTo(layer);
    if (actual)
      L.marker([actual.lat, actual.lng], { icon: pin("#3ddc97", "Actual") }).addTo(layer);
    if (mode === "result" && guess && actual) {
      L.polyline(
        [
          [guess.lat, guess.lng],
          [actual.lat, actual.lng],
        ],
        { color: "#f5d90a", weight: 2, dashArray: "6 8" },
      ).addTo(layer);
      map.fitBounds(
        L.latLngBounds([guess.lat, guess.lng], [actual.lat, actual.lng]).pad(0.35),
        { animate: false },
      );
    }
  }, [guess, actual, mode]);

  return <div ref={el} className="h-full w-full" />;
}
