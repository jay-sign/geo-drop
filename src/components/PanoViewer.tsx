import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { Loader2 } from "lucide-react";
import type { PanoData, PanoLink } from "@/lib/streetview-types";

type Props = {
  pano: PanoData;
  onNavigate: (link: PanoLink) => Promise<boolean>;
};

/** Lowest level we ever show — appears almost instantly. */
const BASE_ZOOM = 1;
/** Highest level we are willing to assemble (6656x3328). */
const MAX_ZOOM = 4;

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
    img.decoding = "async";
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
  const clamped = Math.max(0, Math.min(zoom, pano.zoomSizes.length - 1));
  return pano.zoomSizes[clamped] ?? [1664, 832];
}

function topZoom(pano: PanoData) {
  return Math.min(MAX_ZOOM, pano.zoomSizes.length - 1);
}

/**
 * Google picks the tile pyramid level that matches the pixels actually on screen:
 * the visible slice of the panorama is (fov / 360) of its width.
 */
function zoomForView(pano: PanoData, viewportWidth: number, fov: number) {
  const needed = viewportWidth * Math.min(window.devicePixelRatio || 1, 2) * (360 / fov);
  const highest = topZoom(pano);
  for (let z = BASE_ZOOM; z <= highest; z++) {
    if (levelSize(pano, z)[0] >= needed) return z;
  }
  return highest;
}

