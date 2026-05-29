import { describe, it, expect, vi } from "vitest";
import { CensusAdapter, type AcsFetcher, type GeomFetcher } from "./census-adapter";

// ACS API returns a 2D array: first row = headers, rest = data.
function makeAcsResponse(): string[][] {
  const headers = [
    "B01003_001E", "B11001_001E", "B25046_001E", "B19013_001E",
    "B01001_011E", "B01001_035E", "B01001_017E", "B01001_041E",
    "state", "county", "tract", "block group",
  ];
  const row = [
    "10000", "3000", "4500", "35000",
    "500", "520", "300", "310",
    "72", "051", "956300", "1",
  ];
  return [headers, row];
}

describe("CensusAdapter", () => {
  it("joins ACS attributes to TIGERweb geometry on 12-digit GEOID", async () => {
    const acs: AcsFetcher = vi.fn().mockResolvedValue(makeAcsResponse());
    const geom: GeomFetcher = vi.fn().mockResolvedValue([
      {
        type: "Feature",
        geometry: { type: "MultiPolygon", coordinates: [[[[-66, 18], [-66.01, 18], [-66.01, 18.01], [-66, 18]]]] },
        properties: { GEOID: "720519563001" },
      },
    ]);

    const adapter = new CensusAdapter(acs, geom);
    const rows = await adapter.fetchMunicipio({ code: "DORADO", fips: "72051" });

    expect(rows).toHaveLength(1);
    const r = rows[0];
    expect(r.geoid).toBe("720519563001");
    expect(r.municipioCode).toBe("DORADO");
    expect(r.population).toBe(10000);
    expect(r.households).toBe(3000);
    expect(r.vehiclesTotal).toBe(4500);
    expect(r.medianHhIncome).toBe(35000);
    // age 25-74 = sum of the four supplied 25-74 band vars present in fixture
    expect(r.popAge25To74).toBe(500 + 520 + 300 + 310);
    // age 55-74 = sum of the two 55-74 band vars (017 male + 041 female)
    expect(r.popAge55To74).toBe(300 + 310);
    expect(r.geom.type).toBe("MultiPolygon");
    expect(r.acsVintage).toBe("2022");
  });

  it("drops block groups present in ACS but missing geometry", async () => {
    const acs: AcsFetcher = vi.fn().mockResolvedValue(makeAcsResponse());
    const geom: GeomFetcher = vi.fn().mockResolvedValue([]); // no geometry
    const adapter = new CensusAdapter(acs, geom);
    const rows = await adapter.fetchMunicipio({ code: "DORADO", fips: "72051" });
    expect(rows).toHaveLength(0);
  });

  it("treats Census null sentinel (-666666666) as null income", async () => {
    const resp = makeAcsResponse();
    resp[1][3] = "-666666666"; // medianHhIncome sentinel
    const acs: AcsFetcher = vi.fn().mockResolvedValue(resp);
    const geom: GeomFetcher = vi.fn().mockResolvedValue([
      { type: "Feature", geometry: { type: "MultiPolygon", coordinates: [[[[-66, 18], [-66.01, 18], [-66.01, 18.01], [-66, 18]]]] }, properties: { GEOID: "720519563001" } },
    ]);
    const adapter = new CensusAdapter(acs, geom);
    const rows = await adapter.fetchMunicipio({ code: "DORADO", fips: "72051" });
    expect(rows[0].medianHhIncome).toBeNull();
  });
});
