import { describe, it, expect } from "vitest";
import { classifyOccupancy } from "./classify-occupancy";

const base = {
  buildingCoveragePct: 0,
  buildingCount: 0,
  largestBuildingM2: 0,
  hasNearbyBusiness: false,
  osmBuildingDataAvailable: true,
};

describe("classifyOccupancy", () => {
  it("marks unknown when no OSM data and no business", () => {
    const r = classifyOccupancy({ ...base, osmBuildingDataAvailable: false });
    expect(r.status).toBe("unknown");
    expect(r.confidence).toBeCloseTo(0.2, 5);
  });

  it("marks developed on high coverage", () => {
    const r = classifyOccupancy({ ...base, buildingCoveragePct: 20, buildingCount: 1, largestBuildingM2: 400 });
    expect(r.status).toBe("developed");
    expect(r.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it("marks developed on a large building even if coverage is low", () => {
    const r = classifyOccupancy({ ...base, buildingCoveragePct: 5, buildingCount: 1, largestBuildingM2: 200 });
    expect(r.status).toBe("developed");
  });

  it("marks developed on active business alone", () => {
    const r = classifyOccupancy({ ...base, hasNearbyBusiness: true });
    expect(r.status).toBe("developed");
  });

  it("raises confidence to 0.95 with two or more signals", () => {
    const r = classifyOccupancy({ ...base, buildingCoveragePct: 20, largestBuildingM2: 300, hasNearbyBusiness: true });
    expect(r.confidence).toBeCloseTo(0.95, 5);
  });

  it("marks likely_developed for a small structure", () => {
    const r = classifyOccupancy({ ...base, buildingCoveragePct: 5, buildingCount: 1, largestBuildingM2: 60 });
    expect(r.status).toBe("likely_developed");
    expect(r.confidence).toBeCloseTo(0.6, 5);
  });

  it("marks vacant when clear and OSM data present", () => {
    const r = classifyOccupancy(base);
    expect(r.status).toBe("vacant");
    expect(r.confidence).toBeCloseTo(0.8, 5);
  });

  it("includes evidence of the signals that fired", () => {
    const r = classifyOccupancy({ ...base, buildingCoveragePct: 20, largestBuildingM2: 300 });
    expect(r.evidence.coverage).toBe(true);
    expect(r.evidence.largeBuilding).toBe(true);
    expect(r.evidence.business).toBe(false);
  });
});
