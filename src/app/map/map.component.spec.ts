import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { LeafletModule } from '@bluehalo/ngx-leaflet';

import { MapComponent } from './map.component';

// One degree of longitude along the equator, one hour apart
const TRACK_WITH_TIME = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>timed</name><trkseg>
    <trkpt lat="0" lon="0"><ele>100</ele><time>2024-01-01T10:00:00Z</time></trkpt>
    <trkpt lat="0" lon="1"><ele>200</ele><time>2024-01-01T11:00:00Z</time></trkpt>
  </trkseg></trk>
</gpx>`;

const TRACK_WITHOUT_TIME = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>untimed</name><trkseg>
    <trkpt lat="0" lon="0"></trkpt>
    <trkpt lat="0" lon="1"></trkpt>
  </trkseg></trk>
</gpx>`;

describe('MapComponent', () => {
  let component: MapComponent;
  let fixture: ComponentFixture<MapComponent>;

  async function upload(name: string, content: string): Promise<void> {
    const count = component.uploadedFiles.length;
    component.onFileSelected({ target: { files: [new File([content], name)] } });
    while (component.uploadedFiles.length === count) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ FormsModule, LeafletModule ],
      declarations: [ MapComponent ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(MapComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should initialise the leaflet map', () => {
    expect(component.map).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.leaflet-container')).toBeTruthy();
  });

  it('should start with the light map style selected and shown', async () => {
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.selectedMapStyle).toBe('light');
    expect(component.map.hasLayer(component.mapLayers['light'])).toBeTrue();
    expect(fixture.nativeElement.querySelector('#mapStyle').value).toBe('light');
  });

  it('should fill the viewport with the map', () => {
    const rect = fixture.nativeElement.querySelector('#map-container').getBoundingClientRect();

    expect(rect.width).toBe(window.innerWidth);
    expect(rect.height).toBe(window.innerHeight);
  });

  it('should collapse the panel without losing its controls', () => {
    const element: HTMLElement = fixture.nativeElement;
    const body = element.querySelector('.panel-body') as HTMLElement;
    expect(body.hidden).toBeFalse();

    (element.querySelector('.panel-toggle') as HTMLElement).click();
    fixture.detectChanges();

    expect(body.hidden).toBeTrue();
    expect(element.querySelector('#fileInput')).toBeTruthy();
  });

  it('should keep saving disabled until a file is uploaded', () => {
    expect(component.saveDisabled).toBeTrue();
    expect(fixture.nativeElement.querySelector('.save-btn').disabled).toBeTrue();
  });

  it('should parse an uploaded GPX track', async () => {
    await upload('timed.gpx', TRACK_WITH_TIME);

    const entry = component.uploadedFiles[0];
    expect(entry.track.getLatLngs().length).toBe(2);
    expect(entry.elevations).toEqual([100, 200]);
    expect(entry.distance).toBeCloseTo(111.19, 1);
    expect(entry.duration).toBe(3600);
    expect(component.saveDisabled).toBeFalse();
    expect(fixture.nativeElement.querySelector('.file-name').textContent).toContain('timed.gpx');
  });

  it('should show distance and duration overlays', async () => {
    await upload('timed.gpx', TRACK_WITH_TIME);

    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('#distance-overlay')?.textContent).toBe('111.19 km');
    expect(element.querySelector('#duration-overlay')?.textContent).toBe('1:00:00');
  });

  it('should report no duration for tracks without timestamps', async () => {
    await upload('untimed.gpx', TRACK_WITHOUT_TIME);

    expect(component.uploadedFiles[0].duration).toBeNull();
    expect(component.hasDuration()).toBeFalse();
    expect(component.getTotalDuration()).toBeNull();
  });

  it('should sum distance and duration across files', async () => {
    await upload('a.gpx', TRACK_WITH_TIME);
    await upload('b.gpx', TRACK_WITH_TIME);

    expect(component.getTotalDistance()).toBeCloseTo(222.39, 1);
    expect(component.getTotalDuration()).toBe(7200);
  });

  it('should remove a file and its track', async () => {
    await upload('timed.gpx', TRACK_WITH_TIME);
    const track = component.uploadedFiles[0].track;

    component.removeFile(0);

    expect(component.uploadedFiles.length).toBe(0);
    expect(component.map.hasLayer(track)).toBeFalse();
    expect(component.saveDisabled).toBeTrue();
  });

  it('should only allow the elevation profile for a single file', async () => {
    await upload('a.gpx', TRACK_WITH_TIME);
    component.toggleElevationProfile();
    expect(component.exportSettings.showElevation).toBeTrue();

    await upload('b.gpx', TRACK_WITH_TIME);

    expect(component.exportSettings.showElevation).toBeFalse();
  });

  it('should keep tracks when switching the map style', async () => {
    await upload('timed.gpx', TRACK_WITH_TIME);
    const track = component.uploadedFiles[0].track;

    component.selectedMapStyle = 'dark';
    component.switchMapStyle();

    expect(component.map.hasLayer(track)).toBeTrue();
    expect(component.map.hasLayer(component.mapLayers['dark'])).toBeTrue();
  });

  it('should wait for the tiles to load before exporting', async () => {
    const isLoading = spyOn(component.mapLayers['light'], 'isLoading').and.returnValues(true, true, false);

    await (component as any).waitForTilesToLoad();

    expect(isLoading).toHaveBeenCalledTimes(3);
  });

  describe('3D mode', () => {
    let map3d: jasmine.SpyObj<any>;

    beforeEach(() => {
      map3d = jasmine.createSpyObj('Map3d', ['getView', 'jumpTo', 'setStyle', 'setTracks', 'setOpacity', 'fitCoordinates', 'prepareExport', 'finishExport']);
    });

    function fakeMap3d() {
      return spyOn(component as any, 'createMap3d').and.resolveTo(map3d);
    }

    it('should start in 2D without loading the 3D map', () => {
      const createMap3d = fakeMap3d();

      expect(component.mapMode).toBe('2d');
      expect(createMap3d).not.toHaveBeenCalled();
    });

    it('should open at the same place, one zoom level lower', async () => {
      const createMap3d = fakeMap3d();
      component.map.setView([47, 8], 12, { animate: false });

      await component.setMapMode('3d');

      expect(component.mapMode).toBe('3d');
      expect(createMap3d).toHaveBeenCalledOnceWith(jasmine.objectContaining({ lat: 47, lng: 8, zoom: 11 }));
    });

    it('should only show the active map', async () => {
      fakeMap3d();
      await component.setMapMode('3d');
      fixture.detectChanges();

      const element: HTMLElement = fixture.nativeElement;
      expect((element.querySelector('#map-container') as HTMLElement).style.visibility).toBe('hidden');
      expect((element.querySelector('#map-3d-container') as HTMLElement).style.visibility).toBe('visible');
    });

    it('should default to satellite and offer it in the style selector', async () => {
      fakeMap3d();
      await component.setMapMode('3d');
      fixture.detectChanges();
      await fixture.whenStable();

      expect(component.selected3dStyle).toBe('satellite');
      expect(fixture.nativeElement.querySelector('#mapStyle').value).toBe('satellite');
    });

    it('should carry the 3D position back to 2D and reuse the map afterwards', async () => {
      const createMap3d = fakeMap3d();
      map3d.getView.and.returnValue({ lat: 46, lng: 7, zoom: 9 });
      await component.setMapMode('3d');

      await component.setMapMode('2d');
      expect(component.mapMode).toBe('2d');
      expect(component.map.getCenter().lat).toBeCloseTo(46, 5);
      expect(component.map.getZoom()).toBe(10);

      await component.setMapMode('3d');
      expect(createMap3d).toHaveBeenCalledTimes(1);
      expect(map3d.jumpTo).toHaveBeenCalled();
    });

    it('should pass tracks and opacity to the 3D map', async () => {
      fakeMap3d();
      await component.setMapMode('3d');

      await upload('timed.gpx', TRACK_WITH_TIME);
      expect(map3d.setTracks).toHaveBeenCalledWith([[[0, 0], [1, 0]]]);
      expect(map3d.fitCoordinates).toHaveBeenCalledWith([[0, 0], [1, 0]]);

      component.opacity = 0.5;
      component.onOpacityChange();
      expect(map3d.setOpacity).toHaveBeenCalledWith(0.5);

      component.removeFile(0);
      expect(map3d.setTracks).toHaveBeenCalledWith([]);
    });

    it('should move the 3D map to a found location', async () => {
      fakeMap3d();
      await component.setMapMode('3d');

      component.goToLocation({ name: 'Zermatt', west: 7.6, south: 45.9, east: 7.8, north: 46.1 });

      expect(map3d.fitCoordinates).toHaveBeenCalledWith([[7.6, 45.9], [7.8, 46.1]]);
    });

    it('should stay in 2D and show a message when 3D fails', async () => {
      spyOn(component as any, 'createMap3d').and.rejectWith(new Error('no WebGL'));
      spyOn(console, 'error');

      await component.setMapMode('3d');
      fixture.detectChanges();

      expect(component.mapMode).toBe('2d');
      expect(component.isLoading3d).toBeFalse();
      expect(fixture.nativeElement.querySelector('.mode-error')).toBeTruthy();
    });
  });

  describe('location search', () => {
    const answer = (results: object[]) => spyOn(window, 'fetch').and.callFake(async () => new Response(JSON.stringify(results)));
    const zermatt = { display_name: 'Zermatt', boundingbox: ['45.9', '46.1', '7.6', '7.8'] };
    const zurich = { display_name: 'Zürich', boundingbox: ['47.3', '47.4', '8.4', '8.6'] };

    it('should not search for an empty query', async () => {
      const fetchSpy = answer([]);
      component.locationQuery = '   ';

      await component.searchLocation();

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('should go straight to a single result', async () => {
      answer([zermatt]);
      component.locationQuery = 'Zermatt';

      await component.searchLocation();

      expect(component.locationResults).toEqual([]);
      expect(component.map.getBounds().contains([46, 7.7])).toBeTrue();
    });

    it('should let the user choose between several results', async () => {
      answer([zermatt, zurich]);
      component.locationQuery = 'Z';

      await component.searchLocation();
      fixture.detectChanges();

      const buttons: NodeListOf<HTMLElement> = fixture.nativeElement.querySelectorAll('.location-results button');
      expect(buttons.length).toBe(2);

      buttons[1].click();
      expect(component.locationResults).toEqual([]);
      expect(component.map.getBounds().contains([47.35, 8.5])).toBeTrue();
    });

    it('should report when nothing was found', async () => {
      answer([]);
      component.locationQuery = 'xyzzy';

      await component.searchLocation();

      expect(component.locationMessage).toBe('Kein Ort gefunden.');
    });

    it('should report when the search fails', async () => {
      spyOn(window, 'fetch').and.rejectWith(new Error('offline'));
      spyOn(console, 'error');
      component.locationQuery = 'Zermatt';

      await component.searchLocation();

      expect(component.locationMessage).toBe('Die Suche ist gerade nicht verfügbar.');
      expect(component.isSearching).toBeFalse();
    });
  });

  it('should keep the map credits but not the other controls in exports', () => {
    const element = (...classes: string[]) => {
      const div = document.createElement('div');
      div.classList.add(...classes);
      return div;
    };
    const isExported = (node: HTMLElement) => (component as any).isExported(node);

    expect(isExported(element('leaflet-control-attribution', 'leaflet-control'))).toBeTrue();
    expect(isExported(element('maplibregl-ctrl', 'maplibregl-ctrl-attrib'))).toBeTrue();
    expect(isExported(element('leaflet-control-zoom', 'leaflet-control'))).toBeFalse();
    expect(isExported(element('maplibregl-ctrl', 'maplibregl-ctrl-group'))).toBeFalse();
  });

  it('should format durations', () => {
    expect(component.formatDuration(65)).toBe('1:05');
    expect(component.formatDuration(3661)).toBe('1:01:01');
  });

  it('should format distances', () => {
    expect(component.formatDistance(0.5)).toBe('500 m');
    expect(component.formatDistance(12.345)).toBe('12.35 km');
  });
});
