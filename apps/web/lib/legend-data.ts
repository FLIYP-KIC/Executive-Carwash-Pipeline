import { SCORE_STOPS } from "@/lib/score-color";
import { scoringWeights, viableZoningCodes } from "@cw/config";
import type { LotTier } from "@cw/types";

export interface SwatchItem {
  label: string;
  color: string;
}

export interface ScoreLegendItem extends SwatchItem {
  range: string;
}

// Labels parallel to SCORE_STOPS (grey, red, amber, green).
const SCORE_LABELS = ["No / low score", "Weak", "Moderate", "Strong"];

export const SCORE_LEGEND: ScoreLegendItem[] = SCORE_STOPS.map((stop, i) => {
  const next = SCORE_STOPS[i + 1];
  const range = next ? `${stop.threshold}–${next.threshold - 1}` : `${stop.threshold}+`;
  return { label: SCORE_LABELS[i] ?? `Tier ${i}`, color: stop.color, range };
});

// Competitor circle colors — mirror the match expression in parcel-map.tsx.
export const COMPETITOR_LEGEND: SwatchItem[] = [
  { label: "Modern express", color: "#dc2626" },
  { label: "Self-serve", color: "#7c3aed" },
  { label: "Full service", color: "#0891b2" },
  { label: "Other", color: "#6b7280" },
];

// Traffic line color — mirror parcel-map.tsx.
export const TRAFFIC_COLOR = "#2563eb";

// PR Calificación codes viable for express car wash. Includes JP-standard
// codes plus autonomous-municipio overrides (Carolina, Ponce). Must cover
// every code in @cw/config viableZoningCodes (enforced by legend-data.test).
export const ZONING_LABELS: Record<string, string> = {
  // JP-standard (Dorado, Bayamón, etc.)
  "C-I": "Commercial – Intermediate",
  "C-T": "Commercial – Tourist",
  "C-L": "Commercial – Light",
  "I-L": "Industrial – Light",
  // Carolina (autonomous plan)
  "CC-1": "Commercial – Carolina Center",
  "C-1": "Commercial – Local",
  "C-2": "Commercial – Central Intermediate",
  "C-3": "Commercial – Central",
  "C-4": "Commercial – Marketing Centers",
  "C-5": "Commercial – Recreation (Extensive)",
  "C-6": "Commercial – Neighborhood Services",
  "CT-1": "Tourist Commercial – Small Lot, Intermediate",
  "CT-2": "Tourist Commercial – Small Lot, Semi-High",
  "CT-3": "Tourist Commercial – High Intensity",
  "I-1": "Industrial – Light",
  "IL-1": "Industrial – Light (Limited)",
  "IL-2": "Industrial – Heavy (Limited)",
  // Ponce (autonomous plan)
  C: "Commercial",
  "DI.1": "Industrial Development 1",
  "DI.2": "Industrial Development 2",
  // Universal commercial / mixed-use + autonomous extras (2026-06-09 audit)
  "C-C": "Commercial – Central",
  CRE: "Commercial – Regional",
  CT: "Commercial – Tourist",
  "CT-I": "Tourist Commercial – Intermediate",
  "CT-L": "Tourist Commercial – Light",
  "CO-1": "Commercial – Office One",
  "CO-2": "Commercial – Office Two",
  I: "Industrial",
  "ZU-I1": "Industrial Use Zone One",
  "RC-E": "Commercial – Recreation (Extensive)",
  "R-C": "Residential-Commercial (Mixed)",
  "RC-M": "Residential-Commercial – Mixed",
  "RC-1": "Residential-Commercial One",
};

// Acreage ranges that match classifyLotTier() in apps/pipeline/src/adapters/mipr-adapter.ts.
// (Parcels under 0.75 acre are excluded from the pipeline entirely.)
export const LOT_TIER_RANGES: Record<LotTier, string> = {
  tight: "0.75–1 acre",
  standard: "1–1.5 acres",
  generous: "1.5–2.5 acres",
  oversized: "2.5+ acres",
};

// Description only — surfaces render the tier name and range separately.
export const LOT_TIER_LABELS: Record<LotTier, string> = {
  tight: "smaller than ideal for the express format",
  standard: "fits a typical express tunnel and queue",
  generous: "comfortable site with extra stacking or retail room",
  oversized: "larger than needed; may carry a cost premium",
};

export interface OccupancyLegendItem {
  status: "vacant" | "likely_developed" | "developed" | "unknown";
  label: string;
  color: string;
}

export const OCCUPANCY_LEGEND: OccupancyLegendItem[] = [
  { status: "vacant", label: "Vacant / developable", color: "#22c55e" },
  { status: "likely_developed", label: "Likely developed", color: "#f59e0b" },
  { status: "developed", label: "Developed (has buildings)", color: "#ef4444" },
  { status: "unknown", label: "Unknown (no building data)", color: "#9ca3af" },
];

export interface ScoreDimension {
  key: keyof typeof scoringWeights.weights;
  label: string;
  weight: number;
  blurb: string;
}

const W = scoringWeights.weights;

export const SCORE_DIMENSIONS: ScoreDimension[] = [
  { key: "traffic", label: "Traffic", weight: W.traffic, blurb: "Vehicle volume (AADT) on adjacent corridors — more passing cars means more wash potential." },
  { key: "demographics", label: "Demographics", weight: W.demographics, blurb: "Population density, income, and vehicle ownership in the trade area." },
  { key: "competition", label: "Competition", weight: W.competition, blurb: "Fewer or weaker nearby car washes score higher." },
  { key: "availability", label: "Availability", weight: W.availability, blurb: "How obtainable the parcel is — for-sale listings, tax status, ownership signals." },
  { key: "lot", label: "Lot", weight: W.lot, blurb: "Whether the lot's size and shape fit the express car-wash build." },
];
