import { describe, it, expect } from "vitest";
import { availabilityScore } from "./availability-score";

describe("availabilityScore", () => {
  it("sums signals and caps at 100", () => {
    const s = availabilityScore({
      hasActiveListing: true,        // +50
      listingBelowAssessed: true,    // +20
      upcomingAuction90d: true,      // +60
      auctionBelow70Assessed: false,
      isTaxDelinquent: true,         // +25
      ownerDistressType: false,
    });
    expect(s).toBe(100); // 50+20+60+25 = 155 → cap 100
  });

  it("returns 0 with no signals (graceful null tax status)", () => {
    expect(availabilityScore({
      hasActiveListing: false,
      listingBelowAssessed: false,
      upcomingAuction90d: false,
      auctionBelow70Assessed: false,
      isTaxDelinquent: false,
      ownerDistressType: false,
    })).toBe(0);
  });
});
