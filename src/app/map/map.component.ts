import { Component, ChangeDetectionStrategy } from '@angular/core';
import * as Leaflet from 'leaflet';
import * as htmlToImage from 'html-to-image';
import { gpx } from '@tmcw/togeojson';
import { LocationResult, searchLocations } from './geocoding';
import type { Map3d, Map3dStyle, Map3dView, TrackCoordinates } from './map3d';

@Component({
    selector: 'app-map',
    templateUrl: './map.component.html',
    styleUrls: ['./map.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class MapComponent {

  opacity: number = 1;
  gpxColor: string = "red";
  uploadedFiles: { file: File, track: Leaflet.Polyline, elevations: number[], distance: number, duration: number | null }[] = [];
  saveDisabled: boolean = true;

  // Export settings
  exportSettings = {
    format: 'png' as 'png' | 'jpeg',
    pixelRatio: 1 as 1 | 2 | 3,
    quality: 0.92,
    showElevation: false,
    showDistance: true,
    showDuration: true
  };
  panelOpen: boolean = true;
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
  private map3d?: Map3d;

  map!: L.Map;
  selectedMapStyle: string = 'light';
  mapLayers: { [key: string]: Leaflet.TileLayer } = {
    dark: Leaflet.tileLayer('https://cartodb-basemaps-{s}.global.ssl.fastly.net/dark_all/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap &copy; CartoDB'
    }),
    light: Leaflet.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap Contributors'
    }),
    satellitelite: Leaflet.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenTopoMap'
    }),
    streets: Leaflet.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap HOT'
    }),
    satellite: Leaflet.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri & Contributors'
    }),
  };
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
  }

  switchMapStyle() {
    if (this.map) {
      const currentTracks = this.uploadedFiles.map(entry => entry.track);
      this.map.eachLayer(layer => this.map.removeLayer(layer));
      this.mapLayers[this.selectedMapStyle].addTo(this.map);
      currentTracks.forEach(track => track.addTo(this.map));
    }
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

  private async createMap3d(view: Map3dView): Promise<Map3d> {
    await this.loadMap3dStyles();
    const { Map3d } = await import('./map3d');
    const container = document.getElementById('map-3d-container') as HTMLElement;
    return new Map3d(container, view, this.selected3dStyle, this.getTrackCoordinates(), this.opacity, this.gpxColor);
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

  private getTrackCoordinates(): TrackCoordinates[] {
    return this.uploadedFiles.map(entry => this.toCoordinates(entry.track));
  }

  private toCoordinates(track: Leaflet.Polyline): TrackCoordinates {
    return (track.getLatLngs() as Leaflet.LatLng[]).map(latlng => [latlng.lng, latlng.lat]);
  }

  onFileSelected(event: any) {
    const files = Array.from(event.target.files) as File[];
    this.saveDisabled = files.length === 0;

    files.forEach(file => {
      const reader = new FileReader();
      reader.onload = (e: any) => {
        const gpxData = e.target.result;
        const geojson = gpx(new DOMParser().parseFromString(gpxData, 'text/xml'));
        if (geojson?.features?.length > 0) {
          const feature = geojson.features[0];
          if (feature.geometry.type === 'LineString') {
            const coords = feature.geometry.coordinates;
            const latlngs = coords.map(c => Leaflet.latLng(c[1], c[0]));
            const elevations = coords.map(c => c[2] || 0);
            const distance = this.calculateDistance(coords);
            const duration = this.extractDuration(feature);
            const track = Leaflet.polyline(latlngs, { color: this.gpxColor, opacity: this.opacity }).addTo(this.map);
            this.uploadedFiles.push({ file, track, elevations, distance, duration });
            this.map.fitBounds(track.getBounds());
            this.map3d?.setTracks(this.getTrackCoordinates());
            if (this.mapMode === '3d') {
              this.map3d?.fitCoordinates(this.toCoordinates(track));
            }
            // Auto-disable elevation if multiple files
            if (this.uploadedFiles.length !== 1) {
              this.exportSettings.showElevation = false;
            }
            this.updateElevationProfile();
            this.updateOverlays();
          }
        }
      };
      reader.readAsText(file);
    });
    (document.getElementById('fileInput') as HTMLInputElement).value = '';
  }

  removeFile(index: number) {
    const entry = this.uploadedFiles[index];
    if (entry) {
      this.map.removeLayer(entry.track);
      this.uploadedFiles.splice(index, 1);
      this.map3d?.setTracks(this.getTrackCoordinates());
      this.saveDisabled = this.uploadedFiles.length === 0;
      // Auto-disable elevation if not exactly one file
      if (this.uploadedFiles.length !== 1) {
        this.exportSettings.showElevation = false;
      }
      this.updateElevationProfile();
      this.updateOverlays();
    }
  }

  clearFilesAndTracks() {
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
      this.isExporting = false;
    }
  }

  private isExported(node: any): boolean {
    if (node.id === (this.mapMode === '3d' ? 'map-container' : 'map-3d-container')) return false;
    const classes = node.classList;
    // The map credits stay in the image, as the map data licenses require them
    if (classes?.contains('leaflet-control-attribution') || classes?.contains('maplibregl-ctrl-attrib')) return true;
    return !classes?.contains('leaflet-control') && !classes?.contains('maplibregl-ctrl');
  }

  private waitForTilesToLoad(): Promise<void> {
    const layer = this.mapLayers[this.selectedMapStyle];
    const deadline = Date.now() + 30000; // Don't block the export on a stalled tile server
    return new Promise((resolve) => {
      const checkLoading = () => {
        if (!layer.isLoading() || Date.now() > deadline) {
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

  hasDuration(): boolean {
    return this.uploadedFiles.some(f => f.duration !== null);
  }

  getTotalDistance(): number {
    return this.uploadedFiles.reduce((sum, f) => sum + f.distance, 0);
  }

  getTotalDuration(): number | null {
    const durations = this.uploadedFiles.filter(f => f.duration !== null).map(f => f.duration as number);
    if (durations.length === 0) return null;
    return durations.reduce((sum, d) => sum + d, 0);
  }

  updateOverlays() {
    const durationEl = document.getElementById('duration-overlay');
    const distanceEl = document.getElementById('distance-overlay');

    if (durationEl) {
      const totalDuration = this.getTotalDuration();
      if (this.exportSettings.showDuration && totalDuration !== null && this.uploadedFiles.length > 0) {
        durationEl.style.display = 'inline-block';
        durationEl.textContent = this.formatDuration(totalDuration);
      } else {
        durationEl.style.display = 'none';
      }
    }

    if (distanceEl) {
      if (this.exportSettings.showDistance && this.uploadedFiles.length > 0) {
        distanceEl.style.display = 'inline-block';
        distanceEl.textContent = this.formatDistance(this.getTotalDistance());
      } else {
        distanceEl.style.display = 'none';
      }
    }
  }

  private calculateDistance(coords: number[][]): number {
    let totalDistance = 0;
    for (let i = 1; i < coords.length; i++) {
      totalDistance += this.haversineDistance(
        coords[i - 1][1], coords[i - 1][0],
        coords[i][1], coords[i][0]
      );
    }
    return totalDistance;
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

  private extractDuration(feature: any): number | null {
    const times = feature.properties?.coordinateProperties?.times;
    if (!times || times.length < 2) return null;
    const start = new Date(times[0]).getTime();
    const end = new Date(times[times.length - 1]).getTime();
    if (isNaN(start) || isNaN(end)) return null;
    return (end - start) / 1000; // Duration in seconds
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

  updateElevationProfile() {
    const container = document.getElementById('elevation-profile');
    const mapWrapper = document.getElementById('map-wrapper');
    if (!container || !mapWrapper) return;

    // Only show elevation profile for exactly one file
    const showProfile = this.exportSettings.showElevation && this.uploadedFiles.length === 1;
    mapWrapper.classList.toggle('has-elevation', showProfile);
    if (!showProfile) {
      container.style.display = 'none';
      return;
    }

    container.style.display = 'block';
    const canvas = document.getElementById('elevation-canvas') as HTMLCanvasElement;
    if (!canvas) return;

    // Resize canvas to match map width
    const rect = mapWrapper.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = 100;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Combine all elevation data
    const allElevations = this.uploadedFiles.flatMap(f => f.elevations);
    if (allElevations.length === 0) return;

    const width = canvas.width;
    const height = canvas.height;
    const padding = { top: 10, bottom: 25, left: 45, right: 10 };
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

    // Draw elevation profile
    ctx.beginPath();
    ctx.strokeStyle = this.gpxColor;
    ctx.lineWidth = 2;

    allElevations.forEach((elev, i) => {
      const x = padding.left + (i / (allElevations.length - 1)) * chartWidth;
      const y = padding.top + chartHeight - ((elev - minElev) / elevRange) * chartHeight;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Fill under the curve
    ctx.lineTo(padding.left + chartWidth, padding.top + chartHeight);
    ctx.lineTo(padding.left, padding.top + chartHeight);
    ctx.closePath();
    ctx.fillStyle = this.gpxColor.replace(')', ', 0.3)').replace('rgb', 'rgba');
    if (!ctx.fillStyle.toString().includes('rgba')) {
      ctx.fillStyle = 'rgba(255, 0, 0, 0.3)';
    }
    ctx.fill();

    // Draw min/max labels
    ctx.fillStyle = '#333';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`Min: ${Math.round(minElev)}m`, padding.left + 5, height - 5);
    ctx.textAlign = 'right';
    ctx.fillText(`Max: ${Math.round(maxElev)}m`, width - padding.right - 5, height - 5);
  }
}
