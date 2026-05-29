import { describe, it, expect } from "vitest";
import { classifyCompetitor } from "./competitor-classifier";

describe("classifyCompetitor", () => {
  it("classifies modern_express by name keywords", () => {
    expect(classifyCompetitor("Splash Express Wash", 10, [])).toBe("modern_express");
    expect(classifyCompetitor("Tunnel Car Wash", 0, [])).toBe("modern_express");
    expect(classifyCompetitor("Quick Wash PR", 0, [])).toBe("modern_express");
  });

  it("classifies full_service by name keywords", () => {
    expect(classifyCompetitor("Lavado a Mano Bayamón", 0, [])).toBe("full_service");
    expect(classifyCompetitor("Manual Detail Center", 0, [])).toBe("full_service");
  });

  it("classifies self_serve by name keywords", () => {
    expect(classifyCompetitor("Auto-Servicio Car Wash", 0, [])).toBe("self_serve");
    expect(classifyCompetitor("Coin Wash", 0, [])).toBe("self_serve");
  });

  it("classifies modern_express when ratings>300", () => {
    expect(classifyCompetitor("Generic Wash", 350, [])).toBe("modern_express");
  });

  it("defaults to unknown", () => {
    expect(classifyCompetitor("Car Wash", 5, [])).toBe("unknown");
  });
});
