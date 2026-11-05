import { GeoJSONSource, LngLatBounds, Map as MapLibreMap, MapMouseEvent, NavigationControl, RasterSourceSpecification, setWorkerUrl, StyleSpecification } from 'maplibre-gl';
import { ElevatedTrackLayer, Track3d } from './elevated-track-layer';
import { closestOnLine, closestToLocation, TRACK_HOVER_TOLERANCE } from './track-hover';

export type { Track3d };

export type Map3dStyle = 'satellite' | 'light' | 'dark';
export interface Map3dView { lng: number; lat: number; zoom: number; }
/** [lng, lat] or [lng, lat, height in metres] for each point */
export type TrackCoordinates = number[][];

const TERRAIN_SOURCE = 'terrain';
const TRACK_SOURCE = 'tracks';
const TRACK_LAYER = 'tracks';
const MARKER_SOURCE = 'track-marker';
const MARKER_LAYER = 'track-marker';
const TERRAIN_EXAGGERATION = 1.5;
const IDLE_TIMEOUT_MS = 30000;
const MAX_FIT_ZOOM = 15;

// MapLibre looks for its worker next to its own code, which isn't where the dev server keeps it
setWorkerUrl(new URL('maplibre-gl-worker.mjs', document.baseURI).href);

function esriSource(service: string, attribution: string): RasterSourceSpecification {
  return {
    type: 'raster',
    tiles: [`https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`],
    tileSize: 256,
    maxzoom: 19,
    attribution
  };
}

const ESRI_REFERENCE_ATTRIBUTION = 'Esri, HERE, Garmin, &copy; OpenStreetMap Contributors';

/** Transparent layers on top of the satellite imagery, in this order */
const SATELLITE_LABEL_LAYERS: { [id: string]: string } = {
  'satellite-roads': 'Reference/World_Transportation',
  'satellite-places': 'Reference/World_Boundaries_and_Places'
};

const STYLES: { [key in Map3dStyle]: string | StyleSpecification } = {
  satellite: {
    version: 8,
    sources: { satellite: esriSource('World_Imagery', '&copy; Esri & Contributors') },
    layers: [{ id: 'satellite', type: 'raster', source: 'satellite' }]
  },
  light: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark'
};

export function tracksToGeoJson(tracks: Track3d[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: tracks.map(({ coordinates, color }) => ({
      type: 'Feature',
      properties: { color },
      geometry: { type: 'LineString', coordinates }
    }))
  };
}

/** Tracks can only be drawn at their recorded height if all of their points have one. */
export function splitTracksByHeight(tracks: Track3d[], useHeight: boolean): { draped: Track3d[], elevated: Track3d[] } {
  const elevated = useHeight ? tracks.filter(track => track.coordinates.every(point => point.length >= 3)) : [];
  return { draped: tracks.filter(track => !elevated.includes(track)), elevated };
}

/** A marker has to follow its track: at the recorded height if the track is elevated, otherwise on the terrain. */
export function isMarkerElevated(point: number[], tracks: Track3d[], useHeight: boolean): boolean {
  return point.length >= 3 && splitTracksByHeight(tracks, useHeight).elevated.length > 0;
}

/** The 3D map. It lives in its own file so that MapLibre is only loaded when 3D is first used. */
export class Map3d {
  private readonly map: MapLibreMap;
  private style: Map3dStyle;
  private tracks: Track3d[];
  private opacity: number;
  private useTrackHeight: boolean;
  private showLabels: boolean;
  private elevatedLayer?: ElevatedTrackLayer;
  private marker: number[] | null = null;
  private originalPixelRatio: number | null = null;

