import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { decodeWindows1252 } from "./html-fetcher";
import {
  resultsUrl,
  detailUrl,
  parseTotal,
  parseResultsPage,
  cardToListingRow,
  enrichFromDetail,
  ClasificadosAdapter,
  CLASIFICADOS_PAGE_SIZE,
} from "./clasificados-adapter";

const here = dirname(fileURLToPath(import.meta.url));
const fx = (name: string) =>
  decodeWindows1252(readFileSync(join(here, "__fixtures__/clasificados", name)));
const RESULTS = fx("udrecomlisting-offset0.html");
const DETAIL = fx("comdetail.html");

describe("url builders", () => {
  it("builds a paginated results url with offset", () => {
    expect(resultsUrl(30)).toBe(
      "https://www.clasificadosonline.com/UDREComListing.asp?RESPueblos=&Category=&LowPrice=&HighPrice=&IncPrecio=&Submit2=Buscar&Area=&offset=30"
    );
  });
  it("builds an absolute detail url", () => {
    expect(detailUrl("4894997")).toBe(
      "https://www.clasificadosonline.com/UDRealEstateComDetail.asp?ID=4894997"
    );
  });
});

describe("parseTotal", () => {
  it("reads the '<n> de <total>' footer", () => {
    expect(parseTotal(RESULTS)).toBe(1110);
  });
  it("returns null when absent", () => {
    expect(parseTotal("<html>no count here</html>")).toBeNull();
  });
});

describe("parseResultsPage", () => {
  it("extracts rich card data per commercial-detail anchor in the main paginated grid", () => {
    const items = parseResultsPage(RESULTS);
    expect(items).toHaveLength(30); // matches the "30 de 1110" footer page size
    expect(items[0]).toEqual({
      id: "4869682",
      url: "https://www.clasificadosonline.com/UDRealEstateComDetail.asp?ID=4869682",
      title: "Excelente Oportunidad de inversión!",
      cardPriceText: "$110,000",
      barrio: "Sector-Mariano Colon",
      municipio: "Coamo",
    });
    expect(items[1]).toMatchObject({
      id: "4867051",
      barrio: "Sector-Palo Seco",
      municipio: "Toa Baja - Levittown",
    });
    expect(new Set(items.map((i) => i.id)).size).toBe(30); // deduped
    // every card on the real fixture carries barrio + municipality
    expect(items.every((i) => i.barrio !== null)).toBe(true);
    expect(items.every((i) => i.municipio !== null)).toBe(true);
  });

  it("returns [] when no anchors match", () => {
    expect(parseResultsPage("<div></div>")).toEqual([]);
  });

  it("tolerates a card missing price/location (fields null, card still returned)", () => {
    const bare = `<table><tr><td>
      <a href="/UDRealEstateComDetail.asp?ID=999" class="Tahoma15blacknound">Bare card</a>
    </td></tr></table>`;
    const items = parseResultsPage(bare);
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual({
      id: "999",
      url: "https://www.clasificadosonline.com/UDRealEstateComDetail.asp?ID=999",
      title: "Bare card",
      cardPriceText: null,
      barrio: null,
      municipio: null,
    });
  });
});

describe("cardToListingRow", () => {
  it("composes a geocodable address and card price", () => {
    const row = cardToListingRow({
      id: "4869682",
      url: detailUrl("4869682"),
      title: "Excelente Oportunidad de inversión!",
      cardPriceText: "$110,000",
      barrio: "Sector-Mariano Colon",
      municipio: "Coamo",
    });
    expect(row.source).toBe("clasificados");
    expect(row.sourceId).toBe("4869682");
    expect(row.askingPrice).toBe(110000);
    // first hyphen of the barrio label becomes a space for natural geocoding
    expect(row.listingAddress).toBe("Sector Mariano Colon, Coamo, Puerto Rico");
    expect(row.brokerName).toBeNull();
    expect(row.brokerPhone).toBeNull();
    expect(row.listingStatus).toBe("active");
    expect(row.raw).toEqual({
      id: "4869682",
      title: "Excelente Oportunidad de inversión!",
      cardPriceText: "$110,000",
      barrio: "Sector-Mariano Colon",
      municipio: "Coamo",
    });
  });

  it("falls back to municipality-only address, then title-based, then null", () => {
    const base = { id: "1", url: detailUrl("1"), title: "T", cardPriceText: null };
    expect(cardToListingRow({ ...base, barrio: null, municipio: "Ponce" }).listingAddress).toBe(
      "Ponce, Puerto Rico"
    );
    expect(cardToListingRow({ ...base, barrio: null, municipio: null }).listingAddress).toBe(
      "T, Puerto Rico"
    );
    expect(
      cardToListingRow({ ...base, title: "", barrio: null, municipio: null }).listingAddress
    ).toBeNull();
    expect(cardToListingRow({ ...base, barrio: null, municipio: null }).askingPrice).toBeNull();
  });

  it("keeps the MC-area heuristic from the title", () => {
    const row = cardToListingRow({
      id: "2",
      url: detailUrl("2"),
      title: "Lote Comercial, 6,477 MC en Rexville",
      cardPriceText: "$500,000",
      barrio: "Urbanizacion-Rexville",
      municipio: "Bayamón",
    });
    expect(row.areaM2Listed).toBe(6477);
  });
});

