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

describe("MiprAdapter", () => {
  it("filters out non-viable zoning codes", async () => {
    const fakeClient = {
      queryAll: vi.fn().mockResolvedValueOnce([
        makeFeature({
          CATASTRO: "0123456789012345",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 5000,
        }),
        makeFeature({
          CATASTRO: "0123456789012346",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "R-G", // residential, should be filtered out
          AREA_M2: 5000,
        }),
      ]),
    };

    const adapter = new MiprAdapter(fakeClient as never, [
      "C-2",
      "C-3",
      "CT",
      "I-1",
      "I-L",
    ]);
    const parcels = await adapter.fetchMunicipioParcels("CAROLINA");

    expect(parcels).toHaveLength(1);
    expect(parcels[0].catastro).toBe("0123456789012345");
    expect(parcels[0].zoningCode).toBe("C-3");
  });

  it("computes lot_tier from area_m2", async () => {
    const fakeClient = {
      queryAll: vi.fn().mockResolvedValueOnce([
        makeFeature({
          CATASTRO: "tight",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 3500, // ~0.86 acres → tight
        }),
        makeFeature({
          CATASTRO: "standard",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 5000, // ~1.24 acres → standard
        }),
        makeFeature({
          CATASTRO: "generous",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 8000, // ~1.98 acres → generous
        }),
        makeFeature({
          CATASTRO: "oversized",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 15000, // ~3.71 acres → oversized
        }),
        makeFeature({
          CATASTRO: "too_small",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 2000, // below 0.75 acres → excluded entirely
        }),
      ]),
    };

    const adapter = new MiprAdapter(fakeClient as never, ["C-3"]);
    const parcels = await adapter.fetchMunicipioParcels("CAROLINA");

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
          CATASTRO: "centroid_test",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 5000,
        }),
      ]),
    };

    const adapter = new MiprAdapter(fakeClient as never, ["C-3"]);
    const parcels = await adapter.fetchMunicipioParcels("CAROLINA");

    expect(parcels[0].centroid.coordinates[0]).toBeCloseTo(-66.0005, 4);
    expect(parcels[0].centroid.coordinates[1]).toBeCloseTo(18.0005, 4);
  });
});
