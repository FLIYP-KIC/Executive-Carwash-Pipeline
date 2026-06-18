import type { ListingRow } from "./listing-types";
import type { ListingStatus } from "@cw/types";

const ACRE_TO_M2 = 4046.8564;
const SQFT_TO_M2 = 0.092903;

/** Crexi item shape we rely on (subset of the actor's 50+ fields). */
export interface CrexiApifyItem {
  listingId?: string | number;
  url?: string;
  title?: string;
  address?: string;
  askingPriceUsd?: number | null;
  lotSizeAcres?: number | null;
  buildingSqft?: number | null;
  propertyType?: string | null;
  listingStatus?: string | null;
  brokerName?: string | null;
  brokerPhone?: string | null;
}

function toAreaM2(item: CrexiApifyItem): number | null {
  if (typeof item.lotSizeAcres === "number" && item.lotSizeAcres > 0) {
    return item.lotSizeAcres * ACRE_TO_M2;
  }
  if (typeof item.buildingSqft === "number" && item.buildingSqft > 0) {
    return item.buildingSqft * SQFT_TO_M2;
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
    sourceId: String(item.listingId ?? item.url ?? ""),
    sourceUrl: item.url ?? "",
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

// PR commercial-land search. maxItems caps cost (see plan cost knob).
export const CREXI_PR_INPUT: Record<string, unknown> = {
  searchKeywords: ["puerto rico land", "puerto rico commercial"],
  maxItems: 200,
  maxSearchPages: 5,
};

type RunActorItems = (actorId: string, input: Record<string, unknown>) => Promise<unknown[]>;

export class CrexiApifyAdapter {
  constructor(private readonly runActorItems: RunActorItems) {}

  async fetchListings(): Promise<ListingRow[]> {
    const items = await this.runActorItems(CREXI_ACTOR_ID, CREXI_PR_INPUT);
    return items.map((it) => crexiApifyToListingRow(it as CrexiApifyItem));
  }
}
