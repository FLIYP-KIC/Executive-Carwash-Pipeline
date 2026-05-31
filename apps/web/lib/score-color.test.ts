import { describe, it, expect } from "vitest";
import { compositeColor, SCORE_STOPS } from "@/lib/score-color";

describe("compositeColor", () => {
  it("returns the low band for weak scores (0–19)", () => {
    expect(compositeColor(10)).toBe(SCORE_STOPS[0].color);
  });
  it("returns the high band for strong scores (≥50)", () => {
    expect(compositeColor(80)).toBe(SCORE_STOPS[SCORE_STOPS.length - 1].color);
  });
  it("picks the band whose threshold the score meets or exceeds", () => {
    // stops: 0, 20, 35, 50 — a score of 40 falls in the 35 band
    expect(compositeColor(40)).toBe(SCORE_STOPS[2].color);
    expect(compositeColor(25)).toBe(SCORE_STOPS[1].color);
  });
  it("treats null as the lowest band (neutral grey)", () => {
    expect(compositeColor(null)).toBe(SCORE_STOPS[0].color);
  });
});
