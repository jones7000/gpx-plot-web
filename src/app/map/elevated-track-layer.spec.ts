import { MercatorCoordinate } from 'maplibre-gl';
import { buildElevatedLine, projectToScreen, translateMatrix } from './elevated-track-layer';

describe('buildElevatedLine', () => {
  const FLOATS_PER_VERTEX = 10;
  const position = (line: { vertices: Float32Array }, vertex: number) => Array.from(line.vertices.slice(vertex * FLOATS_PER_VERTEX, vertex * FLOATS_PER_VERTEX + 3));
  const color = (line: { vertices: Float32Array }, vertex: number) => Array.from(line.vertices.slice(vertex * FLOATS_PER_VERTEX + 7, vertex * FLOATS_PER_VERTEX + 10));
  const track = (coordinates: number[][], trackColor = '#ff0000') => ({ coordinates, color: trackColor });

  it('should create a quad of two triangles for each segment', () => {
    const line = buildElevatedLine([track([[7, 46, 1000], [7.1, 46, 1000], [7.2, 46, 1000]])], 1);

    expect(line.vertices.length).toBe(2 * 4 * FLOATS_PER_VERTEX);
    expect(Array.from(line.indices)).toEqual([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6]);
  });

  it('should keep positions relative to the first point', () => {
    const line = buildElevatedLine([track([[7, 46, 1000], [7.1, 46, 1000]])], 1);
    const first = MercatorCoordinate.fromLngLat([7, 46], 1000);

    expect(line.origin).toEqual([first.x, first.y, first.z]);
    expect(position(line, 0)).toEqual([0, 0, 0]);
  });

  it('should multiply the height to match the exaggerated terrain', () => {
    const line = buildElevatedLine([track([[7, 46, 1000], [7, 46, 2000]])], 1.5);

    const expected = MercatorCoordinate.fromLngLat([7, 46], 3000).z - MercatorCoordinate.fromLngLat([7, 46], 1500).z;
    expect(position(line, 2)[2]).toBeCloseTo(expected, 8);
  });

  it('should skip repeated points, which have no direction', () => {
    const line = buildElevatedLine([track([[7, 46, 1000], [7, 46, 1000], [7.1, 46, 1000]])], 1);

    expect(line.indices.length).toBe(6);
  });

  it('should not connect separate tracks', () => {
    const line = buildElevatedLine([track([[7, 46, 1], [7.1, 46, 1]]), track([[8, 46, 1], [8.1, 46, 1]])], 1);

    expect(line.indices.length).toBe(12);
  });

  it('should give each track its own color', () => {
    const line = buildElevatedLine([track([[7, 46, 1], [7.1, 46, 1]], '#ff0000'), track([[8, 46, 1], [8.1, 46, 1]], '#0080ff')], 1);

    expect(color(line, 0)).toEqual([1, 0, 0]);
    expect(color(line, 3)).toEqual([1, 0, 0]);
    expect(color(line, 4)[0]).toBe(0);
    expect(color(line, 4)[1]).toBeCloseTo(128 / 255, 5);
    expect(color(line, 4)[2]).toBe(1);
  });

  it('should handle having no tracks', () => {
    const line = buildElevatedLine([], 1);

    expect(line.vertices.length).toBe(0);
    expect(line.indices.length).toBe(0);
  });
});

describe('projectToScreen', () => {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

  it('should turn clip space into pixels, with y pointing down', () => {
    expect(projectToScreen(identity, [0, 0, 0], 200, 100)).toEqual([100, 50]);
    expect(projectToScreen(identity, [1, 1, 0], 200, 100)).toEqual([200, 0]);
    expect(projectToScreen(identity, [-1, -1, 0], 200, 100)).toEqual([0, 100]);
  });

  it('should divide by w', () => {
    const halved = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2];

    expect(projectToScreen(halved, [1, 0, 0], 200, 100)).toEqual([150, 50]);
  });

  it('should have no position behind the camera', () => {
    const behind = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1];

    expect(projectToScreen(behind, [0, 0, 0], 200, 100)).toBeNull();
  });
});

describe('translateMatrix', () => {
  it('should add the origin to what the matrix projects', () => {
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

    expect(Array.from(translateMatrix(identity, [2, 3, 4]).slice(12))).toEqual([2, 3, 4, 1]);
  });

  it('should apply the matrix to the origin', () => {
    const scale = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 1, 1, 1, 1];

    expect(Array.from(translateMatrix(scale, [1, 2, 3]).slice(12))).toEqual([3, 5, 7, 1]);
  });
});
