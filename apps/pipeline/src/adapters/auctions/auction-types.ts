import type { AuctionType, AuctionStatus } from "@cw/types";

export interface AuctionRow {
  source: string;
  sourceUrl: string;
  auctionType: AuctionType;
  auctionDate: string | null; // ISO date
  minimumBid: number | null;
  detailsText: string | null;
  catastroHint: string | null; // for matching
  raw: unknown;
}

export function isUpcoming(date: string | null, now: Date): boolean {
  if (!date) return true;
  return new Date(date).getTime() >= now.getTime();
}

export function statusFor(date: string | null, now: Date): AuctionStatus {
  return isUpcoming(date, now) ? "upcoming" : "completed";
}
