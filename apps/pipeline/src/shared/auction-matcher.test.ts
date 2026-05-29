import { describe, it, expect } from "vitest";
import { confidenceForCatastro } from "./auction-matcher";

describe("confidenceForCatastro", () => {
  it("exact catastro hint that exists → 1.0", () => {
    expect(confidenceForCatastro(true)).toBe(1.0);
  });
  it("no direct catastro → 0 (defer to address geocode path)", () => {
    expect(confidenceForCatastro(false)).toBe(0);
  });
});
