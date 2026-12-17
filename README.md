# GPX Plot Web

Browser app that plots GPX tracks on a 2D or 3D map and exports the view as an image.
GPX files are processed locally in the browser and never uploaded. UI language: German.

![2D map with elevation profile](docs/screenshot-2d.png)
![3D map with terrain](docs/screenshot-3d.png)

## Features

- 2D map (Leaflet) and 3D terrain map (MapLibre) with rotate and tilt
- Multiple GPX files, per-track color and visibility
- Elevation profile with distance and time axes, trim a track by dragging
- Linked hover between profile and track
- 3D: draw tracks at recorded GPS height instead of on the terrain
- Location search (Nominatim)
- Export as PNG/JPEG at 1x–3x resolution, map credits included
- No API keys required

Try it with the demo track [`docs/zugspitze-demo.gpx`](docs/zugspitze-demo.gpx) (synthetic route, made-up times).

## Getting started

With Nix:

```sh
nix run              # build and serve on http://localhost:4200
nix build            # static site in ./result
nix flake check      # build + unit tests
nix develop          # dev shell (Node.js, Chromium for tests)
```

Without Nix (Node.js 22.22+, 24.15+ or 26+):

```sh
npm ci
npm start            # dev server on http://localhost:4200
npm run build        # static site in dist/gpx-plot/browser
npm test -- --watch=false --browsers=ChromeHeadless
```

To test on a phone, run `npm start -- --host 0.0.0.0` and open the printed network address.

## Tech stack

Angular 22, Leaflet (`@bluehalo/ngx-leaflet`), MapLibre GL JS (lazy-loaded), `@tmcw/togeojson`, `html-to-image`.

## Map data and terms

The app loads tiles directly from third-party services. Each layer shows the attribution its provider
requires, and exported images keep it. Check the providers' terms before hosting the app publicly.

| Data | Provider | License / terms |
| --- | --- | --- |
| Map "Hell" (2D) | [OpenStreetMap](https://www.openstreetmap.org/copyright) | ODbL, [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) (light use only) |
| Map "Straßen" (2D) | OSM Humanitarian style, hosted by [OpenStreetMap France](https://openstreetmap.fr/) | ODbL |
| Map "Satellit lite" (2D) | [OpenTopoMap](https://opentopomap.org/) | CC-BY-SA, data ODbL + SRTM |
| Light / dark map (3D) | [OpenFreeMap](https://openfreemap.org/) (OpenMapTiles) | ODbL, free to use |
| Terrain (3D) | [Mapterhorn](https://mapterhorn.com/attribution) | Open data, attribution required |
| Satellite imagery and labels | Esri World Imagery / Reference | Esri terms of use, "Powered by Esri" attribution |
| Location search | [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) | Max. 1 request/s, no search-as-you-type |

## Maintenance notes

- `flake.nix` pins `npmDepsHash`: after changing `package-lock.json`, set it to `pkgs.lib.fakeHash`, run `nix build` and copy the new hash.
- TypeScript stays on 6.0 (Angular 22) and `jasmine-core` on 6.x (`zone.js` test patches).
- Nix only sees files tracked by Git: `git add` new files before using the flake.
