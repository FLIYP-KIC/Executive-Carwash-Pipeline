import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ArcGISClient } from "./arcgis-client";

describe("ArcGISClient", () => {
  const baseUrl = "https://example.com/arcgis/rest/services/Test/MapServer/0";

  beforeEach(() => {
    vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("issues POST with form-encoded body to avoid 414", async () => {
    const fakeResponse = {
      type: "FeatureCollection",
      features: [{ type: "Feature", geometry: null, properties: { OBJECTID: 1 } }],
      exceededTransferLimit: false,
    };

    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(JSON.stringify(fakeResponse), { status: 200 })
    );

    const client = new ArcGISClient(baseUrl);
    const features = await client.queryAll({
      where: "MUNICIPIO = 'CAROLINA'",
      outFields: "*",
    });

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const [, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe(
      "application/x-www-form-urlencoded"
    );
    expect(features).toHaveLength(1);
  });

  it("paginates while exceededTransferLimit is true", async () => {
    const page1 = {
      type: "FeatureCollection",
      features: Array.from({ length: 1000 }, (_, i) => ({
        type: "Feature",
        geometry: null,
        properties: { OBJECTID: i + 1 },
      })),
      exceededTransferLimit: true,
    };
    const page2 = {
      type: "FeatureCollection",
      features: [
        { type: "Feature", geometry: null, properties: { OBJECTID: 1001 } },
      ],
      exceededTransferLimit: false,
    };

    (globalThis.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(new Response(JSON.stringify(page1), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(page2), { status: 200 }));

    const client = new ArcGISClient(baseUrl);
    const features = await client.queryAll({
      where: "1=1",
      outFields: "*",
    });

    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(features).toHaveLength(1001);
  });

  it("throws on HTTP error", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response("Server error", { status: 500 })
    );

    const client = new ArcGISClient(baseUrl);
    await expect(
      client.queryAll({ where: "1=1", outFields: "*" })
    ).rejects.toThrow(/500/);
  });
});
