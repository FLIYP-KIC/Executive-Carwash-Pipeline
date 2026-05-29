import { describe, it, expect, vi } from "vitest";
import { GeocodingClient } from "./geocoding-client";

describe("GeocodingClient", () => {
  it("returns lon/lat for a successful geocode", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      status: "OK",
      results: [{ geometry: { location: { lat: 18.4, lng: -66.1 } } }],
    });
    const client = new GeocodingClient("key", fetcher);
    const point = await client.geocode("100 PR-2, Bayamón, PR");
    expect(point).toEqual({ lon: -66.1, lat: 18.4 });
  });

  it("returns null on ZERO_RESULTS", async () => {
    const fetcher = vi.fn().mockResolvedValue({ status: "ZERO_RESULTS", results: [] });
    const client = new GeocodingClient("key", fetcher);
    expect(await client.geocode("nowhere")).toBeNull();
  });
});
