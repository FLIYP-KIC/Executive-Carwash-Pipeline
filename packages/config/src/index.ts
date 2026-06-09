// All configuration data is embedded as TypeScript constants so esbuild
// can bundle this module for Trigger.dev workers, Vercel functions, etc.
// Previously the values were stored as YAML files and read at runtime via
// readFileSync(__dirname + "../*.yaml"). That broke when esbuild flattened
// the bundle (the YAML files weren't copied next to the bundled JS).
//
// The original YAML files remain in this package as human-readable
// reference docs; this module is the source of truth at runtime.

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

export const municipios: Municipio[] = [
  {
    code: "CAROLINA",
    name: "Carolina",
    mipr_name: "Carolina",
    fips_code: "72031",
    priority_tier: "P1",
    centroid: [-65.9572, 18.3808],
    bbox: [
      [-66.05, 18.32],
      [-65.85, 18.44],
    ],
    search_radius_m: 8000,
  },
  {
    code: "CAGUAS",
    name: "Caguas",
    mipr_name: "Caguas",
    fips_code: "72025",
    priority_tier: "P1",
    centroid: [-66.0356, 18.2342],
    bbox: [
      [-66.12, 18.17],
      [-65.95, 18.3],
    ],
    search_radius_m: 9000,
  },
  {
    code: "DORADO",
    name: "Dorado",
    mipr_name: "Dorado",
    fips_code: "72051",
    priority_tier: "P1",
    centroid: [-66.2683, 18.4587],
    bbox: [
      [-66.35, 18.42],
      [-66.18, 18.52],
    ],
    search_radius_m: 7000,
  },
  {
    code: "SAN_JUAN",
    name: "San Juan",
    mipr_name: "San Juan",
    fips_code: "72127",
    priority_tier: "P2",
    centroid: [-66.1057, 18.4655],
    bbox: [
      [-66.18, 18.35],
      [-66.0, 18.51],
    ],
    search_radius_m: 10000,
  },
  {
    code: "BAYAMON",
    name: "Bayamón",
    mipr_name: "Bayamón",
    fips_code: "72021",
    priority_tier: "P2",
    centroid: [-66.1614, 18.3989],
    bbox: [
      [-66.24, 18.34],
      [-66.08, 18.45],
    ],
    search_radius_m: 9000,
  },
  {
    code: "PONCE",
    name: "Ponce",
    mipr_name: "Ponce",
    fips_code: "72113",
    priority_tier: "P2",
    centroid: [-66.614, 18.0111],
    bbox: [
      [-66.75, 17.95],
      [-66.49, 18.1],
    ],
    search_radius_m: 10000,
  },
  {
    code: "ARECIBO",
    name: "Arecibo",
    mipr_name: "Arecibo",
    fips_code: "72013",
    priority_tier: "P2",
    centroid: [-66.7156, 18.4744],
    bbox: [
      [-66.82, 18.4],
      [-66.6, 18.52],
    ],
    search_radius_m: 9000,
  },
  {
    code: "AGUADILLA",
    name: "Aguadilla",
    mipr_name: "Aguadilla",
    fips_code: "72005",
    priority_tier: "P2",
    centroid: [-67.1542, 18.4275],
    bbox: [
      [-67.22, 18.37],
      [-67.08, 18.49],
    ],
    search_radius_m: 8000,
  },
  {
    code: "ISABELA",
    name: "Isabela",
    mipr_name: "Isabela",
    fips_code: "72071",
    priority_tier: "P2",
    centroid: [-67.0247, 18.5],
    bbox: [
      [-67.11, 18.44],
      [-66.93, 18.54],
    ],
    search_radius_m: 8000,
  },
  {
    code: "MAYAGUEZ",
    name: "Mayagüez",
    mipr_name: "Mayagüez",
    fips_code: "72097",
    priority_tier: "P2",
    centroid: [-67.1397, 18.2014],
    bbox: [
      [-67.22, 18.13],
      [-67.05, 18.27],
    ],
    search_radius_m: 9000,
  },
];

/**
 * Default *Calificación* codes viable for express car wash development, used
 * by municipios that follow the Junta de Planificación statewide taxonomy
 * (e.g. Dorado, Bayamón, Caguas, Aguadilla, Mayagüez, Isabela).
 *
 * Includes the JP-standard core plus universal commercial / mixed-use codes
 * confirmed via the MIPR `descrip` field across the 10-municipio audit
 * (2026-06-09). Heavy industrial (I-P "Industrial Pesado") is intentionally
 * excluded.
 */
export const defaultViableZoningCodes: string[] = [
  // JP-standard core
  "C-I", // Comercial Intermedio
  "C-T", // Comercial Turístico
  "C-L", // Comercial Liviano
  "I-L", // Industrial Liviano
  // Universal commercial / mixed-use additions (2026-06-09 audit)
  "C-C", // Comercial Central / Centro Comercial
  "RC-E", // Recreación Comercial Extensa
  "C-1", // Comercial Local (e.g. Isabela)
  "R-C", // Residencial Comercial (mixed-use)
  "RC-M", // Residencial Comercial Mixto (mixed-use)
];

