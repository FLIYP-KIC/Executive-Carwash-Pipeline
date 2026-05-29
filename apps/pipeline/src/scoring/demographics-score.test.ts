import { describe, it, expect } from "vitest";
import { demographicsScore } from "./demographics-score";

describe("demographicsScore", () => {
  it("scores a strong catchment near 100", () => {
    const s = demographicsScore({
      population: 75000,
      medianHhIncome: 50000,
      vehiclesPerHh: 1.8,
      pctAge25To74: 70,
      pctAge55To74: 25,
    });
    expect(s).toBe(100);
  });

  it("scores a weak catchment near 0", () => {
    const s = demographicsScore({
      population: 8000,
      medianHhIncome: 14000,
      vehiclesPerHh: 0.5,
      pctAge25To74: 25,
      pctAge55To74: 4,
    });
    expect(s).toBeLessThan(25);
  });

  it("uses neutral defaults when components are null", () => {
    const s = demographicsScore({
      population: null,
      medianHhIncome: null,
      vehiclesPerHh: null,
      pctAge25To74: null,
      pctAge55To74: null,
    });
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThanOrEqual(100);
  });
});
