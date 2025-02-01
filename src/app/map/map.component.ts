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
  gpxData: undefined;

  latlongs = [];

  map!: L.Map;
  options = {
    layers: [
      Leaflet.tileLayer('https://cartodb-basemaps-{s}.global.ssl.fastly.net/dark_all/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="http://cartodb.com/attributions">CartoDB</a>'
      }),
    ],
    zoom: 10,
    center: Leaflet.latLng(51.505, -0.09),
  };

  onMapReady(map: L.Map) {
    this.map = map;
  }

  getActivityColor(routeName): string {
    this.gpxColor = "red";

    const activityNames = ["Laufen", "Mountainbike", "Rennrad"];
    const activityColors = ["green", "yellow", "blue"];

    for(let i = 0; i < activityNames.length; i++) {
      if (this.containsString(routeName, activityNames[i])) {
        this.gpxColor = activityColors[i];
      }
    }
    return this.gpxColor;
  }

  containsString(mainString: string, subString: string): boolean {
    return mainString.indexOf(subString) !== -1;
  }

  onFileSelected(event: any) {
    const files = event.target.files;
    for (let i = 0; i < files.length; i++) {
      const reader = new FileReader();
      reader.onload = (e: any) => {
        const gpxData = e.target.result;
        const geojson = gpx(new DOMParser().parseFromString(gpxData, 'text/xml'));
        if (geojson && geojson.features && geojson.features.length > 0) {
          const feature = geojson.features[0];
          if (feature.geometry && feature.geometry.type === 'LineString') {
            const latlngs = feature.geometry.coordinates.map((c: any) =>
            Leaflet.latLng(c[1], c[0])
            );
            this.latlongs = latlngs;

            // get name of gpx
            const routeName = geojson.features[0].properties['name'];            

            const track = Leaflet.polyline(latlngs, { color: this.getActivityColor(routeName), opacity: this.opacity }).addTo(this.map);
            this.map.fitBounds(track.getBounds());
          }
        }
      };
      reader.readAsText(files[i]);
    }
  }

  onOpacityChange() {
    this.map.eachLayer((layer: any) => {
      if (layer instanceof Leaflet.Polyline) {
        layer.setStyle({ opacity: this.opacity });
      }
    });
  }

  async saveMapImage(): Promise<void> {
    // Füge das node-Element in den Container ein
    const mapContainer = document.getElementById('map-container');

    const rect = mapContainer.getBoundingClientRect();
    console.log('x:', rect.x, 'y:', rect.y, 'width:', rect.width, 'heigth:', rect.height);

    mapContainer.style.top = 0+'px';
    mapContainer.style.left = 0+'px';

    const excludeElements = document.getElementsByClassName('leaflet-control');

    console.log(mapContainer.style.top);

    // Konvertiere HTML zu Bild
    await htmlToImage.toPng(mapContainer, { 
      filter: (node) => {
        // Elemente mit der Klasse "exclude-me" ausschließen
        for (let i = 0; i < excludeElements.length; i++) {
          if (excludeElements[i].contains(node)) {
            return false;
          }
        }
        return true;
      }
    })
    .then(function (dataUrl) {
      var link = document.createElement('a');
      link.download = 'map.png';
      link.href = dataUrl;
      link.click();
    })
    .catch(function (error) {
      console.error('Oops, something went wrong!', error);
    });

    // reset container style
    mapContainer.style.top = null;
    mapContainer.style.left = null;


  }
}