import { describe, it, expect } from "vitest";
import { extractListings } from "./card-extractor";

const HTML = `
<div class="placard" data-id="LN-123">
  <a class="listing-link" href="/Listing/100-PR-2/123">
    <span class="title">Commercial Lot — Bayamón</span>
  </a>
  <span class="price">$1,250,000</span>
  <span class="address">100 PR-2, Bayamón, PR</span>
  <span class="area">1.5 acres</span>
  <span class="broker">Jane Broker</span>
</div>
<div class="placard"><a class="listing-link" href="/x">no id, skipped</a></div>`;

const SELECTORS = {
  card: ".placard",
  idAttr: "data-id",
  link: "a.listing-link",
  title: ".title",
  price: ".price",
  address: ".address",
  area: ".area",
  broker: ".broker",
};

describe("extractListings", () => {
  it("extracts a fully-populated listing row", () => {
    const rows = extractListings(HTML, { source: "loopnet", base: "https://www.loopnet.com", selectors: SELECTORS });
    expect(rows).toHaveLength(1); // second card has no data-id → skipped
    expect(rows[0]).toMatchObject({
      source: "loopnet",
      sourceId: "LN-123",
      askingPrice: 1250000,
      listingTitle: "Commercial Lot — Bayamón",
      listingAddress: "100 PR-2, Bayamón, PR",
      listingStatus: "active",
      sourceUrl: "https://www.loopnet.com/Listing/100-PR-2/123",
    });
    expect(rows[0].areaM2Listed).toBeCloseTo(1.5 * 4046.8564, 0);
  });

  it("returns [] when no cards match", () => {
    expect(extractListings("<div></div>", { source: "loopnet", base: "x", selectors: SELECTORS })).toEqual([]);
  });
});
