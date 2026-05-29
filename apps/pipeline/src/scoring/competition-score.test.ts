import { describe, it, expect } from "vitest";
import { competitionScore } from "./competition-score";

const M = 1609.34; // metres per mile

describe("competitionScore", () => {
  it("returns 100 when no modern_express within 10mi", () => {
    expect(competitionScore({ nearestExpressM: null, modernExpress2mi: 0, selfServe2mi: 0, fullService2mi: 0 })).toBe(100);
  });

  it("applies density penalty for nearby express washes", () => {
    // nearest 2.5mi → base 70; two express in 2mi → penalty 30 → 40
    expect(competitionScore({ nearestExpressM: 2.5 * M, modernExpress2mi: 2, selfServe2mi: 0, fullService2mi: 0 })).toBe(40);
  });

  it("adds demand boost when old-style washes cluster and no express", () => {
    // no express → base 100, but boost only applies when modernExpress2mi==0; capped at 100
    expect(competitionScore({ nearestExpressM: null, modernExpress2mi: 0, selfServe2mi: 2, fullService2mi: 0 })).toBe(100);
  });

  it("clamps to 0 floor when very close and dense", () => {
    // nearest 0.5mi → base 5; three express → penalty 45 → clamp 0
    expect(competitionScore({ nearestExpressM: 0.5 * M, modernExpress2mi: 3, selfServe2mi: 0, fullService2mi: 0 })).toBe(0);
  });
});
