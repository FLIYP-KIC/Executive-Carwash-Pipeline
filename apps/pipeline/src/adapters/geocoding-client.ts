export interface GeoPoint {
  lon: number;
  lat: number;
}

interface GeocodeResponse {
  status: string;
  results: Array<{ geometry: { location: { lat: number; lng: number } } }>;
}

export type GeocodeFetcher = (url: string) => Promise<GeocodeResponse>;

const defaultFetcher: GeocodeFetcher = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Geocode failed: ${res.status}`);
  return (await res.json()) as GeocodeResponse;
};

export class GeocodingClient {
  constructor(
    private readonly apiKey: string,
    private readonly fetcher: GeocodeFetcher = defaultFetcher
  ) {}

  async geocode(address: string): Promise<GeoPoint | null> {
    const url =
      `https://maps.googleapis.com/maps/api/geocode/json` +
      `?address=${encodeURIComponent(address)}&components=country:PR&key=${this.apiKey}`;
    const data = await this.fetcher(url);
    if (data.status !== "OK" || data.results.length === 0) return null;
    const loc = data.results[0].geometry.location;
    return { lon: loc.lng, lat: loc.lat };
  }
}
