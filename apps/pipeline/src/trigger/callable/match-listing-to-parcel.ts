import { task, logger } from "@trigger.dev/sdk";
import { sql, eq } from "drizzle-orm";
import { db } from "@cw/db";
import { listings } from "@cw/db/schema";
import { GeocodingClient } from "../../adapters/geocoding-client";
import { scoreMatch, extractCoords, isGeocodeMissFresh } from "../../shared/listing-matcher";
import { placesQueue } from "../queues";
import { standardRetry } from "../retry-policies";

interface NearestRow {
  catastro: string;
  dist_m: number;
  area_m2: string;
}

async function rows<T>(query: Promise<unknown>): Promise<T[]> {
  return (await query) as unknown as T[];
}

export const matchListingToParcel = task({
  id: "match.listing-to-parcel",
  queue: placesQueue, // shares Google quota with Places
  retry: standardRetry,
  // First post-1C run processes the full unmatched backlog (~1,117 rows):
  // ~200 coords rows (PostGIS only, ~50ms) + ~900 geocodes (~300-600ms each)
  // + per-row stamp/match UPDATEs ≈ 6-12 min. Global default is 600s; give 2x
  // the nominal estimate (same pattern as score.compute-batch). Timeouts are
  // safe regardless — matched/stamped rows are excluded on retry, so attempts
  // resume where the last one died — but they waste attempts and backoff time.
  maxDuration: 1200,
  run: async () => {
    const apiKey = process.env.GOOGLE_PLACES_API_KEY ?? process.env.GOOGLE_API_KEY_BACKUP;
    if (!apiKey) throw new Error("No Google API key for geocoding");
    const geo = new GeocodingClient(apiKey);
    const now = new Date();

    // Unmatched active listings with an address OR scraper-provided coordinates.
    const unmatched = await db
      .select({
        id: listings.id,
        address: listings.listingAddress,
        area: listings.areaM2Listed,
        raw: listings.raw,
      })
      .from(listings)
      .where(
        sql`${listings.matchedCatastro} IS NULL AND ${listings.listingStatus} = 'active'
            AND (${listings.listingAddress} IS NOT NULL OR jsonb_exists(${listings.raw}, 'lat'))`
      );

    // Merge-stamp a miss so this row isn't re-attempted until the retry window lapses.
    const stampMiss = (id: bigint) =>
      db
        .update(listings)
        .set({
          raw: sql`${listings.raw} || ${JSON.stringify({ geocodeMissAt: now.toISOString() })}::jsonb`,
        })
        .where(eq(listings.id, id));

    let matched = 0;
    let viaCoords = 0;
    let lowConfidence = 0;
    let skippedFreshMiss = 0;
    for (const l of unmatched) {
      if (isGeocodeMissFresh(l.raw, now)) {
        skippedFreshMiss++;
        continue;
      }
      // Scraper coordinates beat geocoding: exact, free, no address ambiguity.
      let point = extractCoords(l.raw);
      const usedCoords = point !== null;
      if (!point) {
        if (!l.address) continue;
        point = await geo.geocode(l.address);
        if (!point) {
          await stampMiss(l.id);
          continue;
        }
      }

      const nearest = await rows<NearestRow>(db.execute(sql`
        SELECT catastro, area_m2,
               ST_Distance(centroid::geography, ST_SetSRID(ST_MakePoint(${point.lon}, ${point.lat}),4326)::geography) AS dist_m
        FROM parcels
        WHERE ST_DWithin(centroid::geography, ST_SetSRID(ST_MakePoint(${point.lon}, ${point.lat}),4326)::geography, 500)
        ORDER BY dist_m ASC LIMIT 1
      `));
      const n = nearest[0];
      if (!n) {
        await stampMiss(l.id);
        continue;
      }

      const confidence = scoreMatch({
        distanceM: n.dist_m,
        listingAreaM2: l.area === null ? null : Number(l.area),
        parcelAreaM2: Number(n.area_m2),
      });
      if (confidence === 0) {
        await stampMiss(l.id);
        continue;
      }
      if (confidence < 0.7) lowConfidence++;
      if (usedCoords) viaCoords++;

      await db.update(listings)
        .set({ matchedCatastro: n.catastro, matchConfidence: confidence.toFixed(2) })
        .where(eq(listings.id, l.id));
      matched++;
    }

    logger.log(
      `Matched ${matched} listings (${viaCoords} via coords, ${lowConfidence} below 0.7 confidence — review); skipped ${skippedFreshMiss} with a fresh miss stamp`,
      {}
    );
    return { matched, viaCoords, lowConfidence, skippedFreshMiss };
  },
});
