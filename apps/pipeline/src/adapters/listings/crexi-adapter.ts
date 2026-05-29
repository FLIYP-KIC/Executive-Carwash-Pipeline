import type { FireCrawlClient } from "../firecrawl-client";
import { extractListings, type CardSelectors } from "./card-extractor";
import type { ListingRow } from "./listing-types";

const SEARCH_URL = "https://www.crexi.com/properties?locations[]=Puerto%20Rico&types[]=Land";
const BASE = "https://www.crexi.com";

// Placeholder selectors — verified against live DOM in Task 61 smoke.
const SELECTORS: CardSelectors = {
  card: "[data-testid='property-tile']",
  idAttr: "data-id",
  link: "a",
  title: ".property-name",
  price: ".price",
  address: ".address",
  area: ".lot-size",
  broker: ".broker-name",
};

export class CrexiAdapter {
  constructor(private readonly firecrawl: FireCrawlClient) {}

  async fetchListings(): Promise<ListingRow[]> {
    const { html } = await this.firecrawl.scrape(SEARCH_URL, {
      formats: ["html"],
      onlyMainContent: false,
    });
    return extractListings(html ?? "", { source: "crexi", base: BASE, selectors: SELECTORS });
  }
}
