import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Compass, Loader2, RotateCcw } from "lucide-react";
import type { PanoData, PanoLink } from "@/lib/streetview-types";

type Props = {
  pano: PanoData;
  onNavigate: (link: PanoLink) => void;
};

const BASE_ZOOM = 1;
const FULL_ZOOM = 3;

const imageCache = new Map<string, HTMLImageElement>();
const CACHE_LIMIT = 400;

function tileUrl(panoId: string, zoom: number, x: number, y: number) {
  return `/api/public/sv/tile?panoId=${encodeURIComponent(panoId)}&x=${x}&y=${y}&zoom=${zoom}`;
}

function loadTile(panoId: string, zoom: number, x: number, y: number) {
  const key = `${panoId}:${zoom}:${x}:${y}`;
  const cached = imageCache.get(key);
  if (cached) return Promise.resolve(cached);
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (imageCache.size >= CACHE_LIMIT) {
        const oldest = imageCache.keys().next().value;
        if (oldest) imageCache.delete(oldest);
      }
      imageCache.set(key, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = tileUrl(panoId, zoom, x, y);
  });
}

function levelSize(pano: PanoData, zoom: number): [number, number] {
  const clamped = Math.min(zoom, pano.zoomSizes.length - 1);
  return pano.zoomSizes[clamped] ?? [3328, 1664];
}

function softenWrapSeam(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  // The two horizontal edges represent the same longitude. Source panoramas can
  // differ slightly at that camera stitch, so converge them over a very narrow
  // feather instead of showing a single hard vertical cut.
  const feather = Math.max(12, Math.min(48, Math.round(canvas.width * 0.01)));
  const left = ctx.getImageData(0, 0, feather, canvas.height);
  const right = ctx.getImageData(canvas.width - feather, 0, feather, canvas.height);

  for (let y = 0; y < canvas.height; y++) {
    for (let d = 0; d < feather; d++) {
      const leftIndex = (y * feather + d) * 4;
      const rightIndex = (y * feather + (feather - 1 - d)) * 4;
      const keep = d / feather;
      for (let channel = 0; channel < 3; channel++) {
        const a = left.data[leftIndex + channel] ?? 0;
        const b = right.data[rightIndex + channel] ?? 0;
        const middle = (a + b) / 2;
        left.data[leftIndex + channel] = middle * (1 - keep) + a * keep;
        right.data[rightIndex + channel] = middle * (1 - keep) + b * keep;
      }
    }
  }

  ctx.putImageData(left, 0, 0);
  ctx.putImageData(right, canvas.width - feather, 0);
}

