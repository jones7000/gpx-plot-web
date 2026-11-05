import { isMarkerElevated, splitTracksByHeight, tracksToGeoJson } from './map3d';

const RED = '#ff0000';
const track = (coordinates: number[][]) => ({ coordinates, color: RED });

describe('isMarkerElevated', () => {
  const withHeight = track([[1, 2, 100], [3, 4, 200]]);
  const partlyWithHeight = track([[1, 2, 100], [3, 4]]);

  it('should follow an elevated track', () => {
    expect(isMarkerElevated([1, 2, 100], [withHeight], true)).toBeTrue();
  });

  it('should stay on the terrain when the height is not used', () => {
    expect(isMarkerElevated([1, 2, 100], [withHeight], false)).toBeFalse();
  });

  it('should stay on the terrain with a track that is draped for lacking heights', () => {
    expect(isMarkerElevated([1, 2, 100], [partlyWithHeight], true)).toBeFalse();
  });

  it('should stay on the terrain for a point without a height', () => {
    expect(isMarkerElevated([3, 4], [withHeight], true)).toBeFalse();
  });
});

describe('splitTracksByHeight', () => {
  const withHeight = track([[1, 2, 100], [3, 4, 200]]);
  const withoutHeight = track([[1, 2], [3, 4]]);
  const partlyWithHeight = track([[1, 2, 100], [3, 4]]);

  it('should lay all tracks on the terrain when the height is not used', () => {
    expect(splitTracksByHeight([withHeight, withoutHeight], false)).toEqual({ draped: [withHeight, withoutHeight], elevated: [] });
  });

  it('should only elevate tracks with a height at every point', () => {
    expect(splitTracksByHeight([withHeight, withoutHeight, partlyWithHeight], true))
      .toEqual({ draped: [withoutHeight, partlyWithHeight], elevated: [withHeight] });
  });
});

describe('tracksToGeoJson', () => {
  it('should create one line per track, with its color', () => {
    const result = tracksToGeoJson([track([[1, 2], [3, 4]]), { coordinates: [[5, 6], [7, 8]], color: '#0000ff' }]);

    expect(result.features.length).toBe(2);
    expect(result.features[0].geometry).toEqual({ type: 'LineString', coordinates: [[1, 2], [3, 4]] });
    expect(result.features[1].properties).toEqual({ color: '#0000ff' });
  });

  it('should handle having no tracks', () => {
    expect(tracksToGeoJson([]).features).toEqual([]);
  });
});
