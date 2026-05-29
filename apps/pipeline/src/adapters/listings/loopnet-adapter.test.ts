import { describe, it, expect, vi } from "vitest";
import { LoopNetAdapter } from "./loopnet-adapter";

const SAMPLE_HTML = `
<div class="placard" data-id="LN-123">
  <a class="listing-link" href="/Listing/100-PR-2/123">
    <span class="title">Commercial Lot — Bayamón</span>
  </a>
  <span class="price">$1,250,000</span>
  <span class="address">100 PR-2, Bayamón, PR</span>
  <span class="area">1.5 acres</span>
  <span class="broker">Jane Broker</span>
</div>`;

describe("LoopNetAdapter", () => {
  it("extracts listing rows from FireCrawl HTML", async () => {
    const fc = { scrape: vi.fn().mockResolvedValue({ html: SAMPLE_HTML, metadata: {} }) };
    const adapter = new LoopNetAdapter(fc as never);
    const rows = await adapter.fetchListings();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "loopnet",
      sourceId: "LN-123",
      askingPrice: 1250000,
      listingTitle: "Commercial Lot — Bayamón",
      listingAddress: "100 PR-2, Bayamón, PR",
      listingStatus: "active",
    });
    expect(rows[0].areaM2Listed).toBeCloseTo(1.5 * 4046.8564, 0);
    expect(rows[0].sourceUrl).toContain("/Listing/100-PR-2/123");
  });

  it("requests HTML with onlyMainContent disabled", async () => {
    const fc = { scrape: vi.fn().mockResolvedValue({ html: "<div></div>", metadata: {} }) };
    const adapter = new LoopNetAdapter(fc as never);
    await adapter.fetchListings();
    expect(fc.scrape).toHaveBeenCalledWith(expect.any(String), { formats: ["html"], onlyMainContent: false });
  });
});