export default function PanoViewer({ pano, onNavigate }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ yaw: 0, pitch: 0, fov: 75 });
  const materialRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const knownRef = useRef<Set<string>>(new Set());

  const [yaw, setYaw] = useState(0);
  const [fov, setFov] = useState(75);
  const [firstLoad, setFirstLoad] = useState(true);
  const [sharpening, setSharpening] = useState(false);

  // Scene lives for the whole session: moving between panoramas only swaps the texture,
  // so the player never sees a black screen.
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, mount.clientWidth / mount.clientHeight, 1, 1100);

    const material = new THREE.MeshBasicMaterial({
      color: 0x0f1720,
      side: THREE.DoubleSide,
    });
    materialRef.current = material;
    const geometry = new THREE.SphereGeometry(500, 96, 64);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(-1, 1, 1);
    mesh.rotation.y = Math.PI / 2;
    scene.add(mesh);

    let frame = 0;
    const render = () => {
      const { yaw: y, pitch: p, fov: f } = stateRef.current;
      camera.fov = f;
      camera.updateProjectionMatrix();
      const yawRad = (y * Math.PI) / 180;
      const pitchRad = (p * Math.PI) / 180;
      camera.lookAt(
        500 * Math.cos(pitchRad) * Math.sin(yawRad),
        500 * Math.sin(pitchRad),
        -500 * Math.cos(pitchRad) * Math.cos(yawRad),
      );
      renderer.render(scene, camera);
      frame = requestAnimationFrame(render);
    };
    render();

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const scale = stateRef.current.fov / 700;
      stateRef.current.yaw = (stateRef.current.yaw - (e.clientX - lastX) * scale + 360) % 360;
      stateRef.current.pitch = Math.max(
        -85,
        Math.min(85, stateRef.current.pitch + (e.clientY - lastY) * scale),
      );
      lastX = e.clientX;
      lastY = e.clientY;
      setYaw(stateRef.current.yaw);
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      renderer.domElement.releasePointerCapture?.(e.pointerId);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      const next = Math.max(25, Math.min(100, stateRef.current.fov * Math.exp(dy * 0.0015)));
      stateRef.current.fov = next;
      setFov(next);
    };
    const el = renderer.domElement;
    el.style.touchAction = "none";
    el.style.cursor = "grab";
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("wheel", onWheel, { passive: false });

    const onResize = () => {
      if (!mount.clientWidth) return;
      camera.aspect = mount.clientWidth / mount.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(mount.clientWidth, mount.clientHeight);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(mount);

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("wheel", onWheel);
      material.map?.dispose();
      material.dispose();
      geometry.dispose();
      renderer.dispose();
      el.remove();
    };
  }, []);

  // Texture pipeline: low-res base first (swapped in the instant it's ready), then
  // full-res tiles painted into the same canvas, then neighbours prefetched.
  useEffect(() => {
    let cancelled = false;
    const panoId = pano.panoId;
    const tile = pano.tileSize || 512;
    const [fullW, fullH] = levelSize(pano, FULL_ZOOM);
    const [baseW, baseH] = levelSize(pano, BASE_ZOOM);

    // On a fresh drop (not a step along the street) face down a road instead of
    // the panorama's stitch line.
    if (!knownRef.current.has(panoId)) {
      // Google's own stitch seam sits at heading 0, so open facing a road that is
      // as far from it as possible.
      const heading = [...pano.links].sort(
        (a, b) => Math.abs(180 - a.heading) - Math.abs(180 - b.heading),
      )[0]?.heading;

      const start = typeof heading === "number" ? heading : 180;
      stateRef.current.yaw = start;
      setYaw(start);

    }
    knownRef.current = new Set([panoId, ...pano.links.map((l) => l.panoId)]);

    const assemble = async (zoom: number, w: number, h: number) => {
      const canvas = document.createElement("canvas");
      canvas.width = fullW;
      canvas.height = fullH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#0f1720";
      ctx.fillRect(0, 0, fullW, fullH);
      const cols = Math.ceil(w / tile);
      const rows = Math.ceil(h / tile);
      const sx = fullW / w;
      const sy = fullH / h;
      await Promise.all(
        Array.from({ length: cols * rows }, (_, i) => {
          const x = i % cols;
          const y = Math.floor(i / cols);
          return loadTile(panoId, zoom, x, y).then((img) => {
            if (cancelled || !img) return;
            // Edge tiles are padded by Google; only copy the real pixels.
            const sw = Math.min(tile, w - x * tile);
            const sh = Math.min(tile, h - y * tile);
            ctx.drawImage(img, 0, 0, sw, sh, x * tile * sx, y * tile * sy, sw * sx, sh * sy);
          });
        }),
      );
      if (cancelled) return null;
      softenWrapSeam(canvas);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.wrapS = THREE.RepeatWrapping;
      texture.generateMipmaps = false;
      texture.needsUpdate = true;
      return texture;
    };

    const showTexture = (texture: THREE.CanvasTexture | null) => {
      if (!texture || cancelled) {
        texture?.dispose();
        return;
      }
      const material = materialRef.current;
      if (!material) {
        texture.dispose();
        return;
      }
      const previous = material.map;
      material.map = texture;
      material.color.set(0xffffff);
      material.needsUpdate = true;
      previous?.dispose();
    };

    setSharpening(true);
    void (async () => {
      const baseTexture = await assemble(BASE_ZOOM, baseW, baseH);
      showTexture(baseTexture);
      if (cancelled) return;
      setFirstLoad(false);

      // Build the entire sharp panorama off-screen. Never expose a half-painted
      // canvas, which otherwise looks like two images joined by a hard cut.
      const fullTexture = await assemble(FULL_ZOOM, fullW, fullH);
      showTexture(fullTexture);
      if (cancelled) return;
      setSharpening(false);

      // Warm the browser cache with each neighbour's low-res tiles so stepping
      // forward shows a complete view immediately.
      const [nw, nh] = levelSize(pano, BASE_ZOOM);
      for (const link of pano.links.slice(0, 4)) {
        for (let x = 0; x < Math.ceil(nw / tile); x++) {
          for (let y = 0; y < Math.ceil(nh / tile); y++) void loadTile(link.panoId, BASE_ZOOM, x, y);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pano]);

  const arrows = pano.links
    .map((link) => ({ link, delta: ((link.heading - yaw + 540) % 360) - 180 }))
    .filter((a) => Math.abs(a.delta) < fov * 0.62);

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-deep">
      <div ref={mountRef} className="h-full w-full" />

      {arrows.map(({ link, delta }) => (
        <button
          key={link.panoId}
          onClick={() => onNavigate(link)}
          className="group absolute bottom-[18%] -translate-x-1/2 rounded-full border border-hud-border bg-hud/70 p-3 backdrop-blur-md transition-all hover:scale-110 hover:bg-hud"
          style={{ left: `calc(50% + ${(delta / (fov * 0.62)) * 44}%)` }}
          title={link.street ?? "Move here"}
          aria-label={link.street ? `Move along ${link.street}` : "Move here"}
        >
          <svg viewBox="0 0 24 24" className="h-7 w-7 fill-hud-foreground">
            <path d="M12 3 5 20l7-4 7 4z" />
          </svg>
          {link.street ? (
            <span className="pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded bg-hud/80 px-2 py-0.5 text-[11px] text-hud-foreground opacity-0 backdrop-blur transition-opacity group-hover:opacity-100">
              {link.street}
            </span>
          ) : null}
        </button>
      ))}

      <div className="pointer-events-none absolute left-4 top-4 flex items-center gap-2 rounded-full border border-hud-border bg-hud/70 px-3 py-1.5 text-xs font-medium text-hud-foreground backdrop-blur-md">
        <Compass className="h-4 w-4" style={{ transform: `rotate(${-yaw}deg)` }} />
        {Math.round(yaw)}°
      </div>

      <div className="pointer-events-none absolute bottom-4 left-4 flex items-center gap-2 rounded-full border border-hud-border bg-hud/70 px-3 py-1.5 text-[11px] text-hud-foreground backdrop-blur-md">
        <RotateCcw className="h-3.5 w-3.5" /> Drag to look · scroll to zoom · click arrows to move
      </div>

      {sharpening && !firstLoad ? (
        <div className="pointer-events-none absolute right-4 top-4 flex items-center gap-2 rounded-full border border-hud-border bg-hud/60 px-3 py-1.5 text-[11px] text-hud-foreground backdrop-blur-md">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Sharpening
        </div>
      ) : null}

      {firstLoad ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-surface-deep/60 backdrop-blur-sm">
          <div className="flex items-center gap-3 text-sm text-hud-foreground">
            <Loader2 className="h-5 w-5 animate-spin" /> Loading panorama…
          </div>
        </div>
      ) : null}
    </div>
  );
}
