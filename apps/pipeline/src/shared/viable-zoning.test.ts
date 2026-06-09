import { describe, it, expect } from "vitest";
import {
  getViableZoningCodes,
  defaultViableZoningCodes,
  viableZoningCodes,
} from "@cw/config";

describe("getViableZoningCodes (per-municipio viable zoning)", () => {
  it("returns the default set (JP standard + universal commercial) for JP municipios", () => {
    expect(getViableZoningCodes("DORADO")).toEqual(defaultViableZoningCodes);
    expect(getViableZoningCodes("BAYAMON")).toEqual(defaultViableZoningCodes);
    expect(getViableZoningCodes("UNKNOWN")).toEqual(defaultViableZoningCodes);
  });

  it("default includes JP-standard core plus the universal commercial/mixed adds", () => {
    expect(defaultViableZoningCodes).toEqual(
      expect.arrayContaining(["C-I", "C-T", "C-L", "I-L", "C-C", "RC-E", "R-C", "RC-M", "C-1"])
    );
    expect(defaultViableZoningCodes).not.toContain("I-P"); // heavy industrial excluded
  });

  it("Carolina: autonomous commercial codes, includes RC-1, excludes heavy IL-2", () => {
    const codes = getViableZoningCodes("CAROLINA");
    expect(codes).toEqual(
      expect.arrayContaining(["CC-1", "C-1", "C-6", "CT-3", "I-1", "IL-1", "RC-1"])
    );
    expect(codes).not.toContain("IL-2"); // Industrial Pesado Limitado (heavy) — excluded
    expect(codes).not.toContain("C-I"); // does not fall back to default
  });

  it("Ponce: commercial + industrial-development only (no residential CT/CM)", () => {
    const codes = getViableZoningCodes("PONCE");
    expect(codes).toEqual(["C", "DI.1", "DI.2"]);
    expect(codes).not.toContain("CT");
    expect(codes).not.toContain("CM");
  });

  it("San Juan: autonomous commercial scheme, excludes heavy I-2", () => {
    const codes = getViableZoningCodes("SAN_JUAN");
    expect(codes).toEqual(
      expect.arrayContaining(["C-1", "C-2", "C-3", "C-C", "CRE", "CT", "I-1", "IL-1", "ZU-I1", "RC-1"])
    );
    expect(codes).not.toContain("I-2"); // Industrial Pesado (heavy) — excluded
  });

  it("Arecibo: default plus its extra industrial/tourist codes", () => {
    const codes = getViableZoningCodes("ARECIBO");
    expect(codes).toEqual(expect.arrayContaining(["I", "CT-I", "CT-L"]));
    expect(codes).toEqual(expect.arrayContaining(["C-I", "C-C"])); // inherits default
    expect(codes).not.toContain("I-P"); // heavy excluded
  });

  it("exposes a de-duplicated global union for dashboard filter/labels", () => {
    expect(viableZoningCodes).toEqual(
      expect.arrayContaining(["C-I", "CC-1", "DI.1", "I-1", "C-C", "CRE", "I", "RC-1"])
    );
    expect(new Set(viableZoningCodes).size).toBe(viableZoningCodes.length);
  });
});
