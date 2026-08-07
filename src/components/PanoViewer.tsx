import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Spinner } from "@/components/Loader";
import type { PanoData, PanoLink } from "@/lib/streetview-types";

/** Bold navigation chevron — a thick, rounded "go this way" arrow. */
function NavChevron({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden>
      <path
        d="M14 4.5 L5.5 15.5 L10.5 15.5 L10.5 23.5 L17.5 23.5 L17.5 15.5 L22.5 15.5 Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type Props = {
  pano: PanoData;
  onNavigate: (link: PanoLink) => Promise<boolean>;
};

/** Lowest level used while building a transition behind the retained old frame. */
const BASE_ZOOM = 1;
/** Highest complete 2:1 level we assemble (8192x4096). */
const MAX_ZOOM = 4;
/** A road must be this close to screen centre before forward movement can select it. */
const FORWARD_CONE = 24;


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
  const tile = pano.tileSize || 512;
  if (pano.powerOfTwoPyramid) {
    const width = tile * 2 ** clamped;
    return [width, Math.max(1, width / 2)];
  }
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
  // A little oversampling prevents the soft, smeared look that appears when the
  // projected source and display resolutions are an exact match.
  const needed = viewportWidth * Math.min(window.devicePixelRatio || 1, 2) * (360 / fov) * 1.18;
  const highest = topZoom(pano);
  for (let z = BASE_ZOOM; z <= highest; z++) {
    if (levelSize(pano, z)[0] >= needed) return z;
  }
  return highest;
}

