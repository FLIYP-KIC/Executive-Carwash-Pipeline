import { describe, it, expect } from "vitest";
import {
  getViableZoningCodes,
  defaultViableZoningCodes,
  viableZoningCodes,
} from "@cw/config";

describe("getViableZoningCodes (per-municipio viable zoning)", () => {
  it("returns the JP-standard default for municipios without an override", () => {
    expect(getViableZoningCodes("DORADO")).toEqual(defaultViableZoningCodes);
    expect(getViableZoningCodes("BAYAMON")).toEqual(defaultViableZoningCodes);
    expect(getViableZoningCodes("UNKNOWN")).toEqual(defaultViableZoningCodes);
  });

  it("returns Carolina's autonomous-plan codes (incl. I-1, IL-1, IL-2) and not the JP default", () => {
    const codes = getViableZoningCodes("CAROLINA");
    expect(codes).toEqual(
      expect.arrayContaining(["CC-1", "C-1", "C-6", "CT-3", "I-1", "IL-1", "IL-2"])
    );
    expect(codes).not.toContain("C-I"); // must not fall back to default
  });

  it("returns only Ponce's commercial + industrial-development codes (not residential CT/CM)", () => {
    const codes = getViableZoningCodes("PONCE");
    expect(codes).toEqual(["C", "DI.1", "DI.2"]);
    expect(codes).not.toContain("CT"); // Comunidad Tradicional (residential)
    expect(codes).not.toContain("CM"); // Comunidad Marginada (residential)
  });

  it("exposes a global union of all viable codes for dashboard filter/labels", () => {
    expect(viableZoningCodes).toEqual(
      expect.arrayContaining(["C-I", "CC-1", "DI.1", "I-1"])
    );
    // union must be de-duplicated
    expect(new Set(viableZoningCodes).size).toBe(viableZoningCodes.length);
  });
});
