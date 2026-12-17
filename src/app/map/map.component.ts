import { Component, ChangeDetectionStrategy, HostListener, NgZone } from '@angular/core';
import * as Leaflet from 'leaflet';
import * as htmlToImage from 'html-to-image';
import { gpx } from '@tmcw/togeojson';
import { LocationResult, searchLocations } from './geocoding';
import { AxisTick, distanceFraction, distanceTicks, durationTicks, nearestPoint, pointAtFraction } from './elevation-axis';
import { readFirstTrack } from './gpx-track';
import { closestToLocation, TRACK_HOVER_TOLERANCE } from './track-hover';
import { ESRI_IMAGERY_ATTRIBUTION, ESRI_REFERENCE_ATTRIBUTION } from './attribution';
import type { Map3d, Map3dStyle, Map3dView, Track3d, TrackCoordinates } from './map3d';

/** Where the chart lies within the canvas of the elevation profile */
const PROFILE_PADDING = { top: 10, bottom: 59, left: 45, right: 10 };
const PROFILE_HEIGHT = 134;

/** The same width up to which the styles treat a screen as small */
const SMALL_SCREEN_WIDTH = 600;


/** What new tracks get, in this order. These stand out on both aerial imagery and light maps. */
const TRACK_COLORS = ['#ff0000', '#2563eb', '#f97316', '#e11d9b', '#06b6d4', '#facc15'];

interface UploadedFile {
  file: File;
  /** Shows only the selected part of the recording, from trimStart to trimEnd */
  track: Leaflet.Polyline;
  /** As #rrggbb, the only format that a color input takes */
  color: string;
  /** A hidden track stays loaded, but is on neither map, in the elevation profile or in the image */
  visible: boolean;
  coords: number[][];
  elevations: number[];
  /** Kilometres from the first point, for each point */
  distances: number[];
  /** Seconds since the first point, for each point, if all of them have a time */
  elapsed: number[] | null;
  trimStart: number;
  trimEnd: number;
}

