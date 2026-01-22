import { Component } from '@angular/core';
import * as Leaflet from 'leaflet';
import * as htmlToImage from 'html-to-image';
import { gpx } from '@tmcw/togeojson';

@Component({
  selector: 'app-map',
  templateUrl: './map.component.html',
  styleUrls: ['./map.component.css']
})
export class MapComponent {

  opacity: number = 1;
  gpxColor: string = "red";
  uploadedFiles: { file: File, track: Leaflet.Polyline }[] = [];
  saveDisabled: boolean = true;

  // Export settings
  exportSettings = {
    format: 'png' as 'png' | 'jpeg',
    pixelRatio: 1 as 1 | 2 | 3,
    quality: 0.92
  };
  showExportPanel: boolean = false;
  isExporting: boolean = false;
  resolutionPresets = [
    { label: '1x', pixelRatio: 1 as 1 | 2 | 3, description: 'Standard' },
    { label: '2x', pixelRatio: 2 as 1 | 2 | 3, description: 'High-DPI' },
    { label: '3x', pixelRatio: 3 as 1 | 2 | 3, description: 'Ultra HD' }
  ];

  map!: L.Map;
  selectedMapStyle: string = 'dark';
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
    layers: [this.mapLayers['light']],
    zoom: 10,
    center: Leaflet.latLng(51.505, -0.09),
  };

  onMapReady(map: L.Map) {
    this.map = map;
  }

  switchMapStyle() {
    if (this.map) {
      const currentTracks = this.uploadedFiles.map(entry => entry.track);
      this.map.eachLayer(layer => this.map.removeLayer(layer));
      this.mapLayers[this.selectedMapStyle].addTo(this.map);
      currentTracks.forEach(track => track.addTo(this.map));
    }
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
            const latlngs = feature.geometry.coordinates.map(c => Leaflet.latLng(c[1], c[0]));
            const track = Leaflet.polyline(latlngs, { color: this.gpxColor, opacity: this.opacity }).addTo(this.map);
            this.uploadedFiles.push({ file, track });
            this.map.fitBounds(track.getBounds());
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
      this.saveDisabled = this.uploadedFiles.length === 0;
    }
  }

  clearFilesAndTracks() {
    this.uploadedFiles.forEach(entry => this.map.removeLayer(entry.track));
    this.uploadedFiles = [];
    (document.getElementById('fileInput') as HTMLInputElement).value = '';
    this.saveDisabled = true;
  }

  onOpacityChange() {
    this.uploadedFiles.forEach(entry => entry.track.setStyle({ opacity: this.opacity }));
  }

  async saveMapImage(): Promise<void> {
    if (this.saveDisabled || this.isExporting) return;

    this.isExporting = true;
    const mapContainer = document.getElementById('map-container') as HTMLElement;

    // Store original state
    const originalWidth = mapContainer.style.width;
    const originalHeight = mapContainer.style.height;
    const originalZoom = this.map.getZoom();
    const originalCenter = this.map.getCenter();
    const ratio = this.exportSettings.pixelRatio;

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
      if (ratio > 1) {
        const rect = mapContainer.getBoundingClientRect();
        mapContainer.style.width = `${rect.width * ratio}px`;
        mapContainer.style.height = `${rect.height * ratio}px`;
        this.map.invalidateSize();

        // Zoom in to compensate for larger viewport (log2 of ratio)
        const zoomAdjust = Math.log2(ratio);
        this.map.setView(originalCenter, originalZoom + zoomAdjust, { animate: false });

        // Wait for tiles to load
        await this.waitForTilesToLoad();
      }

      const options: any = {
        filter: (node: any) => !node.classList?.contains('leaflet-control'),
        pixelRatio: 1, // Capture at 1:1 since we already resized
        cacheBust: true
      };

      let dataUrl: string;
      if (this.exportSettings.format === 'jpeg') {
        options.quality = this.exportSettings.quality;
        dataUrl = await htmlToImage.toJpeg(mapContainer, options);
      } else {
        dataUrl = await htmlToImage.toPng(mapContainer, options);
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
      mapContainer.style.width = originalWidth;
      mapContainer.style.height = originalHeight;
      this.map.invalidateSize();
      this.map.setView(originalCenter, originalZoom, { animate: false });
      overlay.remove();
      this.isExporting = false;
    }
  }

  private waitForTilesToLoad(): Promise<void> {
    return new Promise((resolve) => {
      const checkLoading = () => {
        const tilesLoading = document.querySelectorAll('.leaflet-tile-loading').length;
        if (tilesLoading === 0) {
          // Add small delay for rendering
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
    const mapContainer = document.getElementById('map-container');
    if (!mapContainer) return '---';
    const rect = mapContainer.getBoundingClientRect();
    const width = Math.round(rect.width * this.exportSettings.pixelRatio);
    const height = Math.round(rect.height * this.exportSettings.pixelRatio);
    return `${width} x ${height}px`;
  }
}
