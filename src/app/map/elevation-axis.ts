export interface AxisTick {
  /** Where the tick lies between two track points, as a fractional point index */
  position: number;
  label: string;
}

const DURATION_STEPS = [10, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400];

/** Ticks at round distances such as 500 m, 1 km or 20 km, for the distance in km at each point. */
export function distanceTicks(distances: number[], maxTicks: number): AxisTick[] {
  const total = range(distances);
  if (total <= 0 || maxTicks < 1) return [];
  const magnitude = 10 ** Math.floor(Math.log10(total / maxTicks));
  const step = [1, 2, 5, 10].map(factor => factor * magnitude).find(candidate => total / candidate <= maxTicks)!;
  return ticksEvery(distances, step, formatDistanceTick);
}

/** Ticks at round durations such as 30 s, 15 min or 2 h, for the elapsed seconds at each point. */
export function durationTicks(elapsed: number[], maxTicks: number): AxisTick[] {
  const total = range(elapsed);
  if (total <= 0 || maxTicks < 1) return [];
  const step = DURATION_STEPS.find(candidate => total / candidate <= maxTicks)
    ?? Math.ceil(total / maxTicks / 86400) * 86400;
  return ticksEvery(elapsed, step, formatDurationTick);
}

/**
 * How far along the track a point lies, from 0 to 1, for a fractional point index and the distance
 * in km at each point. A track that doesn't get anywhere has its points spread out evenly instead.
 */
export function distanceFraction(distances: number[], position: number): number {
  const total = range(distances);
  if (total <= 0) return distances.length < 2 ? 0 : position / (distances.length - 1);
  const previous = Math.floor(position);
  const next = Math.min(previous + 1, distances.length - 1);
  const distance = distances[previous] + (distances[next] - distances[previous]) * (position - previous);
  return (distance - distances[0]) / total;
}

/** The index of the first point closest to a distance in km, for the rising distances of a track. */
export function nearestPoint(distances: number[], distance: number): number {
  let low = 0;
  let high = distances.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (distances[middle] < distance) low = middle + 1;
    else high = middle;
  }
  return low > 0 && distance - distances[low - 1] <= distances[low] - distance ? firstOfRun(distances, low - 1) : low;
}

function firstOfRun(distances: number[], index: number): number {
  while (index > 0 && distances[index - 1] === distances[index]) index--;
  return index;
}

/** The inverse of distanceFraction(), rounded to the closest point. */
export function pointAtFraction(distances: number[], fraction: number): number {
  const total = range(distances);
  if (total <= 0) return Math.round(fraction * (distances.length - 1));
  return nearestPoint(distances, distances[0] + fraction * total);
}

function range(values: number[]): number {
  return values.length < 2 ? 0 : values[values.length - 1] - values[0];
}

function ticksEvery(values: number[], step: number, format: (value: number) => string): AxisTick[] {
  const ticks: AxisTick[] = [];
  let next = step;
  for (let i = 1; i < values.length; i++) {
    const previous = values[i - 1] - values[0];
    const current = values[i] - values[0];
    while (current >= next) {
      ticks.push({ position: i - 1 + (next - previous) / (current - previous), label: format(next) });
      next += step;
    }
  }
  return ticks;
}

function formatDistanceTick(km: number): string {
  // Rounding removes the floating point noise of adding up steps like 0.1
  return km < 1 ? `${Math.round(km * 1000)} m` : `${Number(km.toFixed(3))} km`;
}

function formatDurationTick(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${seconds / 60} min`;
  const hours = Math.floor(seconds / 3600);
  const minutes = (seconds % 3600) / 60;
  return minutes === 0 ? `${hours} h` : `${hours}:${minutes.toString().padStart(2, '0')} h`;
}
