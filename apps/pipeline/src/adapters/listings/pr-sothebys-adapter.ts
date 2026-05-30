import type { FireCrawlClient } from "../firecrawl-client";
import { extractListings, type CardSelectors } from "./card-extractor";
import type { ListingRow } from "./listing-types";

const SEARCH_URL = "https://www.sothebysrealty.com/eng/sales/pr/commercial";
const BASE = "https://www.sothebysrealty.com";

// Placeholder selectors — verified against live DOM in Task 61 smoke.
const SELECTORS: CardSelectors = {
  card: ".Results-card",
  idAttr: "data-listingid",
  link: "a.Results-card-link",
  title: ".Results-card-title",
  price: ".Results-card-price",
  address: ".Results-card-address",
  area: ".Results-card-size",
  broker: ".Results-card-agent",
};

export class PrSothebysAdapter {
  constructor(private readonly firecrawl: FireCrawlClient) {}

  async fetchListings(): Promise<ListingRow[]> {
    const { html } = await this.firecrawl.scrape(SEARCH_URL, {
      formats: ["html"],
      onlyMainContent: false,
    });
    return extractListings(html ?? "", { source: "pr_sothebys", base: BASE, selectors: SELECTORS });
  }
}
