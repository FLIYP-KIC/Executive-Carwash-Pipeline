import { describe, it, expect } from "vitest";
import { compositeScore } from "./composite-score";

describe("compositeScore", () => {
  it("applies default v0.1.0 weights", () => {
    // all 100 → 100
    expect(compositeScore({ lot: 100, traffic: 100, demographics: 100, competition: 100, availability: 100 }))
      .toBe(100);
  });

  it("weights traffic and demographics most heavily", () => {
    // lot100,traffic0,demo0,comp0,avail0 = 0.10*100 = 10
    expect(compositeScore({ lot: 100, traffic: 0, demographics: 0, competition: 0, availability: 0 })).toBe(10);
  });
});
