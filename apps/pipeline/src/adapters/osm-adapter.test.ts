import { describe, it, expect, vi } from "vitest";
import { OsmAdapter } from "./osm-adapter";

// Overpass returns { elements: [...] } with way/node geometry.
function overpassResponse() {
  return {
    elements: [
      {
        type: "way",
        id: 111,
        tags: { highway: "primary", name: "PR-2" },
        geometry: [{ lat: 18, lon: -66 }, { lat: 18.01, lon: -66.01 }],
      },
      {
        type: "node",
        id: 222,
        tags: { amenity: "car_wash", name: "Express Wash" },
        lat: 18.005,
        lon: -66.005,
      },
    ],
  };
}

describe("OsmAdapter", () => {
  it("maps highway ways to OSM traffic segments", async () => {
    const fetcher = vi.fn().mockResolvedValue(overpassResponse());
    const adapter = new OsmAdapter(fetcher);
    const { roads } = await adapter.fetchMunicipio({
      bbox: [[-66.35, 18.42], [-66.18, 18.52]],
    });
    expect(roads).toHaveLength(1);
    expect(roads[0]).toMatchObject({ roadName: "PR-2", roadClass: "primary", source: "OSM" });
    expect(roads[0].geom.type).toBe("LineString");
    expect(roads[0].geom.coordinates[0]).toEqual([-66, 18]); // [lon,lat]
  });

  it("maps car_wash nodes to competitor rows with classification", async () => {
    const fetcher = vi.fn().mockResolvedValue(overpassResponse());
    const adapter = new OsmAdapter(fetcher);
    const { competitors } = await adapter.fetchMunicipio({
      bbox: [[-66.35, 18.42], [-66.18, 18.52]],
    });
    expect(competitors).toHaveLength(1);
    expect(competitors[0]).toMatchObject({
      source: "osm",
      sourceId: "node/222",
      name: "Express Wash",
      type: "modern_express",
    });
    expect(competitors[0].location.coordinates).toEqual([-66.005, 18.005]);
  });
});
