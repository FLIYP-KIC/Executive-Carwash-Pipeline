import { describe, it, expect, vi } from "vitest";
import { DtopAdapter } from "./dtop-adapter";
import type { ArcGISFeature } from "./arcgis-client";

function lineFeature(props: Record<string, unknown>): ArcGISFeature {
  return {
    type: "Feature",
    geometry: { type: "LineString", coordinates: [[-66, 18], [-66.01, 18.01]] },
    properties: props,
  };
}

describe("DtopAdapter", () => {
  it("maps ArcGIS line features to traffic segment rows", async () => {
    const client = {
      queryAll: vi.fn().mockResolvedValue([
        lineFeature({ ROAD_NAME: "PR-22", AADT: 48000, YEAR: 2023 }),
      ]),
    };
    const adapter = new DtopAdapter(client as never, {
      roadName: "ROAD_NAME",
      aadt: "AADT",
      year: "YEAR",
    });
    const rows = await adapter.fetchSegments();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      roadName: "PR-22",
      aadt: 48000,
      aadtYear: 2023,
      source: "DTOP",
    });
    expect(rows[0].geom.type).toBe("LineString");
  });

  it("skips features with no AADT or no line geometry", async () => {
    const client = {
      queryAll: vi.fn().mockResolvedValue([
        lineFeature({ ROAD_NAME: "PR-1", AADT: null, YEAR: 2023 }),
        { type: "Feature", geometry: { type: "Point", coordinates: [-66, 18] }, properties: { ROAD_NAME: "x", AADT: 100, YEAR: 2023 } },
      ]),
    };
    const adapter = new DtopAdapter(client as never, { roadName: "ROAD_NAME", aadt: "AADT", year: "YEAR" });
    const rows = await adapter.fetchSegments();
    expect(rows).toHaveLength(0);
  });
});
