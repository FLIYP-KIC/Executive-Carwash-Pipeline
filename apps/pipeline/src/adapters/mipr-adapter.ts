import type { ArcGISClient, ArcGISFeature } from "./arcgis-client";
import type {
  MultiPolygonGeoJSON,
  PointGeoJSON,
} from "@cw/db";
import type { LotTier } from "@cw/types";

/**
 * MIPR Calificación property names (live verified 2026-05-27 against
 * https://sige.pr.gov/server/rest/services/MIPR/Calificacion/MapServer/0 ).
 * NOTE: `SHAPE.STArea()` has parens in its name and must be accessed
 * via bracket notation.
 */
const F_CATASTRO = "num_catast";
const F_MUNICIPIO = "municipio";
const F_CALI = "cali";
const F_AREA = "SHAPE.STArea()";

export interface MiprAdapterInput {
  /** Internal canonical code, e.g. "DORADO" */
  code: string;
  /** Exact MIPR label, e.g. "Dorado" or "Bayamón" */
  miprName: string;
}

export interface MiprParcelRow {
  catastro: string;
  municipioCode: string;
  geom: MultiPolygonGeoJSON;
  centroid: PointGeoJSON;
  areaM2: number;
  lotTier: LotTier;
  zoningCode: string;
  zoningSource: "MIPR";
}

const SQ_M_PER_ACRE = 4046.8564;

function classifyLotTier(areaM2: number): LotTier | null {
  const acres = areaM2 / SQ_M_PER_ACRE;
  if (acres < 0.75) return null; // excluded
  if (acres < 1.0) return "tight";
  if (acres < 1.5) return "standard";
  if (acres < 2.5) return "generous";
  return "oversized";
}

function computeCentroid(geom: MultiPolygonGeoJSON): PointGeoJSON {
  // Arithmetic mean of unique ring vertices. GeoJSON rings are closed
  // (first === last), so we skip the last vertex of each ring.
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (const polygon of geom.coordinates) {
    for (const ring of polygon) {
      const stop = ring.length - 1;
      for (let i = 0; i < stop; i++) {
        const [x, y] = ring[i];
        sumX += x;
        sumY += y;
        count++;
      }
    }
  }
  return {
    type: "Point",
    coordinates: [sumX / count, sumY / count],
  };
}

function normalizeGeometry(g: unknown): MultiPolygonGeoJSON | null {
  if (!g || typeof g !== "object") return null;
  const geom = g as { type?: string; coordinates?: unknown };
  if (geom.type === "MultiPolygon") {
    return geom as MultiPolygonGeoJSON;
  }
  if (geom.type === "Polygon" && Array.isArray(geom.coordinates)) {
    return {
      type: "MultiPolygon",
      coordinates: [geom.coordinates as [number, number][][]],
    };
  }
  return null;
}

export class MiprAdapter {
  constructor(
    private readonly client: ArcGISClient,
    private readonly viableZoningCodes: string[]
  ) {}

  async fetchMunicipioParcels(input: MiprAdapterInput): Promise<MiprParcelRow[]> {
    const zoningClause = this.viableZoningCodes
      .map((z) => `'${z.replace(/'/g, "''")}'`)
      .join(",");

    const features = await this.client.queryAll({
      where: `${F_MUNICIPIO} = '${input.miprName.replace(/'/g, "''")}' AND ${F_CALI} IN (${zoningClause})`,
      outFields: `${F_CATASTRO},${F_MUNICIPIO},${F_CALI},${F_AREA}`,
    });

    const rows: MiprParcelRow[] = [];
    for (const f of features) {
      const row = this.featureToRow(f, input.code);
      if (row) rows.push(row);
    }
    return rows;
  }

  private featureToRow(
    feature: ArcGISFeature,
    municipioCode: string
  ): MiprParcelRow | null {
    const props = feature.properties;
    const catastro = props[F_CATASTRO];
    const zoning = props[F_CALI];
    const areaRaw = props[F_AREA];

    if (typeof catastro !== "string" || typeof zoning !== "string") return null;
    if (typeof areaRaw !== "number" || areaRaw <= 0) return null;
    if (!this.viableZoningCodes.includes(zoning)) return null;

    const geom = normalizeGeometry(feature.geometry);
    if (!geom) return null;

    const lotTier = classifyLotTier(areaRaw);
    if (!lotTier) return null;

    return {
      catastro,
      municipioCode,
      geom,
      centroid: computeCentroid(geom),
      areaM2: areaRaw,
      lotTier,
      zoningCode: zoning,
      zoningSource: "MIPR",
    };
  }
}
