import type { ListingStatus } from "@cw/types";

export interface ListingRow {
  source: string;
  sourceId: string;
  sourceUrl: string;
  askingPrice: number | null;
  listingTitle: string | null;
  listingAddress: string | null;
  areaM2Listed: number | null;
  brokerName: string | null;
  brokerPhone: string | null;
  listingStatus: ListingStatus;
  raw: unknown;
}

const SQFT_TO_M2 = 0.092903;
const ACRE_TO_M2 = 4046.8564;

export function parsePrice(text: string | null | undefined): number | null {
  if (!text) return null;
  const t = text.replace(/[, ]/g, "").toUpperCase();
  const m = t.match(/\$?([\d.]+)(M|K)?/);
  if (!m) return null;
  let n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  if (m[2] === "M") n *= 1_000_000;
  else if (m[2] === "K") n *= 1_000;
  return n >= 1000 ? n : null; // ignore obviously-non-price values
}

export function parseAreaM2(text: string | null | undefined): number | null {
  if (!text) return null;
  const t = text.toLowerCase().replace(/,/g, "");
  const num = Number((t.match(/([\d.]+)/) ?? [])[1]);
  if (!Number.isFinite(num)) return null;
  if (/acre/.test(t)) return num * ACRE_TO_M2;
  if (/sq\s?ft|sqft|ft2|ft²/.test(t)) return num * SQFT_TO_M2;
  if (/m2|m²|metro/.test(t)) return num;
  return null;
}
