import { stepScore } from "./curves";

const AADT_TABLE: [number, number][] = [
  [50000, 100], [35000, 85], [25000, 70], [15000, 50], [10000, 30],
];
const AADT_FLOOR = 10;
const AADT_NULL_NEUTRAL = 35;

const OSM_CLASS_SCORE: Record<string, number> = {
  motorway: 100, trunk: 100, primary: 80, secondary: 55, tertiary: 30,
};
const OSM_CLASS_FLOOR = 10;

function distanceMultiplier(distanceM: number): number {
  if (distanceM <= 100) return 1.0;
  if (distanceM <= 400) return 0.95;
  if (distanceM <= 800) return 0.85;
  if (distanceM <= 1200) return 0.70;
  if (distanceM <= 1609) return 0.55;
  return 0.0;
}

export interface TrafficInput {
  aadt: number | null;
  osmClass: string | null;
  distanceM: number;
}

export function trafficScore(input: TrafficInput): number {
  const scoreA = input.aadt === null
    ? AADT_NULL_NEUTRAL
    : stepScore(input.aadt, AADT_TABLE, AADT_FLOOR);
  const scoreB = input.osmClass === null
    ? OSM_CLASS_FLOOR
    : OSM_CLASS_SCORE[input.osmClass] ?? OSM_CLASS_FLOOR;
  const base = 0.7 * scoreA + 0.3 * scoreB;
  return Math.round(base * distanceMultiplier(input.distanceM));
}
