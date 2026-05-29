import type { CompetitorType } from "@cw/types";

const EXPRESS = /\b(express|tunnel|quick|drive[- ]?thru)\b/i;
const FULL = /\b(manual|lavado a mano|detail)\b/i;
const SELF = /\b(self[- ]?serve|auto[- ]?servicio|coin)\b/i;

/**
 * Base-spec §9 competitor classification heuristic.
 * Name keywords win first; then a ratings>300 signal implies a high-throughput
 * (modern_express) operation; otherwise unknown.
 */
export function classifyCompetitor(
  name: string,
  ratingCount: number,
  _types: string[]
): CompetitorType {
  if (EXPRESS.test(name)) return "modern_express";
  if (FULL.test(name)) return "full_service";
  if (SELF.test(name)) return "self_serve";
  if (ratingCount > 300) return "modern_express";
  return "unknown";
}
