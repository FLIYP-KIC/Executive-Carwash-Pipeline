import { describe, it, expect } from "vitest";
import { scoreMatch, extractCoords, isGeocodeMissFresh } from "./listing-matcher";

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

describe("extractCoords", () => {
  it("returns lat/lon from raw when both are finite numbers in PR bounds", () => {
    expect(extractCoords({ lat: 18.41361, lon: -66.05167 })).toEqual({ lat: 18.41361, lon: -66.05167 });
  });
  it("returns null for missing, non-numeric, or out-of-bounds values", () => {
    expect(extractCoords(null)).toBeNull();
    expect(extractCoords({})).toBeNull();
    expect(extractCoords({ lat: "18.4", lon: "-66.1" })).toBeNull(); // strings rejected: adapter writes numbers
    expect(extractCoords({ lat: 40.7, lon: -74.0 })).toBeNull(); // NYC pin -> reject
    expect(extractCoords({ lat: 18.4 })).toBeNull();
  });
});

describe("isGeocodeMissFresh", () => {
  const now = new Date("2026-07-10T00:00:00Z");
  it("true when the miss stamp is within the retry window", () => {
    expect(isGeocodeMissFresh({ geocodeMissAt: "2026-07-01T00:00:00Z" }, now)).toBe(true);
  });
  it("false when the stamp is older than 30 days, absent, or unparseable", () => {
    expect(isGeocodeMissFresh({ geocodeMissAt: "2026-06-01T00:00:00Z" }, now)).toBe(false);
    expect(isGeocodeMissFresh({}, now)).toBe(false);
    expect(isGeocodeMissFresh(null, now)).toBe(false);
    expect(isGeocodeMissFresh({ geocodeMissAt: "garbage" }, now)).toBe(false);
  });
  it("boundary: fresh just inside the 30-day window, stale at exactly 30 days", () => {
    // 1 second inside the window (29d 23h 59m 59s old) -> still fresh
    expect(isGeocodeMissFresh({ geocodeMissAt: "2026-06-10T00:00:01Z" }, now)).toBe(true);
    // exactly 30 days old -> stale (strict < comparison)
    expect(isGeocodeMissFresh({ geocodeMissAt: "2026-06-10T00:00:00Z" }, now)).toBe(false);
  });
});
