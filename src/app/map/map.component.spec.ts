import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { LeafletModule } from '@bluehalo/ngx-leaflet';

import { nearestPoint } from './elevation-axis';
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

// Four points along the equator, one degree and one hour apart
const LONG_TRACK = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>long</name><trkseg>
    <trkpt lat="0" lon="0"><ele>100</ele><time>2024-01-01T10:00:00Z</time></trkpt>
    <trkpt lat="0" lon="1"><ele>200</ele><time>2024-01-01T11:00:00Z</time></trkpt>
    <trkpt lat="0" lon="2"><ele>300</ele><time>2024-01-01T12:00:00Z</time></trkpt>
    <trkpt lat="0" lon="3"><ele>400</ele><time>2024-01-01T13:00:00Z</time></trkpt>
  </trkseg></trk>
</gpx>`;

// As LONG_TRACK, but split into two segments
const SEGMENTED_TRACK = LONG_TRACK.replace('<trkpt lat="0" lon="2">', '</trkseg><trkseg><trkpt lat="0" lon="2">');

// Most of the distance lies between the last two points
const UNEVEN_TRACK = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>uneven</name><trkseg>
    <trkpt lat="0" lon="0"><ele>100</ele></trkpt>
    <trkpt lat="0" lon="0.1"><ele>200</ele></trkpt>
    <trkpt lat="0" lon="3"><ele>300</ele></trkpt>
  </trkseg></trk>
</gpx>`;