/**
 * Per-municipio overrides for autonomous municipalities whose Plan de
 * Ordenación Territorial uses its own calificación vocabulary. Codes were
 * verified live against the MIPR Calificación service `descrip` field
 * (2026-06-08 / 2026-06-09 audit).
 *
 * CRITICAL: code strings are NOT globally consistent across municipios —
 * e.g. Ponce "CT" = "Comunidad Tradicional" (residential), NOT "Comercial
 * Turístico". Viable codes must therefore be resolved PER MUNICIPIO via
 * getViableZoningCodes(), never matched as a global union during ingestion.
 *
 * Policy: heavy industrial (Industrial Pesado: I-P, I-2, IL-2) is excluded;
 * residential-commercial mixed-use (R-C, RC-M, RC-1) is included.
 */
export const municipioViableZoningCodes: Record<string, string[]> = {
  CAROLINA: [
    "CC-1", // Comercial Carolina Uno
    "C-1", // Comercial Local
    "C-2", // Comercial Central Intermedio
    "C-3", // Comercial Central
    "C-4", // Centros de Mercadeo
    "C-5", // Centros de Recreación Comercial Extensa
    "C-6", // Comercial de Servicios Vecinales
    "CT-1", // Comercial Turístico en Solar Pequeño, Intensidad Intermedia
    "CT-2", // Comercial Turístico en Solar Pequeño, Intensidad Semi-Alta
    "CT-3", // Comercial Turístico de Alta Intensidad
    "I-1", // Industrial Liviano
    "IL-1", // Industrial Liviano Limitado
    "RC-1", // Residencial Comercial Uno (mixed-use)
    // NOTE: IL-2 (Industrial Pesado Limitado) intentionally excluded — heavy.
  ],
  PONCE: [
    "C", // Comercial
    "DI.1", // Desarrollo Industrial 1
    "DI.2", // Desarrollo Industrial 2
  ],
  SAN_JUAN: [
    // Autonomous scheme — almost no JP-standard commercial land.
    "C-I", // Comercial Intermedio
    "C-T", // Comercial Turístico
    "C-L", // Comercial Liviano
    "I-L", // Industrial Liviano
    "C-1", // Comercial Local
    "C-2", // Comercial Central Intermedio
    "C-3", // Comercial Central
    "C-4", // Comercial de Centro de Mercadeo
    "C-5", // Centros de Recreación Comercial Extensa
    "C-6", // Comercial de Servicios Vecinales
    "C-C", // Comercial Central
    "CRE", // Comercial Regional
    "CT", // Comercial Turístico
    "CT-1", // Comercial Turístico de Intensidad Intermedia
    "CT-2", // Comercial Turístico de Intensidad Semi-Alta
    "CT-3", // Comercial Turístico de Alta Intensidad
    "CO-1", // Comercial de Oficina Uno
    "CO-2", // Comercial de Oficina Dos
    "I-1", // Industrial (Industrias Livianas)
    "IL-1", // Industrial (Industrias Livianas Limitadas)
    "ZU-I1", // Zona de Uso Industrial - Uno
    "RC-1", // Residencial Comercial (mixed-use)
    // NOTE: I-2 (Industrial Pesado) intentionally excluded — heavy.
  ],
  ARECIBO: [
    // JP-standard taxonomy plus Arecibo-specific industrial/tourist codes.
    ...defaultViableZoningCodes,
    "I", // Industrial
    "CT-I", // Comercial Turístico Intermedio
    "CT-L", // Comercial Turístico Liviano
  ],
};

/**
 * Resolve the viable zoning codes to use when ingesting a municipio:
 * its autonomous-plan override if defined, otherwise the JP-standard default.
 */
export function getViableZoningCodes(municipioCode: string): string[] {
  return municipioViableZoningCodes[municipioCode] ?? defaultViableZoningCodes;
}

/**
 * Union of every viable code across all municipios. For dashboard filter
 * options and label coverage ONLY — do not use for ingestion filtering
 * (use getViableZoningCodes per municipio, since codes are not globally
 * consistent).
 */
export const viableZoningCodes: string[] = Array.from(
  new Set([
    ...defaultViableZoningCodes,
    ...Object.values(municipioViableZoningCodes).flat(),
  ])
);

/**
 * Composite scoring weights. Must sum to 1.00. Bump scoring_version
 * whenever weights change so historical scores are preserved.
 */
export const scoringWeights: ScoringWeights = {
  scoring_version: "0.1.0",
  weights: {
    lot: 0.1,
    traffic: 0.25,
    demographics: 0.25,
    competition: 0.2,
    availability: 0.2,
  },
};

export const p1Municipios = municipios.filter((m) => m.priority_tier === "P1");
export const p2Municipios = municipios.filter((m) => m.priority_tier === "P2");

export function getMunicipioByCode(code: string): Municipio | undefined {
  return municipios.find((m) => m.code === code);
}

export * from "./census-variables";
export * from "./occupancy";
