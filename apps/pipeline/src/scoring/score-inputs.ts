import type { DemographicsInput } from "./demographics-score";
import type { AvailabilityInput } from "./availability-score";

export interface BlockgroupAggInput {
  population: number | null;
  households: number | null;
  vehiclesTotal: number | null;
  medianHhIncome: number | null;
  popAge25To74: number | null;
  popAge55To74: number | null;
}

export function aggregateDemographics(bgs: BlockgroupAggInput[]): DemographicsInput {
  if (bgs.length === 0) {
    return { population: null, medianHhIncome: null, vehiclesPerHh: null, pctAge25To74: null, pctAge55To74: null };
  }
  let pop = 0, hh = 0, veh = 0, age2574 = 0, age5574 = 0;
  let incomeNumer = 0, incomeDenom = 0;
  for (const b of bgs) {
    const p = b.population ?? 0;
    pop += p;
    hh += b.households ?? 0;
    veh += b.vehiclesTotal ?? 0;
    age2574 += b.popAge25To74 ?? 0;
    age5574 += b.popAge55To74 ?? 0;
    if (b.medianHhIncome !== null && p > 0) {
      incomeNumer += b.medianHhIncome * p;
      incomeDenom += p;
    }
  }
  return {
    population: pop > 0 ? pop : null,
    medianHhIncome: incomeDenom > 0 ? incomeNumer / incomeDenom : null,
    vehiclesPerHh: hh > 0 ? veh / hh : null,
    pctAge25To74: pop > 0 ? Math.round((age2574 / pop) * 100) : null,
    pctAge55To74: pop > 0 ? Math.round((age5574 / pop) * 100) : null,
  };
}

export interface AvailabilityRawInput {
  activeListings: Array<{ askingPrice: number | null }>;
  assessedValue: number | null;
  upcomingAuctions: Array<{ minimumBid: number | null; auctionDate: string | null }>;
  taxStatus: string | null;
  ownerType: string | null;
}

export function buildAvailabilityInput(raw: AvailabilityRawInput): AvailabilityInput {
  const hasActiveListing = raw.activeListings.length > 0;
  const lowestAsk = raw.activeListings
    .map((l) => l.askingPrice)
    .filter((p): p is number => p !== null)
    .sort((a, b) => a - b)[0];
  const listingBelowAssessed =
    hasActiveListing && raw.assessedValue !== null && lowestAsk !== undefined && lowestAsk < raw.assessedValue;

  const upcomingAuction90d = raw.upcomingAuctions.length > 0;
  const auctionBelow70Assessed =
    raw.assessedValue !== null &&
    raw.upcomingAuctions.some((a) => a.minimumBid !== null && a.minimumBid < 0.7 * raw.assessedValue!);

  return {
    hasActiveListing,
    listingBelowAssessed: Boolean(listingBelowAssessed),
    upcomingAuction90d,
    auctionBelow70Assessed,
    isTaxDelinquent: raw.taxStatus === "delinquent",
    ownerDistressType: raw.ownerType === "government" || raw.ownerType === "corporate_likely_dissolved",
  };
}
