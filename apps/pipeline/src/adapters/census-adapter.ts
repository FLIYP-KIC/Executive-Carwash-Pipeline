import type { ArcGISFeature } from "./arcgis-client";
import type { MultiPolygonGeoJSON } from "@cw/db";
import {
  ACS_VINTAGE,
  ACS_SIMPLE_VARS,
  ACS_AGE_VARS_25_74,
  ACS_AGE_VARS_55_74,
} from "@cw/config";

export type AcsFetcher = (fips: string) => Promise<string[][]>;
export type GeomFetcher = (fips: string) => Promise<ArcGISFeature[]>;

export interface CensusMunicipioInput {
  code: string;
  fips: string;
}

export interface CensusBlockgroupRow {
  geoid: string;
  municipioCode: string;
  geom: MultiPolygonGeoJSON;
  population: number | null;
  households: number | null;
  vehiclesTotal: number | null;
  medianHhIncome: number | null;
  popAge25To74: number | null;
  popAge55To74: number | null;
  acsVintage: string;
}

const NULL_SENTINELS = new Set(["-666666666", "-999999999", "-888888888", ""]);

function num(v: string | undefined): number | null {
  if (v === undefined || NULL_SENTINELS.has(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function sumVars(record: Record<string, string>, vars: string[]): number | null {
  let total = 0;
  let any = false;
  for (const v of vars) {
    const n = num(record[v]);
    if (n !== null) {
      total += n;
      any = true;
    }
  }
  return any ? total : null;
}

function normalizeMultiPolygon(g: unknown): MultiPolygonGeoJSON | null {
  if (!g || typeof g !== "object") return null;
  const geom = g as { type?: string; coordinates?: unknown };
  if (geom.type === "MultiPolygon") return geom as MultiPolygonGeoJSON;
  if (geom.type === "Polygon" && Array.isArray(geom.coordinates)) {
    return { type: "MultiPolygon", coordinates: [geom.coordinates as [number, number][][]] };
  }
  return null;
}

export class CensusAdapter {
  constructor(
    private readonly fetchAcs: AcsFetcher,
    private readonly fetchGeom: GeomFetcher
  ) {}

  async fetchMunicipio(input: CensusMunicipioInput): Promise<CensusBlockgroupRow[]> {
    const [acsRaw, features] = await Promise.all([
      this.fetchAcs(input.fips),
      this.fetchGeom(input.fips),
    ]);

    // Build GEOID → geometry map.
    const geomByGeoid = new Map<string, MultiPolygonGeoJSON>();
    for (const f of features) {
      const geoid = String((f.properties as Record<string, unknown>).GEOID ?? "");
      const mp = normalizeMultiPolygon(f.geometry);
      if (geoid && mp) geomByGeoid.set(geoid, mp);
    }

    // ACS response: first row is headers.
    if (!Array.isArray(acsRaw) || acsRaw.length < 2) return [];
    const headers = acsRaw[0];
    const rows: CensusBlockgroupRow[] = [];

    for (let i = 1; i < acsRaw.length; i++) {
      const record: Record<string, string> = {};
      headers.forEach((h, j) => (record[h] = acsRaw[i][j]));

      const geoid =
        `${record.state}${record.county}${record.tract}${record["block group"]}`;
      const geom = geomByGeoid.get(geoid);
      if (!geom) continue; // addendum D22: drop attributes with no geometry

      rows.push({
        geoid,
        municipioCode: input.code,
        geom,
        population: num(record[ACS_SIMPLE_VARS.population]),
        households: num(record[ACS_SIMPLE_VARS.households]),
        vehiclesTotal: num(record[ACS_SIMPLE_VARS.vehiclesTotal]),
        medianHhIncome: num(record[ACS_SIMPLE_VARS.medianHhIncome]),
        popAge25To74: sumVars(record, ACS_AGE_VARS_25_74),
        popAge55To74: sumVars(record, ACS_AGE_VARS_55_74),
        acsVintage: ACS_VINTAGE,
      });
    }
    return rows;
  }
}
