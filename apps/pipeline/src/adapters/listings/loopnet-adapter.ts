import type { FireCrawlClient } from "../firecrawl-client";
import { extractListings, type CardSelectors } from "./card-extractor";
import type { ListingRow } from "./listing-types";

const SEARCH_URL = "https://www.loopnet.com/search/commercial-real-estate/puerto-rico/for-sale/";
const BASE = "https://www.loopnet.com";

// Placeholder selectors — verified against live DOM in Task 61 smoke.
const SELECTORS: CardSelectors = {
  card: ".placard",
  idAttr: "data-id",
  link: "a.listing-link",
  title: ".title",
  price: ".price",
  address: ".address",
  area: ".area",
  broker: ".broker",
};

export class LoopNetAdapter {
  constructor(private readonly firecrawl: FireCrawlClient) {}

  async fetchListings(): Promise<ListingRow[]> {
    const { html } = await this.firecrawl.scrape(SEARCH_URL, {
      formats: ["html"],
      onlyMainContent: false,
    });
    return extractListings(html ?? "", { source: "loopnet", base: BASE, selectors: SELECTORS });
  }
}
