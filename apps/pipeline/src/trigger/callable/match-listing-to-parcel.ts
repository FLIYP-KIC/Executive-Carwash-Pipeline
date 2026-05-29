import { task, logger } from "@trigger.dev/sdk";
import { sql, eq } from "drizzle-orm";
import { db } from "@cw/db";
import { listings } from "@cw/db/schema";
import { GeocodingClient } from "../../adapters/geocoding-client";
import { scoreMatch } from "../../shared/listing-matcher";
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
  run: async () => {
    const apiKey = process.env.GOOGLE_PLACES_API_KEY ?? process.env.GOOGLE_API_KEY_BACKUP;
    if (!apiKey) throw new Error("No Google API key for geocoding");
    const geo = new GeocodingClient(apiKey);

    // Unmatched active listings with an address.
    const unmatched = await db
      .select({ id: listings.id, address: listings.listingAddress, area: listings.areaM2Listed })
      .from(listings)
      .where(
        sql`${listings.matchedCatastro} IS NULL AND ${listings.listingAddress} IS NOT NULL AND ${listings.listingStatus} = 'active'`
      );

    let matched = 0;
    let lowConfidence = 0;
    for (const l of unmatched) {
      if (!l.address) continue;
      const point = await geo.geocode(l.address);
      if (!point) continue;

      const nearest = await rows<NearestRow>(db.execute(sql`
        SELECT catastro, area_m2,
               ST_Distance(centroid::geography, ST_SetSRID(ST_MakePoint(${point.lon}, ${point.lat}),4326)::geography) AS dist_m
        FROM parcels
        WHERE ST_DWithin(centroid::geography, ST_SetSRID(ST_MakePoint(${point.lon}, ${point.lat}),4326)::geography, 500)
        ORDER BY dist_m ASC LIMIT 1
      `));
      const n = nearest[0];
      if (!n) continue;

      const confidence = scoreMatch({
        distanceM: n.dist_m,
        listingAreaM2: l.area === null ? null : Number(l.area),
        parcelAreaM2: Number(n.area_m2),
      });
      if (confidence === 0) continue;
      if (confidence < 0.7) lowConfidence++;

      await db.update(listings)
        .set({ matchedCatastro: n.catastro, matchConfidence: confidence.toFixed(2) })
        .where(eq(listings.id, l.id));
      matched++;
    }

    logger.log(`Matched ${matched} listings (${lowConfidence} below 0.7 confidence — review)`, {});
    return { matched, lowConfidence };
  },
});