describe("enrichFromDetail", () => {
  const baseItem = {
    id: "4803474",
    url: detailUrl("4803474"),
    title: "Lote Comercial, 6,477 MC en Rexville, Bayamón",
    cardPriceText: "$999",
    barrio: "Urbanizacion-Rexville",
    municipio: "Bayamón",
  };

  it("adds broker, coordinates, detail price override, and the detailFetchedAt stamp", () => {
    const cardRow = cardToListingRow(baseItem);
    const row = enrichFromDetail(cardRow, DETAIL);
    expect(row.askingPrice).toBe(325000); // detail price overrides the card's $999
    expect(row.brokerName).toBe("Ricardo Cofiño y Asociados");
    expect(row.brokerPhone).toBe("(787) 942-3689");
    // card-derived fields survive enrichment
    expect(row.listingAddress).toBe("Urbanizacion Rexville, Bayamón, Puerto Rico");
    expect(row.areaM2Listed).toBe(6477);
    const raw = row.raw as Record<string, unknown>;
    expect(raw.lat).toBe(18.41361);
    expect(raw.lon).toBe(-66.05167);
    expect(typeof raw.detailFetchedAt).toBe("string");
    expect(raw.barrio).toBe("Urbanizacion-Rexville"); // card raw keys preserved
    // original row not mutated (immutability)
    expect((cardRow.raw as Record<string, unknown>).detailFetchedAt).toBeUndefined();
    expect(cardRow.brokerName).toBeNull();
  });

  it("keeps the card price when the detail page has none, and tolerates missing coords/broker", () => {
    const cardRow = cardToListingRow({ ...baseItem, cardPriceText: "$110,000" });
    const row = enrichFromDetail(
      cardRow,
      `<html><body><img src="https://imgcache.clasificadosonline.com/x.png" /> nothing useful</body></html>`
    );
    expect(row.askingPrice).toBe(110000);
    expect(row.brokerName).toBeNull();
    const raw = row.raw as Record<string, unknown>;
    expect(raw.lat).toBeUndefined();
    expect(raw.lon).toBeUndefined();
    expect(typeof raw.detailFetchedAt).toBe("string"); // stamped even when sparse: we DID fetch it
  });

  it("rejects out-of-Puerto-Rico coordinates", () => {
    const cardRow = cardToListingRow(baseItem);
    const bogus = `<iframe src="/tomtom-sdk/tomtommapt21.asp?paramRad=1.5&amp;paramLat=40.7&amp;paramLon=-74.0&amp;paramZoom=14"></iframe>`;
    const row = enrichFromDetail(cardRow, bogus);
    const raw = row.raw as Record<string, unknown>;
    expect(raw.lat).toBeUndefined();
    expect(raw.lon).toBeUndefined();
  });
});

// Synthetic card: numeric ids (matching the production (\d+) capture), with the
// same structured price/barrio/municipality elements the real grid carries.
const anchor = (id: string, muni: string) => `
  <td>
    <a class="Tahoma15blacknound" href="/UDRealEstateComDetail.asp?ID=${id}">Titulo ${id}</a>
    <span class="tahoma14hbluenoUnder">$50,000</span>
    <a href="/UDREListingCOBarrio.asp?ID=1">Sector-Test</a>
    <a href="/UDREListing.asp?RESPueblos=${muni}">${muni}</a>
  </td>`;

const resultsHtml = (ids: [string, string][], total: number) =>
  `<html><body><table><tr>${ids.map(([id, m]) => anchor(id, m)).join("")}</tr></table><span>1 de ${total}</span></body></html>`;

const detailHtml = (price: string) =>
  `<html><body><span class="arial16Black">Precio <strong>${price}</strong></span>
   <iframe src="/tomtom-sdk/tomtommapt21.asp?paramRad=1.5&amp;paramLat=18.40000&amp;paramLon=-66.10000&amp;paramZoom=14"></iframe>
   </body></html>`;

