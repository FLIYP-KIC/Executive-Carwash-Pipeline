import { describe, it, expect, vi } from "vitest";
import { MiprAdapter } from "./mipr-adapter";
import type { ArcGISFeature } from "./arcgis-client";

function makeFeature(props: Record<string, unknown>): ArcGISFeature {
  return {
    type: "Feature",
    geometry: {
      type: "MultiPolygon",
      coordinates: [
        [
          [
            [-66, 18],
            [-66.001, 18],
            [-66.001, 18.001],
            [-66, 18.001],
            [-66, 18],
          ],
        ],
      ],
    },
    properties: props,
  };
}

const CAROLINA = { code: "CAROLINA", miprName: "Carolina" };

describe("MiprAdapter", () => {
  it("filters out non-viable zoning codes", async () => {
    const fakeClient = {
      queryAll: vi.fn().mockResolvedValueOnce([
        makeFeature({
          num_catast: "0123456789012345",
          municipio: "Carolina",
          cali: "C-I",
          "SHAPE.STArea()": 5000,
        }),
        makeFeature({
          num_catast: "0123456789012346",
          municipio: "Carolina",
          cali: "R-I", // residential intermediate, should be filtered out
          "SHAPE.STArea()": 5000,
        }),
      ]),
    };

    const adapter = new MiprAdapter(fakeClient as never, [
      "C-I",
      "C-T",
      "C-L",
      "I-L",
    ]);
    const parcels = await adapter.fetchMunicipioParcels(CAROLINA);

    expect(parcels).toHaveLength(1);
    expect(parcels[0].catastro).toBe("0123456789012345");
    expect(parcels[0].zoningCode).toBe("C-I");
    expect(parcels[0].municipioCode).toBe("CAROLINA");
  });

  it("computes lot_tier from area_m2", async () => {
    const fakeClient = {
      queryAll: vi.fn().mockResolvedValueOnce([
        makeFeature({
          num_catast: "tight",
          municipio: "Carolina",
          cali: "C-I",
          "SHAPE.STArea()": 3500, // ~0.86 acres → tight
        }),
        makeFeature({
          num_catast: "standard",
          municipio: "Carolina",
          cali: "C-I",
          "SHAPE.STArea()": 5000, // ~1.24 acres → standard
        }),
        makeFeature({
          num_catast: "generous",
          municipio: "Carolina",
          cali: "C-I",
          "SHAPE.STArea()": 8000, // ~1.98 acres → generous
        }),
        makeFeature({
          num_catast: "oversized",
          municipio: "Carolina",
          cali: "C-I",
          "SHAPE.STArea()": 15000, // ~3.71 acres → oversized
        }),
        makeFeature({
          num_catast: "too_small",
          municipio: "Carolina",
          cali: "C-I",
          "SHAPE.STArea()": 2000, // below 0.75 acres → excluded entirely
        }),
      ]),
    };

    const adapter = new MiprAdapter(fakeClient as never, ["C-I"]);
    const parcels = await adapter.fetchMunicipioParcels(CAROLINA);

    expect(parcels.map((p) => [p.catastro, p.lotTier])).toEqual([
      ["tight", "tight"],
      ["standard", "standard"],
      ["generous", "generous"],
      ["oversized", "oversized"],
    ]);
  });

  it("computes centroid from geometry", async () => {
    const fakeClient = {
      queryAll: vi.fn().mockResolvedValueOnce([
        makeFeature({
          num_catast: "centroid_test",
          municipio: "Carolina",
          cali: "C-I",
          "SHAPE.STArea()": 5000,
        }),
      ]),
    };

    const adapter = new MiprAdapter(fakeClient as never, ["C-I"]);
    const parcels = await adapter.fetchMunicipioParcels(CAROLINA);

    expect(parcels[0].centroid.coordinates[0]).toBeCloseTo(-66.0005, 4);
    expect(parcels[0].centroid.coordinates[1]).toBeCloseTo(18.0005, 4);
  });

  it("queries by mipr_name not by code, and stamps row.municipioCode with code", async () => {
    const queryAllMock = vi.fn().mockResolvedValueOnce([
      makeFeature({
        num_catast: "abc",
        municipio: "Bayamón",
        cali: "C-I",
        "SHAPE.STArea()": 5000,
      }),
    ]);
    const fakeClient = { queryAll: queryAllMock };

    const adapter = new MiprAdapter(fakeClient as never, ["C-I"]);
    const parcels = await adapter.fetchMunicipioParcels({
      code: "BAYAMON",
      miprName: "Bayamón",
    });

    // adapter must use the MIPR-side label in the WHERE clause
    const callArg = queryAllMock.mock.calls[0][0];
    expect(callArg.where).toContain("Bayamón");
    expect(callArg.where).not.toContain("BAYAMON");
    // outFields must include all 4 required fields
    expect(callArg.outFields).toBe(
      "num_catast,municipio,cali,SHAPE.STArea()"
    );
    // returned row carries our canonical code, not MIPR's label
    expect(parcels[0].municipioCode).toBe("BAYAMON");
  });
});
