# GPX Plot Web

A single-page web app that plots GPX tracks on an interactive map and exports the result as an image. GPX files are read and processed in the browser and are not uploaded anywhere. Only the map tiles are loaded from external providers.

## Features

- Load one or more GPX files and draw them as tracks on a [Leaflet](https://leafletjs.com/) map
- Choose from five map styles and adjust the track opacity
- Show total distance and duration as overlays on the map
- Show an elevation profile when exactly one file is loaded
- Export the map with its overlays as PNG or JPEG at 1x, 2x or 3x resolution

The user interface is in German.

## Getting started

### With Nix

The flake provides everything needed, including Node.js and, on Linux, Chromium for the tests.

```sh
nix run                # build and serve the production site on http://localhost:4200
nix run . -- 8080      # same, on another port
nix build              # write the static site to ./result
nix flake check        # production build and unit tests (Linux for the tests)
nix develop            # development shell
```

Inside the development shell, install the dependencies once with `npm ci` and then use the npm commands below.

### Without Nix

You need Node.js `^22.22.3`, `^24.15.0` or `>=26.0.0`. The unit tests also need Chrome or Chromium; if the browser isn't found automatically, point `CHROME_BIN` at it.

```sh
npm ci
npm start
```

The dev server runs on <http://localhost:4200/> and reloads when source files change.

## Commands

| Command | Description |
| --- | --- |
| `npm start` | Start the dev server |
| `npm run build` | Create a production build in `dist/gpx-plot/browser` |
| `npm run watch` | Rebuild on change with the development configuration |
| `npm test` | Run the unit tests in watch mode with Karma and Jasmine |
| `npm test -- --watch=false --browsers=ChromeHeadless` | Run the unit tests once, headless |

## Deployment

The build output is a static site. Serve the contents of `dist/gpx-plot/browser` (or `./result` from `nix build`) with any web server.

## Project layout

| Path | Contents |
| --- | --- |
| `src/app/map/` | `MapComponent`, which holds the app's logic: GPX parsing, statistics, the elevation profile and image export |
| `src/app/app.module.ts` | Root module |
| `flake.nix` | Nix package, app, development shell and checks |

The app is built with Angular 22, Leaflet through `@bluehalo/ngx-leaflet`, `@tmcw/togeojson` for GPX parsing and `html-to-image` for the export.

## Maintenance

### Updating dependencies

`flake.nix` pins a hash of the npm dependencies, so it must be updated whenever `package-lock.json` changes:

1. Set `npmDepsHash` in `flake.nix` to `pkgs.lib.fakeHash`.
2. Run `nix build`.
3. Copy the hash from the error message into `npmDepsHash`.

### Version constraints

- **TypeScript** stays on 6.0 because Angular 22 requires `>=6.0 <6.1`.
- **`jasmine-core`** stays on 6.x because the `zone.js` test patches fail on 7.x.

### New files and Nix

Nix only sees files known to Git, so run `git add` on new files before using the flake.

## Known issues

- The **Dunkel** map style shows "API KEY REQUIRED" watermarks because the CARTO tile URL now requires an API key.
- The map starts with the light style while the style selector shows **Dunkel**.
- At 2x resolution, exports occasionally contain lighter tiles. This is most visible on the dark style.

## To Do

- [ ] add 3d map (mapbox)
