import { describe, it, expect, vi } from "vitest";
import { PlacesAdapter } from "./places-adapter";

function placesResponse() {
  return {
    places: [
      {
        id: "ChIJexample",
        displayName: { text: "Sparkle Express Car Wash" },
        location: { latitude: 18.46, longitude: -66.27 },
        rating: 4.5,
        userRatingCount: 420,
        types: ["car_wash"],
        formattedAddress: "100 PR-22, Dorado",
      },
    ],
  };
}

describe("PlacesAdapter", () => {
  it("maps Places (New) results to competitor rows", async () => {
    const fetcher = vi.fn().mockResolvedValue(placesResponse());
    const adapter = new PlacesAdapter(fetcher);
    const rows = await adapter.searchNearby({ center: [-66.27, 18.46], radiusM: 7000 });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "google_places",
      sourceId: "ChIJexample",
      name: "Sparkle Express Car Wash",
      type: "modern_express", // "Express" keyword + 420 ratings
      address: "100 PR-22, Dorado",
    });
    expect(rows[0].location.coordinates).toEqual([-66.27, 18.46]);
    expect(rows[0].rating).toBe(4.5);
    expect(rows[0].ratingCount).toBe(420);
  });

  it("returns [] when Places returns no results", async () => {
    const fetcher = vi.fn().mockResolvedValue({});
    const adapter = new PlacesAdapter(fetcher);
    const rows = await adapter.searchNearby({ center: [-66, 18], radiusM: 5000 });
    expect(rows).toEqual([]);
  });
});

describe("PlacesAdapter.hasBusinessNear", () => {
  it("queries without a type filter and returns true when a place is found", async () => {
    let sentBody: any;
    const a = new PlacesAdapter(async (body) => {
      sentBody = body;
      return { places: [{ id: "x", location: { latitude: 18.4, longitude: -66.3 } }] };
    });
    const found = await a.hasBusinessNear({ center: [-66.3, 18.4], radiusM: 40 });
    expect(found).toBe(true);
    expect(sentBody.includedTypes).toBeUndefined();
    expect(sentBody.locationRestriction.circle.radius).toBe(40);
  });

  it("returns false when no place is found", async () => {
    const a = new PlacesAdapter(async () => ({ places: [] }));
    expect(await a.hasBusinessNear({ center: [-66.3, 18.4], radiusM: 40 })).toBe(false);
  });
});
