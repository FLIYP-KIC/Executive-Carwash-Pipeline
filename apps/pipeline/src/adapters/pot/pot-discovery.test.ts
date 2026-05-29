import { describe, it, expect, vi } from "vitest";
import { PotDiscovery } from "./pot-discovery";

describe("PotDiscovery", () => {
  it("keeps only POT-relevant candidate URLs", async () => {
    const fcMap = vi.fn().mockResolvedValue([
      "https://municipio.pr/plan-ordenamiento-territorial.pdf",
      "https://municipio.pr/about-us",
      "https://municipio.pr/POT-mapa-calificacion.pdf",
    ]);
    const disc = new PotDiscovery(fcMap);
    const urls = await disc.discover("https://municipio.pr");
    expect(urls).toEqual([
      "https://municipio.pr/plan-ordenamiento-territorial.pdf",
      "https://municipio.pr/POT-mapa-calificacion.pdf",
    ]);
  });
});
