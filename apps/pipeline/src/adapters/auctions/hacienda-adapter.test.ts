import { describe, it, expect, vi } from "vitest";
import { HaciendaAdapter } from "./hacienda-adapter";

describe("HaciendaAdapter", () => {
  it("extracts foreclosure rows with catastro hints from page text", async () => {
    const text = "Subasta de ejecución. Catastro: 060-000-001-01 Mínima: $40,000 Fecha: 2099-09-01";
    const adapter = new HaciendaAdapter(vi.fn().mockResolvedValue(text));
    const rows = await adapter.fetchAuctions();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "hacienda",
      auctionType: "foreclosure",
      catastroHint: "060-000-001-01",
      minimumBid: 40000,
      auctionDate: "2099-09-01",
    });
  });

  it("returns [] when no catastro found", async () => {
    const adapter = new HaciendaAdapter(vi.fn().mockResolvedValue("no parcels listed"));
    expect(await adapter.fetchAuctions()).toEqual([]);
  });
});
