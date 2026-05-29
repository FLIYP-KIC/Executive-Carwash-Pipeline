import type { LotTier } from "@cw/types";

const LOT_SCORES: Record<LotTier, number> = {
  tight: 55,
  standard: 90,
  generous: 100,
  oversized: 75,
};

export function lotScore(tier: LotTier): number {
  return LOT_SCORES[tier];
}
