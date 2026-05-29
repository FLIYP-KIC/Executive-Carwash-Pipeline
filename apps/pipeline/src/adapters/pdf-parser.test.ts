import { describe, it, expect } from "vitest";
import { extractAuctionRows } from "./pdf-parser";

describe("extractAuctionRows", () => {
  it("pulls catastro + min bid + date lines from PDF text", () => {
    const text = `
AVISO DE SUBASTA
Catastro: 083-040-016-92  Deuda: $12,500.00  Fecha: 2026-07-15
Catastro 060-000-001-01 Deuda $8,000 Fecha 2026-08-01
`;
    const rows = extractAuctionRows(text);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ catastro: "083-040-016-92", minimumBid: 12500, auctionDate: "2026-07-15" });
    expect(rows[1].catastro).toBe("060-000-001-01");
  });

  it("returns [] when no catastro patterns present", () => {
    expect(extractAuctionRows("nothing here")).toEqual([]);
  });
});
