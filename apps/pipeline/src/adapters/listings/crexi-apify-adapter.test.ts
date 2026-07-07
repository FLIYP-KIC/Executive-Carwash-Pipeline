import { describe, it, expect, vi } from "vitest";
import { crexiApifyToListingRow, CrexiApifyAdapter, CREXI_ACTOR_ID, CREXI_PR_INPUT, CREXI_RUN_OPTIONS } from "./crexi-apify-adapter";
import sample from "./__fixtures__/crexi-apify-sample.json";

describe("crexiApifyToListingRow", () => {
  it("maps a land listing (acres -> m2, price)", () => {
    const row = crexiApifyToListingRow({
      sourceId: "12345",
      listingUrl: "https://www.crexi.com/properties/12345",
      title: "Commercial Lot, Bayamón",
      address: "Carr 2, Bayamón, PR 00961",
      askingPriceUsd: 450000,
      lotSizeAcres: 1.5,
      assetClass: "Land",
      listingStatus: "Active",
      brokerName: "Jane Broker",
      brokerPhone: "787-555-0100",
    });
    expect(row.source).toBe("crexi");
    expect(row.sourceId).toBe("12345");
    expect(row.sourceUrl).toBe("https://www.crexi.com/properties/12345");
    expect(row.askingPrice).toBe(450000);
    expect(Math.round(row.areaM2Listed!)).toBe(6070); // 1.5 * 4046.8564
    expect(row.brokerName).toBe("Jane Broker");
    expect(row.listingStatus).toBe("active");
  });

  it("falls back to building square footage when no lot acreage, and tolerates missing fields", () => {
    const row = crexiApifyToListingRow({
      sourceId: "67890",
      listingUrl: "https://www.crexi.com/properties/67890",
      squareFootageNum: 2000,
    });
    expect(Math.round(row.areaM2Listed!)).toBe(186); // 2000 * 0.092903
    expect(row.askingPrice).toBeNull();
    expect(row.brokerName).toBeNull();
    expect(row.listingStatus).toBe("active");
  });
});

it("maps every item in the captured fixture without throwing", () => {
  for (const item of sample as unknown[]) {
    const row = crexiApifyToListingRow(item as never);
    expect(row.source).toBe("crexi");
    expect(typeof row.sourceId).toBe("string");
    expect(row.sourceId.length).toBeGreaterThan(0);
  }
});

describe("CREXI_RUN_OPTIONS", () => {
  it("caps per-run spend at or below the $5 monthly budget", () => {
    // Apify rejects a pay-per-event run pre-start when its maxTotalChargeUsd
    // exceeds the account's monthly limit ($5 on the free plan). Keeping the cap
    // at/under 5 both fits the budget and clears that guard.
    expect(CREXI_RUN_OPTIONS.maxTotalChargeUsd).toBeGreaterThan(0);
    expect(CREXI_RUN_OPTIONS.maxTotalChargeUsd).toBeLessThanOrEqual(5);
  });
});

it("CrexiApifyAdapter.fetchListings maps actor output", async () => {
  const runActorItems = vi.fn().mockResolvedValue([
    { sourceId: "1", listingUrl: "https://crexi.com/p/1", askingPriceUsd: 100000, lotSizeAcres: 1 },
  ]);
  const adapter = new CrexiApifyAdapter(runActorItems);
  const rows = await adapter.fetchListings();
  expect(runActorItems).toHaveBeenCalledWith(CREXI_ACTOR_ID, CREXI_PR_INPUT, CREXI_RUN_OPTIONS);
  expect(rows).toHaveLength(1);
  expect(rows[0].source).toBe("crexi");
});
