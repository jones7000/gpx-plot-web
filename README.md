# GPX Plot Web

A single-page web app that plots GPX tracks on an interactive map and exports the result as an image. GPX files are read and processed in the browser and are not uploaded anywhere. Map tiles are loaded from external providers, and location searches are sent to Nominatim.

## Features

- Full-screen [Leaflet](https://leafletjs.com/) map with a collapsible control panel in the top left corner
- Switch between a 2D map and a 3D map with real terrain that you can pan, zoom, rotate and tilt
- In 3D, optionally draw tracks at the height recorded in the GPX file instead of on the terrain
- Search for a location by name
- Load one or more GPX files and draw them as tracks on the map
- Choose from five map styles in 2D and three in 3D, and adjust the track opacity
- Choose a color for each track, and hide or show each track
- Show an elevation profile with distance and time axes when exactly one track is visible, and cut the track down to a section by dragging the handles in the profile
- Hover over the elevation profile or the track to see the same position in both, and click the profile to center the map there
- Export the current map view with its overlays as PNG or JPEG at 1x, 2x or 3x the window size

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

### Testing on a phone

Your phone must be on the same network as your computer. Guest Wi-Fi networks often block this.

1. Start the dev server so that it accepts connections from the network. It prints the address to open under `Network:`.

   ```sh
   npm start -- --host 0.0.0.0
   ```

2. On NixOS, temporarily open port 4200 in the firewall. Replace `wlp2s0` with your network interface, which `ip route get 1.1.1.1` shows after `dev`.

   ```sh
   sudo iptables -I nixos-fw -i wlp2s0 -p tcp --dport 4200 -j nixos-fw-accept
   ```

   This applies to NixOS's default iptables firewall, not to `networking.nftables.enable = true`.

3. Open the `Network:` address on your phone, for example `http://192.168.130.184:4200/`.

4. When you're done, stop the dev server and close the port again:

   ```sh
   sudo iptables -D nixos-fw -i wlp2s0 -p tcp --dport 4200 -j nixos-fw-accept
   ```

If you forget to close the port, the rule stays active until the firewall is reloaded or the computer restarts. While it's open, anyone on the network can reach the dev server.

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
| `src/app/map/map3d.ts` | The 3D map, loaded only when 3D is first opened |
| `src/app/map/elevated-track-layer.ts` | WebGL layer of the 3D map that draws tracks at their recorded height |
| `src/app/app.module.ts` | Root module |
| `flake.nix` | Nix package, app, development shell and checks |

The app is built with Angular 22, Leaflet through `@bluehalo/ngx-leaflet` for 2D, MapLibre GL JS for 3D, `@tmcw/togeojson` for GPX parsing and `html-to-image` for the export.

## Map data

No service needs an API key.

| Data | Source | Used in |
| --- | --- | --- |
| Terrain | [Mapterhorn](https://mapterhorn.com/) | 3D |
| Light and dark vector maps | [OpenFreeMap](https://openfreemap.org/) | 3D |
| Satellite imagery | Esri World Imagery | 2D and 3D |
| Roads and labels on satellite imagery | Esri World Transportation, Esri World Boundaries and Places | 2D and 3D |
| Other maps | OpenStreetMap, OpenTopoMap, CARTO | 2D |
| Location search | [Nominatim](https://nominatim.org/) | 2D and 3D |

Check Esri's terms of use before publishing the app or images made with its layers, as its license for use outside Esri products is unclear.

The public Nominatim service allows one request per second for an app across all its users, and doesn't allow searching while typing. See its [usage policy](https://operations.osmfoundation.org/policies/nominatim/) before publishing the app with many users.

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

- In 2D, the **Dunkel** map style shows "API KEY REQUIRED" watermarks because the CARTO tile URL now requires an API key. The 3D style isn't affected.
