export interface ScoreStop {
  threshold: number;
  color: string;
}

// Ascending thresholds; a score maps to the highest stop it meets or exceeds.
export const SCORE_STOPS: readonly ScoreStop[] = [
  { threshold: 0, color: "#9ca3af" }, // grey — weak / unscored
  { threshold: 20, color: "#ef4444" }, // red
  { threshold: 35, color: "#f59e0b" }, // amber
  { threshold: 50, color: "#22c55e" }, // green — strong
] as const;

export function compositeColor(score: number | null): string {
  if (score == null) return SCORE_STOPS[0].color;
  let chosen = SCORE_STOPS[0].color;
  for (const stop of SCORE_STOPS) {
    if (score >= stop.threshold) chosen = stop.color;
  }
  return chosen;
}
