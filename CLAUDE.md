# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```sh
npm start                # dev server on http://localhost:4200
npm run build            # production build in dist/gpx-plot/browser
npm test -- --watch=false --browsers=ChromeHeadless                                       # all tests, once
npm test -- --watch=false --browsers=ChromeHeadless --include='src/app/map/map3d.spec.ts' # one spec file
nix flake check          # production build and unit tests in the Nix sandbox
```

- Tests use Karma and Jasmine and need Chrome or Chromium. There is no `karma.conf.js`; `@angular/build:karma` uses its defaults. Set `CHROME_BIN` if the browser isn't found (for example `CHROME_BIN=$(which chromium)`). `nix develop` sets it on Linux.
- No linter or formatter is configured.

## Architecture

This is a client-only Angular 22 app without a backend. It uses an NgModule rather than standalone bootstrapping, and `MapComponent` is declared with `standalone: false`. `AppComponent` only renders `<app-map>`, and the route table is empty. All visible text is in German, so new UI strings and messages must be too.

`src/app/map/map.component.ts` holds most of the logic: GPX parsing, statistics, trimming, the elevation profile (drawn on a canvas) and image export. Pure helpers are in sibling files: `elevation-axis.ts` for axis ticks and the distance scale, `gpx-track.ts` for reading a track from the GeoJSON, and `geocoding.ts` for Nominatim search.

### 2D and 3D maps

- **Both maps stay alive once created.** The template stacks the Leaflet and MapLibre containers and toggles `visibility`, so don't put either container behind an `@if`.
- **`MapComponent` is the source of truth.** Every change to tracks, trim or opacity must reach both the Leaflet polyline and `this.map3d?`, which is `undefined` until 3D is first opened. `setMapMode` syncs the view when switching.
- **Zoom levels differ by one.** MapLibre's zoom is Leaflet's zoom minus 1, and `setMapMode` converts between them.
- **MapLibre is lazy-loaded.** `map.component.ts` may only use `import type` from `map3d.ts`, and it loads the module with a dynamic `import()`. A normal import would pull MapLibre into the initial bundle, which has a production budget (error at 1 MB). `maplibre-gl.css` is built as a non-injected bundle and added with a `<link>` at runtime, and `angular.json` copies the MapLibre worker to the site root.

### 3D tracks

- **Everything added in `addOverlays()` is lost on a style change.** `setStyle()` drops terrain, sky, hillshade and track layers, so `addOverlays()` runs again on each `style.load`. Anything new added to the map belongs there, and `Map3d` must keep the state needed to rebuild it.
- **Tracks render in one of two ways.** `splitTracksByHeight` decides which. Tracks are draped on the terrain by a MapLibre line layer, unless "use track height" is on and every point has a height. Those tracks go to `ElevatedTrackLayer`, a custom WebGL2 layer, because MapLibre line layers always lie on the terrain.
- **`ElevatedTrackLayer` must match MapLibre's rendering.** Heights are multiplied by `TERRAIN_EXAGGERATION` to match the terrain, positions are relative to a per-line origin for 32-bit float precision, and colors are premultiplied for MapLibre's blend function. GL buffers may only be changed inside `render()`, not in `onAdd()`.

### Track data

- **Points are `[lng, lat, height?]`.** This is the GeoJSON order from `@tmcw/togeojson`, while Leaflet takes `[lat, lng]`.
- **Trimming never discards data.** `coords` always holds the full recording, and the selection is the inclusive index range `trimStart`..`trimEnd`. Anything that draws or measures the selection must slice by this range.
- **The profile's x-axis is distance, not point index.** Use `distanceFraction` and `pointAtFraction` to convert. The trim handles are therefore range inputs in km that snap to points, while the arrow keys step by point.
- **Hovering links the profile and the track both ways.** Both set `hoveredPoint`. `track-hover.ts` measures to the segments within `TRACK_HOVER_TOLERANCE`, by location for tracks on the ground and in screen pixels for elevated ones.
- **Each track has its own `color`,** always as `#rrggbb`. Colors reach MapLibre's line layer through a GeoJSON property and `ElevatedTrackLayer` through a vertex attribute.
- **`times` may not line up with `coords`.** togeojson skips points without a time, so check that the lengths match before indexing `times` by point. `elapsed` is `null` in that case.
- **Only one line per file is used.** `readFirstTrack` takes the first line in the GeoJSON and joins its segments, so a pause is drawn and measured as a straight line. Files without a line get a message in `fileErrors`.
- **The elevation profile needs exactly one visible track.** It is only shown when `singleFile` is set. A hidden track (`visible: false`) stays in `uploadedFiles`, but `getTracks3d` leaves it out and its polyline is off the 2D map.

### Image export

`saveMapImage` captures `#map-wrapper` with `html-to-image`, and its two modes work differently:

- **2D:** enlarges the containers by the pixel ratio, zooms in by `log2(ratio)`, waits for tiles, captures at ratio 1, then restores the view.
- **3D:** raises MapLibre's pixel ratio via `prepareExport`, waits for `idle`, and captures at the chosen ratio. This relies on `preserveDrawingBuffer: true`.

The profile canvas is drawn at `devicePixelRatio` on screen and at the export's ratio in a 3D image (`getProfileScale`), so anything drawn on it must use CSS pixels, never `canvas.width`.

`isExported` filters what appears in the image. Map controls are excluded, but attribution must stay because the map data licenses require it. `isExporting` also makes the profile draw only the selection, without the trim shading.

## Constraints

- **`flake.nix` pins `npmDepsHash`.** Whenever `package-lock.json` changes, set it to `pkgs.lib.fakeHash`, run `nix build`, and copy the hash from the error message.
- **Nix only sees files known to Git.** Run `git add` on new files before using the flake.
- **TypeScript stays on 6.0**, because Angular 22 requires `>=6.0 <6.1`.
- **`jasmine-core` stays on 6.x**, because the `zone.js` test patches fail on 7.x.
- **Nominatim's usage policy applies.** It allows one request per second and forbids searching while typing. `geocoding.ts` enforces the rate limit, so only call `searchLocations` on explicit user action.
- **No map service may need an API key.** The README lists the current data sources.
- **GPX data stays in the browser.** It must never be uploaded.

## Known issues

- The 2D **Dunkel** style shows "API KEY REQUIRED" watermarks because the CARTO tile URL now requires a key.
- `src/environments/environment.ts` isn't referenced anywhere in `src/app` or `src/main.ts`.
