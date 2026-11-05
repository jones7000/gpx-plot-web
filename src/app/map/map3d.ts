import { GeoJSONSource, LngLatBounds, Map as MapLibreMap, NavigationControl, setWorkerUrl, StyleSpecification } from 'maplibre-gl';
import { ElevatedTrackLayer } from './elevated-track-layer';

export type Map3dStyle = 'satellite' | 'light' | 'dark';
export interface Map3dView { lng: number; lat: number; zoom: number; }
/** [lng, lat] or [lng, lat, height in metres] for each point */
export type TrackCoordinates = number[][];

const TERRAIN_SOURCE = 'terrain';
const TRACK_SOURCE = 'tracks';
const TRACK_LAYER = 'tracks';
const TERRAIN_EXAGGERATION = 1.5;
const IDLE_TIMEOUT_MS = 30000;
const MAX_FIT_ZOOM = 15;

// MapLibre looks for its worker next to its own code, which isn't where the dev server keeps it
setWorkerUrl(new URL('maplibre-gl-worker.mjs', document.baseURI).href);

const STYLES: { [key in Map3dStyle]: string | StyleSpecification } = {
  satellite: {
    version: 8,
    sources: {
      satellite: {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        maxzoom: 19,
        attribution: '&copy; Esri & Contributors'
      }
    },
    layers: [{ id: 'satellite', type: 'raster', source: 'satellite' }]
  },
  light: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark'
};

export function tracksToGeoJson(tracks: TrackCoordinates[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: tracks.map(coordinates => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates }
    }))
  };
}

/** Tracks can only be drawn at their recorded height if all of their points have one. */
export function splitTracksByHeight(tracks: TrackCoordinates[], useHeight: boolean): { draped: TrackCoordinates[], elevated: TrackCoordinates[] } {
  const elevated = useHeight ? tracks.filter(track => track.every(point => point.length >= 3)) : [];
  return { draped: tracks.filter(track => !elevated.includes(track)), elevated };
}

/** The 3D map. It lives in its own file so that MapLibre is only loaded when 3D is first used. */
export class Map3d {
  private readonly map: MapLibreMap;
  private style: Map3dStyle;
  private tracks: TrackCoordinates[];
  private opacity: number;
  private useTrackHeight: boolean;
  private elevatedLayer?: ElevatedTrackLayer;
  private originalPixelRatio: number | null = null;

  constructor(container: HTMLElement, view: Map3dView, style: Map3dStyle, tracks: TrackCoordinates[], opacity: number, private readonly color: string, useTrackHeight: boolean) {
    this.style = style;
    this.tracks = tracks;
    this.opacity = opacity;
    this.useTrackHeight = useTrackHeight;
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

  setStyle(style: Map3dStyle) {
    this.style = style;
    this.map.setStyle(STYLES[style], { diff: false });
  }

  setTracks(tracks: TrackCoordinates[]) {
    this.tracks = tracks;
    this.updateTracks();
  }

  setUseTrackHeight(useTrackHeight: boolean) {
    this.useTrackHeight = useTrackHeight;
    this.updateTracks();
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
    if (this.style !== 'satellite') {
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
      paint: { 'line-color': this.color, 'line-width': 4, 'line-opacity': this.opacity }
    });
    this.elevatedLayer = new ElevatedTrackLayer(elevated, TERRAIN_EXAGGERATION, this.color, this.opacity);
    this.map.addLayer(this.elevatedLayer);
  }
}
