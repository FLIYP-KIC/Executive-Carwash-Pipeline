import { task, logger } from "@trigger.dev/sdk";
import { ComputeBatchPayload, parsePayload } from "../../shared/payload-schemas";
import { sql } from "drizzle-orm";
import { db } from "@cw/db";
import { scores } from "@cw/db/schema";
import { scoringWeights } from "@cw/config";
import {
  lotScore, trafficScore, demographicsScore, competitionScore,
  availabilityScore, compositeScore, aggregateDemographics, buildAvailabilityInput,
} from "../../scoring";
import type { LotTier } from "@cw/types";
import { standardRetry } from "../retry-policies";

interface Payload {
  municipioCode?: string; // omit → all municipios
}

interface ParcelRow {
  catastro: string;
  lot_tier: string;
  assessed_value: string | null;
  tax_status: string | null;
  owner_type: string | null;
}
interface BgRow {
  population: number | null;
  households: number | null;
  vehicles_total: number | null;
  median_hh_income: string | null;
  pop_age_25_74: number | null;
  pop_age_55_74: number | null;
}
interface TrafficRow {
  aadt: number | null;
  road_class: string | null;
  road_name: string | null;
  dist_m: number;
}
interface CompRow {
  nearest_express_m: number | null;
  express_2mi: number;
  self_2mi: number;
  full_2mi: number;
}

const M = 1609.34;
const CATCHMENT_M = 3 * M; // 3-mile demographics catchment

/** postgres-js via Drizzle returns an array-like RowList; normalize to T[]. */
async function rows<T>(query: Promise<unknown>): Promise<T[]> {
  return (await query) as unknown as T[];
}

