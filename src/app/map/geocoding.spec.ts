import { searchLocations } from './geocoding';

describe('searchLocations', () => {
  it('should convert Nominatim results to bounds', async () => {
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(new Response(JSON.stringify([
      { display_name: 'Zermatt, Schweiz', boundingbox: ['45.9', '46.1', '7.6', '7.8'] }
    ])));

    const results = await searchLocations('Zermatt & Umgebung');

    expect(results).toEqual([{ name: 'Zermatt, Schweiz', west: 7.6, south: 45.9, east: 7.8, north: 46.1 }]);
    expect(fetchSpy.calls.mostRecent().args[0]).toContain('q=Zermatt+%26+Umgebung');
  });

  it('should fail when the service responds with an error', async () => {
    spyOn(window, 'fetch').and.resolveTo(new Response('', { status: 429 }));

    await expectAsync(searchLocations('Zermatt')).toBeRejected();
  });
});