export default function PanoViewer({ pano, onNavigate }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ yaw: 0, pitch: 0, fov: 90 });
  const yawTargetRef = useRef<number | null>(null);
  const materialRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const panoramaOffsetRef = useRef(0);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const knownRef = useRef<Set<string>>(new Set());
  const loadedRef = useRef<{ panoId: string; zoom: number }>({ panoId: "", zoom: -1 });
  const moveRef = useRef<(link: PanoLink) => void>(() => {});
  const linksRef = useRef<PanoLink[]>([]);
  const movingRef = useRef(false);

  const [yaw, setYaw] = useState(0);
  const [pitch, setPitch] = useState(0);
  const [fov, setFov] = useState(90);
  const [aspect, setAspect] = useState(16 / 9);
  const [firstLoad, setFirstLoad] = useState(true);

  const [displayedPanoId, setDisplayedPanoId] = useState("");
  const [navigationPending, setNavigationPending] = useState(false);
  const [navigationNotice, setNavigationNotice] = useState<string | null>(null);
  const transitionTimerRef = useRef<number | null>(null);

  const noticeTimerRef = useRef<number | null>(null);

  linksRef.current = pano.links;

  /** Step to a neighbour without changing the player's view direction. */
  const move = (link: PanoLink) => {
    if (movingRef.current) return;
    movingRef.current = true;
    setNavigationPending(true);
    // The step itself never turns the camera: the new panorama appears at exactly
    // the heading the player was looking at, so walking feels continuous. Only a
    // road picked well off to the side is turned towards, and that turn plays out
    // on the current panorama before the swap (see the aim gate below).
    const delta = Math.abs(((link.heading - stateRef.current.yaw + 540) % 360) - 180);
    yawTargetRef.current = delta > 10 ? link.heading : null;

    setNavigationNotice(null);
    void onNavigate(link)
      .then((loaded) => {
        if (loaded) knownRef.current.add(link.panoId);
        else {
          movingRef.current = false;
          setNavigationPending(false);
          setNavigationNotice("That Street View step could not be loaded");
        }
      })
      .catch(() => {
        movingRef.current = false;
        setNavigationPending(false);
        setNavigationNotice("That Street View step could not be loaded");
      });
  };
  moveRef.current = move;


  // Scene lives for the whole session: moving between panoramas only swaps the texture,
  // so the player never sees a black screen.
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    rendererRef.current = renderer;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, mount.clientWidth / mount.clientHeight, 1, 1100);
    cameraRef.current = camera;

    const material = new THREE.MeshBasicMaterial({
      color: 0x0f1720,
      side: THREE.DoubleSide,
    });
    materialRef.current = material;
    // Dense sphere: equirectangular content stays straight instead of faceting.
    const geometry = new THREE.SphereGeometry(500, 160, 96);
    const mesh = new THREE.Mesh(geometry, material);
    // Flip on X so the equirectangular image is unmirrored from inside the sphere.
    // Double-sided rendering is required because the negative scale reverses winding.
    mesh.scale.set(-1, 1, 1);
    mesh.rotation.y = Math.PI / 2;
    scene.add(mesh);


    let frame = 0;
    let previousTime = performance.now();
    let reportedYaw = -999;
    let reportedPitch = -999;
    const render = () => {
      const now = performance.now();
      const deltaSeconds = Math.min(0.05, (now - previousTime) / 1000);
      previousTime = now;
      // Smoothly swing to a requested heading (after stepping to a neighbour).
      const target = yawTargetRef.current;
      if (target !== null) {
        const diff = ((target - stateRef.current.yaw + 540) % 360) - 180;
        if (Math.abs(diff) < 0.4) {
          stateRef.current.yaw = target;
          yawTargetRef.current = null;
        } else {
          const ease = 1 - Math.exp(-9 * deltaSeconds);
          stateRef.current.yaw = (stateRef.current.yaw + diff * ease + 360) % 360;
        }
      }
      const { yaw: y, pitch: p, fov: f } = stateRef.current;
      if (Math.abs(((y - reportedYaw + 540) % 360) - 180) > 0.25) {
        reportedYaw = y;
        setYaw(y);
      }
      if (Math.abs(p - reportedPitch) > 0.25) {
        reportedPitch = p;
        setPitch(p);
      }
      // `f` is the horizontal field of view; three.js wants the vertical one, so the
      // image keeps natural proportions on any window shape instead of stretching.
      camera.fov = (2 * Math.atan(Math.tan((f * Math.PI) / 360) / camera.aspect) * 180) / Math.PI;
      camera.updateProjectionMatrix();

      // Keep the sphere's UV seam permanently behind the fixed world axis and
      // translate geographic heading into the panorama's native tile heading at
      // the camera. Rotating/offsetting the texture would move that seam on screen.
      const visualYaw = y + panoramaOffsetRef.current;
      const yawRad = (visualYaw * Math.PI) / 180;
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
      const hFov = (stateRef.current.fov * Math.PI) / 180;
      const vFov = 2 * Math.atan(Math.tan(hFov / 2) / (rect.width / rect.height));
      const perPixelX = (hFov / rect.width) * (180 / Math.PI);
      const perPixelY = (vFov / rect.height) * (180 / Math.PI);
      stateRef.current.yaw = (stateRef.current.yaw - (e.clientX - lastX) * perPixelX + 360) % 360;
      stateRef.current.pitch = Math.max(
        -85,
        Math.min(85, stateRef.current.pitch + (e.clientY - lastY) * perPixelY),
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
      const next = Math.max(25, Math.min(100, stateRef.current.fov * Math.exp(dy * 0.0015)));
      stateRef.current.fov = next;
      setFov(next);
    };

    /** Nearest road aligned with an intended absolute heading. */
    const linkToward = (heading: number, cone = FORWARD_CONE) => {
      let best: PanoLink | null = null;
      let bestDelta = cone;
      for (const link of linksRef.current) {
        const delta = Math.abs(((link.heading - heading + 540) % 360) - 180);
        if (
          delta < bestDelta ||
          (Math.abs(delta - bestDelta) < 0.5 && best !== null && link.distanceMeters < best.distanceMeters)
        ) {
          bestDelta = delta;
          best = link;
        }
      }
      return best;
    };
    const explainBlockedMove = () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
      setNavigationNotice(
        linksRef.current.length === 0
          ? "Street View coverage ends here"
          : "No Street View path in that direction",
      );
      noticeTimerRef.current = window.setTimeout(() => setNavigationNotice(null), 1800);
    };
    const onDblClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -(((e.clientY - rect.top) / rect.height) * 2 - 1),
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(pointer, camera);
      const direction = raycaster.ray.direction;
      const clickedHeading =
        ((Math.atan2(direction.x, -direction.z) * 180) / Math.PI -
          panoramaOffsetRef.current +
          360) %
        360;
      // Double-click only moves when the click points directly along a real edge.
      // A broad invisible cone is surprising at intersections, so explicit arrow
      // clicks remain the most forgiving and unambiguous input.
      const link = linkToward(clickedHeading, 16);
      if (link) moveRef.current(link);
      else explainBlockedMove();
    };
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
        const link = linkToward(stateRef.current.yaw);
        if (link) moveRef.current(link);
        else explainBlockedMove();
      } else if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
        yawTargetRef.current = (stateRef.current.yaw - 18 + 360) % 360;
      } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
        yawTargetRef.current = (stateRef.current.yaw + 18) % 360;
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
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);

      material.map?.dispose();
      material.dispose();
      geometry.dispose();
      renderer.dispose();
      cameraRef.current = null;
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

    // No frozen still frame: the previous panorama keeps rendering live (so any
    // turn towards the chosen road stays visible) until the new level is complete
    // and swapped in atomically.


    // Convert geographic headings to this panorama's native tile orientation at
    // camera time. The texture and sphere remain fixed, keeping their UV seams
    // coincident and out of the visible projection.
    const offsetX = 0.5 - pano.centerHeading / 360;
    panoramaOffsetRef.current = offsetX * 360;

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

    let fallbackCanvas: HTMLCanvasElement | null = null;
    const assemble = async (zoom: number) => {
      const [w, h] = levelSize(pano, zoom);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      if (fallbackCanvas) {
        // Missing/late high-resolution tiles retain the complete lower-resolution
        // panorama instead of exposing black squares.
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(fallbackCanvas, 0, 0, w, h);
      } else {
        ctx.fillStyle = "#0f1720";
        ctx.fillRect(0, 0, w, h);
      }
      const cols = Math.ceil(w / tile);
      const rows = Math.ceil(h / tile);
      await Promise.all(
        Array.from({ length: cols * rows }, (_, i) => {
          const x = i % cols;
          const y = Math.floor(i / cols);
          return loadTile(panoId, zoom, x, y).then((img) => {
            if (cancelled || !img) return;
            const sw = Math.min(tile, w - x * tile);
            const sh = Math.min(tile, h - y * tile);
            ctx.drawImage(img, 0, 0, sw, sh, x * tile, y * tile, sw, sh);
          });
        }),
      );
      if (cancelled) return null;
      fallbackCanvas = canvas;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.ClampToEdgeWrapping;
      texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = true;
      texture.anisotropy = rendererRef.current?.capabilities.getMaxAnisotropy() ?? 1;
      texture.needsUpdate = true;
      return texture;
    };

    // Reveal the new place as soon as the cheap prewarmed level is on the sphere:
    // movement stays instant and sharpening happens afterwards, in the background.
    const readyZoom = BASE_ZOOM;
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
      if (zoom === readyZoom) {
        setDisplayedPanoId(panoId);
        movingRef.current = false;
        setNavigationPending(false);
      }

      previous?.dispose();
    };

    const warmNeighbours = (warmZoom: number) => {
      const [nw, nh] = levelSize(pano, warmZoom);
      for (const link of pano.links.slice(0, 5)) {
        for (let x = 0; x < Math.ceil(nw / tile); x++) {
          for (let y = 0; y < Math.ceil(nh / tile); y++) void loadTile(link.panoId, warmZoom, x, y);
        }
      }
    };

    /** Let any turn towards the chosen road finish before the panorama swaps. */
    const settleAim = async () => {
      const deadline = performance.now() + 500;
      while (yawTargetRef.current !== null && performance.now() < deadline && !cancelled) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    };

    // noop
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
        if (zoom === readyZoom) await settleAim();
        if (cancelled) return;
        showTexture(texture, zoom);

        if (zoom === readyZoom) {
          setFirstLoad(false);
          // Neighbour previews start downloading the moment this place is visible,
          // so the next step can be revealed without waiting on the network.
          warmNeighbours(BASE_ZOOM);
        }
      }
      // noop
      warmNeighbours(Math.min(2, topZoom(pano)));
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
        // noop
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const currentImage = materialRef.current?.map?.image;
        if (currentImage instanceof HTMLCanvasElement) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(currentImage, 0, 0, w, h);
        }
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
        texture.wrapS = THREE.ClampToEdgeWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.generateMipmaps = true;
        texture.anisotropy = rendererRef.current?.capabilities.getMaxAnisotropy() ?? 1;
        texture.needsUpdate = true;
        const previous = material.map;
        material.map = texture;
        material.needsUpdate = true;
        loadedRef.current = { panoId: pano.panoId, zoom: needed };
        previous?.dispose();
        // noop
      })();
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fov, pano]);

  // Arrows are anchored to the ROAD SURFACE, not the screen: each one is a point on the
  // ground plane a few metres down the road, run through the same perspective projection
  // the panorama camera uses. That means they slide, shrink and tilt exactly like painted
  // road markings as you look around — never snapping to a new spot.
  const hFovRad = (fov * Math.PI) / 180;
  const vFovRad = 2 * Math.atan(Math.tan(hFovRad / 2) / aspect);
  const tanH = Math.tan(hFovRad / 2);
  const tanV = Math.tan(vFovRad / 2);
  const pitchRad = (pitch * Math.PI) / 180;
  const cosP = Math.cos(pitchRad);
  const sinP = Math.sin(pitchRad);

  /** Eye height above the road, in metres (Street View camera rig height). */
  const EYE_HEIGHT = 2.6;

  const projectedLinks = pano.links.map((link) => {
    const delta = ((link.heading - yaw + 540) % 360) - 180;
    return { link, delta };
  });
  const selectedRoute = projectedLinks
    .filter(({ delta }) => Math.abs(delta) <= FORWARD_CONE)
    .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))[0];

  const arrows =
    !navigationPending && displayedPanoId === pano.panoId
      ? projectedLinks
          .map(({ link, delta }) => {
            // Ground point: `ground` metres down the road, EYE_HEIGHT below the camera.
            // Closer anchor = larger, more legible marker that still tracks the road.
            const ground = Math.max(4.2, Math.min(8, link.distanceMeters * 0.6));
            const rad = (delta * Math.PI) / 180;
            const x = ground * Math.sin(rad);
            const z = ground * Math.cos(rad);
            const y = -EYE_HEIGHT;
            // Rotate into camera space (camera pitched up by `pitch`).
            const zc = y * sinP + z * cosP;
            const yc = y * cosP - z * sinP;
            const ndcX = zc > 0.01 ? x / zc / tanH : 99;
            const ndcY = zc > 0.01 ? yc / zc / tanV : 99;
            // Perspective scale, normalised so a straight-ahead arrow reads at 1.
            const refDepth = Math.hypot(ground, EYE_HEIGHT);
            const scale = Math.max(0.7, Math.min(1.8, (refDepth * 0.86) / Math.max(zc, 1)));
            // Soft edge fade instead of a hard pop as the arrow leaves the frame.
            const edge = Math.max(Math.abs(ndcX), Math.abs(ndcY) * 0.75);
            const opacity = edge <= 0.78 ? 1 : Math.max(0, 1 - (edge - 0.78) / 0.3);
            return { link, delta, ndcX, ndcY, zc, scale, opacity };
          })
          .filter((a) => a.zc > 0.5 && a.opacity > 0.02 && Math.abs(a.ndcX) < 1.15)
          .sort((a, b) => b.zc - a.zc)

      : [];

  const leftLink = projectedLinks
    .filter(({ delta }) => delta < -45)
    .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))[0];
  const rightLink = projectedLinks
    .filter(({ delta }) => delta > 45)
    .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))[0];

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-deep">
      <div ref={mountRef} className="h-full w-full" />




      {arrows.map(({ link, delta, ndcX, ndcY, scale, opacity }) => {
        const isSelected = selectedRoute?.link.panoId === link.panoId;
        // Lie the chevron down on the tarmac: tilt away from the viewer, and yaw it so it
        // points down its own road rather than straight at the camera.
        const tilt = Math.max(38, Math.min(68, 62 - pitch * 0.9));
        return (
          <button
            key={link.panoId}
            onClick={() => move(link)}
            className="group absolute z-10 border-0 bg-transparent p-0"
            style={{
              left: `${50 + ndcX * 50}%`,
              top: `${50 - ndcY * 50}%`,
              opacity,
              perspective: "700px",
              transform: `translate(-50%, -50%) scale(${scale.toFixed(3)})`,
              willChange: "transform, opacity, left, top",
            }}
            title=""
            aria-label={link.street ? `Move along ${link.street}` : "Move here"}
          >
            <span
              className="block"
              style={{
                transform: `rotateX(${tilt}deg) rotateZ(${(delta * 0.5).toFixed(1)}deg)`,
                transformStyle: "preserve-3d",
              }}
            >
              <svg
                viewBox="0 0 100 116"
                className={`h-[72px] w-[62px] drop-shadow-[0_6px_10px_rgba(0,0,0,0.55)] ${
                  isSelected ? "" : "opacity-90 group-hover:opacity-100"
                }`}
                aria-hidden
              >
                {/* Painted road arrow: broad head, tapered shaft, chunky cartoon outline. */}
                <path
                  d="M50 4 L96 52 L72 52 L72 108 L28 108 L28 52 L4 52 Z"
                  fill={isSelected ? "var(--sun)" : "rgba(18,18,20,0.62)"}
                  stroke={isSelected ? "#120d00" : "rgba(255,255,255,0.55)"}
                  strokeWidth="6"
                  strokeLinejoin="round"
                  className={isSelected ? "" : "group-hover:fill-[var(--sun)] group-hover:stroke-[#120d00]"}
                />
                {/* Inner highlight keeps it reading as painted tarmac, not a flat sticker. */}
                <path
                  d="M50 22 L78 51 L64 51 L64 96 L36 96 L36 51 L22 51 Z"
                  fill={isSelected ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.16)"}
                />
              </svg>
            </span>
            {link.street ? (
              <span className="pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded-full border-2 gd-border gd-paper-2 px-2.5 py-0.5 text-[10px] font-medium tracking-tight text-white/90 opacity-0 group-hover:pointer-events-auto group-hover:opacity-100">
                {link.street}
              </span>
            ) : null}
          </button>
        );
      })}



      {!navigationPending && displayedPanoId === pano.panoId && selectedRoute ? (
        <button
          onClick={() => move(selectedRoute.link)}
          className="group gd-paper gd-border gd-pop absolute bottom-[calc(1.5rem+var(--pano-bottom-inset,0px))] left-1/2 z-20 flex -translate-x-1/2 items-center gap-2.5 rounded-full border-2 py-2 pl-2.5 pr-4 hover:gd-on hover:gd-glow"
          aria-label={selectedRoute.link.street ? `Move forward along ${selectedRoute.link.street}` : "Move forward"}
        >
          <span className="gd-on gd-pop flex h-7 w-7 items-center justify-center rounded-full border-2">
            <NavChevron className="h-4 w-4 text-[#1a1300]" />
          </span>
          <span className="text-xs font-semibold tracking-tight text-white opacity-0 group-hover:opacity-100 group-hover:text-[#1a1300]">Move forward</span>
          <span className="text-[10px] tabular-nums text-white/55 opacity-0 group-hover:opacity-100 group-hover:text-[#1a1300]/60">
            {selectedRoute.link.street ? `${selectedRoute.link.street} · ` : ""}
            {Math.round(selectedRoute.link.distanceMeters)} m
          </span>
        </button>
      ) : null}

      {!navigationPending && displayedPanoId === pano.panoId && arrows.length === 0 && pano.links.length === 0 ? (
        <div className="gd-chip pointer-events-none absolute bottom-[calc(2rem+var(--pano-bottom-inset,0px))] left-1/2 -translate-x-1/2 rounded-full border-2 gd-border gd-paper px-3.5 py-1.5 text-[11px] font-medium text-white/70">
          Street View coverage ends here
        </div>
      ) : null}

      {!navigationPending && displayedPanoId === pano.panoId && leftLink && !arrows.some(({ link }) => link.panoId === leftLink.link.panoId) ? (
        <button
          onClick={() => { yawTargetRef.current = leftLink.link.heading; }}
          aria-label="Turn left to available road"
          className="gd-paper-2 gd-border gd-pop absolute left-4 top-1/2 z-10 -translate-y-1/2 rounded-full border-2 p-2.5 text-white/80 hover:gd-on hover:text-[#1a1300] hover:gd-glow"
        >
          <ChevronLeft className="h-5 w-5" strokeWidth={2.5} />
        </button>
      ) : null}
      {!navigationPending && displayedPanoId === pano.panoId && rightLink && !arrows.some(({ link }) => link.panoId === rightLink.link.panoId) ? (
        <button
          onClick={() => { yawTargetRef.current = rightLink.link.heading; }}
          aria-label="Turn right to available road"
          className="gd-paper-2 gd-border gd-pop absolute right-4 top-1/2 z-10 -translate-y-1/2 rounded-full border-2 p-2.5 text-white/80 hover:gd-on hover:text-[#1a1300] hover:gd-glow"
        >
          <ChevronRight className="h-5 w-5" strokeWidth={2.5} />
        </button>
      ) : null}

      {navigationNotice ? (
        <div className="gd-chip pointer-events-none absolute bottom-[calc(5rem+var(--pano-bottom-inset,0px))] left-1/2 z-20 -translate-x-1/2 rounded-full border-2 gd-border gd-paper px-3.5 py-1.5 text-[11px] font-medium text-white/85">
          {navigationNotice}
        </div>
      ) : null}


      {firstLoad ? (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-surface-deep">
          <Spinner size={22} />
        </div>
      ) : null}

    </div>
  );
}
