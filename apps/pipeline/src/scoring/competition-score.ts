import { clamp } from "./curves";

const M = 1609.34;

export interface CompetitionInput {
  /** distance in metres to nearest modern_express, or null if none within 10mi */
  nearestExpressM: number | null;
  modernExpress2mi: number;
  selfServe2mi: number;
  fullService2mi: number;
}

function baseScore(nearestExpressM: number | null): number {
  if (nearestExpressM === null || nearestExpressM >= 10 * M) return 100;
  if (nearestExpressM >= 5 * M) return 100;
  if (nearestExpressM >= 3 * M) return 85;
  if (nearestExpressM >= 2 * M) return 70;
  if (nearestExpressM >= 1.5 * M) return 45;
  if (nearestExpressM >= 1 * M) return 25;
  return 5;
}

export function competitionScore(input: CompetitionInput): number {
  const base = baseScore(input.nearestExpressM);
  const penalty = Math.min(input.modernExpress2mi * 15, 45);
  const boost =
    (input.selfServe2mi >= 2 || input.fullService2mi >= 2) && input.modernExpress2mi === 0
      ? 10
      : 0;
  return clamp(base - penalty + boost, 0, 100);
}
