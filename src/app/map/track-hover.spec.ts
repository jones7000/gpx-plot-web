import { closestOnLine, closestToLocation } from './track-hover';

describe('closestOnLine', () => {
  const line: [number, number][] = [[0, 0], [10, 0], [10, 10]];
  const find = (x: number, y: number) => closestOnLine(line.length, i => line[i], x, y);

  it('should measure to the segment and not only to its points', () => {
    expect(find(5, 2)).toEqual(jasmine.objectContaining({ x: 5, y: 0, distance: 2 }));
  });

  it('should pick the point closer to the target within a segment', () => {
    expect(find(4, 1)?.index).toBe(0);
    expect(find(6, 1)?.index).toBe(1);
    expect(find(11, 6)?.index).toBe(2);
  });

  it('should stop at the ends of the line', () => {
    expect(find(-3, 4)).toEqual(jasmine.objectContaining({ index: 0, x: 0, y: 0, distance: 5 }));
  });

  it('should handle repeated points', () => {
    expect(closestOnLine(2, () => [1, 1], 1, 2)).toEqual(jasmine.objectContaining({ distance: 1 }));
  });

  it('should leave out segments with a point that has no position', () => {
    const points = [[0, 0], null, [10, 0], [20, 0]] as ([number, number] | null)[];

    expect(closestOnLine(4, i => points[i], 1, 0)).toEqual(jasmine.objectContaining({ index: 2, x: 10, distance: 9 }));
  });

  it('should find nothing without a segment', () => {
    expect(closestOnLine(0, () => null, 0, 0)).toBeNull();
    expect(closestOnLine(1, () => [0, 0], 0, 0)).toBeNull();
  });
});

describe('closestToLocation', () => {
  it('should return the location in degrees', () => {
    const closest = closestToLocation([[10, 60], [12, 60]], 11, 60.5);

    expect(closest?.x).toBeCloseTo(11, 8);
    expect(closest?.y).toBeCloseTo(60, 8);
  });

  it('should take into account that degrees of longitude get shorter towards the poles', () => {
    // At 60 degrees, the 1 degree of longitude to the first segment is shorter than the 0.7 degrees of latitude to the second
    const coords = [[11, 60.2], [11, 59.3], [13, 59.3]];

    const closest = closestToLocation(coords, 12, 60);

    expect(closest?.x).toBeCloseTo(11, 8);
    expect(closest?.y).toBeCloseTo(60, 8);
  });
});
