import { extractAuctionRows } from "../pdf-parser";
import type { AuctionRow } from "./auction-types";
import type { HtmlFetcher } from "./pridco-adapter";

const SITE = "https://hacienda.pr.gov/sobre-hacienda/subastas";

const defaultFetch: HtmlFetcher = async () => {
  const res = await fetch(SITE);
  if (!res.ok) throw new Error(`Hacienda fetch failed: ${res.status}`);
  return res.text();
};

/**
 * Hacienda publishes foreclosure auction notices as page text / linked PDFs.
 * We run the same catastro/min-bid/date text extractor used for CRIM PDFs.
 */
export class HaciendaAdapter {
  constructor(private readonly fetchText: HtmlFetcher = defaultFetch) {}

  async fetchAuctions(): Promise<AuctionRow[]> {
    const text = await this.fetchText();
    return extractAuctionRows(text).map(
      (r): AuctionRow => ({
        source: "hacienda",
        sourceUrl: SITE,
        auctionType: "foreclosure",
        auctionDate: r.auctionDate,
        minimumBid: r.minimumBid,
        detailsText: null,
        catastroHint: r.catastro,
        raw: r,
      })
    );
  }
}
