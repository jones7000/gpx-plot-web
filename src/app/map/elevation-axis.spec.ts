import { distanceTicks, durationTicks } from './elevation-axis';

const labels = (ticks: { label: string }[]) => ticks.map(tick => tick.label);

describe('distanceTicks', () => {
  it('should use round steps that fit the available space', () => {
    expect(labels(distanceTicks([0, 25], 5))).toEqual(['5 km', '10 km', '15 km', '20 km', '25 km']);
    expect(labels(distanceTicks([0, 25], 3))).toEqual(['10 km', '20 km']);
  });

  it('should show short distances in metres', () => {
    expect(labels(distanceTicks([0, 0.7], 4))).toEqual(['200 m', '400 m', '600 m']);
  });

  it('should not show floating point noise', () => {
    expect(labels(distanceTicks([0, 1.2], 10))).toContain('1.2 km');
  });

  it('should place a tick between the points it falls between', () => {
    expect(distanceTicks([0, 1, 3], 3).map(tick => tick.position)).toEqual([1, 1.5, 2]);
  });

  it('should count from the first value', () => {
    expect(labels(distanceTicks([10, 12], 2))).toEqual(['1 km', '2 km']);
  });

  it('should have no ticks without a distance or space', () => {
    expect(distanceTicks([5, 5], 4)).toEqual([]);
    expect(distanceTicks([0, 5], 0)).toEqual([]);
  });
});

describe('durationTicks', () => {
  it('should use round steps in seconds, minutes and hours', () => {
    expect(labels(durationTicks([0, 40], 4))).toEqual(['10 s', '20 s', '30 s', '40 s']);
    expect(labels(durationTicks([0, 2400], 4))).toEqual(['10 min', '20 min', '30 min', '40 min']);
    expect(labels(durationTicks([0, 5400], 3))).toEqual(['30 min', '1 h', '1:30 h']);
  });

  it('should still find a step for very long tracks', () => {
    expect(labels(durationTicks([0, 86400 * 10], 2))).toEqual(['120 h', '240 h']);
  });

  it('should place ticks between two points in proportion to the time', () => {
    expect(durationTicks([0, 3600], 2).map(tick => tick.position)).toEqual([0.5, 1]);
  });
});
