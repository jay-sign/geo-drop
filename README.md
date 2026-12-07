# Geo Drop

A geography guessing game. You get dropped into a real Google Street View
panorama somewhere on Earth, look around in full 360°, walk down the road, and
then say where you think you are — either by dropping a pin on a world map, or
by picking the right country out of four options.

The interesting part: **there is no Google Maps SDK and no API key anywhere in
this project.** The panorama viewer is built from scratch with Three.js, fed by
raw JPEG tiles that our own server fetches from Google's internal Street View
endpoints. Everything else — sampling random locations, scoring, the map — is
ours too.

---

## Table of contents

1. [Run it locally](#run-it-locally)
2. [Tech stack](#tech-stack)
3. [How the game works (product view)](#how-the-game-works-product-view)
4. [Architecture at a glance](#architecture-at-a-glance)
5. [The Street View proxy](#the-street-view-proxy--the-heart-of-the-project)
6. [The panorama viewer](#the-panorama-viewer)
7. [Picking random locations](#picking-random-locations)
8. [Scoring](#scoring)
9. [The world map](#the-world-map)
10. [Design system & styling](#design-system--styling)
11. [File map](#file-map)
12. [Gotchas & things that will bite you](#gotchas--things-that-will-bite-you)
13. [Common tasks](#common-tasks)

---

## Run it locally

```sh
git clone <your-repo-url>
cd geo-drop
npm install
npm run dev          # http://localhost:8080
```

Requirements and notes:

- **Node 20+** (Node 22 recommended). npm / pnpm / yarn / bun all work — the repo
  ships a `bun.lock`, but nothing depends on bun.
- **No `.env`, no API keys, no accounts.** Street View data is proxied through
  this app's own server routes. That also means a *purely static* build will not
  work — the server has to be running.
- **You need outbound internet from the dev server.** All panorama data comes
  from `maps.googleapis.com` and Google's Street View tile hosts at request
  time; map tiles come from CartoDB.

Scripts:

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server on port 8080, HMR on |
| `npm run build` | Production build (SSR + client bundles) |
| `npm run preview` | Serve the production build locally — always test here before shipping |
| `npm run lint` | ESLint (flat config, TS + react-hooks + prettier) |
| `npm run format` | Prettier over the repo |

Quick smoke test that the proxy is alive:

```sh
curl 'http://localhost:8080/api/public/sv/pano?lat=48.8584&lng=2.2945&radius=100'
```

You should get JSON with a `panoId`, `zoomSizes`, `centerHeading` and a `links`
array. If you get `no_coverage`, the coordinate genuinely has no Street View; if
you get a 502, Google rejected the request (see [Gotchas](#gotchas--things-that-will-bite-you)).

---

## Tech stack

| Layer | Choice | Why |
| --- | --- | --- |
| Framework | **TanStack Start v1** (React 19, file-based routing, SSR) | Gives us server routes in the same app as the UI, which is exactly what the proxy needs |
| Build | **Vite 7** | — |
| Runtime target | **Cloudflare Workers / edge** | So: web-standard `fetch`, no `child_process`, no native modules |
| Panorama | **Three.js** (`0.185`) | Custom equirectangular sphere viewer; deliberately *not* the Google Maps JS SDK |
| Map | **Leaflet** + CartoDB Voyager raster tiles | Light, no key, easy to style |
| Styling | **Tailwind CSS v3 (classic)** + CSS variables + shadcn/ui | Pure-JS toolchain, compiles identically on every machine |
| Validation | zod (available, used lightly) | — |
| State | Plain React state in one route component | The whole game is a single-screen state machine; a store would be overkill |

There is **no database, no auth, no backend service**. The only persistence is
`localStorage` (a list of recently visited coordinates so drops don't repeat).

---

## How the game works (product view)

Everything lives on one route, `/`, and moves through a five-state machine:

```text
home ──▶ loading ──▶ playing ──▶ round-result ──┬──▶ loading (next drop)
                                                 └──▶ summary ──▶ home
```

**Home** — choose a mode and how many drops (3 / 5 / 10 / custom).

Two modes:

- **Pin mode** — drop a pin on the world map. Scored 0–5,000 per drop by distance.
- **Country mode** — pick the right country from four options. Scored as a plain
  tally: `N correct out of M`, no points. (Deliberate: mixing a "3/5" mental model
  with a "14,320 points" one was confusing.)

**Playing** — the panorama fills the screen. HUD shows the drop counter and the
score/tally as two separate elements. On desktop the map is a small round
GTA-style minimap in the bottom-right that expands on hover; on mobile it's a
"tap to open" full sheet with an explicit lock-in button.

**Round result** — an overlay. Pin mode shows a hero map with your pin, the true
location, a dashed line between them, the distance, and a verdict band. Country
mode shows a cozy card: correct/incorrect chip, the answer's flag, and a row of
progress dots for the run.

**Summary** — total score (or `N of M correct`) plus a per-drop breakdown.

---

## Architecture at a glance

```text
Browser                                  Our server (edge)              Google
────────────────────────────────────     ─────────────────────────      ─────────────────
routes/index.tsx    game state machine
  │
  ├─ lib/drops.ts   sample a location
  │     └─ GET /api/public/sv/pano ────▶  streetview.server.ts ────▶ MapsJsInternalService
  │                                        findPanoByCoords            /SingleImageSearch
  │                                        getPanoMetadata             GeoPhotoService.GetMetadata
  │
  ├─ components/PanoViewer.tsx
  │     └─ GET /api/public/sv/tile ────▶  fetchTile (LRU cache) ──▶ streetviewpixels / cbk0
  │
  └─ components/WorldMap.tsx ──────────────────────────────────────▶ CartoDB tiles
```

Server code is only reachable through the two API routes. Both live under
`src/routes/api/public/` — that prefix bypasses site auth on published
deployments, which is what we want since they're read-only, unauthenticated
proxies. They import `streetview.server.ts` **dynamically inside the handler**
so the server-only module never leaks into the client bundle.

---

## The Street View proxy — the heart of the project

`src/lib/streetview.server.ts`

### Why a proxy at all

Google's internal Street View endpoints gate on the HTTP `Referer` header.
Browsers refuse to let JavaScript forge `Referer`, so the browser can never call
these endpoints directly. A server-to-server request can. Every outbound request
sends:

```
Referer: https://www.geoguessr.com/
User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) ... Chrome/122.0 Safari/537.36
```

### The three Google calls

**1. `MapsJsInternalService/SingleImageSearch` — "is there coverage near here?"**

Takes a lat/lng and a radius, returns the nearest panorama id plus its *exact*
coordinates. This is a `POST` to Google's `$rpc` endpoint with a JSON-encoded
protobuf body (`Content-Type: application/json+protobuf`). We request official
road imagery (type 2), since third-party photo spheres do not provide the road
graph needed for navigation. The retired JSONP `GeoPhotoService.SingleImageSearch`
endpoint must not be used; Google now returns a decommissioned error for it.

**2. `GeoPhotoService.GetMetadata` — everything about one panorama**

Deeply nested positional arrays with no field names, so the parsing is a wall of
index access. What we pull out:

| Field | Meaning |
| --- | --- |
| `lat` / `lng` | true position |
| `country` | Google's country string (fed to `resolveCountry`) |
| `tileSize` | usually 512 |
| `zoomSizes[]` | image `[width, height]` per zoom level — the tile pyramid |
| `centerHeading` | **critical**: the compass bearing of the horizontal centre of the tile set. Tile sets are *not* north-aligned. Without this the imagery and the navigation arrows point in different directions, so we return `null` rather than guess |
| `powerOfTwoPyramid` | see below |
| `links[]` | where you can walk to |

**`powerOfTwoPyramid`** — the tile endpoint has two layouts in the wild. Newer
captures serve a full padded `2^z × 2^(z-1)` grid; older ones stop at the
unpadded metadata width (`416 × 2^z`). Metadata doesn't tell you which, so we
*probe*: request the last column at zoom 3 and see whether an image comes back.
Get this wrong and you either crop the panorama or request tiles that 404 (the
"dark patch" / "repeated section" bugs from earlier iterations).

**`links` — the navigation graph.** This one is subtle. `GetMetadata` returns a
large *search* graph, not the small arrow set Street View actually shows, and its
orientation tuple describes the destination camera rather than a movement
direction. So `navigationLinks()`:

- prefers Google's official arrow indices (`node[5][0][6]`) when present,
- but always computes the **heading geographically** with `bearingBetween()` from
  current coords to target coords — coordinates are authoritative for where
  movement goes,
- drops sub-metre entries (alternate captures of the same spot),
- clamps to a local step envelope (`min(250m, max(60m, nearest × 3))`) so
  trekker/UGC links don't teleport you across a city,
- when there are no official links, falls back to nearest-per-direction with a
  22° angular separation, capped at 8 links.

**3. `streetviewpixels-pa.googleapis.com/v1/tile` — the actual JPEGs**

Requests use `cb_client=maps_sv.tactile` and Google Maps' `Origin` / `Referer`
headers. `cbk0.google.com/cbk` is an equivalent fallback when the primary host
is rejected. The last working source is preferred for subsequent tiles.

`fetchTile(panoId, x, y, zoom)` fetches and caches tiles in an in-memory LRU on
the server. The route validates every parameter (`panoId` regex, integer bounds,
`zoom ≤ 5`, `x ≤ 63`, `y ≤ 31`) before touching Google — it's a public
unauthenticated endpoint, so it must not be usable as an open proxy.

### The two API routes

`GET /api/public/sv/pano`
- `?panoId=<id>` → metadata for that panorama, **or**
- `?lat=&lng=&radius=` → snap to nearest panorama, then metadata
- `404 no_coverage` / `404 no_metadata` / `502` on Google errors
- cached 1 day

`GET /api/public/sv/tile?panoId=&x=&y=&zoom=` → JPEG bytes, cached 1 week immutable.

---

## The panorama viewer

`src/components/PanoViewer.tsx` (~700 lines — the densest file in the repo)

A hand-rolled equirectangular viewer. Mental model: one Three.js sphere with a
canvas texture, and a lot of machinery around keeping that texture sharp and
never showing a black frame.

**Persistent scene.** The `Scene`, `Camera`, `Renderer` and mesh are created once
and retained across panorama changes. Rebuilding them caused a black flash on
every move.

**Progressive, atomic loading.** Tiles for a level are drawn into an *off-screen*
canvas; only when the whole level is assembled is it swapped in. Never a
half-painted upgrade. Load order is base zoom (`BASE_ZOOM = 1`) first, then the
level that matches the screen.

**Adaptive zoom** (`zoomForView`) mirrors what Google itself does: the visible
slice of the panorama is `fov / 360` of its width, so the required source width is
`viewportWidth × dpr × (360 / fov) × 1.18`. The 1.18 is intentional oversampling —
an exact 1:1 match looks smeared. We assemble up to `MAX_ZOOM = 4` (8192×4096).

**North alignment.** The texture is offset horizontally by `centerHeading` so
that yaw 0 in our world equals true north. The mesh is flipped on X and rotated
by `π/2` to get the handedness right. There's also a `panoramaOffsetRef` that
pushes the UV seam behind the viewer so you never see the stitch. `softenWrapSeam`
feathers the vertical join.

**Movement.** Ground chevrons are projected onto the horizon with a
`THREE.Raycaster` so they sit on the road rather than floating. Click a chevron,
double-click the ground, or press `W`/`↑` to move; `A`/`D`/`←`/`→` nudge the view.
`linkToward(heading, cone)` picks the link nearest a heading within a cone
(`FORWARD_CONE = 24°`, tighter for clicks). If nothing is in the cone we explain
rather than silently doing nothing.

**Transitions.** Moving swaps immediately at base quality with a ~180 ms crossfade,
then upgrades. The current view direction is preserved across the move. If the
requested turn is more than ~10° there's an "aim gate": the camera finishes
rotating on the *current* panorama before the swap, so you never get spun around.

Tiles are also cached client-side (`imageCache`, 400 entries) and neighbours are
prefetched.

---

## Picking random locations

`src/lib/regions.ts` + `src/lib/drops.ts`

**Nothing is hand-picked.** There is no list of curated coordinates.

`regions.ts` defines ~90 weighted lat/lng boxes covering the world's land, where
`weight` roughly tracks how much drivable, Street-View-covered road the box holds.
Dense France comes up far more than the Sahara. `sampleCandidate()` picks a box by
weight and returns a uniformly random point inside it.

`drops.ts` turns candidates into playable drops:

- probes `BATCH = 10` candidates in parallel through `/api/public/sv/pano` with a
  50 km snap radius and a 9 s per-probe timeout,
- retries up to 12 rounds,
- rejects panoramas that are too close to one of the last 100 locations
  (`localStorage` key `geodrop:recent`, 100 km minimum separation) or already seen
  this game,
- keeps a "best near-miss" fallback so a stubborn run still produces a drop,
- resolves the country via `resolveCountry` and returns `{ pano, country, region }`.

The route component **prefetches the next drop while you're looking at the round
result** (`pendingRef`), which is why moving to the next drop feels instant. This
prefetch is also what fixed the old "Play doesn't work on the first click" bug.

---

## Scoring

`src/lib/geo.ts`

**Pin mode.** Great-circle distance via `haversineKm`, then a piecewise curve
interpolated *logarithmically* between anchors:

```text
0.15 km → 5000    200 km → 3600    5000 km →  700
   1 km → 4900    800 km → 2600   10000 km →  200
  10 km → 4600   2000 km → 1600   20000 km →    0
  50 km → 4200
```

Steep where precision is meaningful (street/city), gentle in the tail so a guess
on the right continent still earns something.

On top of that, **geographic credit floors**: right country → at least 3,000;
right continent → at least 1,200. `scoreGuess()` returns the final score plus the
raw distance component and which floor applied, so the result screen can explain
the number. It also returns a `band` (`pinpoint` / `street` / `city` / `country` /
`continent` / `far`) that drives the verdict copy via `BAND_LABEL`.

**Country mode** ignores all of the above and scores `1` for correct, `0`
otherwise; the HUD renders it as `correct / answered`.

Countries live in `src/lib/countries.ts` — a 240+ entry dataset of
`{ name, code, continent, lat, lng }` with helpers: `resolveCountry` (Google's
string → our record, falling back to nearest-centroid), `nearestCountry`,
`buildCountryOptions` (the answer plus three plausible distractors),
`countrySeparationKm`, and `flagUrl`.

---

## The world map

`src/components/WorldMap.tsx`

Leaflet, two modes:

- **`guess`** — click to place your pin.
- **`result`** — your pin, the true location (pulsing halo + a label chip with
  the place name), and a dashed polyline between them; `fitBounds` animates to
  frame both.

Details worth knowing:

- Tiles are **CartoDB Voyager** (colourful, not the dark theme) with a CSS
  saturation filter on top.
- No Leaflet zoom control — the `+`/`−` buttons were removed on purpose.
- `zoomSnap: 0.5` with a tuned `wheelPxPerZoomLevel` and `inertia` on. Leaflet's
  wheel curve makes a notch ≈0.01 levels when `zoomSnap` is 0, which felt broken;
  the half-level floor keeps a single gesture useful.
- A `ResizeObserver` calls `invalidateSize()` — without it the map renders only a
  strip when it animates open.
- Markers are `L.divIcon` with inline HTML (small dots, not teardrop pins).

Hover behaviour for the minimap lives in `routes/index.tsx`, not here: 90 ms open
delay, 450 ms close delay, plus a window-level `pointermove` safety net. The
hysteresis exists because a bare `pointerenter`/`pointerleave` pair makes the map
flicker when the cursor rides its edge — expanding moves the edge under the
cursor, which immediately fires the opposite event.

---

## Design system & styling

- **Classic Tailwind v3**: `tailwind.config.ts` + `postcss.config.js` +
  `src/styles.css`. Pure JS, no native binaries — this is why CSS builds the same
  on every machine (an earlier v4 setup broke local installs).
- All colours are **semantic CSS variables in oklch** declared in `styles.css`:
  `--background`, `--foreground`, `--primary`, `--accent`, `--hud`,
  `--surface-deep`, `--surface-raised`, `--success`, etc. Never hardcode
  `text-white` / `bg-[#...]` in a component.
- **Important detail:** the Tailwind config wraps every token in a `color-mix()`
  helper. Without it, opacity modifiers like `bg-hud/80` silently do nothing,
  because a bare `var(--x)` can't take Tailwind's alpha channel. `ring`, `border`
  and `outline` also have explicit defaults so they don't fall back to Tailwind's
  stock palette.
- Aesthetic direction: **cartographic / editorial**. Dark slate ground, amber
  primary, mint accent, hairline dividers, uppercase micro-labels with tabular
  numerals, graticule backdrops. Fonts are Bricolage Grotesque (display) and
  DM Sans (body), loaded via `<link>` in `__root.tsx` — *not* `@import` in CSS.
- `src/components/ui/*` is stock shadcn/ui. `src/components/Loader.tsx` has our
  own `Spinner`, `LoadingSurface` (main view) and `MapLoadingSurface` (a schematic
  map sheet with a light sweep) so the map and the panorama load differently.
- The game viewport is locked (`fixed inset-0 overflow-hidden`) with a safe
  scroll escape hatch for short screens.

---

## File map

```text
src/
  routes/
    __root.tsx                 shell, head metadata, fonts, error + 404 boundaries
    index.tsx                  THE GAME — state machine, HUD, Home, RoundResult, Summary
    api/public/sv/pano.ts      metadata / coverage lookup endpoint
    api/public/sv/tile.ts      JPEG tile endpoint (validates hard, it's public)
  components/
    PanoViewer.tsx             Three.js 360° viewer, tiles, navigation, transitions
    WorldMap.tsx               Leaflet map — guess + result modes
    Loader.tsx                 Spinner / LoadingSurface / MapLoadingSurface
    ui/                        shadcn/ui primitives
  lib/
    streetview.server.ts       SERVER ONLY — Google proxy, JSONP, link graph, tile cache
    streetview-types.ts        PanoData / PanoLink (shared client+server, no server code)
    drops.ts                   candidate probing, dedupe, recent-location memory
    regions.ts                 ~90 weighted land boxes
    countries.ts               240+ country dataset + resolution/options helpers
    geo.ts                     haversine, score curve, floors, bands, formatting
    utils.ts                   cn()
    error-capture.ts
    error-page.ts
    lovable-error-reporting.ts
  router.tsx  start.ts  server.ts  styles.css  routeTree.gen.ts (generated — never edit)
```

---

## Gotchas & things that will bite you

- **`*.server.ts` must never be imported statically from client code.** Both API
  routes use `await import("@/lib/streetview.server")` inside the handler. Shared
  types live in `streetview-types.ts` precisely so the client can type panorama
  data without pulling in the server module.
- **`routeTree.gen.ts` is generated.** Add a file under `src/routes/`, don't edit
  the tree.
- **Edge runtime.** Server code runs on Cloudflare workerd. No `child_process`,
  no `sharp`/`canvas`, no native addons, no runtime module resolution. If it
  works in dev but dies in `npm run preview`, that's usually why.
- **Google's endpoints are undocumented and unversioned.** They can change the
  request grammar or array shapes, or retire an endpoint entirely. Symptoms:
  `no_coverage` or `no_metadata` everywhere, or `getPanoMetadata` returning
  `null` because `centerHeading` is missing. Debug the lookup with the JSON POST
  body in `findPanoByCoords`; metadata still uses JSONP via `parseJsonp`.
- **`centerHeading` is load-bearing.** We refuse a panorama without it, on
  purpose: a wrong value makes the imagery and the arrows disagree, which is far
  more confusing than skipping the drop.
- **Drops are slow when a region is unlucky.** Each round probes 10 candidates;
  most of the world has no coverage. That's expected — the fallback and the
  prefetch hide most of it.
- **Tailwind opacity modifiers** depend on the `color-mix()` token helper. If you
  add a new colour token, add it through the same helper or `/50` suffixes will
  silently no-op.
- **`localStorage` key `geodrop:recent`** — clear it if you're testing repeat
  behaviour and keep landing far from where you expect.

---

## Common tasks

**Add a new sampling region** — append a box to `REGIONS` in `src/lib/regions.ts`
with an honest `weight` relative to its neighbours. Nothing else to touch.

**Retune scoring** — edit `CURVE`, `SAME_COUNTRY_FLOOR`, `SAME_CONTINENT_FLOOR`
in `src/lib/geo.ts`. Bands and result copy come from the same file.

**Change the map's look** — the tile URL and CSS filter are in
`src/components/WorldMap.tsx`; marker HTML is the `pin()` helper right above the
component.

**Change panorama sharpness** — `MAX_ZOOM` and the `1.18` oversample factor in
`zoomForView` (`PanoViewer.tsx`). Raising both costs bandwidth and tile requests.

**Add a game mode** — extend the `GameMode` union and the `RoundResult` type at
the top of `src/routes/index.tsx`, then handle it in the HUD, the submit handler,
`RoundResultOverlay`, and `Summary`.

**Debug the proxy** — hit the endpoints with `curl` directly (see
[Run it locally](#run-it-locally)); they're plain GETs with no auth.
