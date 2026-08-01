import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Compass, Loader2, RotateCcw } from "lucide-react";
import type { PanoLink } from "@/lib/streetview-types";

type Props = {
  panoId: string;
  links: PanoLink[];
  onNavigate: (link: PanoLink) => void;
};

const ZOOM = 3;
const TILE = 512;

const imageCache = new Map<string, HTMLImageElement>();
const CACHE_LIMIT = 800;

function loadTile(panoId: string, x: number, y: number): Promise<HTMLImageElement | null> {
  const key = `${panoId}:${ZOOM}:${x}:${y}`;
  const cached = imageCache.get(key);
  if (cached) return Promise.resolve(cached);
  return new Promise((resolve) => {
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
    img.src = `/api/public/sv/tile?panoId=${encodeURIComponent(panoId)}&x=${x}&y=${y}&zoom=${ZOOM}`;
  });
}

export default function PanoViewer({ panoId, links, onNavigate }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ yaw: 0, pitch: 0, fov: 75 });
  const [yaw, setYaw] = useState(0);
  const [fov, setFov] = useState(75);
  const [loading, setLoading] = useState(true);

  // three.js scene lifecycle
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, mount.clientWidth / mount.clientHeight, 1, 1100);

    const canvas = document.createElement("canvas");
    canvas.width = TILE * 2 ** ZOOM;
    canvas.height = TILE * 2 ** (ZOOM - 1);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const geometry = new THREE.SphereGeometry(500, 64, 40);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }));
    mesh.scale.set(-1, 1, 1);
    mesh.rotation.y = Math.PI / 2;
    scene.add(mesh);

    let disposed = false;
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

    // Load tiles for this panorama
    setLoading(true);
    const cols = 2 ** ZOOM;
    const rows = 2 ** (ZOOM - 1);
    const jobs: Promise<void>[] = [];
    for (let x = 0; x < cols; x++) {
      for (let y = 0; y < rows; y++) {
        jobs.push(
          loadTile(panoId, x, y).then((img) => {
            if (disposed || !img) return;
            ctx.drawImage(img, x * TILE, y * TILE, TILE, TILE);
            texture.needsUpdate = true;
          }),
        );
      }
    }
    Promise.all(jobs).then(() => {
      if (!disposed) setLoading(false);
    });

    // Interaction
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
      disposed = true;
      cancelAnimationFrame(frame);
      ro.disconnect();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("wheel", onWheel);
      geometry.dispose();
      texture.dispose();
      renderer.dispose();
      el.remove();
    };
  }, [panoId]);

  const arrows = links
    .map((link) => {
      let delta = ((link.heading - yaw + 540) % 360) - 180;
      return { link, delta };
    })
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

      {loading ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-surface-deep/60 backdrop-blur-sm">
          <div className="flex items-center gap-3 text-sm text-hud-foreground">
            <Loader2 className="h-5 w-5 animate-spin" /> Loading panorama…
          </div>
        </div>
      ) : null}
    </div>
  );
}
