import { clamp } from "../scoring/curves";

const DISTANCE_CUTOFF_M = 500;

export interface MatchInput {
  distanceM: number;
  listingAreaM2: number | null;
  parcelAreaM2: number | null;
}

/**
 * Confidence in [0,1]. Distance is the dominant signal (0m→1.0, 500m→0);
 * area agreement adds up to +0.2 when both areas are known and within 20%.
 */
export function scoreMatch(input: MatchInput): number {
  if (input.distanceM > DISTANCE_CUTOFF_M) return 0;
  const distScore = 1 - input.distanceM / DISTANCE_CUTOFF_M; // 1.0 → 0
  let areaBonus = 0;
  if (input.listingAreaM2 && input.parcelAreaM2) {
    const ratio = Math.min(input.listingAreaM2, input.parcelAreaM2) /
      Math.max(input.listingAreaM2, input.parcelAreaM2);
    if (ratio >= 0.8) areaBonus = 0.2 * ((ratio - 0.8) / 0.2);
  }
  return clamp(Number((0.8 * distScore + areaBonus).toFixed(2)), 0, 1);
}
