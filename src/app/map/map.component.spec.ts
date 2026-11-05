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

  it('should format durations', () => {
    expect(component.formatDuration(65)).toBe('1:05');
    expect(component.formatDuration(3661)).toBe('1:01:01');
  });

  it('should format distances', () => {
    expect(component.formatDistance(0.5)).toBe('500 m');
    expect(component.formatDistance(12.345)).toBe('12.35 km');
  });
});