@Component({
    selector: 'app-map',
    templateUrl: './map.component.html',
    styleUrls: ['./map.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class MapComponent {

  constructor(private readonly zone: NgZone) {}

  opacity: number = 1;
  uploadedFiles: UploadedFile[] = [];
  /** What went wrong with the files selected last */
  fileErrors: string[] = [];
  saveDisabled: boolean = true;

  // Export settings
  exportSettings = {
    format: 'png' as 'png' | 'jpeg',
    pixelRatio: 1 as 1 | 2 | 3,
    quality: 0.92,
    showElevation: true
  };
  /** On a small screen, the open panel would cover most of the map */
  panelOpen: boolean = window.innerWidth > SMALL_SCREEN_WIDTH;
  showExportPanel: boolean = false;
  isExporting: boolean = false;
  resolutionPresets = [
    { label: '1x', pixelRatio: 1 as 1 | 2 | 3, description: 'Standard' },
    { label: '2x', pixelRatio: 2 as 1 | 2 | 3, description: 'High-DPI' },
    { label: '3x', pixelRatio: 3 as 1 | 2 | 3, description: 'Ultra HD' }
  ];

  locationQuery: string = '';
  locationResults: LocationResult[] = [];
  locationMessage: string | null = null;
  isSearching: boolean = false;

  mapMode: '2d' | '3d' = '2d';
  isLoading3d: boolean = false;
  error3d: string | null = null;
  selected3dStyle: Map3dStyle = 'satellite';
  useTrackHeight: boolean = false;
  showSatelliteLabels: boolean = false;
  private map3d?: Map3d;

  /** The point of the single file that the pointer is at in the elevation profile */
  hoveredPoint: number | null = null;
  private pressedProfileBackground = false;
  private readonly hoverMarker = Leaflet.circleMarker([0, 0], {
    radius: 6,
    color: '#1f2937',
    weight: 2,
    fillColor: '#fff',
    fillOpacity: 1,
    interactive: false
  });

  map!: L.Map;
  selectedMapStyle: string = 'light';
  mapLayers: { [key: string]: Leaflet.TileLayer } = {
    light: Leaflet.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende'
    }),
    satellitelite: Leaflet.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      maxZoom: 17,
      attribution: 'Kartendaten: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende, SRTM | Kartendarstellung: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC-BY-SA</a>)'
    }),
    streets: Leaflet.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende, Kartenstil: <a href="https://www.hotosm.org/">Humanitarian OpenStreetMap Team</a>, gehostet von <a href="https://openstreetmap.fr/">OpenStreetMap France</a>'
    }),
    satellite: Leaflet.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: ESRI_IMAGERY_ATTRIBUTION
    }),
  };
  /** Transparent layers on top of the satellite imagery, in this order */
  satelliteLabelLayers: Leaflet.TileLayer[] = [
    Leaflet.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', {
      attribution: ESRI_REFERENCE_ATTRIBUTION
    }),
    Leaflet.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
      attribution: ESRI_REFERENCE_ATTRIBUTION
    }),
  ];
  options = {
    layers: [this.mapLayers[this.selectedMapStyle]],
    zoom: 10,
    center: Leaflet.latLng(51.505, -0.09),
    zoomControl: false,
  };

  onMapReady(map: L.Map) {
    this.map = map;
    // The default top left position is taken by the panel
    Leaflet.control.zoom({ position: 'topright' }).addTo(map);
    map.on('mousemove', event => this.onMapMouseMove(event));
    map.on('mouseout', () => this.onTrackHover(null));
  }

  private onMapMouseMove(event: Leaflet.LeafletMouseEvent) {
    const entry = this.singleFile;
    // Leaflet's types leave out moving(), which tells whether the map is being dragged right now
    if (!entry || (this.map.dragging as Leaflet.Handler & { moving(): boolean }).moving()) return;

    const closest = closestToLocation(entry.coords.slice(entry.trimStart, entry.trimEnd + 1), event.latlng.lng, event.latlng.lat);
    const isNear = closest && this.map.latLngToContainerPoint([closest.y, closest.x]).distanceTo(event.containerPoint) <= TRACK_HOVER_TOLERANCE;
    this.onTrackHover(isNear ? closest.index : null);
  }

  /** Moves the cursor in the elevation profile, for a point within the selection */
  private onTrackHover(selectionIndex: number | null) {
    const entry = this.singleFile;
    if (!entry || !this.exportSettings.showElevation || this.isExporting) return;

    const index = selectionIndex === null ? null : entry.trimStart + selectionIndex;
    if (index === this.hoveredPoint) return;
    // Leaflet runs outside of Angular, which wouldn't notice the change otherwise
    this.zone.run(() => this.setHoveredPoint(index));
  }

  switchMapStyle() {
    if (this.map) {
      const currentTracks = this.uploadedFiles.filter(entry => entry.visible).map(entry => entry.track);
      this.map.eachLayer(layer => this.map.removeLayer(layer));
      this.mapLayers[this.selectedMapStyle].addTo(this.map);
      this.updateSatelliteLabels();
      currentTracks.forEach(track => track.addTo(this.map));
    }
  }

  private isShowingSatelliteLabels2d(): boolean {
    return this.selectedMapStyle === 'satellite' && this.showSatelliteLabels;
  }

  /** Adds or removes only these layers, so that the imagery below doesn't load again */
  private updateSatelliteLabels() {
    const show = this.isShowingSatelliteLabels2d();
    this.satelliteLabelLayers.forEach(layer => show ? layer.addTo(this.map) : layer.remove());
  }

  isSatelliteStyle(): boolean {
    return (this.mapMode === '2d' ? this.selectedMapStyle : this.selected3dStyle) === 'satellite';
  }

  onShowSatelliteLabelsChange() {
    this.updateSatelliteLabels();
    this.map3d?.setShowLabels(this.showSatelliteLabels);
  }

  async setMapMode(mode: '2d' | '3d'): Promise<void> {
    if (mode === this.mapMode || this.isLoading3d) return;

    if (mode === '2d') {
      // MapLibre's tiles are twice as large as Leaflet's, so its zoom levels are one lower
      const view = this.map3d!.getView();
      this.map.setView([view.lat, view.lng], Math.round(view.zoom + 1), { animate: false });
      this.mapMode = '2d';
      return;
    }

    const center = this.map.getCenter();
    const view: Map3dView = { lng: center.lng, lat: center.lat, zoom: this.map.getZoom() - 1 };
    this.error3d = null;
    if (this.map3d) {
      this.map3d.jumpTo(view);
    } else {
      this.isLoading3d = true;
      try {
        this.map3d = await this.createMap3d(view);
      } catch (error) {
        console.error('3D map failed:', error);
        this.error3d = '3D-Karte konnte nicht geladen werden. Unterstützt der Browser WebGL?';
        return;
      } finally {
        this.isLoading3d = false;
      }
    }
    this.mapMode = '3d';
  }

  async searchLocation(): Promise<void> {
    const query = this.locationQuery.trim();
    if (!query || this.isSearching) return;

    this.isSearching = true;
    this.locationMessage = null;
    this.locationResults = [];
    try {
      const results = await searchLocations(query);
      if (results.length === 1) {
        this.goToLocation(results[0]);
      } else if (results.length > 1) {
        this.locationResults = results;
      } else {
        this.locationMessage = 'Kein Ort gefunden.';
      }
    } catch (error) {
      console.error('Location search failed:', error);
      this.locationMessage = 'Die Suche ist gerade nicht verfügbar.';
    } finally {
      this.isSearching = false;
    }
  }

  goToLocation(location: LocationResult) {
    this.locationResults = [];
    if (this.mapMode === '3d') {
      this.map3d?.fitCoordinates([[location.west, location.south], [location.east, location.north]]);
    } else {
      this.map.fitBounds([[location.south, location.west], [location.north, location.east]], { maxZoom: 16 });
    }
  }

  switchMapStyle3d() {
    this.map3d?.setStyle(this.selected3dStyle);
  }

  onUseTrackHeightChange() {
    this.map3d?.setUseTrackHeight(this.useTrackHeight);
  }

  hasTrackHeights(): boolean {
    return this.uploadedFiles.some(entry => entry.coords.every(point => point.length >= 3));
  }

  private async createMap3d(view: Map3dView): Promise<Map3d> {
    await this.loadMap3dStyles();
    const { Map3d } = await import('./map3d');
    const container = document.getElementById('map-3d-container') as HTMLElement;
    const map3d = new Map3d(container, view, this.selected3dStyle, this.getTracks3d(), this.opacity, this.useTrackHeight, this.showSatelliteLabels);
    map3d.onTrackHover(index => this.onTrackHover(index));
    return map3d;
  }

  private loadMap3dStyles(): Promise<void> {
    return new Promise(resolve => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = 'maplibre-gl.css';
      link.onload = link.onerror = () => resolve();
      document.head.appendChild(link);
    });
  }

  private getTracks3d(): Track3d[] {
    return this.uploadedFiles
      .filter(entry => entry.visible)
      .map(entry => ({ coordinates: entry.coords.slice(entry.trimStart, entry.trimEnd + 1), color: entry.color }));
  }

  private toCoordinates(track: Leaflet.Polyline): TrackCoordinates {
    return (track.getLatLngs() as Leaflet.LatLng[]).map(latlng => [latlng.lng, latlng.lat]);
  }

  onFileSelected(event: any) {
    const files = Array.from(event.target.files) as File[];
    this.fileErrors = [];

    files.forEach(file => {
      const reader = new FileReader();
      reader.onload = () => this.addFile(file, reader.result as string);
      reader.onerror = () => this.fileErrors.push(`„${file.name}“ konnte nicht gelesen werden.`);
      reader.readAsText(file);
    });
    (document.getElementById('fileInput') as HTMLInputElement).value = '';
  }

  private addFile(file: File, content: string) {
    const xml = new DOMParser().parseFromString(content, 'text/xml');
    if (xml.querySelector('parsererror')) {
      this.fileErrors.push(`„${file.name}“ ist keine gültige GPX-Datei.`);
      return;
    }
    const parsed = readFirstTrack(gpx(xml));
    if (!parsed) {
      this.fileErrors.push(`„${file.name}“ enthält keine Strecke.`);
      return;
    }

    const { coords, times } = parsed;
    const latlngs = coords.map(c => Leaflet.latLng(c[1], c[0]));
    const elevations = coords.map(c => c[2] || 0);
    const distances = this.calculateDistances(coords);
    const elapsed = this.calculateElapsed(times, coords.length);
    const color = this.getNextColor();
    const track = Leaflet.polyline(latlngs, { color, opacity: this.opacity }).addTo(this.map);
    this.uploadedFiles.push({ file, track, color, visible: true, coords, elevations, distances, elapsed, trimStart: 0, trimEnd: coords.length - 1 });
    this.saveDisabled = false;
    this.map.fitBounds(track.getBounds());
    this.map3d?.setTracks(this.getTracks3d());
    if (this.mapMode === '3d') {
      this.map3d?.fitCoordinates(this.toCoordinates(track));
    }
    this.updateElevationProfile();
  }

  /** The first color no track has, so that removing a file doesn't lead to two tracks of the same color */
  private getNextColor(): string {
    return TRACK_COLORS.find(color => !this.uploadedFiles.some(entry => entry.color === color))
      ?? TRACK_COLORS[this.uploadedFiles.length % TRACK_COLORS.length];
  }

  toggleTrackVisibility(entry: UploadedFile) {
    this.clearHoveredPoint();
    entry.visible = !entry.visible;
    if (entry.visible) {
      entry.track.addTo(this.map);
    } else {
      entry.track.remove();
    }
    this.map3d?.setTracks(this.getTracks3d());
    this.updateElevationProfile();
  }

  onTrackColorInput(entry: UploadedFile, event: Event) {
    entry.color = (event.target as HTMLInputElement).value;
    entry.track.setStyle({ color: entry.color });
    this.map3d?.setTracks(this.getTracks3d());
    this.updateElevationProfile();
  }

  removeFile(index: number) {
    const entry = this.uploadedFiles[index];
    if (entry) {
      this.map.removeLayer(entry.track);
      this.uploadedFiles.splice(index, 1);
      this.map3d?.setTracks(this.getTracks3d());
      this.saveDisabled = this.uploadedFiles.length === 0;
      this.updateElevationProfile();
    }
  }

  /** The file the elevation profile belongs to, as it's only shown for exactly one visible track */
  get singleFile(): UploadedFile | null {
    const visible = this.uploadedFiles.filter(entry => entry.visible);
    return visible.length === 1 ? visible[0] : null;
  }

  isTrimmed(entry: UploadedFile): boolean {
    return entry.trimStart > 0 || entry.trimEnd < entry.coords.length - 1;
  }

  getTrackLength(entry: UploadedFile): number {
    return entry.distances[entry.distances.length - 1];
  }

  /** The handles are inputs for a distance, as that's what the chart shows, but they select points */
  onTrimInput(entry: UploadedFile, edge: 'start' | 'end', event: Event) {
    const input = event.target as HTMLInputElement;
    let point = nearestPoint(entry.distances, Number(input.value));
    if (edge === 'end') {
      // Points in the same place all lie under the handle, so an end handle includes them
      while (entry.distances[point + 1] === entry.distances[point]) point++;
    }
    this.moveTrimHandle(entry, edge, point, input);
  }

  /** The arrow keys go from point to point, as a step in distance can be too small to reach the next one */
  onTrimKeydown(entry: UploadedFile, edge: 'start' | 'end', event: KeyboardEvent) {
    const step = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 } as { [key: string]: number })[event.key];
    if (!step) return;
    event.preventDefault();
    this.moveTrimHandle(entry, edge, (edge === 'start' ? entry.trimStart : entry.trimEnd) + step, event.target as HTMLInputElement);
  }

  private moveTrimHandle(entry: UploadedFile, edge: 'start' | 'end', point: number, input: HTMLInputElement) {
    // The selection always keeps at least two points, so that there is still a line to draw
    if (edge === 'start') {
      entry.trimStart = Math.max(Math.min(point, entry.trimEnd - 1), 0);
      input.value = String(entry.distances[entry.trimStart]);
    } else {
      entry.trimEnd = Math.min(Math.max(point, entry.trimStart + 1), entry.coords.length - 1);
      input.value = String(entry.distances[entry.trimEnd]);
    }
    this.applyTrim(entry);
  }

  resetTrim(entry: UploadedFile) {
    entry.trimStart = 0;
    entry.trimEnd = entry.coords.length - 1;
    this.applyTrim(entry);
  }

  private applyTrim(entry: UploadedFile) {
    const coords = entry.coords.slice(entry.trimStart, entry.trimEnd + 1);
    entry.track.setLatLngs(coords.map(c => Leaflet.latLng(c[1], c[0])));
    this.map3d?.setTracks(this.getTracks3d());
    this.updateElevationProfile();
  }

  onProfilePointerMove(event: PointerEvent) {
    this.setHoveredPoint(this.getProfilePoint(event));
  }

  onProfilePointerDown(event: PointerEvent) {
    // A finger doesn't hover, so it only moves the cursor after touching the chart
    this.setHoveredPoint(this.getProfilePoint(event));
    this.pressedProfileBackground = event.target === event.currentTarget;
  }

  /** Centers the map on the point, unless this is the end of dragging a handle or a click on a button */
  onProfileClick(event: MouseEvent) {
    const point = this.getProfilePoint(event);
    if (point === null || !this.pressedProfileBackground || event.target !== event.currentTarget) return;

    const coords = this.singleFile!.coords[point];
    if (this.mapMode === '3d') {
      this.map3d?.panTo(coords);
    } else {
      this.map.panTo([coords[1], coords[0]]);
    }
  }

  private getProfilePoint(event: MouseEvent): number | null {
    const entry = this.singleFile;
    if (!entry) return null;
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const fraction = (event.clientX - rect.left - PROFILE_PADDING.left) / (rect.width - PROFILE_PADDING.left - PROFILE_PADDING.right);
    return fraction >= 0 && fraction <= 1 ? pointAtFraction(entry.distances, fraction) : null;
  }

  clearHoveredPoint() {
    this.setHoveredPoint(null);
  }

  private setHoveredPoint(index: number | null) {
    if (index === this.hoveredPoint) return;
    this.hoveredPoint = index;

    const point = index === null ? null : this.singleFile!.coords[index];
    if (point) {
      // Adding it again has no effect, unless switching the map style has removed it
      this.hoverMarker.setLatLng([point[1], point[0]]).addTo(this.map);
    } else {
      this.hoverMarker.remove();
    }
    this.map3d?.setMarker(point);
  }

  getCursorLeft(entry: UploadedFile, index: number): string {
    const { left, right } = PROFILE_PADDING;
    return `calc(${left}px + (100% - ${left + right}px) * ${distanceFraction(entry.distances, index)})`;
  }

  /** Whether the point is so far along that a label next to it wouldn't fit on its right */
  isInSecondHalf(entry: UploadedFile, index: number): boolean {
    return distanceFraction(entry.distances, index) > 0.5;
  }

  getCursorLabel(entry: UploadedFile, index: number): string {
    const parts = [this.formatDistance(entry.distances[index]), `${Math.round(entry.elevations[index])} m`];
    if (entry.elapsed) {
      parts.push(this.formatDuration(entry.elapsed[index]));
    }
    return parts.join(' · ');
  }

  clearFilesAndTracks() {
    this.clearHoveredPoint();
    this.uploadedFiles.forEach(entry => this.map.removeLayer(entry.track));
    this.uploadedFiles = [];
    this.map3d?.setTracks([]);
    (document.getElementById('fileInput') as HTMLInputElement).value = '';
    this.saveDisabled = true;
  }

  onOpacityChange() {
    this.uploadedFiles.forEach(entry => entry.track.setStyle({ opacity: this.opacity }));
    this.map3d?.setOpacity(this.opacity);
  }

  async saveMapImage(): Promise<void> {
    if (this.saveDisabled || this.isExporting) return;

    this.isExporting = true;
    this.clearHoveredPoint(); // The marker on the map shouldn't end up in the image
    const mapWrapper = document.getElementById('map-wrapper') as HTMLElement;
    const mapContainer = document.getElementById('map-container') as HTMLElement;

    // Store original state
    const originalWidth = mapContainer.style.width;
    const originalHeight = mapContainer.style.height;
    const originalWrapperWidth = mapWrapper.style.width;
    const originalWrapperHeight = mapWrapper.style.height;
    const originalZoom = this.map.getZoom();
    const originalCenter = this.map.getCenter();
    const ratio = this.exportSettings.pixelRatio;
    const map3d = this.mapMode === '3d' ? this.map3d : undefined;

    // Create loading overlay (fully opaque)
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:#fff;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;';
    overlay.innerHTML = `
      <div style="width:40px;height:40px;border:4px solid #ddd;border-top-color:#3498db;border-radius:50%;animation:spin 1s linear infinite;"></div>
      <p style="margin-top:15px;color:#555;font-size:16px;">Bild wird erstellt...</p>
      <style>@keyframes spin{to{transform:rotate(360deg)}}</style>
    `;
    document.body.appendChild(overlay);

    try {
      // Temporarily resize container and adjust zoom to keep same view
      if (ratio > 1 && !map3d) {
        const rect = mapContainer.getBoundingClientRect();
        mapWrapper.style.width = `${rect.width * ratio}px`;
        mapWrapper.style.height = `${rect.height * ratio}px`;
        mapContainer.style.width = `${rect.width * ratio}px`;
        mapContainer.style.height = `${rect.height * ratio}px`;
        this.map.invalidateSize();

        // Zoom in to compensate for larger viewport (log2 of ratio)
        const zoomAdjust = Math.log2(ratio);
        this.map.setView(originalCenter, originalZoom + zoomAdjust, { animate: false });
      }

      // Wait for tiles to load
      if (map3d) {
        await map3d.prepareExport(ratio);
      } else {
        await this.waitForTilesToLoad();
      }

      const options: any = {
        filter: (node: any) => this.isExported(node),
        pixelRatio: map3d ? ratio : 1, // In 2D capture at 1:1 since we already resized
        cacheBust: true
      };

      // Update elevation profile for export resolution
      if (this.exportSettings.showElevation) {
        this.updateElevationProfile();
      }

      let dataUrl: string;
      if (this.exportSettings.format === 'jpeg') {
        options.quality = this.exportSettings.quality;
        dataUrl = await htmlToImage.toJpeg(mapWrapper, options);
      } else {
        dataUrl = await htmlToImage.toPng(mapWrapper, options);
      }

      const timestamp = new Date().toISOString().slice(0, 10);
      const link = document.createElement('a');
      link.download = `map-${timestamp}.${this.exportSettings.format}`;
      link.href = dataUrl;
      link.click();
    } catch (error) {
      console.error('Export failed:', error);
    } finally {
      // Restore original state
      this.isExporting = false;
      mapWrapper.style.width = originalWrapperWidth;
      mapWrapper.style.height = originalWrapperHeight;
      mapContainer.style.width = originalWidth;
      mapContainer.style.height = originalHeight;
      this.map.invalidateSize();
      this.map.setView(originalCenter, originalZoom, { animate: false });
      if (this.exportSettings.showElevation) {
        this.updateElevationProfile();
      }
      map3d?.finishExport();
      overlay.remove();
    }
  }

  private isExported(node: any): boolean {
    if (node.id === (this.mapMode === '3d' ? 'map-container' : 'map-3d-container')) return false;
    const classes = node.classList;
    if (classes?.contains('elevation-trim')) return false;
    // The map credits stay in the image, as the map data licenses require them
    if (classes?.contains('leaflet-control-attribution') || classes?.contains('maplibregl-ctrl-attrib')) return true;
    return !classes?.contains('leaflet-control') && !classes?.contains('maplibregl-ctrl');
  }

  private waitForTilesToLoad(): Promise<void> {
    const layers = [this.mapLayers[this.selectedMapStyle], ...(this.isShowingSatelliteLabels2d() ? this.satelliteLabelLayers : [])];
    const deadline = Date.now() + 30000; // Don't block the export on a stalled tile server
    return new Promise((resolve) => {
      const checkLoading = () => {
        if (!layers.some(layer => layer.isLoading()) || Date.now() > deadline) {
          // Let the 200ms tile fade-in finish
          setTimeout(resolve, 300);
        } else {
          setTimeout(checkLoading, 100);
        }
      };
      // Initial delay to start tile loading
      setTimeout(checkLoading, 200);
    });
  }

  getEstimatedResolution(): string {
    const mapWrapper = document.getElementById('map-wrapper');
    if (!mapWrapper) return '---';
    const rect = mapWrapper.getBoundingClientRect();
    const width = Math.round(rect.width * this.exportSettings.pixelRatio);
    const height = Math.round(rect.height * this.exportSettings.pixelRatio);
    return `${width} x ${height}px`;
  }

  toggleElevationProfile() {
    this.exportSettings.showElevation = !this.exportSettings.showElevation;
    this.updateElevationProfile();
  }

  private calculateDistances(coords: number[][]): number[] {
    const distances = [0];
    for (let i = 1; i < coords.length; i++) {
      distances.push(distances[i - 1] + this.haversineDistance(
        coords[i - 1][1], coords[i - 1][0],
        coords[i][1], coords[i][0]
      ));
    }
    return distances;
  }

  private calculateElapsed(times: string[] | undefined, pointCount: number): number[] | null {
    // togeojson skips points without a time, in which case the times don't line up with the points
    if (times?.length !== pointCount) return null;
    const timestamps = times.map(time => new Date(time).getTime());
    if (timestamps.some(isNaN)) return null;
    return timestamps.map(timestamp => (timestamp - timestamps[0]) / 1000);
  }

  private haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371; // Earth's radius in km
    const dLat = this.toRad(lat2 - lat1);
    const dLon = this.toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(this.toRad(lat1)) * Math.cos(this.toRad(lat2)) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  private toRad(deg: number): number {
    return deg * (Math.PI / 180);
  }

  formatDuration(seconds: number): string {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    if (h > 0) {
      return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  formatDistance(km: number): string {
    if (km < 1) {
      return `${Math.round(km * 1000)} m`;
    }
    return `${km.toFixed(2)} km`;
  }

  // The trim handles only line up with the chart while the canvas has the width of the window
  @HostListener('window:resize')
  updateElevationProfile() {
    const container = document.getElementById('elevation-profile');
    const mapWrapper = document.getElementById('map-wrapper');
    if (!container || !mapWrapper) return;

    // Only show elevation profile for exactly one file
    const entry = this.singleFile;
    const showProfile = this.exportSettings.showElevation && entry !== null;
    mapWrapper.classList.toggle('has-elevation', showProfile);
    if (!entry || !showProfile) {
      this.clearHoveredPoint();
      container.style.display = 'none';
      return;
    }

    container.style.display = 'block';
    const canvas = document.getElementById('elevation-canvas') as HTMLCanvasElement;
    if (!canvas) return;

    // Resize canvas to match map width
    const rect = mapWrapper.getBoundingClientRect();
    const scale = this.getProfileScale();
    canvas.width = Math.round(rect.width * scale);
    canvas.height = Math.round(PROFILE_HEIGHT * scale);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // Everything below is in CSS pixels, so the text keeps its size and only gets sharper
    ctx.setTransform(canvas.width / rect.width, 0, 0, canvas.height / PROFILE_HEIGHT, 0, 0);

    // The whole track while choosing the selection, but only the selection in the image
    const shown = (values: number[]) => this.isExporting ? values.slice(entry.trimStart, entry.trimEnd + 1) : values;
    const selection = entry.elevations.slice(entry.trimStart, entry.trimEnd + 1);
    const allElevations = shown(entry.elevations);

    const width = rect.width;
    const height = PROFILE_HEIGHT;
    const padding = PROFILE_PADDING;
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    const minElev = Math.min(...allElevations);
    const maxElev = Math.max(...allElevations);
    const elevRange = maxElev - minElev || 1;

    // Clear canvas
    ctx.clearRect(0, 0, width, height);

    // Semi-transparent background
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillRect(0, 0, width, height);

    // Draw grid lines
    ctx.strokeStyle = '#ddd';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padding.top + (chartHeight / 4) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(width - padding.right, y);
      ctx.stroke();
    }

    // Draw elevation labels
    ctx.fillStyle = '#666';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const elev = maxElev - (elevRange / 4) * i;
      const y = padding.top + (chartHeight / 4) * i;
      ctx.fillText(`${Math.round(elev)}m`, padding.left - 5, y + 4);
    }

    const shownDistances = shown(entry.distances);
    const toX = (i: number) => padding.left + distanceFraction(shownDistances, i) * chartWidth;
    const chartBottom = padding.top + chartHeight;
    const maxTicks = Math.floor(chartWidth / 80);
    const distanceAxis = distanceTicks(shownDistances, maxTicks);

    // Continue the distance markers up through the chart
    ctx.strokeStyle = '#eee';
    distanceAxis.forEach(tick => {
      ctx.beginPath();
      ctx.moveTo(toX(tick.position), padding.top);
      ctx.lineTo(toX(tick.position), chartBottom);
      ctx.stroke();
    });

    // Draw elevation profile
    ctx.beginPath();
    ctx.strokeStyle = entry.color;
    ctx.lineWidth = 2;

    allElevations.forEach((elev, i) => {
      const x = toX(i);
      const y = padding.top + chartHeight - ((elev - minElev) / elevRange) * chartHeight;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Fill under the curve
    ctx.lineTo(padding.left + chartWidth, padding.top + chartHeight);
    ctx.lineTo(padding.left, padding.top + chartHeight);
    ctx.closePath();
    ctx.fillStyle = entry.color;
    ctx.globalAlpha = 0.3;
    ctx.fill();
    ctx.globalAlpha = 1;

    // Fade out what is outside the selection
    if (!this.isExporting) {
      const startX = toX(entry.trimStart);
      const endX = toX(entry.trimEnd);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.fillRect(padding.left, padding.top, startX - padding.left, chartHeight);
      ctx.fillRect(endX, padding.top, width - padding.right - endX, chartHeight);
    }

    this.drawAxis(ctx, 'Distanz', chartBottom, distanceAxis, toX, padding.left, width - padding.right);
    const durationAxis = entry.elapsed && durationTicks(shown(entry.elapsed), maxTicks);
    this.drawAxis(ctx, 'Zeit', chartBottom + 19, durationAxis, toX, padding.left, width - padding.right);

    // Draw min/max labels
    ctx.fillStyle = '#333';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`Min: ${Math.round(Math.min(...selection))}m`, padding.left + 5, height - 5);
    ctx.textAlign = 'right';
    ctx.fillText(`Max: ${Math.round(Math.max(...selection))}m`, width - padding.right - 5, height - 5);
  }

  /**
   * How many canvas pixels to use per CSS pixel, as drawing fewer than the screen has looks blurred.
   * In the image, a 3D export scales everything up by its ratio, while a 2D export has already enlarged the map.
   */
  private getProfileScale(): number {
    if (!this.isExporting) return window.devicePixelRatio || 1;
    return this.mapMode === '3d' ? this.exportSettings.pixelRatio : 1;
  }

  private drawAxis(ctx: CanvasRenderingContext2D, title: string, y: number, ticks: AxisTick[] | null, toX: (position: number) => number, left: number, right: number) {
    ctx.font = '11px sans-serif';
    ctx.fillStyle = '#666';
    ctx.strokeStyle = '#bbb';
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.fillText(title, left - 5, y + 15);

    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();

    ctx.textAlign = 'left';
    if (!ticks) {
      ctx.fillText('keine Zeitdaten', left, y + 15);
      return;
    }

    // Time doesn't pass evenly along the distance, so a tick can get too close to the one before it
    let lastLabelEnd = -Infinity;
    ticks.forEach(tick => {
      const x = toX(tick.position);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 4);
      ctx.stroke();

      const labelWidth = ctx.measureText(tick.label).width;
      const labelStart = Math.min(x - labelWidth / 2, right + PROFILE_PADDING.right - labelWidth - 2);
      if (labelStart >= lastLabelEnd + 8) {
        ctx.fillText(tick.label, labelStart, y + 15);
        lastLabelEnd = labelStart + labelWidth;
      }
    });
  }
}