  constructor(container: HTMLElement, view: Map3dView, style: Map3dStyle, tracks: Track3d[], opacity: number, useTrackHeight: boolean, showLabels: boolean) {
    this.style = style;
    this.tracks = tracks;
    this.opacity = opacity;
    this.useTrackHeight = useTrackHeight;
    this.showLabels = showLabels;
    this.map = new MapLibreMap({
      container,
      style: STYLES[style],
      center: [view.lng, view.lat],
      zoom: view.zoom,
      pitch: 60,
      maxPitch: 85,
      attributionControl: { compact: false },
      // The export reads the canvas, which WebGL would otherwise clear after each frame
      canvasContextAttributes: { preserveDrawingBuffer: true }
    });
    this.map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    this.map.addControl(new NavigationControl({ showZoom: false, visualizePitch: true }), 'top-right');
    // Fires again after each setStyle(), which drops everything added here
    this.map.on('style.load', () => this.addOverlays());
  }

  /** Reports the point of the only track that the pointer is at, as an index into its coordinates */
  onTrackHover(callback: (index: number | null) => void) {
    this.map.on('mousemove', event => {
      if (!this.map.isMoving()) callback(this.findTrackPoint(event));
    });
    this.map.on('mouseout', () => callback(null));
  }

  private findTrackPoint(event: MapMouseEvent): number | null {
    if (this.tracks.length !== 1) return null;
    const { coordinates } = this.tracks[0];
    const { x, y } = event.point;

    // The ground under the pointer says nothing about a line above it, so that has to be measured on the screen
    if (splitTracksByHeight(this.tracks, this.useTrackHeight).elevated.length > 0) {
      const project = this.elevatedLayer?.createProjector();
      const closest = project ? closestOnLine(coordinates.length, i => project(coordinates[i]), x, y) : null;
      return closest && closest.distance <= TRACK_HOVER_TOLERANCE ? closest.index : null;
    }

    // Projecting every point onto the terrain would take too long for each movement of the pointer
    const closest = closestToLocation(coordinates, event.lngLat.lng, event.lngLat.lat);
    if (!closest) return null;
    const { x: closestX, y: closestY } = this.map.project([closest.x, closest.y]);
    return Math.hypot(closestX - x, closestY - y) <= TRACK_HOVER_TOLERANCE ? closest.index : null;
  }

  panTo([lng, lat]: number[]) {
    this.map.easeTo({ center: [lng, lat], duration: 500 });
  }

  setStyle(style: Map3dStyle) {
    this.style = style;
    this.map.setStyle(STYLES[style], { diff: false });
  }

  setTracks(tracks: Track3d[]) {
    this.tracks = tracks;
    this.updateTracks();
  }

  setUseTrackHeight(useTrackHeight: boolean) {
    this.useTrackHeight = useTrackHeight;
    this.updateTracks();
  }

  /** Only has an effect on the satellite style, the only one with these layers */
  setShowLabels(showLabels: boolean) {
    this.showLabels = showLabels;
    Object.keys(SATELLITE_LABEL_LAYERS).forEach(id => {
      if (this.map.getLayer(id)) {
        this.map.setLayoutProperty(id, 'visibility', showLabels ? 'visible' : 'none');
      }
    });
  }

  setOpacity(opacity: number) {
    this.opacity = opacity;
    this.elevatedLayer?.setOpacity(opacity);
    if (this.map.getLayer(TRACK_LAYER)) {
      this.map.setPaintProperty(TRACK_LAYER, 'line-opacity', opacity);
    }
  }

  private updateTracks() {
    const { draped, elevated } = splitTracksByHeight(this.tracks, this.useTrackHeight);
    this.map.getSource<GeoJSONSource>(TRACK_SOURCE)?.setData(tracksToGeoJson(draped));
    this.elevatedLayer?.setTracks(elevated);
    this.updateMarker();
  }

  /** Highlights a point of the track, or nothing */
  setMarker(point: number[] | null) {
    this.marker = point;
    this.updateMarker();
  }

  private updateMarker() {
    const elevated = this.marker !== null && isMarkerElevated(this.marker, this.tracks, this.useTrackHeight);
    this.elevatedLayer?.setMarker(elevated ? this.marker : null);
    this.map.getSource<GeoJSONSource>(MARKER_SOURCE)?.setData(this.markerToGeoJson(elevated ? null : this.marker));
  }

