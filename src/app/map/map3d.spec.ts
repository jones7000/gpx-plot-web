import { tracksToGeoJson } from './map3d';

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
