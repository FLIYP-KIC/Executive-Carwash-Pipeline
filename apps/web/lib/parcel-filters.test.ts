import { describe, it, expect } from "vitest";
import {
  parseFilters,
  toSearchParams,
  activeFilterCount,
  EMPTY_FILTERS,
  type ParcelFilters,
} from "@/lib/parcel-filters";

describe("parcel-filters", () => {
  it("parses empty params into defaults", () => {
    const f = parseFilters(new URLSearchParams(""));
    expect(f).toEqual({
      municipios: [], lotTiers: [], zoning: [],
      minComposite: 0, maxComposite: 100,
      hasListing: false, taxDelinquent: false, hideDeveloped: false,
    });
  });

  it("parses multi-value + range params", () => {
    const f = parseFilters(
      new URLSearchParams("municipios=DORADO,CAGUAS&lotTiers=standard&minComposite=30&hasListing=1")
    );
    expect(f.municipios).toEqual(["DORADO", "CAGUAS"]);
    expect(f.lotTiers).toEqual(["standard"]);
    expect(f.minComposite).toBe(30);
    expect(f.hasListing).toBe(true);
  });

  it("round-trips through toSearchParams (omitting defaults)", () => {
    const f: ParcelFilters = {
      municipios: ["DORADO"], lotTiers: [], zoning: [],
      minComposite: 0, maxComposite: 100, hasListing: true, taxDelinquent: false,
      hideDeveloped: false,
    };
    const sp = toSearchParams(f);
    expect(sp.get("municipios")).toBe("DORADO");
    expect(sp.get("hasListing")).toBe("1");
    expect(sp.get("minComposite")).toBeNull();
  });

  it("counts active filter groups", () => {
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
    expect(
      activeFilterCount({
        ...EMPTY_FILTERS,
        municipios: ["DORADO"],
        hasListing: true,
      })
    ).toBe(2);
    expect(activeFilterCount({ ...EMPTY_FILTERS, minComposite: 30 })).toBe(1);
  });

  it("parses and serializes hideDeveloped", () => {
    expect(parseFilters(new URLSearchParams("hideDeveloped=1")).hideDeveloped).toBe(true);
    expect(parseFilters(new URLSearchParams("")).hideDeveloped).toBe(false);
    const sp = toSearchParams({ ...EMPTY_FILTERS, hideDeveloped: true });
    expect(sp.get("hideDeveloped")).toBe("1");
  });

  it("counts hideDeveloped as an active filter", () => {
    expect(activeFilterCount({ ...EMPTY_FILTERS, hideDeveloped: true })).toBe(1);
  });
});
