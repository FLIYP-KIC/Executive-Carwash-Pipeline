import { describe, it, expect, vi } from "vitest";
import { CrimSubastasAdapter } from "./crim-subastas-adapter";

describe("CrimSubastasAdapter", () => {
  it("returns [] when CRIM credentials are absent (blocked source)", async () => {
    const adapter = new CrimSubastasAdapter({ username: undefined, password: undefined });
    expect(await adapter.fetchAuctions()).toEqual([]);
  });

  it("parses auction rows from a fetched PDF when configured", async () => {
    const fakePdfFetch = vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3]));
    const fakeParse = vi.fn().mockResolvedValue(
      "Catastro: 083-040-016-92 Deuda: $12,500.00 Fecha: 2099-07-15"
    );
    const adapter = new CrimSubastasAdapter(
      { username: "u", password: "p", pdfUrl: "https://crim/subastas.pdf" },
      fakePdfFetch,
      fakeParse
    );
    const auctionRows = await adapter.fetchAuctions();
    expect(auctionRows).toHaveLength(1);
    expect(auctionRows[0]).toMatchObject({
      source: "crim_subastas",
      auctionType: "tax_sale",
      catastroHint: "083-040-016-92",
      minimumBid: 12500,
    });
  });
});
