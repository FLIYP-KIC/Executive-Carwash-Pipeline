import { occupancyThresholds } from "@cw/config";

export type OccupancyStatus = "vacant" | "likely_developed" | "developed" | "unknown";

export interface OccupancyInput {
  buildingCoveragePct: number;
  buildingCount: number;
  largestBuildingM2: number;
  hasNearbyBusiness: boolean;
  osmBuildingDataAvailable: boolean;
}

export interface OccupancyResult {
  status: OccupancyStatus;
  confidence: number;
  evidence: { coverage: boolean; largeBuilding: boolean; business: boolean; osmGap: boolean };
}

export function classifyOccupancy(input: OccupancyInput): OccupancyResult {
  const t = occupancyThresholds;
  const coverage = input.buildingCoveragePct >= t.developedCoveragePct;
  const largeBuilding = input.largestBuildingM2 >= t.developedBuildingM2;
  const business = input.hasNearbyBusiness === true;
  const evidence = { coverage, largeBuilding, business, osmGap: !input.osmBuildingDataAvailable };

  if (!input.osmBuildingDataAvailable && !business) {
    return { status: "unknown", confidence: 0.2, evidence };
  }

  const developedSignals = [coverage, largeBuilding, business].filter(Boolean).length;
  if (developedSignals >= 1) {
    return { status: "developed", confidence: developedSignals >= 2 ? 0.95 : 0.9, evidence };
  }

  const hasSmallStructure =
    input.buildingCount > 0 || input.buildingCoveragePct >= t.likelyCoveragePct;
  if (hasSmallStructure) {
    return { status: "likely_developed", confidence: 0.6, evidence };
  }

  return { status: "vacant", confidence: 0.8, evidence };
}
