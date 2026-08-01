import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { ChevronLeft, ChevronRight, Loader2, MoveUp } from "lucide-react";
import type { PanoData, PanoLink } from "@/lib/streetview-types";

type Props = {
  pano: PanoData;
  onNavigate: (link: PanoLink) => Promise<boolean>;
};

/** Lowest level used while building a transition behind the retained old frame. */
const BASE_ZOOM = 1;
/** Highest level we are willing to assemble (6656x3328). */
const MAX_ZOOM = 4;
/** A road must be this close to screen centre before forward movement can select it. */
const FORWARD_CONE = 24;
const ARROW_VISIBILITY = 82;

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
  const materialRef = useRef<THREE.ShaderMaterial | null>(null);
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
  const [sharpening, setSharpening] = useState(false);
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
      antialias: false,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    rendererRef.current = renderer;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const screenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const camera = new THREE.PerspectiveCamera(75, mount.clientWidth / mount.clientHeight, 1, 1100);
    cameraRef.current = camera;

    const emptyTexture = new THREE.DataTexture(
      new Uint8Array([15, 23, 32, 255]),
      1,
      1,
      THREE.RGBAFormat,
    );
    emptyTexture.colorSpace = THREE.SRGBColorSpace;
    emptyTexture.needsUpdate = true;

    // Render the equirectangular image directly from the view ray. A sphere mesh has
    // a duplicated UV edge and triangles that converge at its poles; both can expose
    // a visible cut or make a wide view read as two joined images. This full-screen
    // projection has no geometry seam at all and follows Google's pano-yaw model:
    // the horizontal centre of the source image is `centerHeading`.
    const material = new THREE.ShaderMaterial({
      uniforms: {
        panoMap: { value: emptyTexture as THREE.Texture },
        headingCenter: { value: 0 },
        yaw: { value: 0 },
        pitch: { value: 0 },
        horizontalFov: { value: Math.PI / 2 },
        viewportAspect: { value: mount.clientWidth / Math.max(1, mount.clientHeight) },
      },
      vertexShader: `
        varying vec2 screenUv;
        void main() {
          screenUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D panoMap;
        uniform float headingCenter;
        uniform float yaw;
        uniform float pitch;
        uniform float horizontalFov;
        uniform float viewportAspect;
        varying vec2 screenUv;

        const float PI = 3.141592653589793;
        const float TAU = 6.283185307179586;

        void main() {
          float halfWidth = tan(horizontalFov * 0.5);
          float halfHeight = halfWidth / viewportAspect;
          vec2 plane = (screenUv * 2.0 - 1.0) * vec2(halfWidth, halfHeight);

          float sy = sin(yaw);
          float cy = cos(yaw);
          float sp = sin(pitch);
          float cp = cos(pitch);
          vec3 forward = vec3(sy * cp, sp, -cy * cp);
          vec3 right = vec3(cy, 0.0, sy);
          vec3 up = vec3(-sy * sp, cp, cy * sp);
          vec3 ray = normalize(forward + plane.x * right + plane.y * up);

          float heading = atan(ray.x, -ray.z);
          float u = fract(0.5 + (heading - headingCenter) / TAU);
          // Canvas pixel row zero is the panorama's zenith. With flipY disabled,
          // WebGL addresses that row at v=0, so a positive world ray maps downward
          // in texture coordinates after upload.
          float v = 0.5 + asin(clamp(ray.y, -1.0, 1.0)) / PI;
          gl_FragColor = texture2D(panoMap, vec2(u, v));
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    materialRef.current = material;
    const geometry = new THREE.PlaneGeometry(2, 2);
    scene.add(new THREE.Mesh(geometry, material));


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

      const yawRad = (y * Math.PI) / 180;
      const pitchRad = (p * Math.PI) / 180;
      camera.lookAt(
        500 * Math.cos(pitchRad) * Math.sin(yawRad),
        500 * Math.sin(pitchRad),
        -500 * Math.cos(pitchRad) * Math.cos(yawRad),
      );
      material.uniforms["yaw"]!.value = yawRad;
      material.uniforms["pitch"]!.value = pitchRad;
      material.uniforms["horizontalFov"]!.value = (f * Math.PI) / 180;
      renderer.render(scene, screenCamera);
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
      const clickedHeading = ((Math.atan2(direction.x, -direction.z) * 180) / Math.PI + 360) % 360;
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
      material.uniforms["viewportAspect"]!.value = camera.aspect;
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

      const displayedTexture = material.uniforms["panoMap"]!.value as THREE.Texture | undefined;
      displayedTexture?.dispose();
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


    const material = materialRef.current;
    if (material) material.uniforms["headingCenter"]!.value = (pano.centerHeading * Math.PI) / 180;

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
            // Google pads the last row/column; copy only the real pixels.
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
      // Shader UVs already use the source panorama's top-to-bottom convention.
      texture.flipY = false;
      texture.wrapS = THREE.RepeatWrapping;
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
      const activeMaterial = materialRef.current;
      if (!texture || cancelled || !activeMaterial) {
        texture?.dispose();
        return;
      }
      const previous = activeMaterial.uniforms["panoMap"]!.value as THREE.Texture | undefined;
      activeMaterial.uniforms["panoMap"]!.value = texture;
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
      setSharpening(false);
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
        setSharpening(true);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const currentTexture = materialRef.current?.uniforms["panoMap"]?.value as THREE.Texture | undefined;
        const currentImage = currentTexture?.image;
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
        texture.flipY = false;
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.generateMipmaps = true;
        texture.anisotropy = rendererRef.current?.capabilities.getMaxAnisotropy() ?? 1;
        texture.needsUpdate = true;
        const previousTexture = material.uniforms["panoMap"]!.value as THREE.Texture | undefined;
        material.uniforms["panoMap"]!.value = texture;
        loadedRef.current = { panoId: pano.panoId, zoom: needed };
        previousTexture?.dispose();
        setSharpening(false);
      })();
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fov, pano]);

  // Place arrows with the real perspective projection so they sit exactly on the road
  // they lead down, instead of drifting as you turn. `fov` is the HORIZONTAL field of
  // view (Street View's model): the vertical one follows from the viewport aspect.
  const hFovRad = (fov * Math.PI) / 180;
  const vFovRad = 2 * Math.atan(Math.tan(hFovRad / 2) / aspect);
  const halfPlane = Math.tan(hFovRad / 2);
  const pitchRad = (pitch * Math.PI) / 180;
  const horizonTop = 50 + (Math.tan(pitchRad) / Math.tan(vFovRad / 2)) * 50;

  const projectedLinks = pano.links.map((link) => {
    const delta = ((link.heading - yaw + 540) % 360) - 180;
    return { link, delta };
  });
  const selectedRoute = projectedLinks
    .filter(({ delta }) => Math.abs(delta) <= FORWARD_CONE)
    .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))[0];
  const arrows = !navigationPending && displayedPanoId === pano.panoId ? projectedLinks
    .map((link) => {
      return {
        link: link.link,
        delta: link.delta,
        x: Math.tan((link.delta * Math.PI) / 180) / (Math.cos(pitchRad) * halfPlane),
        depth: Math.max(0, Math.min(1, (link.link.distanceMeters - 3) / 32)),
      };
    })
    .filter((a) => Math.abs(a.delta) < ARROW_VISIBILITY && Math.abs(a.x) <= 0.92) : [];
  const leftLink = projectedLinks
    .filter(({ delta }) => delta < -45)
    .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))[0];
  const rightLink = projectedLinks
    .filter(({ delta }) => delta > 45)
    .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta))[0];

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface-deep">
      <div ref={mountRef} className="h-full w-full" />




      {arrows.map(({ link, x, depth }) => (
        <button
          key={link.panoId}
          onClick={() => move(link)}
          className="group absolute z-10 -translate-x-1/2 -translate-y-1/2 border-0 bg-transparent p-2 transition-transform hover:scale-110"
          style={{
            left: `${50 + x * 50}%`,
            top: `${Math.max(10, Math.min(90, horizonTop + 15 - depth * 6))}%`,
          }}

          title={link.street ?? "Move here"}
          aria-label={link.street ? `Move along ${link.street}` : "Move here"}
        >
          <span className={`flex h-12 w-20 items-center justify-center rounded-[50%] border shadow-hud backdrop-blur-[2px] transition group-hover:bg-hud/70 ${selectedRoute?.link.panoId === link.panoId ? "border-primary bg-hud/70 ring-2 ring-primary/40" : "border-hud-foreground/70 bg-hud/35"}`}>
            <MoveUp className="h-8 w-8 stroke-[2.5] text-hud-foreground drop-shadow-lg" />
          </span>
          {link.street ? (
            <span className="pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded bg-hud/80 px-2 py-0.5 text-[11px] text-hud-foreground opacity-0 backdrop-blur transition-opacity group-hover:opacity-100">
              {link.street}
            </span>
          ) : null}
        </button>
      ))}

      {!navigationPending && displayedPanoId === pano.panoId && selectedRoute ? (
        <button
          onClick={() => move(selectedRoute.link)}
          className="absolute bottom-6 left-1/2 z-20 flex min-w-44 -translate-x-1/2 items-center justify-center gap-3 rounded-full border border-primary/70 bg-hud/85 px-5 py-3 text-left text-hud-foreground shadow-hud backdrop-blur-md transition hover:bg-hud"
          aria-label={selectedRoute.link.street ? `Move forward along ${selectedRoute.link.street}` : "Move forward"}
        >
          <MoveUp className="h-5 w-5 shrink-0 text-primary" />
          <span>
            <span className="block text-xs font-semibold">Move forward</span>
            <span className="block text-[10px] text-muted-foreground">
              {selectedRoute.link.street ? `${selectedRoute.link.street} · ` : ""}{Math.round(selectedRoute.link.distanceMeters)} m
            </span>
          </span>
        </button>
      ) : null}

      {!navigationPending && displayedPanoId === pano.panoId && arrows.length === 0 && pano.links.length === 0 ? (
        <div className="pointer-events-none absolute bottom-10 left-1/2 -translate-x-1/2 rounded-full border border-hud-border bg-hud/75 px-4 py-2 text-xs text-hud-foreground shadow-hud backdrop-blur-md">
          Street View coverage ends here
        </div>
      ) : null}

      {!navigationPending && displayedPanoId === pano.panoId && leftLink && !arrows.some(({ link }) => link.panoId === leftLink.link.panoId) ? (
        <button onClick={() => { yawTargetRef.current = leftLink.link.heading; }} aria-label="Turn left to available road" className="absolute left-3 top-1/2 z-10 -translate-y-1/2 rounded-full border border-hud-border bg-hud/65 p-2 text-hud-foreground shadow-hud backdrop-blur-md transition hover:bg-hud/90">
          <ChevronLeft className="h-6 w-6" />
        </button>
      ) : null}
      {!navigationPending && displayedPanoId === pano.panoId && rightLink && !arrows.some(({ link }) => link.panoId === rightLink.link.panoId) ? (
        <button onClick={() => { yawTargetRef.current = rightLink.link.heading; }} aria-label="Turn right to available road" className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-full border border-hud-border bg-hud/65 p-2 text-hud-foreground shadow-hud backdrop-blur-md transition hover:bg-hud/90">
          <ChevronRight className="h-6 w-6" />
        </button>
      ) : null}

      {navigationNotice ? (
        <div className="pointer-events-none absolute bottom-10 left-1/2 z-20 -translate-x-1/2 rounded-full border border-hud-border bg-hud/85 px-4 py-2 text-xs text-hud-foreground shadow-hud backdrop-blur-md">
          {navigationNotice}
        </div>
      ) : null}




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
