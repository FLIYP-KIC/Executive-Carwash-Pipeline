import { describe, it, expect } from "vitest";
import { scoreMatch } from "./listing-matcher";

describe("scoreMatch", () => {
  it("high confidence when very close and area agrees", () => {
    const c = scoreMatch({ distanceM: 20, listingAreaM2: 5000, parcelAreaM2: 5100 });
    expect(c).toBeGreaterThanOrEqual(0.9);
  });

  it("lower confidence when far apart", () => {
    const c = scoreMatch({ distanceM: 400, listingAreaM2: null, parcelAreaM2: 5000 });
    expect(c).toBeLessThan(0.7);
  });

  it("returns 0 beyond the hard distance cutoff", () => {
    expect(scoreMatch({ distanceM: 1000, listingAreaM2: 5000, parcelAreaM2: 5000 })).toBe(0);
  });
});
