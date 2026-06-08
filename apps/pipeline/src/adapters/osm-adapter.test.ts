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

describe("OsmAdapter.fetchBuildings", () => {
  const bbox: [[number, number], [number, number]] = [[-66.3, 18.4], [-66.2, 18.5]];

  it("builds a buildings query with the correct bbox order", () => {
    const a = new OsmAdapter(async () => ({ elements: [] }));
    const q = a.buildBuildingsQuery(bbox);
    expect(q).toContain("(18.4,-66.3,18.5,-66.2)");
    expect(q).toContain('["building"]');
    expect(q).toContain("out geom");
  });

  it("maps closed ways into MultiPolygon rows with osmId + tags", async () => {
    const a = new OsmAdapter(async () => ({
      elements: [
        { type: "way", id: 42, tags: { building: "yes" },
          geometry: [
            { lat: 18.40, lon: -66.30 }, { lat: 18.40, lon: -66.29 },
            { lat: 18.41, lon: -66.29 }, { lat: 18.40, lon: -66.30 },
          ] },
      ],
    }));
    const rows = await a.fetchBuildings({ bbox });
    expect(rows).toHaveLength(1);
    expect(rows[0].osmId).toBe("way/42");
    expect(rows[0].geom.type).toBe("MultiPolygon");
    expect(rows[0].geom.coordinates[0][0][0]).toEqual([-66.3, 18.4]);
  });

  it("skips ways without enough geometry to form a ring", async () => {
    const a = new OsmAdapter(async () => ({
      elements: [{ type: "way", id: 1, tags: { building: "yes" }, geometry: [{ lat: 1, lon: 1 }] }],
    }));
    expect(await a.fetchBuildings({ bbox })).toHaveLength(0);
  });
});
