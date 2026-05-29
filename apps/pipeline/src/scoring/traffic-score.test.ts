import { describe, it, expect } from "vitest";
import { trafficScore } from "./traffic-score";

describe("trafficScore", () => {
  it("combines AADT (0.7) and OSM class (0.3) with distance multiplier", () => {
    // AADT 48000 → score_a 85; class primary → score_b 80; dist 50m → mult 1.0
    // base = 0.7*85 + 0.3*80 = 59.5 + 24 = 83.5 → round 84
    expect(trafficScore({ aadt: 48000, osmClass: "primary", distanceM: 50 })).toBe(84);
  });

  it("uses NULL-AADT neutral (35) when no AADT", () => {
    // score_a 35, class secondary → 55, dist 300 → mult 0.95
    // base = 0.7*35 + 0.3*55 = 24.5 + 16.5 = 41 → *0.95 = 38.95 → 39
    expect(trafficScore({ aadt: null, osmClass: "secondary", distanceM: 300 })).toBe(39);
  });

  it("returns 0 beyond the 1609m frontage cap", () => {
    expect(trafficScore({ aadt: 50000, osmClass: "motorway", distanceM: 2000 })).toBe(0);
  });

  it("handles missing road entirely (no aadt, no class) as neutral far", () => {
    // no road within range → distance Infinity → mult 0 → 0
    expect(trafficScore({ aadt: null, osmClass: null, distanceM: Infinity })).toBe(0);
  });
});
