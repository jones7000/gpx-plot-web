export interface GpxTrack {
  coords: number[][];
  times: string[] | undefined;
}

/**
 * Finds the first line of a GPX file converted to GeoJSON. The segments of a track, such as those
 * before and after a pause, become one line, and a track needs at least two points to be drawn.
 */
export function readFirstTrack(geojson: GeoJSON.FeatureCollection): GpxTrack | null {
  for (const feature of geojson.features) {
    const { geometry } = feature;
    if (geometry?.type !== 'LineString' && geometry?.type !== 'MultiLineString') continue;

    const coords = geometry.type === 'LineString' ? geometry.coordinates : geometry.coordinates.flat();
    if (coords.length < 2) continue;

    // A list of times for each segment, if there are several segments
    const times = feature.properties?.['coordinateProperties']?.times as (string | string[])[] | undefined;
    return { coords, times: times?.flat() };
  }
  return null;
}
