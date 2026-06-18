// apps/scraper/src/recon/sources.test.ts
import { describe, it, expect } from "vitest";
import { RECON_SOURCES, validateSources, ReconSourceSchema } from "./sources";

describe("recon source registry", () => {
  it("validates every entry against the schema", () => {
    expect(() => validateSources()).not.toThrow();
  });

  it("includes the five named sources with valid waves", () => {
    const keys = RECON_SOURCES.map((s) => s.key);
    for (const k of ["clasificados", "crexi", "red_atlas", "zillow", "fb_marketplace"]) {
      expect(keys).toContain(k);
    }
    for (const s of RECON_SOURCES) {
      expect(s.wave).toBeGreaterThanOrEqual(1);
      expect(s.wave).toBeLessThanOrEqual(4);
      expect(s.cardSelectors.length).toBeGreaterThan(0);
    }
  });

  it("rejects an entry with an empty selector list", () => {
    expect(() =>
      ReconSourceSchema.parse({ key: "x", label: "X", searchUrl: "https://x.com", cardSelectors: [], wave: 1 })
    ).toThrow();
  });

  it("rejects a key with path-traversal or non-alphanumeric characters", () => {
    expect(() =>
      ReconSourceSchema.parse({ key: "../bad", label: "Bad", searchUrl: "https://x.com", cardSelectors: [".card"], wave: 1 })
    ).toThrow();
  });
});
