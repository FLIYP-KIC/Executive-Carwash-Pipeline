import { describe, it, expect } from "vitest";
import { stepScore, clamp } from "./curves";

describe("clamp", () => {
  it("bounds values", () => {
    expect(clamp(-5, 0, 100)).toBe(0);
    expect(clamp(150, 0, 100)).toBe(100);
    expect(clamp(50, 0, 100)).toBe(50);
  });
});

describe("stepScore", () => {
  // Descending threshold table: [threshold, score], first match (value >= threshold) wins.
  const table: [number, number][] = [
    [50000, 100],
    [35000, 85],
    [25000, 70],
    [15000, 50],
    [10000, 30],
  ];

  it("returns the score for the highest matching threshold", () => {
    expect(stepScore(60000, table, 10)).toBe(100);
    expect(stepScore(35000, table, 10)).toBe(85);
    expect(stepScore(24999, table, 10)).toBe(50);
  });

  it("returns the floor score when below all thresholds", () => {
    expect(stepScore(5000, table, 10)).toBe(10);
  });
});
