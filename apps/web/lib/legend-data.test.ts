import { describe, it, expect } from "vitest";
import {
  SCORE_LEGEND,
  SCORE_DIMENSIONS,
  ZONING_LABELS,
  LOT_TIER_LABELS,
  LOT_TIER_RANGES,
  COMPETITOR_LEGEND,
  OCCUPANCY_LEGEND,
} from "@/lib/legend-data";
import { SCORE_STOPS } from "@/lib/score-color";
import { viableZoningCodes } from "@cw/config";

describe("legend-data", () => {
  it("has one score-legend entry per color stop", () => {
    expect(SCORE_LEGEND).toHaveLength(SCORE_STOPS.length);
    for (const item of SCORE_LEGEND) {
      expect(item.color).toMatch(/^#/);
      expect(item.label.length).toBeGreaterThan(0);
      expect(item.range.length).toBeGreaterThan(0);
    }
  });

  it("scoring dimension weights sum to 1.0", () => {
    const sum = SCORE_DIMENSIONS.reduce((acc, d) => acc + d.weight, 0);
    expect(sum).toBeCloseTo(1.0, 5);
  });

  it("maps every viable zoning code to a non-empty label", () => {
    for (const code of viableZoningCodes) {
      expect(ZONING_LABELS[code]).toBeTruthy();
    }
  });

  it("labels all four lot tiers", () => {
    expect(Object.keys(LOT_TIER_LABELS).sort()).toEqual([
      "generous",
      "oversized",
      "standard",
      "tight",
    ]);
  });

  it("lists at least three competitor types", () => {
    expect(COMPETITOR_LEGEND.length).toBeGreaterThanOrEqual(3);
  });

  it("provides an acreage range for every lot tier", () => {
    expect(Object.keys(LOT_TIER_RANGES).sort()).toEqual([
      "generous",
      "oversized",
      "standard",
      "tight",
    ]);
    for (const range of Object.values(LOT_TIER_RANGES)) {
      expect(range).toMatch(/acre/);
    }
  });

  it("labels every occupancy status", () => {
    const keys = OCCUPANCY_LEGEND.map((o) => o.status).sort();
    expect(keys).toEqual(["developed", "likely_developed", "unknown", "vacant"]);
    for (const o of OCCUPANCY_LEGEND) expect(o.label.length).toBeGreaterThan(0);
  });
});
