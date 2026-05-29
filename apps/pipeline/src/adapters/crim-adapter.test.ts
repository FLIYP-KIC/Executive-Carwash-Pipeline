import { describe, it, expect, vi } from "vitest";
import { CrimAdapter } from "./crim-adapter";

const FAKE_HTML = `
<html><body>
  <table id="propiedadInfo">
    <tr><td>Catastro:</td><td>0123456789012345</td></tr>
    <tr><td>Dueño:</td><td>SMITH HOLDINGS LLC</td></tr>
    <tr><td>Valor Tasado:</td><td>$450,000.00</td></tr>
    <tr><td>Dirección:</td><td>Carr. 22 KM 5.0, Carolina, PR</td></tr>
    <tr><td>Estado Tributario:</td><td>Al Día</td></tr>
  </table>
</body></html>
`;

describe("CrimAdapter", () => {
  it("extracts owner, value, tax status, and address from CRIM HTML", async () => {
    const fakeClient = {
      scrape: vi.fn().mockResolvedValue({
        html: FAKE_HTML,
        metadata: {},
      }),
    };

    const adapter = new CrimAdapter(fakeClient as never, "https://crim.test/");
    const result = await adapter.fetchParcel("0123456789012345");

    expect(result).toEqual({
      catastro: "0123456789012345",
      ownerName: "SMITH HOLDINGS LLC",
      ownerType: "corporate",
      assessedValue: 450000,
      taxStatus: "current",
      addressStreet: "Carr. 22 KM 5.0, Carolina, PR",
    });
  });

  it("classifies owner type as individual when name looks personal", async () => {
    const html = FAKE_HTML.replace(
      "SMITH HOLDINGS LLC",
      "JUAN GARCIA RIVERA"
    );
    const fakeClient = { scrape: vi.fn().mockResolvedValue({ html, metadata: {} }) };

    const adapter = new CrimAdapter(fakeClient as never, "https://crim.test/");
    const result = await adapter.fetchParcel("0123456789012345");

    expect(result?.ownerType).toBe("individual");
  });

  it("maps 'Moroso' to delinquent tax status", async () => {
    const html = FAKE_HTML.replace("Al Día", "Moroso");
    const fakeClient = { scrape: vi.fn().mockResolvedValue({ html, metadata: {} }) };

    const adapter = new CrimAdapter(fakeClient as never, "https://crim.test/");
    const result = await adapter.fetchParcel("0123456789012345");

    expect(result?.taxStatus).toBe("delinquent");
  });

  it("returns null when CRIM returns no propiedadInfo table", async () => {
    const fakeClient = {
      scrape: vi.fn().mockResolvedValue({ html: "<html></html>", metadata: {} }),
    };

    const adapter = new CrimAdapter(fakeClient as never, "https://crim.test/");
    const result = await adapter.fetchParcel("0123456789012345");

    expect(result).toBeNull();
  });

  it("returns null immediately for known-dead hostnames without calling FireCrawl", async () => {
    const fakeClient = { scrape: vi.fn() };

    const adapter = new CrimAdapter(
      fakeClient as never,
      "https://emaps.crimpr.net/crimpr/"
    );
    const result = await adapter.fetchParcel("0123456789012345");

    expect(result).toBeNull();
    expect(fakeClient.scrape).not.toHaveBeenCalled();
  });
});
