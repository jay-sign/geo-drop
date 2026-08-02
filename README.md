# Geo Drop

## Run locally

```sh
git clone <your-repo-url>
cd <repo-name>
npm i
npm run dev      # http://localhost:8080
```

- Node 20+ (Node 22 recommended). npm, pnpm, yarn or bun all work.
- No API keys and no `.env` file needed — Street View data is proxied by the app's own
  server routes (`/api/public/sv/pano`, `/api/public/sv/tile`), so the dev/preview server
  must be running (a purely static build won't work).
- Styling is classic **Tailwind CSS v3** (`tailwind.config.ts` + `postcss.config.js`) —
  pure JS, no native binaries, so CSS compiles the same on every machine.
- Production check: `npm run build` then `npm run preview`.



# Build a GeoGuessr Clone — Full Technical Prompt

## App Concept

Build a geography guessing game. The player is dropped into a random Google Street View panorama somewhere in the world. They can look around in full 360°, move along roads, and then place a pin on a world map to guess their location. The game scores them based on distance accuracy. A full game consists of multiple rounds (3, 5, or 10).

### Core Features

- Home screen with round selection

- Full 360° interactive Street View panorama viewer (custom-built, NOT using Google Maps JS SDK)

- Clickable navigation to walk down streets

- A minimap to place guesses

- Per-round result screen showing score, distance, and a map comparing guess vs. actual location

- End-of-game summary with total score and per-round breakdown

- Scoring formula: `score = round(5000 * exp(-distanceKm / 1492.7))` — max 5,000 per round

### Tech Stack

- **No Google Maps API key required** — everything goes through a backend proxy

---

## Why a Backend Proxy is Required

Google Street View's internal APIs check the HTTP `Referer` header. Browsers cannot forge this header from client-side JavaScript. The backend proxy makes server-to-server requests to bypass this.

All requests to Google endpoints MUST include these headers:

```

Referer: https://www.geoguessr.com/

User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36

```

---

## Google Internal APIs — Complete Verified Reference

All response formats below have been verified against live API responses.

### JSONP Response Format

All `GeoPhotoService` endpoints return JSONP. The raw response looks like:

```

/**/_cb && _cb( <JSON_PAYLOAD> )

```

**Parsing:**

```javascript

function parseJsonp(text) {

  const open = text.indexOf('(');

  const close = text.lastIndexOf(')');

  return JSON.parse(text.substring(open + 1, close).trim());

}

```

Do NOT use regex. The `/**/` prefix and `_cb && _cb(` wrapper vary slightly — always use `indexOf`/`lastIndexOf` on parentheses.

---

### API 1: Find Nearest Panorama (SingleImageSearch)

Given a lat/lng coordinate, find the nearest Street View panorama.

**URL:**

```

https://maps.googleapis.com/maps/api/js/GeoPhotoService.SingleImageSearch?pb=!1m5!1sapiv3!5sUS!11m2!1m1!1b0!2m4!1m2!3d{LAT}!4d{LNG}!2d50!3m20!1m1!3b1!2m2!1sen!2sUS!9m1!1e2!11m12!1m3!1e2!2b1!3e2!1m3!1e3!2b1!3e2!1m3!1e10!2b1!3e2!4m6!1e1!1e2!1e3!1e4!1e8!1e6&callback=_cb

```

Replace `{LAT}` and `{LNG}` with coordinates. The `!2d50` is the search radius in meters.

#### Success Response (parsed JSON)

Top-level is an array. `data[1]` contains the panorama info.

```

data[1][1][1]          → Panorama ID (string), e.g. "IbUm5uP_Ccl4YeLaUgvrgg"

data[1][5][0][1][0][2] → Exact latitude (number), e.g. 48.85844810216955

data[1][5][0][1][0][3] → Exact longitude (number), e.g. 2.29447561511235

```

Additional data available in the same response:

```

data[1][2]   → Tile/image dimensions info (see Tile Dimensions section below)

data[1][4]   → Copyright info, e.g. [[["© 2026 Google"]]]

data[1][6]   → Capture metadata, e.g. [3,4,1,null,null,[null,null,"launch",[6]],null,[2026,4]]

                Last element [2026,4] = capture date (year, month)

```

#### No Coverage Response

When no Street View exists near the coordinates:

```json

[[5,"generic","Search returned no images."]]

```

The array has only 1 element. `data[1]` is `undefined` (not null).

**Detection:** Check `data.length < 2 || data[1] === undefined` OR check `data[0][0] === 5`.

---

### API 2: Get Panorama Metadata & Navigation Links (GetMetadata)

Given a panorama ID, get its coordinates and connected road links.

**URL:**

```

https://maps.googleapis.com/maps/api/js/GeoPhotoService.GetMetadata?pb=!1m4!1sapiv3!11m2!1m1!1b0!2m2!1sen!2sUS!3m3!1m2!1e2!2s{PANO_ID}!4m61!1e1!1e2!1e3!1e4!1e5!1e6!1e8!1e12!1e17!2m1!1e1!4m1!1i48!5m1!1e1!5m1!1e2!6m1!1e1!6m1!1e2!9m36!1m3!1e2!2b1!3e2!1m3!1e2!2b0!3e3!1m3!1e3!2b1!3e2!1m3!1e3!2b0!3e3!1m3!1e8!2b0!3e3!1m3!1e1!2b0!3e3!1m3!1e4!2b0!3e3!1m3!1e10!2b1!3e2!1m3!1e10!2b0!3e3!11m2!3m1!4b1&callback=_cb

```

#### Parsed Response Structure

Top-level: `data[0]` = status, `data[1]` = array with one element `data[1][0]` which is an array of length ~20.

**Coordinates:**

```

data[1][0][5][0][1][0][2] → Latitude (number)

data[1][0][5][0][1][0][3] → Longitude (number)

```

**Country code (ISO):**

```

data[1][0][5][0][1][4] → Country code string, e.g. "US"

```

**Navigation links:**

```

data[1][0][5][0][3][0] → Array of connected panorama entries

```

#### Link Entry Format

Each entry in the links array:

```

entry[0][1]       → Linked panorama ID (string)

entry[2][0][2]    → Linked pano latitude (number)

entry[2][0][3]    → Linked pano longitude (number)

entry[2][2][0]    → Heading toward this link in degrees (number, 0-360 compass bearing)

entry[3]          → Street info object OR null/undefined

```

**Street name** (when `entry[3]` is not null):

```

entry[3][2][0][0] → Street name string, e.g. "W 34th St."

entry[3][2][0][1] → Language code, e.g. "en"

```

Many entries have `entry[3]` as null/undefined (no street name). The self-reference entry (entry 0) typically has no `entry[3]`.

**Verified example link entry (NYC):**

```json

[

  [2, "gbXxc0l-GFJXjzcD0K2a9w"],

  null,

  [

    [null, null, 40.74883, -73.98544],

    [16.80, null, -15.84],

    [119.04, 89.68, 0.11]

  ],

  [null, null, [["W 34th St.", "en"]]]

]

```

#### Critical Link Gotchas

1. **Entry 0 is the current panorama itself** — always skip entries where `entry[0][1] === currentPanoId`

2. **Many near-duplicate headings** — a single location can return 10-30+ entries. Many share headings within a few degrees. You MUST deduplicate: keep only one link per ~30° heading sector to get clean navigation (typically 2-6 clean links per location)

3. **Some entries have only 3 elements** (no `entry[3]`) — always check length or use optional chaining

#### Other Metadata Fields

```

data[1][0][2]    → Tile dimension info (see below)

data[1][0][5][0][6] → Road bearings, e.g. [[2,[null,null,null,119.05]],[1,[null,null,null,299.01]]]

                      Each sub-entry is a road direction in degrees

data[1][0][5][0][8] → Historical imagery dates array (NOT navigation links!)

                      e.g. [[36,[2024,9],null,null,null,2],[37,[2023,5],null,null,null,2],...]

                      Each entry: [index, [year, month], ...]

data[1][0][6]    → Capture info, e.g. [3,4,1,null,null,[null,null,"launch",[6]],null,[2026,4]]

                   Last element = [year, month] of capture

```

---

### API 3: Panorama Image Tiles

Street View panoramas are equirectangular images split into a grid of 512×512 JPEG tiles.

**Tile grid by zoom level:**

| Zoom | Columns | Rows | Total Tiles | Stitched Resolution |

|------|---------|------|-------------|---------------------|

| 1 | 2 | 1 | 2 | 1024 × 512 |

| 2 | 4 | 2 | 8 | 2048 × 1024 |

| 3 | 8 | 4 | 32 | 4096 × 2048 |

| 4 | 16 | 8 | 128 | 8192 × 4096 |

| 5 | 32 | 16 | 512 | 16384 × 8192 |

**Formula:** `cols = 2^zoom`, `rows = 2^(zoom-1)`

**Tile URL:**

```

https://streetviewpixels-pa.googleapis.com/v1/tile?cb_client=apiv3&panoid={PANO_ID}&output=tile&x={X}&y={Y}&zoom={ZOOM}&nbt=1&fover=2

```

- `{PANO_ID}`: panorama ID string

- `{X}`: tile column (0 to cols-1, left to right)

- `{Y}`: tile row (0 to rows-1, top to bottom)

- `{ZOOM}`: zoom level (1-5)

**Response:** Raw JPEG binary. Content-Type: `image/jpeg`. Typical tile sizes: 4-57 KB each.

**Out-of-bounds tiles** (x >= cols or y >= rows) return HTTP 400 with `application/json` body.

**Tile dimension data** is also available in both API responses at:

```

data[1][2] (SingleImageSearch) or data[1][0][2] (GetMetadata)

```

Format: `[2, 2, [maxWidth, maxHeight], [[[tileW, tileH]], ...per zoom level], [512, 512]]`

Example: `[2, 2, [8192,16384], [[[[256,512]],[[512,1024]],[[1024,2048]],[[2048,4096]],[[4096,8192]],[[8192,16384]]]], [512,512]]`

This tells you the max resolution is 16384×8192, tiles are 512×512, and lists the stitched size per zoom level.

When tiles are stitched together left-to-right, top-to-bottom, they form a standard **equirectangular projection** — a 360° horizontal × 180° vertical view.

---

## Locations Database

A curated list of worldwide coordinates with known Street View coverage:

```javascript

[

  { lat: 48.858844, lng: 2.294351, country: 'France', continent: 'Europe' },

  { lat: 35.6762, lng: 139.6503, country: 'Japan', continent: 'Asia' },

  { lat: -33.8688, lng: 151.2093, country: 'Australia', continent: 'Oceania' },

  { lat: 40.748817, lng: -73.985428, country: 'USA', continent: 'North America' },

  // ... 100+ locations across all continents

]

```

Include diverse coverage: urban streets, rural roads, scenic highways. Not every coordinate will have Street View — the SingleImageSearch API returns "no images" for uncovered areas, so handle that gracefully and retry with a different location.

---

## Scoring

```

score = round(5000 × e^(-distanceKm / 1492.7))

```

Distance calculated using **Haversine formula** (great-circle distance, Earth radius = 6,371 km).

---

## Key Gotchas (Verified Through Testing)

1. **JSONP format**: Response is wrapped as `/**/_cb && _cb( <JSON> )`. Parse by extracting between first `(` and last `)`. Do NOT use regex.

2. **No-coverage response**: Returns `[[5,"generic","Search returned no images."]]` — a single-element array. `data[1]` will be `undefined`, NOT `null`. Always check `data.length >= 2 && data[1] !== undefined` before accessing pano data.

3. **Link deduplication is critical**: Without it you get 10-30+ overlapping navigation points. Skip self-references (`entry[0][1] === currentPanoId`) and cluster by heading (keep one per ~30° sector). Entry 0 in the links array is almost always the current panorama itself.

4. **Street names are optional**: Many link entries have `entry[3]` as null/undefined (only 3 elements in the array). Some entries DO have street names at `entry[3][2][0][0]`. Always use optional chaining.

5. **`data[1][0][5][0][8]` is NOT alternate links**: This array contains historical imagery dates `[index, [year, month], ...]`, not navigation data. Do not use it for link extraction.

6. **Tile failures can happen**: Some specific tiles within the valid grid may return HTTP 400. Always serve a fallback (tiny blank JPEG or transparent pixel) to prevent broken rendering. Most tiles work fine — failures are rare and pano-specific.

7. **Cache tiles aggressively**: Same panoId always returns the same tiles. Cache both server-side (proxy Buffer cache) and client-side (Image object cache). Use LRU eviction at ~800 entries to prevent memory bloat.

8. **The equirectangular image** formed by stitching tiles is a standard 360° photography format. Many libraries exist for rendering it as an interactive panorama.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://geo-drop.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/ecf98b96-240d-43c8-824e-44551a91e284).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
