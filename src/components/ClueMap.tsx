import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { DossierClue } from "@/lib/dossier-types";

/**
 * The spatial half of the answer: where you stood, which way you were looking,
 * and where the things that would have told you were sitting.
 */
export default function ClueMap({
  lat,
  lng,
  heading,
  clues,
  activeIndex,
  onSelect,
}: {
  lat: number;
  lng: number;
  heading: number;
  clues: DossierClue[];
  activeIndex: number | null;
  onSelect: (index: number) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.Marker[]>([]);
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;

  useEffect(() => {
    if (!el.current || mapRef.current) return;
    const map = L.map(el.current, {
      zoomControl: false,
      attributionControl: false,
      dragging: true,
      scrollWheelZoom: false,
      doubleClickZoom: true,
      inertia: true,
    });
    mapRef.current = map;

    L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
      maxZoom: 20,
      detectRetina: true,
    }).addTo(map);

    // The map is small, so let it settle before Leaflet measures the container.
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const m of markersRef.current) m.remove();
    markersRef.current = [];

    const origin = L.latLng(lat, lng);

    // Faint rings for the two promises the card makes: seen, and a short walk.
    const rings = [
      L.circle(origin, { radius: 80, color: "#ffcb1f", weight: 1, opacity: 0.5, fill: false }),
      L.circle(origin, {
        radius: 250,
        color: "#ffcb1f",
        weight: 1,
        opacity: 0.25,
        dashArray: "4 5",
        fill: false,
      }),
    ];
    for (const r of rings) r.addTo(map);

    // A wedge showing the camera's arc — this is what makes "behind you" land.
    const cone: L.LatLng[] = [origin];
    for (let a = -40; a <= 40; a += 8) {
      const rad = ((heading + a) * Math.PI) / 180;
      const d = 95 / 6371000;
      const la = lat + (d * Math.cos(rad) * 180) / Math.PI;
      const ln =
        lng + (d * Math.sin(rad) * 180) / Math.PI / Math.cos((lat * Math.PI) / 180);
      cone.push(L.latLng(la, ln));
    }
    const wedge = L.polygon(cone, {
      color: "#ffcb1f",
      weight: 0,
      fillColor: "#ffcb1f",
      fillOpacity: 0.22,
    }).addTo(map);

    const you = L.marker(origin, {
      interactive: false,
      icon: L.divIcon({
        className: "",
        iconSize: [18, 18],
        iconAnchor: [9, 9],
        html: `<span style="display:block;width:18px;height:18px;border-radius:9999px;background:#111;border:2px solid #ffcb1f;box-shadow:0 2px 6px rgba(0,0,0,.45)"></span>`,
      }),
    }).addTo(map);

    const bounds = L.latLngBounds([origin]);
    clues.forEach((c, i) => {
      const active = activeIndex === i;
      const size = active ? 24 : 18;
      const colour =
        c.band === "read"
          ? "#ffcb1f"
          : c.band === "frame"
            ? "#ffcb1f"
            : c.band === "steps"
              ? "#8fd3a0"
              : "#9aa6b2";
      const marker = L.marker([c.lat, c.lng], {
        zIndexOffset: active ? 1000 : 0,
        icon: L.divIcon({
          className: "",
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
          html:
            `<span style="display:flex;align-items:center;justify-content:center;` +
            `width:${size}px;height:${size}px;border-radius:9999px;background:${colour};` +
            `border:2px solid #111;color:#111;font:700 ${active ? 12 : 10}px ui-sans-serif,system-ui;` +
            `box-shadow:0 2px 5px rgba(0,0,0,.4)">${i + 1}</span>`,
        }),
      })
        .addTo(map)
        .on("click", () => selectRef.current(i));
      markersRef.current.push(marker);
      bounds.extend([c.lat, c.lng]);
    });

    markersRef.current.push(you);
    map.fitBounds(bounds.pad(0.35), { animate: false, maxZoom: 17 });

    return () => {
      wedge.remove();
      for (const r of rings) r.remove();
    };
  }, [lat, lng, heading, clues, activeIndex]);

  return (
    <div
      ref={el}
      className="gd-border h-40 w-full overflow-hidden rounded-2xl border-2 sm:h-48"
      aria-label="Map of the drop and the clues around it"
    />
  );
}
