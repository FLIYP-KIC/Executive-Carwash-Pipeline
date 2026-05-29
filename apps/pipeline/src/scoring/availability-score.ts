export interface AvailabilityInput {
  hasActiveListing: boolean;
  listingBelowAssessed: boolean;
  upcomingAuction90d: boolean;
  auctionBelow70Assessed: boolean;
  isTaxDelinquent: boolean;
  ownerDistressType: boolean; // government or corporate_likely_dissolved
}

export function availabilityScore(input: AvailabilityInput): number {
  let sum = 0;
  if (input.hasActiveListing) sum += 50;
  if (input.listingBelowAssessed) sum += 20;
  if (input.upcomingAuction90d) sum += 60;
  if (input.auctionBelow70Assessed) sum += 20;
  if (input.isTaxDelinquent) sum += 25;
  if (input.ownerDistressType) sum += 15;
  return Math.min(sum, 100);
}
