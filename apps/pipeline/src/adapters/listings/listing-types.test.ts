import { describe, it, expect } from "vitest";
import { parsePrice, parseAreaM2 } from "./listing-types";

describe("parsePrice", () => {
  it("parses common money formats to a number", () => {
    expect(parsePrice("$1,250,000")).toBe(1250000);
    expect(parsePrice("1.2M")).toBe(1200000);
    expect(parsePrice("$850K")).toBe(850000);
    expect(parsePrice("Call for price")).toBeNull();
  });
});

describe("parseAreaM2", () => {
  it("converts sqft and acres to square metres", () => {
    expect(parseAreaM2("10,000 sq ft")).toBeCloseTo(929.03, 1);
    expect(parseAreaM2("2 acres")).toBeCloseTo(8093.71, 1);
    expect(parseAreaM2("1500 m2")).toBe(1500);
    expect(parseAreaM2("unknown")).toBeNull();
  });
});