export default function PanoViewer({ pano, onNavigate }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ yaw: 0, pitch: 0, fov: 75 });
  const yawTargetRef = useRef<number | null>(null);
  const materialRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const knownRef = useRef<Set<string>>(new Set());
  const loadedRef = useRef<{ panoId: string; zoom: number }>({ panoId: "", zoom: -1 });
  const moveRef = useRef<(link: PanoLink) => void>(() => {});
  const linksRef = useRef<PanoLink[]>([]);
  const movingRef = useRef(false);

  const [yaw, setYaw] = useState(0);
  const [fov, setFov] = useState(75);
  const [aspect, setAspect] = useState(16 / 9);
  const [firstLoad, setFirstLoad] = useState(true);
  const [sharpening, setSharpening] = useState(false);
  const [displayedPanoId, setDisplayedPanoId] = useState("");
  const [navigationPending, setNavigationPending] = useState(false);

  linksRef.current = pano.links;

  /** Step to a neighbour without changing the player's view direction. */
  const move = (link: PanoLink) => {
    if (movingRef.current) return;
    movingRef.current = true;
    setNavigationPending(true);
    // The heading is already absolute. Rotating to it after the click causes a
    // second, surprising turn when the player was looking slightly across the road.
    yawTargetRef.current = null;
    knownRef.current.add(link.panoId);
    void onNavigate(link).then((loaded) => {
      if (!loaded) {
        movingRef.current = false;
        setNavigationPending(false);
      }
    });
  };
  moveRef.current = move;


  // Scene lives for the whole session: moving between panoramas only swaps the texture,
  // so the player never sees a black screen.
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    rendererRef.current = renderer;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, mount.clientWidth / mount.clientHeight, 1, 1100);

    const material = new THREE.MeshBasicMaterial({
      color: 0x0f1720,
      side: THREE.DoubleSide,
    });
    materialRef.current = material;
    // Dense sphere: equirectangular content stays straight instead of faceting.
    const geometry = new THREE.SphereGeometry(500, 160, 96);
    const mesh = new THREE.Mesh(geometry, material);
    // Flip on X so we view the texture from the inside, unmirrored.
    mesh.scale.set(-1, 1, 1);
    mesh.rotation.y = Math.PI / 2;
    scene.add(mesh);

    let frame = 0;
    let reportedYaw = -999;
    const render = () => {
      // Smoothly swing to a requested heading (after stepping to a neighbour).
      const target = yawTargetRef.current;
      if (target !== null) {
        const diff = ((target - stateRef.current.yaw + 540) % 360) - 180;
        if (Math.abs(diff) < 0.4) {
          stateRef.current.yaw = target;
          yawTargetRef.current = null;
        } else {
          stateRef.current.yaw = (stateRef.current.yaw + diff * 0.18 + 360) % 360;
        }
      }
      const { yaw: y, pitch: p, fov: f } = stateRef.current;
      if (Math.abs(((y - reportedYaw + 540) % 360) - 180) > 0.25) {
        reportedYaw = y;
        setYaw(y);
      }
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
      yawTargetRef.current = null;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.style.cursor = "grabbing";
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      // 1:1 with the projected image: a pixel of drag turns by the angle that pixel covers.
      const rect = renderer.domElement.getBoundingClientRect();
      const vFov = (stateRef.current.fov * Math.PI) / 180;
      const perPixel = ((2 * Math.atan(Math.tan(vFov / 2)) ) / rect.height) * (180 / Math.PI);
      stateRef.current.yaw = (stateRef.current.yaw - (e.clientX - lastX) * perPixel + 360) % 360;
      stateRef.current.pitch = Math.max(
        -85,
        Math.min(85, stateRef.current.pitch + (e.clientY - lastY) * perPixel),
      );
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      renderer.domElement.style.cursor = "grab";
      renderer.domElement.releasePointerCapture?.(e.pointerId);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      const next = Math.max(20, Math.min(100, stateRef.current.fov * Math.exp(dy * 0.0015)));
      stateRef.current.fov = next;
      setFov(next);
    };
    /** Nearest road aligned with an intended absolute heading. */
    const linkToward = (heading: number, cone = 38) => {
      let best: PanoLink | null = null;
      let bestDelta = cone;
      for (const link of linksRef.current) {
        const delta = Math.abs(((link.heading - heading + 540) % 360) - 180);
        if (
          delta < bestDelta ||
          (delta === bestDelta && best !== null && link.distanceMeters < best.distanceMeters)
        ) {
          bestDelta = delta;
          best = link;
        }
      }
      return best;
    };
    const onDblClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const normalizedX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const vFov = (stateRef.current.fov * Math.PI) / 180;
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
      const offset = Math.atan(normalizedX * Math.tan(hFov / 2)) * (180 / Math.PI);
      const link = linkToward((stateRef.current.yaw + offset + 360) % 360);
      if (link) moveRef.current(link);
    };
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
        const link = linkToward(stateRef.current.yaw);
        if (link) moveRef.current(link);
      } else if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        yawTargetRef.current = null;
        stateRef.current.yaw = (stateRef.current.yaw - 12 + 360) % 360;
      } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        yawTargetRef.current = null;
        stateRef.current.yaw = (stateRef.current.yaw + 12) % 360;
      } else return;
      e.preventDefault();
    };
    const el = renderer.domElement;
    el.style.touchAction = "none";
    el.style.cursor = "grab";
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("dblclick", onDblClick);
    window.addEventListener("keydown", onKey);

    const onResize = () => {
      if (!mount.clientWidth) return;
      camera.aspect = mount.clientWidth / mount.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(mount.clientWidth, mount.clientHeight);
      setAspect(mount.clientWidth / Math.max(1, mount.clientHeight));
    };
    onResize();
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
      el.removeEventListener("dblclick", onDblClick);
      window.removeEventListener("keydown", onKey);

      material.map?.dispose();
      material.dispose();
      geometry.dispose();
      renderer.dispose();
      el.remove();
    };
  }, []);

  // Texture pipeline: low-res base first (swapped in the instant it is ready), then the
  // level that matches the pixels on screen. Each level is assembled off-screen and
  // swapped atomically, so the player never sees a half-painted panorama.
  useEffect(() => {
    let cancelled = false;
    const panoId = pano.panoId;
    const tile = pano.tileSize || 512;

    // Google's tiles are not north aligned; the image centre sits at centerHeading.
    // Shift the texture so a camera heading points at the matching image column.
    const offsetX = 0.5 - pano.centerHeading / 360;

    if (!knownRef.current.has(panoId)) {
      // Fresh drop: face the nearest official road edge. centerHeading aligns the
      // texture only; using it to choose a route makes the starting direction arbitrary.
      const best = [...pano.links].sort((a, b) => a.distanceMeters - b.distanceMeters)[0];
      const start = best ? best.heading : pano.centerHeading;
      stateRef.current.yaw = ((start % 360) + 360) % 360;
      stateRef.current.pitch = 0;
      setYaw(stateRef.current.yaw);
    }
    knownRef.current = new Set([panoId, ...pano.links.map((l) => l.panoId)]);

    const assemble = async (zoom: number) => {
      const [w, h] = levelSize(pano, zoom);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#0f1720";
      ctx.fillRect(0, 0, w, h);
      const cols = Math.ceil(w / tile);
      const rows = Math.ceil(h / tile);
      await Promise.all(
        Array.from({ length: cols * rows }, (_, i) => {
          const x = i % cols;
          const y = Math.floor(i / cols);
          return loadTile(panoId, zoom, x, y).then((img) => {
            if (cancelled || !img) return;
            // Google pads the last row/column; copy only the real pixels.
            const sw = Math.min(tile, w - x * tile);
            const sh = Math.min(tile, h - y * tile);
            ctx.drawImage(img, 0, 0, sw, sh, x * tile, y * tile, sw, sh);
          });
        }),
      );
      if (cancelled) return null;

      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = true;
      texture.anisotropy = rendererRef.current?.capabilities.getMaxAnisotropy() ?? 1;
      texture.offset.x = offsetX;
      texture.needsUpdate = true;
      return texture;
    };

    const showTexture = (texture: THREE.CanvasTexture | null, zoom: number) => {
      const material = materialRef.current;
      if (!texture || cancelled || !material) {
        texture?.dispose();
        return;
      }
      const previous = material.map;
      material.map = texture;
      material.color.set(0xffffff);
      material.needsUpdate = true;
      loadedRef.current = { panoId, zoom };
      if (zoom === BASE_ZOOM) {
        setDisplayedPanoId(panoId);
        movingRef.current = false;
        setNavigationPending(false);
      }
      previous?.dispose();
    };

    setSharpening(true);
    void (async () => {
      const width = mountRef.current?.clientWidth ?? 1280;
      const target = zoomForView(pano, width, stateRef.current.fov);

      // Stage up through the pyramid: instant preview, then a sharp final image.
      const stages = [...new Set([BASE_ZOOM, Math.min(target, 3), target])]
        .filter((z) => z >= BASE_ZOOM)
        .sort((a, b) => a - b);

      for (const zoom of stages) {
        const texture = await assemble(zoom);
        if (cancelled) return;
        showTexture(texture, zoom);
        if (zoom === BASE_ZOOM) setFirstLoad(false);
      }
      setSharpening(false);

      // Warm the cache with each neighbour's preview tiles so stepping is instant.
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

  // Zooming in needs more pixels: pull the next pyramid level when the view demands it.
  useEffect(() => {
    const width = mountRef.current?.clientWidth ?? 1280;
    const needed = zoomForView(pano, width, fov);
    const loaded = loadedRef.current;
    if (loaded.panoId !== pano.panoId || needed <= loaded.zoom) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      const tile = pano.tileSize || 512;
      const [w, h] = levelSize(pano, needed);
      void (async () => {
        setSharpening(true);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const cols = Math.ceil(w / tile);
        const rows = Math.ceil(h / tile);
        await Promise.all(
          Array.from({ length: cols * rows }, (_, i) => {
            const x = i % cols;
            const y = Math.floor(i / cols);
            return loadTile(pano.panoId, needed, x, y).then((img) => {
              if (cancelled || !img) return;
              const sw = Math.min(tile, w - x * tile);
              const sh = Math.min(tile, h - y * tile);
              ctx.drawImage(img, 0, 0, sw, sh, x * tile, y * tile, sw, sh);
            });
          }),
        );
        const material = materialRef.current;
        if (cancelled || !material || loadedRef.current.panoId !== pano.panoId) return;
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.generateMipmaps = true;
        texture.anisotropy = rendererRef.current?.capabilities.getMaxAnisotropy() ?? 1;
        texture.offset.x = 0.5 - pano.centerHeading / 360;
        texture.needsUpdate = true;
        const previous = material.map;
        material.map = texture;
        material.needsUpdate = true;
        loadedRef.current = { panoId: pano.panoId, zoom: needed };
        previous?.dispose();
        setSharpening(false);
      })();
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fov, pano]);

  // Place arrows with the real perspective projection so they sit exactly on the road
  // they lead down, instead of drifting as you turn.
  const hFovRad = 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * aspect);
  const halfPlane = Math.tan(hFovRad / 2);
  const arrows = !navigationPending && displayedPanoId === pano.panoId ? pano.links
    .map((link) => {
      const delta = ((link.heading - yaw + 540) % 360) - 180;
      return {
        link,
        delta,
        x: Math.tan((delta * Math.PI) / 180) / halfPlane,
        depth: Math.max(0, Math.min(1, (link.distanceMeters - 3) / 32)),
      };
    })
    .filter((a) => Math.abs(a.delta) < 62 && Math.abs(a.x) <= 0.94) : [];

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-deep">
      <div ref={mountRef} className="h-full w-full" />

      {arrows.map(({ link, x, depth }) => (
        <button
          key={link.panoId}
          onClick={() => move(link)}
          className="group absolute -translate-x-1/2 -translate-y-1/2 border-0 bg-transparent p-2 transition-transform hover:scale-110"
          style={{ left: `${50 + x * 50}%`, top: `${72 - depth * 9}%` }}

          title={link.street ?? "Move here"}
          aria-label={link.street ? `Move along ${link.street}` : "Move here"}
        >
          <svg viewBox="0 0 64 40" className="h-10 w-16 overflow-visible drop-shadow-lg" aria-hidden="true">
            <path d="M5 31 32 8l27 23-8 7-19-16-19 16z" className="fill-hud-foreground/95" />
          </svg>
          {link.street ? (
            <span className="pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded bg-hud/80 px-2 py-0.5 text-[11px] text-hud-foreground opacity-0 backdrop-blur transition-opacity group-hover:opacity-100">
              {link.street}
            </span>
          ) : null}
        </button>
      ))}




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
