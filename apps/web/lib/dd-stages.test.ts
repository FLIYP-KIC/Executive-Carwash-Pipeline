import { describe, it, expect } from "vitest";
import { DD_STAGES, REJECTED, nextStage, isTerminal } from "@/lib/dd-stages";

describe("dd-stages", () => {
  it("has the 8 ordered pipeline stages", () => {
    expect(DD_STAGES).toEqual([
      "Identified",
      "Initial Screening",
      "Site Visit",
      "Property Diligence",
      "Owner Contact",
      "LOI Sent",
      "Under Contract",
      "Closed",
    ]);
  });
  it("nextStage advances one step", () => {
    expect(nextStage("Identified")).toBe("Initial Screening");
    expect(nextStage("Under Contract")).toBe("Closed");
  });
  it("nextStage returns null at the terminal stage", () => {
    expect(nextStage("Closed")).toBeNull();
  });
  it("isTerminal flags Closed and Rejected", () => {
    expect(isTerminal("Closed")).toBe(true);
    expect(isTerminal(REJECTED)).toBe(true);
    expect(isTerminal("Site Visit")).toBe(false);
  });
});
