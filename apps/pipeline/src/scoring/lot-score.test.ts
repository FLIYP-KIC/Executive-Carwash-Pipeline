import { describe, it, expect } from "vitest";
import { lotScore } from "./lot-score";

describe("lotScore", () => {
  it("maps lot tier to score", () => {
    expect(lotScore("tight")).toBe(55);
    expect(lotScore("standard")).toBe(90);
    expect(lotScore("generous")).toBe(100);
    expect(lotScore("oversized")).toBe(75);
  });
});