export const scoreComputeBatch = task({
  id: "score.compute-batch",
  retry: standardRetry,
  // Scoring does ~6 sequential DB round-trips per parcel (5 spatial queries +
  // insert), so large municipios (San Juan ~650, Bayamón ~512) exceed the
  // global 600s maxDuration. Raised here until scoring is refactored to a
  // set-based query. TODO(perf): collapse the per-parcel spatial loop into
  // batched/set-based SQL — see STATUS §11.
  maxDuration: 1800,
  run: async (rawPayload: unknown) => {
    const payload = parsePayload(ComputeBatchPayload, rawPayload, "score.compute-batch");
    const version = scoringWeights.scoring_version;

    // 1. Load active parcels (pre-filtered to viable zoning/lot at MIPR ingest).
    const parcelRows = await rows<ParcelRow>(db.execute(sql`
      SELECT catastro, lot_tier, assessed_value, tax_status, owner_type
      FROM parcels
      WHERE is_active = true
      ${payload.municipioCode ? sql`AND municipio_code = ${payload.municipioCode}` : sql``}
    `));

    let scored = 0;
    for (const p of parcelRows) {
      // 2a. Demographics — block groups intersecting the 3mi catchment.
      const bgs = await rows<BgRow>(db.execute(sql`
        SELECT cb.population, cb.households, cb.vehicles_total, cb.median_hh_income,
               cb.pop_age_25_74, cb.pop_age_55_74
        FROM census_blockgroups cb, parcels pa
        WHERE pa.catastro = ${p.catastro}
          AND ST_DWithin(cb.geom::geography, pa.centroid::geography, ${CATCHMENT_M})
      `));
      const demoInput = aggregateDemographics(
        bgs.map((b) => ({
          population: b.population,
          households: b.households,
          vehiclesTotal: b.vehicles_total,
          medianHhIncome: b.median_hh_income === null ? null : Number(b.median_hh_income),
          popAge25To74: b.pop_age_25_74,
          popAge55To74: b.pop_age_55_74,
        }))
      );
      const demographics = demographicsScore(demoInput);

      // 2b. Traffic — nearest segment within 1609m.
      const trafficRows = await rows<TrafficRow>(db.execute(sql`
        SELECT ts.aadt, ts.road_class, ts.road_name,
               ST_Distance(ts.geom::geography, pa.centroid::geography) AS dist_m
        FROM traffic_segments ts, parcels pa
        WHERE pa.catastro = ${p.catastro}
          AND ST_DWithin(ts.geom::geography, pa.centroid::geography, ${1609})
        ORDER BY dist_m ASC
        LIMIT 1
      `));
      const tr = trafficRows[0];
      const traffic = trafficScore({
        aadt: tr?.aadt ?? null,
        osmClass: tr?.road_class ?? null,
        distanceM: tr ? tr.dist_m : Infinity,
      });

      // 2c. Competition — counts in 2mi + nearest express within 10mi.
      const compRows = await rows<CompRow>(db.execute(sql`
        SELECT
          (SELECT MIN(ST_Distance(c.location::geography, pa.centroid::geography))
             FROM competitors c
             WHERE c.type = 'modern_express'
               AND ST_DWithin(c.location::geography, pa.centroid::geography, ${10 * M})) AS nearest_express_m,
          (SELECT COUNT(*) FROM competitors c WHERE c.type='modern_express'
             AND ST_DWithin(c.location::geography, pa.centroid::geography, ${2 * M}))::int AS express_2mi,
          (SELECT COUNT(*) FROM competitors c WHERE c.type='self_serve'
             AND ST_DWithin(c.location::geography, pa.centroid::geography, ${2 * M}))::int AS self_2mi,
          (SELECT COUNT(*) FROM competitors c WHERE c.type='full_service'
             AND ST_DWithin(c.location::geography, pa.centroid::geography, ${2 * M}))::int AS full_2mi
        FROM parcels pa WHERE pa.catastro = ${p.catastro}
      `));
      const cr = compRows[0];
      const competition = competitionScore({
        nearestExpressM: cr?.nearest_express_m ?? null,
        modernExpress2mi: cr?.express_2mi ?? 0,
        selfServe2mi: cr?.self_2mi ?? 0,
        fullService2mi: cr?.full_2mi ?? 0,
      });

      // 2d. Availability — active listings + upcoming auctions for this parcel.
      const listingRows = await rows<{ asking_price: string | null }>(db.execute(sql`
        SELECT asking_price FROM listings
        WHERE matched_catastro = ${p.catastro} AND listing_status = 'active'
      `));
      const auctionRows = await rows<{ minimum_bid: string | null; auction_date: string | null }>(db.execute(sql`
        SELECT minimum_bid, auction_date FROM auction_events
        WHERE matched_catastro = ${p.catastro} AND status = 'upcoming'
          AND auction_date IS NOT NULL AND auction_date <= (CURRENT_DATE + INTERVAL '90 days')
      `));
      const availInput = buildAvailabilityInput({
        activeListings: listingRows.map((l) => ({ askingPrice: l.asking_price === null ? null : Number(l.asking_price) })),
        assessedValue: p.assessed_value === null ? null : Number(p.assessed_value),
        upcomingAuctions: auctionRows.map((a) => ({
          minimumBid: a.minimum_bid === null ? null : Number(a.minimum_bid),
          auctionDate: a.auction_date,
        })),
        taxStatus: p.tax_status,
        ownerType: p.owner_type,
      });
      const availability = availabilityScore(availInput);

      const lot = lotScore(p.lot_tier as LotTier);
      const composite = compositeScore({ lot, traffic, demographics, competition, availability });

      // 3. Append-only insert.
      await db.insert(scores).values({
        catastro: p.catastro,
        scoringVersion: version,
        lotScore: lot,
        trafficScore: traffic,
        trafficAadtMax: tr?.aadt ?? null,
        nearestHighway: tr?.road_name ?? null,
        distanceToRoadM: tr ? Math.round(tr.dist_m) : null,
        demographicsScore: demographics,
        pop3mi: demoInput.population,
        medianHhIncome: demoInput.medianHhIncome?.toString(),
        vehiclesPerHh: demoInput.vehiclesPerHh?.toFixed(2),
        pctAge25To74: demoInput.pctAge25To74?.toString(),
        pctAge55To74: demoInput.pctAge55To74?.toString(),
        competitionScore: competition,
        nearestWashType: cr?.nearest_express_m != null ? "modern_express" : null,
        nearestWashM: cr?.nearest_express_m != null ? Math.round(cr.nearest_express_m) : null,
        modernExpress2mi: cr?.express_2mi ?? 0,
        availabilityScore: availability,
        hasActiveListing: availInput.hasActiveListing,
        listingCount: listingRows.length,
        isTaxDelinquent: availInput.isTaxDelinquent,
        compositeScore: composite,
      });
      scored++;
    }

    logger.log(`Scored ${scored} parcels`, { municipioCode: payload.municipioCode ?? "ALL", version });
    return { scored, version };
  },
});