describe("ClasificadosAdapter.fetchListings", () => {
  it("returns card rows for ALL enumerated ids and detail-enriches only un-enriched ones", async () => {
    const pageHtml = resultsHtml([["111", "Bayamón"], ["222", "Ponce"], ["333", "Caguas"]], 3);
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) return pageHtml; // total=3 -> single page
      if (url.includes("ID=111")) return detailHtml("$100,000");
      if (url.includes("ID=333")) return detailHtml("$200,000");
      throw new Error(`unexpected url ${url}`);
    });
    const adapter = new ClasificadosAdapter(fetchHtml, 0); // no delay in tests

    const rows = await adapter.fetchListings({
      knownDetailIds: new Set(["222"]), // 222 already enriched -> card-refresh only
      maxDetailFetches: 5,
      maxPages: 10,
    });

    // ALL THREE come back (card-first ingest), in enumeration order
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "222", "333"]);
    // enriched rows carry detail price + coords + stamp
    const r111 = rows[0];
    expect(r111.askingPrice).toBe(100000);
    expect((r111.raw as Record<string, unknown>).lat).toBe(18.4);
    expect(typeof (r111.raw as Record<string, unknown>).detailFetchedAt).toBe("string");
    // known id kept its card data, no detail fetch, no stamp
    const r222 = rows[1];
    expect(r222.askingPrice).toBe(50000); // card price
    expect(r222.listingAddress).toBe("Sector Test, Ponce, Puerto Rico");
    expect((r222.raw as Record<string, unknown>).detailFetchedAt).toBeUndefined();
    expect(fetchHtml).not.toHaveBeenCalledWith(expect.stringContaining("ID=222"));
    // one results fetch + two detail fetches
    expect(fetchHtml).toHaveBeenCalledTimes(3);
  });

  it("honors maxDetailFetches cap but still returns card rows beyond the cap", async () => {
    const pageHtml = resultsHtml([["111", "X"], ["222", "Y"], ["333", "Z"]], 3);
    const fetchHtml = vi.fn(async (url: string) =>
      url.includes("UDREComListing.asp") ? pageHtml : detailHtml("$77,000"),
    );
    const adapter = new ClasificadosAdapter(fetchHtml, 0);
    const rows = await adapter.fetchListings({
      knownDetailIds: new Set(),
      maxDetailFetches: 2,
      maxPages: 10,
    });
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "222", "333"]); // all ingested
    expect(rows.filter((r) => (r.raw as Record<string, unknown>).detailFetchedAt)).toHaveLength(2); // only 2 enriched
    expect(rows[2].askingPrice).toBe(50000); // card price for the un-enriched one
  });

  it("paginates by offset until total is reached", async () => {
    const seenOffsets: number[] = [];
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) {
        const off = Number(new URL(url).searchParams.get("offset"));
        seenOffsets.push(off);
        // total=60 -> two pages (offset 0 and 30); distinct numeric ids per page
        return resultsHtml([[String(off + 1), "M"], [String(off + 2), "M"]], 60);
      }
      return detailHtml("$10,000");
    });
    const adapter = new ClasificadosAdapter(fetchHtml, 0);
    await adapter.fetchListings({ knownDetailIds: new Set(), maxDetailFetches: 0, maxPages: 10 });
    expect(seenOffsets).toEqual([0, CLASIFICADOS_PAGE_SIZE]); // 0 then 30, then stop (30+30>=60)
  });

  it("skips a listing whose detail fetch fails but keeps its CARD row, and reports the failure", async () => {
    const pageHtml = resultsHtml([["111", "X"], ["222", "Y"], ["333", "Z"]], 3);
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) return pageHtml;
      if (url.includes("ID=222")) throw new Error("network blip");
      return detailHtml("$10,000");
    });
    const errors: Array<{ url: string; err: unknown }> = [];
    const adapter = new ClasificadosAdapter(fetchHtml, 0, (url, err) => errors.push({ url, err }));

    const rows = await adapter.fetchListings({
      knownDetailIds: new Set(),
      maxDetailFetches: 10,
      maxPages: 10,
    });

    // 222's detail fetch threw -> card row kept, just not enriched
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "222", "333"]);
    expect((rows[1].raw as Record<string, unknown>).detailFetchedAt).toBeUndefined();
    expect(rows[1].askingPrice).toBe(50000); // card price still present
    expect(errors).toHaveLength(1);
    expect(errors[0].url).toContain("ID=222");
  });

  it("stops paginating on a results-page failure but still detail-enriches what was already collected", async () => {
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) {
        const off = Number(new URL(url).searchParams.get("offset"));
        if (off === 0) return resultsHtml([["111", "M"]], 60); // page 0 OK, total=60 implies more pages
        throw new Error("timeout"); // page 1 (offset 30) fails
      }
      return detailHtml("$75,000");
    });
    const errors: Array<{ url: string; err: unknown }> = [];
    const adapter = new ClasificadosAdapter(fetchHtml, 0, (url, err) => errors.push({ url, err }));

    const rows = await adapter.fetchListings({
      knownDetailIds: new Set(),
      maxDetailFetches: 10,
      maxPages: 10,
    });

    expect(rows.map((r) => r.sourceId)).toEqual(["111"]);
    expect(rows[0].askingPrice).toBe(75000); // detail-enriched despite pagination failure
    expect(errors).toHaveLength(1);
    expect(errors[0].url).toContain("UDREComListing.asp");
  });

  it("dedupes an id that appears on two different result pages", async () => {
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) {
        const off = Number(new URL(url).searchParams.get("offset"));
        // id "222" appears on BOTH pages (offset drift during scrape)
        return off === 0
          ? resultsHtml([["111", "M"], ["222", "M"]], 60)
          : resultsHtml([["222", "M"], ["333", "M"]], 60);
      }
      return detailHtml("$10,000");
    });
    const adapter = new ClasificadosAdapter(fetchHtml, 0);
    const rows = await adapter.fetchListings({ knownDetailIds: new Set(), maxDetailFetches: 0, maxPages: 10 });
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "222", "333"]); // no duplicate 222
  });

  it("stays bounded by maxPages when the total footer is missing", async () => {
    const seenOffsets: number[] = [];
    const fetchHtml = vi.fn(async (url: string) => {
      const off = Number(new URL(url).searchParams.get("offset"));
      seenOffsets.push(off);
      // no "N de TOTAL" footer at all; fresh ids every page -> only maxPages stops it
      return `<html><body><table><tr>${anchor(String(off + 1), "M")}</tr></table></body></html>`;
    });
    const adapter = new ClasificadosAdapter(fetchHtml, 0);
    await adapter.fetchListings({ knownDetailIds: new Set(), maxDetailFetches: 0, maxPages: 3 });
    expect(seenOffsets).toEqual([0, 30, 60]); // exactly maxPages fetches
  });

  it("stops issuing fetches once deadlineAt passes but returns everything collected", async () => {
    const t0 = Date.now();
    // Date.now sequence: enumeration page-0 check (t0), detail #1 check (t0),
    // detail #2 check (past deadline) -> stop before fetching #2.
    const nowSpy = vi
      .spyOn(Date, "now")
      .mockReturnValueOnce(t0) // enumeration loop check, page 0
      .mockReturnValueOnce(t0) // enrichment loop check, item 1
      .mockReturnValue(t0 + 10_000); // all later checks: past deadline
    try {
      const pageHtml = resultsHtml([["111", "X"], ["222", "Y"], ["333", "Z"]], 3);
      const fetchHtml = vi.fn(async (url: string) =>
        url.includes("UDREComListing.asp") ? pageHtml : detailHtml("$88,000"),
      );
      const adapter = new ClasificadosAdapter(fetchHtml, 0);
      const rows = await adapter.fetchListings({
        knownDetailIds: new Set(),
        maxDetailFetches: 10,
        maxPages: 10,
        deadlineAt: t0 + 5_000,
      });
      // all card rows returned; only item 1 got enriched before the deadline
      expect(rows.map((r) => r.sourceId)).toEqual(["111", "222", "333"]);
      expect(rows.filter((r) => (r.raw as Record<string, unknown>).detailFetchedAt)).toHaveLength(1);
      expect(fetchHtml).toHaveBeenCalledTimes(2); // 1 results page + 1 detail
    } finally {
      nowSpy.mockRestore();
    }
  });
});

describe("enrichFromDetail stamp guard", () => {
  const item = {
    id: "5",
    url: detailUrl("5"),
    title: "T",
    cardPriceText: "$70,000",
    barrio: "Sector-X",
    municipio: "Ponce",
  };

  it("does NOT stamp a substantial-but-corrupted page (no site fingerprint) so it retries next run", () => {
    const cardRow = cardToListingRow(item);
    const corrupted = `<html><body>${"lorem ipsum ".repeat(60)}</body></html>`; // >500 chars, passes looksBlocked
    const row = enrichFromDetail(cardRow, corrupted);
    expect(row).toEqual(cardRow); // unchanged: no stamp, card data intact
  });

  it("DOES stamp a sparse-but-real page (site fingerprint present, no price/broker/coords)", () => {
    const cardRow = cardToListingRow(item);
    const sparseReal = `<html><body>
      <img src="https://imgcache.clasificadosonline.com/UDClasMedia/l/col-logo.png" />
      ${"filler ".repeat(80)}</body></html>`;
    const row = enrichFromDetail(cardRow, sparseReal);
    expect((row.raw as Record<string, unknown>).detailFetchedAt).toBeDefined();
    expect(row.askingPrice).toBe(70000); // card price kept
  });
});
