import { describe, it, expect } from "vitest";
import { normalizeWeights, recomputeComposite, type Weights } from "@/lib/scoring-preview";

const W: Weights = { lot: 0.1, traffic: 0.25, demographics: 0.25, competition: 0.2, availability: 0.2 };

function trafficW(): Weights {
  return { lot: 0, traffic: 1, demographics: 0, competition: 0, availability: 0 };
}

describe("scoring-preview", () => {
  it("recomputeComposite is the rounded weighted sum", () => {
    expect(
      recomputeComposite(
        { lot: 50, traffic: 50, demographics: 50, competition: 50, availability: 50 },
        W
      )
    ).toBe(50);
  });

  it("recomputeComposite weights traffic heavier when set", () => {
    expect(
      recomputeComposite(
        { lot: 0, traffic: 80, demographics: 0, competition: 0, availability: 0 },
        trafficW()
      )
    ).toBe(80);
  });

  it("treats null dimension scores as 0", () => {
    expect(
      recomputeComposite(
        { lot: null, traffic: 40, demographics: null, competition: null, availability: null },
        trafficW()
      )
    ).toBe(40);
  });

  it("normalizeWeights scales to sum 1 and preserves ratios", () => {
    const n = normalizeWeights({ lot: 2, traffic: 2, demographics: 2, competition: 2, availability: 2 });
    const sum = n.lot + n.traffic + n.demographics + n.competition + n.availability;
    expect(Math.abs(sum - 1)).toBeLessThan(1e-9);
    expect(n.lot).toBeCloseTo(0.2, 9);
  });

  it("normalizeWeights of all-zero returns all-zero (no divide by zero)", () => {
    const n = normalizeWeights({ lot: 0, traffic: 0, demographics: 0, competition: 0, availability: 0 });
    expect(n.traffic).toBe(0);
  });
});
