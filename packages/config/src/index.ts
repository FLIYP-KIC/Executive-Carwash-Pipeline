import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "yaml";

const __dirname = dirname(fileURLToPath(import.meta.url));
const configDir = join(__dirname, "..");

export type PriorityTier = "P1" | "P2";

export interface Municipio {
  code: string;
  name: string;
  /**
   * Exact label used by the JP MIPR Calificación layer. Use this in the
   * WHERE clause when querying ArcGIS (e.g., "Bayamón", "San Juan").
   */
  mipr_name: string;
  fips_code: string;
  priority_tier: PriorityTier;
  centroid: [number, number];
  bbox: [[number, number], [number, number]];
  search_radius_m: number;
}

export interface ScoringWeights {
  scoring_version: string;
  weights: {
    lot: number;
    traffic: number;
    demographics: number;
    competition: number;
    availability: number;
  };
}

function loadYaml<T>(file: string): T {
  const raw = readFileSync(join(configDir, file), "utf-8");
  return parse(raw) as T;
}

export const municipios: Municipio[] = loadYaml<{ municipios: Municipio[] }>(
  "municipios.yaml"
).municipios;

export const viableZoningCodes: string[] = loadYaml<{
  viable_zoning_codes: string[];
}>("zoning-whitelist.yaml").viable_zoning_codes;

export const scoringWeights: ScoringWeights = loadYaml<ScoringWeights>(
  "scoring-weights.yaml"
);

export const p1Municipios = municipios.filter((m) => m.priority_tier === "P1");
export const p2Municipios = municipios.filter((m) => m.priority_tier === "P2");

export function getMunicipioByCode(code: string): Municipio | undefined {
  return municipios.find((m) => m.code === code);
}
