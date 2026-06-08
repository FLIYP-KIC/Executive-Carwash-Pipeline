import { task, logger } from "@trigger.dev/sdk";
import { sql } from "drizzle-orm";
import { MunicipioPayload, parsePayload } from "../../shared/payload-schemas";
import { db } from "@cw/db";
import { getMunicipioByCode } from "@cw/config";
import { PlacesAdapter } from "../../adapters/places-adapter";
import { classifyOccupancy } from "../../scoring/classify-occupancy";
import { placesQueue } from "../queues";
import { standardRetry } from "../retry-policies";

const NEARBY_BUSINESS_RADIUS_M = 40;

interface StatsRow {
  catastro: string;
  coverage_pct: number;
  building_count: number;
  largest_building_m2: number;
  lon: number;
  lat: number;
}

/** postgres-js via Drizzle returns an array-like RowList; normalize to T[]. */
async function rows<T>(query: Promise<unknown>): Promise<T[]> {
  return (await query) as unknown as T[];
}

export const analyzeParcelOccupancy = task({
  id: "analyze.parcel-occupancy",
  queue: placesQueue,
  retry: standardRetry,
  run: async (rawPayload: unknown) => {
    const payload = parsePayload(MunicipioPayload, rawPayload, "analyze.parcel-occupancy");
    const municipio = getMunicipioByCode(payload.municipioCode);
    if (!municipio) throw new Error(`Unknown municipio '${payload.municipioCode}'`);

    const statsRows = await rows<StatsRow>(db.execute(sql`
      SELECT s.catastro, s.coverage_pct, s.building_count, s.largest_building_m2,
             ST_X(p.centroid) AS lon, ST_Y(p.centroid) AS lat
      FROM public.parcel_building_stats(${payload.municipioCode}) s
      JOIN public.parcels p ON p.catastro = s.catastro
    `));
    if (statsRows.length === 0) {
      logger.log("No parcels for municipio; nothing to analyze", { municipioCode: payload.municipioCode });
      return { analyzed: 0 };
    }

    const cntRows = await rows<{ n: number }>(
      db.execute(sql`SELECT COUNT(*)::int AS n FROM public.osm_buildings WHERE municipio_code = ${payload.municipioCode}`)
    );
    const osmBuildingDataAvailable = Number(cntRows[0]?.n ?? 0) > 0;

    const apiKey = process.env.GOOGLE_PLACES_API_KEY;
    const places = apiKey
      ? new PlacesAdapter(async (body) => {
          const res = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Goog-Api-Key": apiKey,
              "X-Goog-FieldMask": "places.id,places.location",
            },
            body: JSON.stringify(body),
          });
          if (!res.ok) throw new Error(`Places failed: ${res.status} ${res.statusText}`);
          return (await res.json()) as { places?: never[] };
        })
      : null;
    if (!places) logger.warn("GOOGLE_PLACES_API_KEY missing — occupancy uses OSM only");

    const now = new Date();
    let analyzed = 0;
    for (const r of statsRows) {
      let hasNearbyBusiness: boolean | null = null;
      if (places) {
        try {
          hasNearbyBusiness = await places.hasBusinessNear({
            center: [Number(r.lon), Number(r.lat)],
            radiusM: NEARBY_BUSINESS_RADIUS_M,
          });
        } catch {
          logger.warn("Places check failed for parcel; continuing", { catastro: r.catastro });
          hasNearbyBusiness = null;
        }
      }

      const result = classifyOccupancy({
        buildingCoveragePct: Number(r.coverage_pct),
        buildingCount: Number(r.building_count),
        largestBuildingM2: Number(r.largest_building_m2),
        hasNearbyBusiness: hasNearbyBusiness === true,
        osmBuildingDataAvailable,
      });

      await db.execute(sql`
        INSERT INTO public.parcel_occupancy
          (catastro, building_coverage_pct, building_count, largest_building_m2,
           has_nearby_business, osm_building_data_available, occupancy_status, confidence, evidence, computed_at)
        VALUES
          (${r.catastro}, ${Number(r.coverage_pct)}, ${Number(r.building_count)}, ${Number(r.largest_building_m2)},
           ${hasNearbyBusiness}, ${osmBuildingDataAvailable}, ${result.status}, ${result.confidence},
           ${JSON.stringify(result.evidence)}::jsonb, ${now.toISOString()})
        ON CONFLICT (catastro) DO UPDATE SET
          building_coverage_pct = EXCLUDED.building_coverage_pct,
          building_count = EXCLUDED.building_count,
          largest_building_m2 = EXCLUDED.largest_building_m2,
          has_nearby_business = EXCLUDED.has_nearby_business,
          osm_building_data_available = EXCLUDED.osm_building_data_available,
          occupancy_status = EXCLUDED.occupancy_status,
          confidence = EXCLUDED.confidence,
          evidence = EXCLUDED.evidence,
          computed_at = EXCLUDED.computed_at
      `);
      analyzed++;
    }

    logger.log(`Occupancy analyzed ${analyzed} parcels`, { municipioCode: payload.municipioCode });
    return { analyzed };
  },
});
