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
  parseDetail,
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
  it("extracts unique {id,url,title} per commercial-detail anchor in the main paginated grid", () => {
    const items = parseResultsPage(RESULTS);
    expect(items).toHaveLength(30); // matches the "30 de 1110" footer page size
    expect(items[0]).toEqual({
      id: "4869682",
      url: "https://www.clasificadosonline.com/UDRealEstateComDetail.asp?ID=4869682",
      title: "Excelente Oportunidad de inversión!",
    });
    expect(new Set(items.map((i) => i.id)).size).toBe(30); // deduped
  });
  it("returns [] when no anchors match", () => {
    expect(parseResultsPage("<div></div>")).toEqual([]);
  });
});

describe("parseDetail", () => {
  it("builds a ListingRow with price, broker, and composed address", () => {
    const item = {
      id: "4803474",
      url: detailUrl("4803474"),
      title: "Lote Comercial, 6,477 MC en Rexville, Bayamón",
    };
    const row = parseDetail(DETAIL, item);
    expect(row.source).toBe("clasificados");
    expect(row.sourceId).toBe("4803474");
    expect(row.sourceUrl).toBe(item.url);
    expect(row.askingPrice).toBe(325000);
    expect(row.listingTitle).toBe(item.title);
    expect(row.listingAddress).toBe("Lote Comercial, 6,477 MC en Rexville, Bayamón, Puerto Rico");
    expect(row.areaM2Listed).toBe(6477); // "6,477 MC" -> 6477 m²
    expect(row.brokerName).toBe("Ricardo Cofiño y Asociados");
    expect(row.brokerPhone).toBe("(787) 942-3689");
    expect(row.listingStatus).toBe("active");
  });
});

const anchor = (id: string, muni: string) =>
  `<a class="Tahoma15blacknound" href="/UDRealEstateComDetail.asp?ID=${id}">Titulo ${id}, ${muni}</a>`;

const resultsHtml = (ids: [string, string][], total: number) =>
  `<html><body>${ids.map(([id, m]) => anchor(id, m)).join("")}<span>1 de ${total}</span></body></html>`;

const detailHtml = (price: string) =>
  `<html><body><span class="arial16Black">Precio <strong>${price}</strong></span></body></html>`;

describe("ClasificadosAdapter.fetchListings", () => {
  it("enumerates, skips known ids, caps detail fetches, and enriches only new ids", async () => {
    const pageHtml = resultsHtml([["111", "Bayamón"], ["222", "Ponce"], ["333", "Caguas"]], 3);
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) return pageHtml; // total=3 -> single page
      if (url.includes("ID=111")) return detailHtml("$100,000");
      if (url.includes("ID=333")) return detailHtml("$200,000");
      throw new Error(`unexpected url ${url}`);
    });
    const adapter = new ClasificadosAdapter(fetchHtml, 0); // no delay in tests

    const rows = await adapter.fetchListings({
      knownIds: new Set(["222"]), // 222 already stored -> skipped
      maxDetailFetches: 5,
      maxPages: 10,
    });

    // enumerated 111,222,333; 222 skipped -> detail fetched for 111 and 333 only
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "333"]);
    expect(rows[0].askingPrice).toBe(100000);
    expect(rows[1].askingPrice).toBe(200000);
    // one results fetch (total=3 stops pagination) + two detail fetches
    expect(fetchHtml).toHaveBeenCalledTimes(3);
    expect(fetchHtml).not.toHaveBeenCalledWith(expect.stringContaining("ID=222"));
  });

  it("honors maxDetailFetches cap", async () => {
    const pageHtml = resultsHtml([["111", "X"], ["222", "Y"], ["333", "Z"]], 3);
    const fetchHtml = vi.fn(async (url: string) =>
      url.includes("UDREComListing.asp") ? pageHtml : detailHtml("$50,000"),
    );
    const adapter = new ClasificadosAdapter(fetchHtml, 0);
    const rows = await adapter.fetchListings({ knownIds: new Set(), maxDetailFetches: 2, maxPages: 10 });
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "222"]); // capped at 2
  });

  it("paginates by offset until total is reached", async () => {
    const seenOffsets: number[] = [];
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) {
        const off = Number(new URL(url).searchParams.get("offset"));
        seenOffsets.push(off);
        // total=60 -> two pages (offset 0 and 30); distinct ids per page
        return resultsHtml([[String(off + 1), "M"], [String(off + 2), "M"]], 60);
      }
      return detailHtml("$10,000");
    });
    const adapter = new ClasificadosAdapter(fetchHtml, 0);
    await adapter.fetchListings({ knownIds: new Set(), maxDetailFetches: 0, maxPages: 10 });
    expect(seenOffsets).toEqual([0, CLASIFICADOS_PAGE_SIZE]); // 0 then 30, then stop (30+30>=60)
  });

  it("skips a listing whose detail fetch fails, keeps the rest, and reports the failure", async () => {
    const pageHtml = resultsHtml([["111", "X"], ["222", "Y"], ["333", "Z"]], 3);
    const fetchHtml = vi.fn(async (url: string) => {
      if (url.includes("UDREComListing.asp")) return pageHtml;
      if (url.includes("ID=222")) throw new Error("network blip");
      return detailHtml("$10,000");
    });
    const errors: Array<{ url: string; err: unknown }> = [];
    const adapter = new ClasificadosAdapter(fetchHtml, 0, (url, err) => errors.push({ url, err }));

    const rows = await adapter.fetchListings({ knownIds: new Set(), maxDetailFetches: 10, maxPages: 10 });

    // 222's detail fetch threw -> skipped; 111 and 333 still came back
    expect(rows.map((r) => r.sourceId)).toEqual(["111", "333"]);
    expect(errors).toHaveLength(1);
    expect(errors[0].url).toContain("ID=222");
    expect(errors[0].err).toBeInstanceOf(Error);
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

    const rows = await adapter.fetchListings({ knownIds: new Set(), maxDetailFetches: 10, maxPages: 10 });

    // page 0's one item was still detail-enriched despite page 1 failing
    expect(rows.map((r) => r.sourceId)).toEqual(["111"]);
    expect(errors).toHaveLength(1);
    expect(errors[0].url).toContain("UDREComListing.asp");
  });
});
