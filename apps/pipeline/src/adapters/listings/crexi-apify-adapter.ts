import type { ListingRow } from "./listing-types";
import type { ListingStatus } from "@cw/types";

const ACRE_TO_M2 = 4046.8564;
const SQFT_TO_M2 = 0.092903;

/** Crexi item shape we rely on (subset of the actor's 50+ fields). */
export interface CrexiApifyItem {
  sourceId?: string | number;
  listingUrl?: string;
  title?: string;
  address?: string;
  askingPriceUsd?: number | null;
  lotSizeAcres?: number | null;
  squareFootageNum?: number | null;
  assetClass?: string | null;
  listingStatus?: string | null;
  brokerName?: string | null;
  brokerPhone?: string | null;
}

function toAreaM2(item: CrexiApifyItem): number | null {
  if (typeof item.lotSizeAcres === "number" && item.lotSizeAcres > 0) {
    return item.lotSizeAcres * ACRE_TO_M2;
  }
  if (typeof item.squareFootageNum === "number" && item.squareFootageNum > 0) {
    return item.squareFootageNum * SQFT_TO_M2;
  }
  return null;
}

function toListingStatus(raw: string | null | undefined): ListingStatus {
  // Crexi statuses (Active / Under Contract / Sold / …) -> our enum. Bias to "active".
  const s = (raw ?? "").toLowerCase();
  if (s.includes("sold") || s.includes("closed")) return "sold";
  if (s.includes("contract") || s.includes("pending")) return "pending";
  return "active";
}

export function crexiApifyToListingRow(item: CrexiApifyItem): ListingRow {
  const areaM2 = toAreaM2(item);
  const price = typeof item.askingPriceUsd === "number" ? item.askingPriceUsd : null;
  return {
    source: "crexi",
    sourceId: String(item.sourceId ?? item.listingUrl ?? ""),
    sourceUrl: item.listingUrl ?? "",
    askingPrice: price,
    listingTitle: item.title?.trim() ?? null,
    listingAddress: item.address?.trim() ?? null,
    areaM2Listed: areaM2,
    brokerName: item.brokerName?.trim() ?? null,
    brokerPhone: item.brokerPhone?.trim() ?? null,
    listingStatus: toListingStatus(item.listingStatus),
    raw: item,
  };
}

export const CREXI_ACTOR_ID = "skootle/crexi-commercial-real-estate-scraper";

// PR commercial search. The actor is slow (~2 listings/min through Cloudflare) and PR
// inventory is small, so cap maxItems low; cost is per record (~$0.04 each on free tier).
export const CREXI_PR_INPUT: Record<string, unknown> = {
  searchKeywords: ["Puerto Rico"],
  maxItems: 30,
  maxSearchPages: 3,
  // Crexi is Cloudflare-heavy; the datacenter proxy gets blocked intermittently
  // (saw 0 results on one run, 7-8 on another). Residential proxy is ~pennies/run
  // for these text pages and much more reliable.
  proxyConfiguration: { useApifyProxy: true, apifyProxyGroups: ["RESIDENTIAL"] },
};

// Slow actor: give the run a generous timeout (seconds) under scrape.crexi-apify's
// maxDuration (1800s). ~30 items × ~30s ≈ 15 min < 1500s.
//
// maxTotalChargeUsd caps this pay-per-event actor's spend at our $5 monthly
// budget. Apify also refuses to START a pay-per-event run whose max charge
// exceeds the account's remaining monthly limit ($5 on the free plan), so an
// uncapped run (the actor default is $8) is rejected pre-start — the leading
// explanation for why no Apify run was created for the 2026-07-05 cron attempt.
// Expected real cost is ~$1.20 (30 items × ~$0.04), well under the cap.
export const CREXI_RUN_OPTIONS = { timeout: 1500, memory: 4096, maxTotalChargeUsd: 5 };

type RunActorItems = (
  actorId: string,
  input: Record<string, unknown>,
  options?: { timeout?: number; memory?: number; maxTotalChargeUsd?: number }
) => Promise<unknown[]>;

export class CrexiApifyAdapter {
  constructor(private readonly runActorItems: RunActorItems) {}

  async fetchListings(): Promise<ListingRow[]> {
    const items = await this.runActorItems(CREXI_ACTOR_ID, CREXI_PR_INPUT, CREXI_RUN_OPTIONS);
    return items.map((it) => crexiApifyToListingRow(it as CrexiApifyItem));
  }
}
