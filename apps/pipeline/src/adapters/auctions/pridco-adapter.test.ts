import { describe, it, expect, vi } from "vitest";
import { PridcoAdapter } from "./pridco-adapter";

const HTML = `
<div class="property-item">
  <a href="/property/123"><span class="title">Industrial Lot</span></a>
  <span class="location">Caguas, PR</span>
</div>`;

describe("PridcoAdapter", () => {
  it("maps available-site cards to gov_surplus auction rows", async () => {
    const adapter = new PridcoAdapter(vi.fn().mockResolvedValue(HTML));
    const rows = await adapter.fetchAuctions();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "pridco",
      auctionType: "gov_surplus",
      catastroHint: null,
    });
    expect(rows[0].sourceUrl).toContain("/property/123");
    expect(rows[0].detailsText).toContain("Caguas");
  });
});
