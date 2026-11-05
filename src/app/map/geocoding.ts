export interface LocationResult {
  name: string;
  west: number;
  south: number;
  east: number;
  north: number;
}

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const MIN_REQUEST_INTERVAL_MS = 1000; // Nominatim's usage policy allows one request per second

let lastRequestAt = 0;

/** Looks up places by name. Nominatim's usage policy forbids calling this while the user is typing. */
export async function searchLocations(query: string): Promise<LocationResult[]> {
  const wait = lastRequestAt + MIN_REQUEST_INTERVAL_MS - Date.now();
  if (wait > 0) {
    await new Promise(resolve => setTimeout(resolve, wait));
  }
  lastRequestAt = Date.now();

  const params = new URLSearchParams({ q: query, format: 'jsonv2', limit: '5', 'accept-language': 'de' });
  const response = await fetch(`${NOMINATIM_URL}?${params}`);
  if (!response.ok) {
    throw new Error(`Nominatim responded with ${response.status}`);
  }
  const results: { display_name: string, boundingbox: string[] }[] = await response.json();
  return results.map(result => {
    const [south, north, west, east] = result.boundingbox.map(Number);
    return { name: result.display_name, west, south, east, north };
  });
}
