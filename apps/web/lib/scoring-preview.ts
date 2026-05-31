export interface Weights {
  lot: number;
  traffic: number;
  demographics: number;
  competition: number;
  availability: number;
}

export interface DimScores {
  lot: number | null;
  traffic: number | null;
  demographics: number | null;
  competition: number | null;
  availability: number | null;
}

export function recomputeComposite(d: DimScores, w: Weights): number {
  const v = (n: number | null) => n ?? 0;
  return Math.round(
    w.lot * v(d.lot) +
      w.traffic * v(d.traffic) +
      w.demographics * v(d.demographics) +
      w.competition * v(d.competition) +
      w.availability * v(d.availability)
  );
}

export function normalizeWeights(w: Weights): Weights {
  const sum = w.lot + w.traffic + w.demographics + w.competition + w.availability;
  if (sum === 0) return { ...w };
  return {
    lot: w.lot / sum,
    traffic: w.traffic / sum,
    demographics: w.demographics / sum,
    competition: w.competition / sum,
    availability: w.availability / sum,
  };
}
