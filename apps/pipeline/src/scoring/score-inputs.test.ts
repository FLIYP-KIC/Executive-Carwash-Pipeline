import { describe, it, expect } from "vitest";
import { aggregateDemographics, buildAvailabilityInput } from "./score-inputs";

describe("aggregateDemographics", () => {
  it("population-weights income and derives vehicles/hh + age percentages", () => {
    const bgs = [
      { population: 10000, households: 3000, vehiclesTotal: 4500, medianHhIncome: 30000, popAge25To74: 6000, popAge55To74: 2000 },
      { population: 5000, households: 1500, vehiclesTotal: 2000, medianHhIncome: 50000, popAge25To74: 3000, popAge55To74: 1500 },
    ];
    const agg = aggregateDemographics(bgs);
    expect(agg.population).toBe(15000);
    // pop-weighted income = (10000*30000 + 5000*50000)/15000 = 36666.67
    expect(Math.round(agg.medianHhIncome!)).toBe(36667);
    // vehicles/hh = total vehicles / total hh = 6500/4500
    expect(agg.vehiclesPerHh!).toBeCloseTo(6500 / 4500, 2);
    // pct 25-74 = (6000+3000)/15000*100 = 60
    expect(agg.pctAge25To74).toBe(60);
  });

  it("returns all-null aggregate for empty catchment", () => {
    const agg = aggregateDemographics([]);
    expect(agg.population).toBeNull();
    expect(agg.medianHhIncome).toBeNull();
  });
});

describe("buildAvailabilityInput", () => {
  it("flags listing below assessed value", () => {
    const inp = buildAvailabilityInput({
      activeListings: [{ askingPrice: 200000 }],
      assessedValue: 300000,
      upcomingAuctions: [],
      taxStatus: null,
      ownerType: "individual",
    });
    expect(inp.hasActiveListing).toBe(true);
    expect(inp.listingBelowAssessed).toBe(true);
    expect(inp.isTaxDelinquent).toBe(false); // null tax status → graceful neutral
  });

  it("flags tax delinquency and distressed owner", () => {
    const inp = buildAvailabilityInput({
      activeListings: [],
      assessedValue: null,
      upcomingAuctions: [],
      taxStatus: "delinquent",
      ownerType: "government",
    });
    expect(inp.isTaxDelinquent).toBe(true);
    expect(inp.ownerDistressType).toBe(true);
  });
});
