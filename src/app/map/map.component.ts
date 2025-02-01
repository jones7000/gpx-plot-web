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
    if (this.saveDisabled) return;
    const mapContainer = document.getElementById('map-container');
    await htmlToImage.toPng(mapContainer, {
      filter: node => !node.classList.contains('leaflet-control')
    })
    .then(dataUrl => {
      const link = document.createElement('a');
      link.download = 'map.png';
      link.href = dataUrl;
      link.click();
    })
    .catch(error => console.error('Oops, something went wrong!', error));
  }
}
