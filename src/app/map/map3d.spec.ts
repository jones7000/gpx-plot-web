import { splitTracksByHeight, tracksToGeoJson } from './map3d';

describe('splitTracksByHeight', () => {
  const withHeight = [[1, 2, 100], [3, 4, 200]];
  const withoutHeight = [[1, 2], [3, 4]];
  const partlyWithHeight = [[1, 2, 100], [3, 4]];

  it('should lay all tracks on the terrain when the height is not used', () => {
    expect(splitTracksByHeight([withHeight, withoutHeight], false)).toEqual({ draped: [withHeight, withoutHeight], elevated: [] });
  });

  it('should only elevate tracks with a height at every point', () => {
    expect(splitTracksByHeight([withHeight, withoutHeight, partlyWithHeight], true))
      .toEqual({ draped: [withoutHeight, partlyWithHeight], elevated: [withHeight] });
  });
});

describe('tracksToGeoJson', () => {
  it('should create one line per track', () => {
    const result = tracksToGeoJson([[[1, 2], [3, 4]], [[5, 6], [7, 8]]]);

    expect(result.features.length).toBe(2);
    expect(result.features[0].geometry).toEqual({ type: 'LineString', coordinates: [[1, 2], [3, 4]] });
  });

  it('should handle having no tracks', () => {
    expect(tracksToGeoJson([]).features).toEqual([]);
  });
});
