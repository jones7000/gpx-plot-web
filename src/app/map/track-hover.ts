/** How close to a track in pixels the pointer has to be, as the line itself is hard to hit */
export const TRACK_HOVER_TOLERANCE = 12;

export interface ClosestOnLine {
  /** The point of the line that is closest to the target */
  index: number;
  /** Where on the line the target is closest to, which is usually between two points */
  x: number;
  y: number;
  distance: number;
}

/**
 * Finds the part of a line closest to a target on the same plane. It measures to the segments and not
 * only to the points, as these can be far apart. Points that have no position are left out.
 */
export function closestOnLine(count: number, pointAt: (index: number) => [number, number] | null, targetX: number, targetY: number): ClosestOnLine | null {
  let closest: ClosestOnLine | null = null;
  let previous = count > 0 ? pointAt(0) : null;
  for (let i = 1; i < count; i++) {
    const current = pointAt(i);
    if (previous && current) {
      const [ax, ay] = previous;
      const dx = current[0] - ax;
      const dy = current[1] - ay;
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, ((targetX - ax) * dx + (targetY - ay) * dy) / lengthSquared));
      const x = ax + t * dx;
      const y = ay + t * dy;
      const distance = Math.hypot(targetX - x, targetY - y);
      if (!closest || distance < closest.distance) {
        closest = { index: t < 0.5 ? i - 1 : i, x, y, distance };
      }
    }
    previous = current;
  }
  return closest;
}

/**
 * Finds the closest part of a line of [lng, lat] points to a location, on a plane where a degree of
 * longitude is as long as it is at that latitude. The result has x as longitude and y as latitude.
 */
export function closestToLocation(coords: number[][], lng: number, lat: number): ClosestOnLine | null {
  const scale = Math.cos(lat * Math.PI / 180) || 1;
  const closest = closestOnLine(coords.length, i => [coords[i][0] * scale, coords[i][1]], lng * scale, lat);
  return closest && { ...closest, x: closest.x / scale };
}
