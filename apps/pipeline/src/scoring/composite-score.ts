import { scoringWeights } from "@cw/config";

export interface DimensionScores {
  lot: number;
  traffic: number;
  demographics: number;
  competition: number;
  availability: number;
}

export function compositeScore(d: DimensionScores): number {
  const w = scoringWeights.weights;
  return Math.round(
    w.lot * d.lot +
      w.traffic * d.traffic +
      w.demographics * d.demographics +
      w.competition * d.competition +
      w.availability * d.availability
  );
}