// As LONG_TRACK, but the second point has no time
const LONG_TRACK_WITH_TIME_GAP = LONG_TRACK.replace('<time>2024-01-01T11:00:00Z</time>', '');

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

  describe('reading files', () => {
    async function uploadInvalid(name: string, content: string): Promise<void> {
      component.onFileSelected({ target: { files: [new File([content], name)] } });
      while (component.fileErrors.length === 0) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      fixture.detectChanges();
    }

    const error = () => fixture.nativeElement.querySelector('.file-error')?.textContent;

    it('should join the segments of a track', async () => {
      await upload('segments.gpx', SEGMENTED_TRACK);

      const entry = component.uploadedFiles[0];
      expect(entry.coords.length).toBe(4);
      expect(entry.track.getLatLngs().length).toBe(4);
      expect(entry.elapsed).toEqual([0, 3600, 7200, 10800]);
      expect(entry.distances[3]).toBeCloseTo(333.58, 1);
      expect(component.saveDisabled).toBeFalse();
    });

    it('should report a file that is not XML', async () => {
      await uploadInvalid('broken.gpx', 'not a gpx file');

      expect(error()).toContain('„broken.gpx“ ist keine gültige GPX-Datei');
      expect(component.uploadedFiles.length).toBe(0);
    });

    it('should report a file without a track', async () => {
      await uploadInvalid('waypoints.gpx', `<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="0" lon="0"></wpt></gpx>`);

      expect(error()).toContain('„waypoints.gpx“ enthält keine Strecke');
    });

    it('should keep saving disabled after an invalid file', async () => {
      await uploadInvalid('broken.gpx', 'not a gpx file');

      expect(component.saveDisabled).toBeTrue();
    });

    it('should forget the errors with the next selection', async () => {
      await uploadInvalid('broken.gpx', 'not a gpx file');

      await upload('long.gpx', LONG_TRACK);

      expect(error()).toBeUndefined();
    });
  });

  describe('elevation profile sharpness', () => {
    const canvas = (): HTMLCanvasElement => fixture.nativeElement.querySelector('#elevation-canvas');
    let originalRatio: PropertyDescriptor | undefined;

    function setDevicePixelRatio(ratio: number) {
      Object.defineProperty(window, 'devicePixelRatio', { value: ratio, configurable: true });
    }

    beforeEach(() => {
      originalRatio = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    });

    afterEach(() => {
      if (originalRatio) {
        Object.defineProperty(window, 'devicePixelRatio', originalRatio);
      } else {
        delete (window as any).devicePixelRatio;
      }
    });

    it('should draw at the resolution of the screen, at the same size', async () => {
      setDevicePixelRatio(3);
      await upload('long.gpx', LONG_TRACK);

      const rect = canvas().getBoundingClientRect();
      expect(canvas().width).toBe(Math.round(rect.width * 3));
      expect(canvas().height).toBe(134 * 3);
      expect(rect.height).toBe(134);
    });

    it('should keep the text at its size in CSS pixels', async () => {
      setDevicePixelRatio(2);
      await upload('long.gpx', LONG_TRACK);

      const transform = canvas().getContext('2d')!.getTransform();
      expect(transform.a).toBeCloseTo(2, 1);
      expect(transform.d).toBe(2);
    });

    it('should use the ratio of the export instead while exporting in 3D', async () => {
      setDevicePixelRatio(3);
      await upload('long.gpx', LONG_TRACK);
      component.mapMode = '3d';
      component.isExporting = true;
      component.exportSettings.pixelRatio = 2;

      component.updateElevationProfile();

      expect(canvas().height).toBe(134 * 2);
    });

    it('should not scale up while exporting in 2D, which has enlarged the map already', async () => {
      setDevicePixelRatio(3);
      await upload('long.gpx', LONG_TRACK);
      component.isExporting = true;
      component.exportSettings.pixelRatio = 2;

      component.updateElevationProfile();

      expect(canvas().height).toBe(134);
    });
  });

  it('should have the zoom buttons in the top right corner, as far from the edges as the panel', () => {
    const element: HTMLElement = fixture.nativeElement;
    const wrapper = element.querySelector('#map-wrapper')!.getBoundingClientRect();
    const zoom = element.querySelector('.leaflet-top.leaflet-right .leaflet-control-zoom')!.getBoundingClientRect();
    const panel = element.querySelector('.panel')!.getBoundingClientRect();

    expect(panel.left - wrapper.left).toBe(16);
    expect(panel.top - wrapper.top).toBe(16);
    expect(wrapper.right - zoom.right).toBe(16);
    expect(zoom.top - wrapper.top).toBe(16);
  });

  it('should toggle the menu with all of the title bar', () => {
    const element: HTMLElement = fixture.nativeElement;
    const panelElement = element.querySelector('.panel')!;
    const panel = panelElement.getBoundingClientRect();
    const bar = element.querySelector('.panel-toggle')!.getBoundingClientRect();

    // A panel too high for a small window has a scrollbar next to the bar
    expect(bar.width).toBeCloseTo(panelElement.clientWidth, 0);
    expect(bar.left).toBeCloseTo(panel.left, 0);
    expect(bar.top).toBeCloseTo(panel.top, 0);
    expect(bar.height).toBeGreaterThanOrEqual(44);
  });

  describe('hiding tracks', () => {
    const eyes = (): HTMLButtonElement[] => Array.from(fixture.nativeElement.querySelectorAll('.visibility-btn'));

    function toggle(index: number) {
      eyes()[index].click();
      fixture.detectChanges();
    }

    it('should place the eye directly before the remove button', async () => {
      await upload('a.gpx', LONG_TRACK);

      expect(eyes()[0].nextElementSibling?.classList.contains('remove-btn')).toBeTrue();
    });

    it('should hide and show the track again, keeping the file loaded', async () => {
      await upload('a.gpx', LONG_TRACK);
      const entry = component.uploadedFiles[0];

      toggle(0);
      expect(component.map.hasLayer(entry.track)).toBeFalse();
      expect(component.uploadedFiles.length).toBe(1);
      expect(eyes()[0].getAttribute('aria-label')).toBe('Strecke einblenden');
      expect(eyes()[0].getAttribute('aria-pressed')).toBe('true');

      toggle(0);
      expect(component.map.hasLayer(entry.track)).toBeTrue();
      expect(eyes()[0].getAttribute('aria-label')).toBe('Strecke ausblenden');
    });

    it('should only hide the chosen track', async () => {
      await upload('a.gpx', LONG_TRACK);
      await upload('b.gpx', LONG_TRACK);
      const [a, b] = component.uploadedFiles;

      toggle(0);

      expect(component.map.hasLayer(a.track)).toBeFalse();
      expect(component.map.hasLayer(b.track)).toBeTrue();
    });

    it('should leave out hidden tracks in the 3D map', async () => {
      await upload('a.gpx', TRACK_WITH_TIME);
      await upload('b.gpx', TRACK_WITH_TIME);
      const map3d = jasmine.createSpyObj('Map3d', ['setTracks']);
      (component as any).map3d = map3d;

      toggle(0);

      const [b] = map3d.setTracks.calls.mostRecent().args[0];
      expect(map3d.setTracks.calls.mostRecent().args[0].length).toBe(1);
      expect(b.color).toBe(component.uploadedFiles[1].color);

      toggle(0);
      expect(map3d.setTracks.calls.mostRecent().args[0].length).toBe(2);
    });

    it('should keep a hidden track hidden when switching the map style', async () => {
      await upload('a.gpx', LONG_TRACK);
      toggle(0);

      component.selectedMapStyle = 'satellite';
      component.switchMapStyle();

      expect(component.map.hasLayer(component.uploadedFiles[0].track)).toBeFalse();
    });

    it('should hide the profile along with the only track', async () => {
      await upload('a.gpx', LONG_TRACK);
      const profile: HTMLElement = fixture.nativeElement.querySelector('#elevation-profile');
      expect(profile.style.display).toBe('block');

      toggle(0);
      expect(profile.style.display).toBe('none');
      expect(fixture.nativeElement.querySelector('.elevation-trim')).toBeNull();

      toggle(0);
      expect(profile.style.display).toBe('block');
    });

    it('should show the profile of the only track still visible', async () => {
      await upload('a.gpx', LONG_TRACK);
      await upload('b.gpx', LONG_TRACK);
      expect(component.singleFile).toBeNull();

      toggle(0);

      expect(component.singleFile).toBe(component.uploadedFiles[1]);
      expect((fixture.nativeElement.querySelector('#elevation-profile') as HTMLElement).style.display).toBe('block');
    });

    it('should stop showing the position when hiding the track', async () => {
      await upload('a.gpx', LONG_TRACK);
      const profile: HTMLElement = fixture.nativeElement.querySelector('.elevation-trim');
      profile.dispatchEvent(new PointerEvent('pointermove', { clientX: profile.getBoundingClientRect().left + 100 }));
      expect(component.hoveredPoint).not.toBeNull();

      toggle(0);

      expect(component.hoveredPoint).toBeNull();
      expect(component.map.hasLayer((component as any).hoverMarker)).toBeFalse();
    });

    it('should apply changes made while hidden', async () => {
      await upload('a.gpx', LONG_TRACK);
      const entry = component.uploadedFiles[0];
      toggle(0);

      component.opacity = 0.5;
      component.onOpacityChange();
      (fixture.nativeElement.querySelector('.track-color') as HTMLInputElement).value = '#00ff00';
      fixture.nativeElement.querySelector('.track-color').dispatchEvent(new Event('input'));
      toggle(0);

      expect(entry.track.options.opacity).toBe(0.5);
      expect(entry.track.options.color).toBe('#00ff00');
    });

    it('should remove a hidden track', async () => {
      await upload('a.gpx', LONG_TRACK);
      toggle(0);

      component.removeFile(0);

      expect(component.uploadedFiles.length).toBe(0);
    });
  });

  describe('track colors', () => {
    const colorInputs = (): HTMLInputElement[] => Array.from(fixture.nativeElement.querySelectorAll('.track-color'));

    function pick(input: HTMLInputElement, color: string) {
      input.value = color;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    it('should give each new track its own color', async () => {
      await upload('a.gpx', LONG_TRACK);
      await upload('b.gpx', LONG_TRACK);

      const [a, b] = component.uploadedFiles;
      expect(a.color).not.toBe(b.color);
      expect(a.track.options.color).toBe(a.color);
      expect(b.track.options.color).toBe(b.color);
      expect(colorInputs().map(input => input.value)).toEqual([a.color, b.color]);
    });

    it('should not repeat a color after removing a file', async () => {
      await upload('a.gpx', LONG_TRACK);
      await upload('b.gpx', LONG_TRACK);
      await upload('c.gpx', LONG_TRACK);

      component.removeFile(0);
      await upload('d.gpx', LONG_TRACK);

      const colors = component.uploadedFiles.map(entry => entry.color);
      expect(new Set(colors).size).toBe(3);
    });

    it('should still find a color with more tracks than colors', async () => {
      for (let i = 0; i < 7; i++) {
        await upload(`${i}.gpx`, LONG_TRACK);
      }

      expect(component.uploadedFiles[6].color).toMatch(/^#[0-9a-f]{6}$/);
    });

    it('should change the color of only the chosen track', async () => {
      await upload('a.gpx', LONG_TRACK);
      await upload('b.gpx', LONG_TRACK);
      const [a, b] = component.uploadedFiles;
      const otherColor = b.color;

      pick(colorInputs()[0], '#00ff00');

      expect(a.color).toBe('#00ff00');
      expect(a.track.options.color).toBe('#00ff00');
      expect(b.color).toBe(otherColor);
      expect(b.track.options.color).toBe(otherColor);
    });

    it('should draw the elevation profile in the color of the track', async () => {
      await upload('a.gpx', LONG_TRACK);
      const canvas: HTMLCanvasElement = fixture.nativeElement.querySelector('#elevation-canvas');
      const context = canvas.getContext('2d')!;
      const strokes: unknown[] = [];
      const stroke = context.stroke.bind(context);
      spyOn(context, 'stroke').and.callFake(() => { strokes.push(context.strokeStyle); stroke(); });

      pick(colorInputs()[0], '#00ff00');

      expect(strokes).toContain('#00ff00');
    });

    it('should pass the color on to the 3D map', async () => {
      await upload('a.gpx', TRACK_WITH_TIME);
      const map3d = jasmine.createSpyObj('Map3d', ['setTracks']);
      (component as any).map3d = map3d;

      pick(colorInputs()[0], '#00ff00');

      expect(map3d.setTracks).toHaveBeenCalledWith([{ coordinates: [[0, 0, 100], [1, 0, 200]], color: '#00ff00' }]);
    });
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
    expect(component.saveDisabled).toBeFalse();
    expect(fixture.nativeElement.querySelector('.file-name').textContent).toContain('timed.gpx');
  });

  it('should show the elevation profile by default', async () => {
    await upload('timed.gpx', TRACK_WITH_TIME);

    const element: HTMLElement = fixture.nativeElement;
    expect((element.querySelector('#elevation-profile') as HTMLElement).style.display).toBe('block');
  });

  it('should know the distance and time at each point', async () => {
    await upload('long.gpx', LONG_TRACK);
    await upload('gap.gpx', LONG_TRACK_WITH_TIME_GAP);

    const [timed, gap] = component.uploadedFiles;
    expect(timed.distances.length).toBe(4);
    expect(timed.distances[2]).toBeCloseTo(222.39, 1);
    expect(timed.elapsed).toEqual([0, 3600, 7200, 10800]);
    expect(gap.elapsed).toBeNull();
  });

  it('should have no times for tracks without timestamps', async () => {
    await upload('untimed.gpx', TRACK_WITHOUT_TIME);

    expect(component.uploadedFiles[0].elapsed).toBeNull();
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
    const profile = () => (fixture.nativeElement.querySelector('#elevation-profile') as HTMLElement).style.display;
    await upload('a.gpx', TRACK_WITH_TIME);
    expect(profile()).toBe('block');

    await upload('b.gpx', TRACK_WITH_TIME);
    expect(profile()).toBe('none');

    component.removeFile(1);
    expect(profile()).toBe('block');
  });

  it('should keep tracks when switching the map style', async () => {
    await upload('timed.gpx', TRACK_WITH_TIME);
    const track = component.uploadedFiles[0].track;

    component.selectedMapStyle = 'streets';
    component.switchMapStyle();

    expect(component.map.hasLayer(track)).toBeTrue();
    expect(component.map.hasLayer(component.mapLayers['streets'])).toBeTrue();
  });

  describe('satellite labels', () => {
    const checkbox = (): HTMLInputElement | null => fixture.nativeElement.querySelector('#showSatelliteLabels');
    const labelsShown = () => component.satelliteLabelLayers.map(layer => component.map.hasLayer(layer));

    function selectStyle(style: string) {
      component.selectedMapStyle = style;
      component.switchMapStyle();
      fixture.detectChanges();
    }

    function toggle() {
      checkbox()!.click();
      fixture.detectChanges();
    }

    it('should only offer the checkbox on the satellite style', () => {
      expect(checkbox()).toBeNull();

      selectStyle('satellite');
      expect(checkbox()).not.toBeNull();

      selectStyle('satellitelite');
      expect(checkbox()).toBeNull();
    });

    it('should hide the labels at first', () => {
      selectStyle('satellite');

      expect(checkbox()!.checked).toBeFalse();
      expect(labelsShown()).toEqual([false, false]);
    });

    it('should show and hide the labels without touching the imagery', async () => {
      selectStyle('satellite');
      await fixture.whenStable();
      const imagery = component.mapLayers['satellite'];
      const removeImagery = spyOn(imagery, 'remove').and.callThrough();

      toggle();
      expect(labelsShown()).toEqual([true, true]);

      toggle();
      expect(labelsShown()).toEqual([false, false]);
      expect(removeImagery).not.toHaveBeenCalled();
      expect(component.map.hasLayer(imagery)).toBeTrue();
    });

    it('should keep the choice while on another map style', async () => {
      selectStyle('satellite');
      await fixture.whenStable();
      toggle();

      selectStyle('light');
      expect(labelsShown()).toEqual([false, false]);

      selectStyle('satellite');
      expect(labelsShown()).toEqual([true, true]);
    });

    it('should wait for the label tiles before exporting', async () => {
      selectStyle('satellite');
      component.showSatelliteLabels = true;
      component.onShowSatelliteLabelsChange();
      spyOn(component.mapLayers['satellite'], 'isLoading').and.returnValue(false);
      spyOn(component.satelliteLabelLayers[0], 'isLoading').and.returnValue(false);
      const places = spyOn(component.satelliteLabelLayers[1], 'isLoading').and.returnValues(true, false);

      await (component as any).waitForTilesToLoad();

      expect(places).toHaveBeenCalledTimes(2);
    });

    it('should pass the choice on to the 3D map', async () => {
      const map3d = jasmine.createSpyObj('Map3d', ['setShowLabels']);
      (component as any).map3d = map3d;
      component.showSatelliteLabels = true;

      component.onShowSatelliteLabelsChange();

      expect(map3d.setShowLabels).toHaveBeenCalledWith(true);
    });

    it('should follow the 3D map style in 3D mode', async () => {
      spyOn(component as any, 'createMap3d').and.resolveTo(jasmine.createSpyObj('Map3d', ['setStyle']));
      await component.setMapMode('3d');
      fixture.detectChanges();
      expect(checkbox()).not.toBeNull();

      component.selected3dStyle = 'light';
      fixture.detectChanges();
      expect(checkbox()).toBeNull();
    });
  });

  it('should wait for the tiles to load before exporting', async () => {
    const isLoading = spyOn(component.mapLayers['light'], 'isLoading').and.returnValues(true, true, false);

    await (component as any).waitForTilesToLoad();

    expect(isLoading).toHaveBeenCalledTimes(3);
  });

  describe('hovering the track on the map', () => {
    const element = (selector: string): HTMLElement => fixture.nativeElement.querySelector(selector);

    /** Moves the pointer to a location, plus an offset in pixels */
    function moveTo(lat: number, lng: number, offsetY = 0) {
      const containerPoint = component.map.latLngToContainerPoint([lat, lng]).add([0, offsetY]);
      component.map.fire('mousemove', { latlng: component.map.containerPointToLatLng(containerPoint), containerPoint });
      fixture.detectChanges();
    }

    it('should move the cursor in the profile to the point', async () => {
      await upload('long.gpx', LONG_TRACK);

      moveTo(0, 2);

      expect(component.hoveredPoint).toBe(2);
      expect(element('.elevation-cursor-label').textContent).toContain('300 m');
      expect(component.map.hasLayer((component as any).hoverMarker)).toBeTrue();
    });

    it('should react between two points that are far apart', async () => {
      await upload('long.gpx', LONG_TRACK);

      moveTo(0, 1.3);
      expect(component.hoveredPoint).toBe(1);

      moveTo(0, 1.7);
      expect(component.hoveredPoint).toBe(2);
    });

    it('should allow for some distance to the line', async () => {
      await upload('long.gpx', LONG_TRACK);

      moveTo(0, 1, 10);
      expect(component.hoveredPoint).toBe(1);

      moveTo(0, 1, 30);
      expect(component.hoveredPoint).toBeNull();
      expect(element('.elevation-cursor')).toBeNull();
    });

    it('should only react to the selection, which is all that is drawn', async () => {
      await upload('long.gpx', LONG_TRACK);
      const entry = component.uploadedFiles[0];
      entry.trimStart = 2;
      (component as any).applyTrim(entry);

      moveTo(0, 3);
      expect(component.hoveredPoint).toBe(3);

      moveTo(0, 0.5);
      expect(component.hoveredPoint).toBeNull();
    });

    it('should stop when the pointer leaves the map', async () => {
      await upload('long.gpx', LONG_TRACK);
      moveTo(0, 2);

      component.map.fire('mouseout');

      expect(component.hoveredPoint).toBeNull();
    });

    it('should not react without a profile', async () => {
      await upload('long.gpx', LONG_TRACK);
      component.toggleElevationProfile();

      moveTo(0, 2);
      expect(component.hoveredPoint).toBeNull();

      component.toggleElevationProfile();
      await upload('second.gpx', LONG_TRACK);
      moveTo(0, 2);
      expect(component.hoveredPoint).toBeNull();
    });

    it('should use the point that the 3D map reports, within the selection', async () => {
      await upload('long.gpx', LONG_TRACK);
      const map3d = jasmine.createSpyObj('Map3d', ['setMarker', 'setTracks']);
      (component as any).map3d = map3d;
      const entry = component.uploadedFiles[0];
      entry.trimStart = 1;

      (component as any).onTrackHover(1);

      expect(component.hoveredPoint).toBe(2);
      expect(map3d.setMarker).toHaveBeenCalledWith([2, 0, 300]);
    });
  });

  describe('clicking the elevation profile', () => {
    const profile = (): HTMLElement => fixture.nativeElement.querySelector('.elevation-trim');

    function clickAt(fraction: number, target: HTMLElement = profile()) {
      const rect = profile().getBoundingClientRect();
      const clientX = rect.left + 45 + fraction * (rect.width - 55);
      target.dispatchEvent(new PointerEvent('pointerdown', { clientX, bubbles: true }));
      target.dispatchEvent(new MouseEvent('click', { clientX, bubbles: true }));
    }

    it('should center the 2D map on the point', async () => {
      await upload('long.gpx', LONG_TRACK);
      const panTo = spyOn(component.map, 'panTo');

      clickAt(2 / 3);

      expect(panTo).toHaveBeenCalledOnceWith([0, 2]);
    });

    it('should center the 3D map on the point in 3D mode', async () => {
      await upload('long.gpx', LONG_TRACK);
      const map3d = jasmine.createSpyObj('Map3d', ['panTo', 'setMarker', 'setTracks', 'fitCoordinates']);
      spyOn(component as any, 'createMap3d').and.resolveTo(map3d);
      await component.setMapMode('3d');
      const panTo = spyOn(component.map, 'panTo');

      clickAt(2 / 3);

      expect(map3d.panTo).toHaveBeenCalledOnceWith([2, 0, 300]);
      expect(panTo).not.toHaveBeenCalled();
    });

    it('should do nothing next to the chart', async () => {
      await upload('long.gpx', LONG_TRACK);
      const panTo = spyOn(component.map, 'panTo');

      clickAt(-0.01);

      expect(panTo).not.toHaveBeenCalled();
    });

    it('should not react to a handle', async () => {
      await upload('long.gpx', LONG_TRACK);
      const panTo = spyOn(component.map, 'panTo');

      clickAt(0.5, fixture.nativeElement.querySelector('.trim-handle'));

      expect(panTo).not.toHaveBeenCalled();
    });

    it('should not react to the end of dragging a handle outside of it', async () => {
      await upload('long.gpx', LONG_TRACK);
      const panTo = spyOn(component.map, 'panTo');
      const handle: HTMLElement = fixture.nativeElement.querySelector('.trim-handle');

      handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      profile().dispatchEvent(new MouseEvent('click', { clientX: profile().getBoundingClientRect().left + 200, bubbles: true }));

      expect(panTo).not.toHaveBeenCalled();
    });
  });

  describe('hovering the elevation profile', () => {
    const element = (selector: string): HTMLElement => fixture.nativeElement.querySelector(selector);
    const markerOnMap = () => component.map.hasLayer((component as any).hoverMarker);
    const markerLng = () => (component as any).hoverMarker.getLatLng().lng;

    /** Moves the pointer to a fraction of the chart area */
    function hover(fraction: number) {
      const rect = element('.elevation-trim').getBoundingClientRect();
      const clientX = rect.left + 45 + fraction * (rect.width - 55);
      element('.elevation-trim').dispatchEvent(new PointerEvent('pointermove', { clientX }));
      fixture.detectChanges();
    }

    function leave() {
      element('.elevation-trim').dispatchEvent(new PointerEvent('pointerleave'));
      fixture.detectChanges();
    }

    it('should show nothing until the profile is hovered', async () => {
      await upload('long.gpx', LONG_TRACK);

      expect(element('.elevation-cursor')).toBeNull();
      expect(markerOnMap()).toBeFalse();
    });

    it('should mark the hovered point on the map', async () => {
      await upload('long.gpx', LONG_TRACK);

      hover(2 / 3);

      expect(markerOnMap()).toBeTrue();
      expect(markerLng()).toBe(2);
    });

    it('should line up the cursor with the hovered point', async () => {
      await upload('long.gpx', LONG_TRACK);

      hover(1 / 3);

      const rect = element('.elevation-trim').getBoundingClientRect();
      const cursor = element('.elevation-cursor').getBoundingClientRect();
      const expected = rect.left + 45 + (rect.width - 55) / 3;
      expect(cursor.left + cursor.width / 2).toBeCloseTo(expected, 0);
    });

    it('should place the cursor by distance on an unevenly recorded track', async () => {
      await upload('uneven.gpx', UNEVEN_TRACK);

      hover(0.03);
      expect(component.hoveredPoint).toBe(1);
      const rect = element('.elevation-trim').getBoundingClientRect();
      const cursor = element('.elevation-cursor').getBoundingClientRect();
      const expected = rect.left + 45 + (rect.width - 55) * (0.1 / 3);
      expect(cursor.left + cursor.width / 2).toBeCloseTo(expected, 0);

      hover(0.6);
      expect(component.hoveredPoint).toBe(2);
    });

    it('should show the distance, height and time of the hovered point', async () => {
      await upload('long.gpx', LONG_TRACK);

      hover(1 / 3);

      expect(element('.elevation-cursor-label').textContent).toBe('111.19 km · 200 m · 1:00:00');
    });

    it('should leave out the time for a track without times', async () => {
      await upload('long.gpx', LONG_TRACK_WITH_TIME_GAP);

      hover(1 / 3);

      expect(element('.elevation-cursor-label').textContent).toBe('111.19 km · 200 m');
    });

    it('should keep the label inside the profile in the second half', async () => {
      await upload('long.gpx', LONG_TRACK);

      hover(1);

      const label = element('.elevation-cursor-label').getBoundingClientRect();
      expect(label.right).toBeLessThanOrEqual(element('.elevation-trim').getBoundingClientRect().right);
    });

    it('should reach both ends of the track', async () => {
      await upload('long.gpx', LONG_TRACK);

      hover(0);
      expect(markerLng()).toBe(0);

      hover(1);
      expect(markerLng()).toBe(3);
    });

    it('should stop showing the position when the pointer leaves the profile', async () => {
      await upload('long.gpx', LONG_TRACK);
      hover(0.5);

      leave();

      expect(element('.elevation-cursor')).toBeNull();
      expect(markerOnMap()).toBeFalse();
    });

    it('should show nothing next to the chart', async () => {
      await upload('long.gpx', LONG_TRACK);
      hover(0.5);

      hover(-0.01);

      expect(element('.elevation-cursor')).toBeNull();
      expect(markerOnMap()).toBeFalse();
    });

    it('should stop showing the position when a second file is added', async () => {
      await upload('long.gpx', LONG_TRACK);
      hover(0.5);

      // The same bounds, as Leaflet's timer of an animated zoom would otherwise outlive the map of this test
      await upload('second.gpx', LONG_TRACK);

      expect(component.hoveredPoint).toBeNull();
      expect(markerOnMap()).toBeFalse();
    });

    it('should stop showing the position when the file is removed', async () => {
      await upload('long.gpx', LONG_TRACK);
      hover(0.5);

      component.removeFile(0);

      expect(component.hoveredPoint).toBeNull();
      expect(markerOnMap()).toBeFalse();
    });

    it('should show the marker again after the map style was switched', async () => {
      await upload('long.gpx', LONG_TRACK);
      hover(0);

      component.switchMapStyle();
      hover(1);

      expect(markerOnMap()).toBeTrue();
    });

    it('should pass the position on to the 3D map', async () => {
      await upload('long.gpx', LONG_TRACK);
      const map3d = jasmine.createSpyObj('Map3d', ['setTracks', 'setMarker', 'fitCoordinates']);
      spyOn(component as any, 'createMap3d').and.resolveTo(map3d);
      await component.setMapMode('3d');

      hover(1 / 3);
      expect(map3d.setMarker).toHaveBeenCalledWith([1, 0, 200]);

      leave();
      expect(map3d.setMarker).toHaveBeenCalledWith(null);
    });
  });

  describe('trimming', () => {
    const handles = (): HTMLInputElement[] => Array.from(fixture.nativeElement.querySelectorAll('.trim-handle'));

    /** Moves a handle to where a point lies on the chart */
    function drag(handle: HTMLInputElement, point: number) {
      handle.value = String(component.uploadedFiles[0].distances[point]);
      handle.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    /** The point that a handle is at */
    const pointOf = (handle: HTMLInputElement) => nearestPoint(component.uploadedFiles[0].distances, Number(handle.value));

    function press(handle: HTMLInputElement, key: string) {
      handle.dispatchEvent(new KeyboardEvent('keydown', { key }));
      fixture.detectChanges();
    }

    it('should place the handles by distance on an unevenly recorded track', async () => {
      await upload('uneven.gpx', UNEVEN_TRACK);
      const [start] = handles();

      expect(Number(start.max)).toBeCloseTo(333.58, 1);
      drag(start, 1);

      expect(Number(start.value)).toBeCloseTo(11.12, 1);
      expect(component.uploadedFiles[0].trimStart).toBe(1);
    });

    it('should snap a handle to the closest point', async () => {
      await upload('uneven.gpx', UNEVEN_TRACK);
      const [start] = handles();

      start.value = '50';
      start.dispatchEvent(new Event('input'));

      expect(component.uploadedFiles[0].trimStart).toBe(1);
      expect(Number(start.value)).toBeCloseTo(11.12, 1);
    });

    it('should go from point to point with the arrow keys, however far apart they are', async () => {
      await upload('uneven.gpx', UNEVEN_TRACK);
      const [start, end] = handles();
      const entry = component.uploadedFiles[0];

      press(end, 'ArrowLeft');
      expect(entry.trimEnd).toBe(1);
      expect(pointOf(end)).toBe(1);

      press(end, 'ArrowRight');
      expect(entry.trimEnd).toBe(2);

      press(end, 'ArrowRight');
      expect(entry.trimEnd).toBe(2);

      press(start, 'ArrowLeft');
      expect(entry.trimStart).toBe(0);
    });

    it('should include points in the same place at the end of the track', async () => {
      const stationaryEnd = LONG_TRACK.replace('</trkseg>', '<trkpt lat="0" lon="3"><ele>400</ele><time>2024-01-01T14:00:00Z</time></trkpt></trkseg>');
      await upload('stationary.gpx', stationaryEnd);
      const [, end] = handles();

      drag(end, 1);
      drag(end, 4);

      expect(component.uploadedFiles[0].trimEnd).toBe(4);
      expect(component.isTrimmed(component.uploadedFiles[0])).toBeFalse();
    });

    it('should select the whole track at first', async () => {
      await upload('long.gpx', LONG_TRACK);

      const [start, end] = handles();
      expect(pointOf(start)).toBe(0);
      expect(pointOf(end)).toBe(3);
      expect(fixture.nativeElement.querySelector('.trim-reset')).toBeNull();
    });

    it('should cut the track down to the selection', async () => {
      await upload('long.gpx', LONG_TRACK);
      const [start, end] = handles();

      drag(start, 1);
      drag(end, 2);

      const entry = component.uploadedFiles[0];
      expect((entry.track.getLatLngs() as L.LatLng[]).map(latlng => latlng.lng)).toEqual([1, 2]);
    });

    it('should keep the whole profile while choosing the selection', async () => {
      await upload('long.gpx', LONG_TRACK);

      drag(handles()[0], 2);

      expect(component.uploadedFiles[0].elevations).toEqual([100, 200, 300, 400]);
    });

    it('should not let the handles cross', async () => {
      await upload('long.gpx', LONG_TRACK);
      const [start, end] = handles();

      drag(end, 1);
      drag(start, 3);
      expect(pointOf(start)).toBe(0);
      expect(component.uploadedFiles[0].trimStart).toBe(0);

      drag(end, 0);
      expect(pointOf(end)).toBe(1);
      expect(component.uploadedFiles[0].trimEnd).toBe(1);
      expect(component.uploadedFiles[0].track.getLatLngs().length).toBe(2);
    });

    it('should keep a handle reachable when both are at the end of the chart', async () => {
      await upload('long.gpx', LONG_TRACK);
      const [start] = handles();

      drag(start, 2);

      expect(start.classList.contains('on-top')).toBeTrue();
    });

    it('should restore the whole track on reset', async () => {
      await upload('long.gpx', LONG_TRACK);
      const [start, end] = handles();
      drag(start, 1);
      drag(end, 2);

      (fixture.nativeElement.querySelector('.trim-reset') as HTMLElement).click();
      fixture.detectChanges();

      const entry = component.uploadedFiles[0];
      expect(entry.track.getLatLngs().length).toBe(4);
      expect(pointOf(start)).toBe(0);
      expect(pointOf(end)).toBe(3);
      expect(fixture.nativeElement.querySelector('.trim-reset')).toBeNull();
    });

    it('should keep the selection in the 3D map', async () => {
      const map3d = jasmine.createSpyObj('Map3d', ['setTracks', 'fitCoordinates']);
      spyOn(component as any, 'createMap3d').and.resolveTo(map3d);
      await component.setMapMode('3d');
      await upload('long.gpx', LONG_TRACK);

      drag(handles()[0], 2);

      expect(map3d.setTracks).toHaveBeenCalledWith([{ coordinates: [[2, 0, 300], [3, 0, 400]], color: component.uploadedFiles[0].color }]);
    });

    it('should only offer the handles for a single file and keep the selection', async () => {
      await upload('a.gpx', LONG_TRACK);
      drag(handles()[0], 1);

      await upload('b.gpx', LONG_TRACK);
      expect(handles().length).toBe(0);
      expect(component.uploadedFiles[0].track.getLatLngs().length).toBe(3);

      component.removeFile(1);
      fixture.detectChanges();
      expect(pointOf(handles()[0])).toBe(1);
    });

    it('should not cover the handles with the panel', async () => {
      await upload('long.gpx', LONG_TRACK);
      component.showExportPanel = true;
      fixture.detectChanges();

      const element: HTMLElement = fixture.nativeElement;
      const panel = element.querySelector('.panel')!.getBoundingClientRect();
      const profile = element.querySelector('#elevation-profile')!.getBoundingClientRect();
      expect(panel.bottom).toBeLessThanOrEqual(profile.top);
    });

    it('should leave the handles out of exports', () => {
      const trim = document.createElement('div');
      trim.classList.add('elevation-trim');

      expect((component as any).isExported(trim)).toBeFalse();
    });
  });

  describe('3D mode', () => {
    let map3d: jasmine.SpyObj<any>;

    beforeEach(() => {
      map3d = jasmine.createSpyObj('Map3d', ['getView', 'jumpTo', 'setStyle', 'setTracks', 'setUseTrackHeight', 'setOpacity', 'fitCoordinates', 'prepareExport', 'finishExport']);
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
      expect(map3d.setTracks).toHaveBeenCalledWith([{ coordinates: [[0, 0, 100], [1, 0, 200]], color: component.uploadedFiles[0].color }]);
      expect(map3d.fitCoordinates).toHaveBeenCalledWith([[0, 0], [1, 0]]);

      component.opacity = 0.5;
      component.onOpacityChange();
      expect(map3d.setOpacity).toHaveBeenCalledWith(0.5);

      component.removeFile(0);
      expect(map3d.setTracks).toHaveBeenCalledWith([]);
    });

    it('should only offer the track height in 3D and leave it off by default', async () => {
      const checkbox = (): HTMLInputElement | null => fixture.nativeElement.querySelector('#useTrackHeight');
      fakeMap3d();
      expect(checkbox()).toBeNull();

      await component.setMapMode('3d');
      fixture.detectChanges();
      await fixture.whenStable();

      expect(component.useTrackHeight).toBeFalse();
      expect(checkbox()?.checked).toBeFalse();
    });

    it('should pass the track height setting to the 3D map', async () => {
      fakeMap3d();
      await component.setMapMode('3d');

      component.useTrackHeight = true;
      component.onUseTrackHeightChange();

      expect(map3d.setUseTrackHeight).toHaveBeenCalledWith(true);
    });

    it('should only allow the track height if a track has heights', async () => {
      await upload('untimed.gpx', TRACK_WITHOUT_TIME);
      expect(component.hasTrackHeights()).toBeFalse();

      await upload('timed.gpx', TRACK_WITH_TIME);
      expect(component.hasTrackHeights()).toBeTrue();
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
