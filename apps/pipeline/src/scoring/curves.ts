export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Descending step lookup. `table` is sorted high→low by threshold.
 * Returns the score of the first row whose threshold <= value;
 * `floor` is returned when value is below every threshold.
 */
export function stepScore(
  value: number,
  table: ReadonlyArray<readonly [number, number]>,
  floor: number
): number {
  for (const [threshold, score] of table) {
    if (value >= threshold) return score;
  }
  return floor;
}