  private markerToGeoJson(point: number[] | null): GeoJSON.FeatureCollection {
    return {
      type: 'FeatureCollection',
      features: point ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [point[0], point[1]] } }] : []
    };
  }

  fitCoordinates(coordinates: TrackCoordinates) {
    const bounds = coordinates.reduce((b, [lng, lat]) => b.extend([lng, lat]), new LngLatBounds());
    this.map.fitBounds(bounds, { padding: 60, maxZoom: MAX_FIT_ZOOM, pitch: this.map.getPitch(), bearing: this.map.getBearing(), duration: 1000 });
  }

  getView(): Map3dView {
    const { lng, lat } = this.map.getCenter();
    return { lng, lat, zoom: this.map.getZoom() };
  }

  jumpTo(view: Map3dView) {
    this.map.jumpTo({ center: [view.lng, view.lat], zoom: view.zoom });
  }

  /** Renders the current view at a higher resolution and resolves once all tiles are drawn. */
  async prepareExport(pixelRatio: number): Promise<void> {
    this.originalPixelRatio = this.map.getPixelRatio();
    this.map.setPixelRatio(pixelRatio);
    await new Promise<void>(resolve => {
      const timeout = setTimeout(resolve, IDLE_TIMEOUT_MS); // Don't block the export on a stalled tile server
      this.map.once('idle', () => {
        clearTimeout(timeout);
        resolve();
      });
      this.map.triggerRepaint();
    });
  }

  finishExport() {
    if (this.originalPixelRatio !== null) {
      this.map.setPixelRatio(this.originalPixelRatio);
      this.originalPixelRatio = null;
    }
  }

  private addOverlays() {
    this.map.addSource(TERRAIN_SOURCE, {
      type: 'raster-dem',
      tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
      encoding: 'terrarium',
      tileSize: 512,
      maxzoom: 12,
      attribution: '<a href="https://mapterhorn.com/attribution">&copy; Mapterhorn</a>'
    });
    this.map.setTerrain({ source: TERRAIN_SOURCE, exaggeration: TERRAIN_EXAGGERATION });
    this.map.setSky({
      'sky-color': this.style === 'dark' ? '#10151f' : '#7db4e6',
      'horizon-color': this.style === 'dark' ? '#2a3244' : '#dcebf7',
      'fog-color': this.style === 'dark' ? '#1b2130' : '#eef4fa',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.6,
      'fog-ground-blend': 0.8
    });

    // Flat vector maps need shading to show the relief; aerial imagery already has it
    if (this.style === 'satellite') {
      Object.entries(SATELLITE_LABEL_LAYERS).forEach(([id, service]) => {
        this.map.addSource(id, esriSource(service, ESRI_REFERENCE_ATTRIBUTION));
        this.map.addLayer({ id, type: 'raster', source: id, layout: { visibility: this.showLabels ? 'visible' : 'none' } });
      });
    } else {
      const firstLabel = this.map.getStyle().layers.find(layer => layer.type === 'symbol')?.id;
      this.map.addLayer({
        id: 'hillshade',
        type: 'hillshade',
        source: TERRAIN_SOURCE,
        paint: { 'hillshade-exaggeration': 0.4 }
      }, firstLabel);
    }

    const { draped, elevated } = splitTracksByHeight(this.tracks, this.useTrackHeight);
    this.map.addSource(TRACK_SOURCE, { type: 'geojson', data: tracksToGeoJson(draped) });
    this.map.addLayer({
      id: TRACK_LAYER,
      type: 'line',
      source: TRACK_SOURCE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': this.opacity }
    });
    this.elevatedLayer = new ElevatedTrackLayer(elevated, TERRAIN_EXAGGERATION, this.opacity);
    this.map.addLayer(this.elevatedLayer);

    this.map.addSource(MARKER_SOURCE, { type: 'geojson', data: this.markerToGeoJson(null) });
    this.map.addLayer({
      id: MARKER_LAYER,
      type: 'circle',
      source: MARKER_SOURCE,
      paint: {
        'circle-radius': 6,
        'circle-color': '#fff',
        'circle-stroke-color': '#1f2937',
        'circle-stroke-width': 2,
        'circle-pitch-scale': 'viewport'
      }
    });
    this.updateMarker();
  }
}
