import type { FireCrawlClient } from "../firecrawl-client";
import { extractListings, type CardSelectors } from "./card-extractor";
import type { ListingRow } from "./listing-types";

const SEARCH_URL = "https://www.redatlaspr.com/en/comercial?operation=sale";
const BASE = "https://www.redatlaspr.com";

// Placeholder selectors — verified against live DOM in Task 61 smoke.
const SELECTORS: CardSelectors = {
  card: ".property-card",
  idAttr: "data-property-id",
  link: "a.property-link",
  title: ".property-title",
  price: ".property-price",
  address: ".property-address",
  area: ".property-area",
  broker: ".agent-name",
};

export class RedAtlasAdapter {
  constructor(private readonly firecrawl: FireCrawlClient) {}

  async fetchListings(): Promise<ListingRow[]> {
    const { html } = await this.firecrawl.scrape(SEARCH_URL, {
      formats: ["html"],
      onlyMainContent: false,
    });
    return extractListings(html ?? "", { source: "red_atlas", base: BASE, selectors: SELECTORS });
  }
}
