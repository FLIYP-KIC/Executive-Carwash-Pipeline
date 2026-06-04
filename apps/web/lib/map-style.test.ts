import { describe, it, expect } from "vitest";
import { ESRI_SATELLITE, ESRI_REFERENCE } from "@/lib/map-style";

describe("esri basemap config", () => {
  it("satellite source is an https raster with {z}/{y}/{x} tiles and attribution", () => {
    expect(ESRI_SATELLITE.source.type).toBe("raster");
    expect(ESRI_SATELLITE.source.tiles?.[0]).toMatch(
      /^https:\/\/.+\{z\}\/\{y\}\/\{x\}/
    );
    expect(ESRI_SATELLITE.source.tileSize).toBe(256);
    expect(ESRI_SATELLITE.source.attribution).toMatch(/Esri/);
  });

  it("reference labels source is a separate https raster overlay", () => {
    expect(ESRI_REFERENCE.source.type).toBe("raster");
    expect(ESRI_REFERENCE.source.tiles?.[0]).toMatch(/^https:\/\//);
  });

  it("uses distinct layer/source ids that don't collide with the osm basemap", () => {
    expect(ESRI_SATELLITE.layerId).not.toBe(ESRI_REFERENCE.layerId);
    expect(ESRI_SATELLITE.sourceId).not.toBe(ESRI_REFERENCE.sourceId);
    for (const id of [
      ESRI_SATELLITE.sourceId,
      ESRI_SATELLITE.layerId,
      ESRI_REFERENCE.sourceId,
      ESRI_REFERENCE.layerId,
    ]) {
      expect(id).not.toBe("osm");
    }
  });
});
