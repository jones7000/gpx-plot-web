import { readFirstTrack } from './gpx-track';

function feature(geometry: GeoJSON.Geometry, times?: unknown): GeoJSON.Feature {
  return { type: 'Feature', geometry, properties: times ? { coordinateProperties: { times } } : {} };
}

const collection = (...features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features });

describe('readFirstTrack', () => {
  it('should read a line with its times', () => {
    const line = feature({ type: 'LineString', coordinates: [[0, 0], [1, 0]] }, ['a', 'b']);

    expect(readFirstTrack(collection(line))).toEqual({ coords: [[0, 0], [1, 0]], times: ['a', 'b'] });
  });

  it('should join the segments of a track and their times', () => {
    const line = feature({ type: 'MultiLineString', coordinates: [[[0, 0], [1, 0]], [[2, 0], [3, 0]]] }, [['a', 'b'], ['c', 'd']]);

    expect(readFirstTrack(collection(line))).toEqual({ coords: [[0, 0], [1, 0], [2, 0], [3, 0]], times: ['a', 'b', 'c', 'd'] });
  });

  it('should have no times for a track without them', () => {
    const line = feature({ type: 'LineString', coordinates: [[0, 0], [1, 0]] });

    expect(readFirstTrack(collection(line))?.times).toBeUndefined();
  });

  it('should skip what is not a line', () => {
    const waypoint = feature({ type: 'Point', coordinates: [5, 5] });
    const line = feature({ type: 'LineString', coordinates: [[0, 0], [1, 0]] });

    expect(readFirstTrack(collection(waypoint, line))?.coords).toEqual([[0, 0], [1, 0]]);
  });

  it('should find nothing without a line of at least two points', () => {
    expect(readFirstTrack(collection())).toBeNull();
    expect(readFirstTrack(collection(feature({ type: 'Point', coordinates: [5, 5] })))).toBeNull();
    expect(readFirstTrack(collection(feature({ type: 'LineString', coordinates: [[0, 0]] })))).toBeNull();
  });
});
