// apps/pipeline/scripts/match-clasificados.ts
//
// Operator helper: runs the SAME matching logic as match.listing-to-parcel, but
// scoped to the 'clasificados' source, so we can see how freshly-landed
// Clasificados listings attach to parcels. Geocodes each listing address
// (Google) and finds the nearest parcel within 500m (PostGIS), scoring
// distance + area agreement. Mirrors scripts/match-crexi.ts.
//
// Usage (from repo root):
//   pnpm --filter @cw/scraper exec tsx "<absolute path to this file>"
// Requires GOOGLE_PLACES_API_KEY (or GOOGLE_API_KEY_BACKUP) + DATABASE_URL in root .env.

import { config } from "dotenv";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, "../../../.env") });

// Dynamic imports AFTER dotenv (so @cw/db sees DATABASE_URL at init).
const { sql, eq } = await import("drizzle-orm");
const { db } = await import("@cw/db");
const { listings } = await import("@cw/db/schema");
const { GeocodingClient } = await import("../src/adapters/geocoding-client.js");
const { scoreMatch, extractCoords, isGeocodeMissFresh } = await import("../src/shared/listing-matcher.js");

const apiKey = process.env.GOOGLE_PLACES_API_KEY ?? process.env.GOOGLE_API_KEY_BACKUP;
if (!apiKey) {
  console.error("No Google API key (GOOGLE_PLACES_API_KEY / GOOGLE_API_KEY_BACKUP) in .env");
  process.exit(1);
}
const geo = new GeocodingClient(apiKey);

const unmatched = await db
  .select({
    id: listings.id,
    address: listings.listingAddress,
    area: listings.areaM2Listed,
    title: listings.listingTitle,
    raw: listings.raw,
  })
  .from(listings)
  .where(
    sql`${listings.source} = 'clasificados' AND ${listings.matchedCatastro} IS NULL AND ${listings.listingAddress} IS NOT NULL AND ${listings.listingStatus} = 'active'`
  );

console.error(`Unmatched 'clasificados' listings with an address: ${unmatched.length}`);

let matched = 0;
for (const l of unmatched) {
  const now = new Date();
  if (isGeocodeMissFresh(l.raw, now)) {
    console.error(`  fresh miss stamp, skipped | ${l.title ?? l.address}`);
    continue;
  }
  let point = extractCoords(l.raw);
  const usedCoords = point !== null;
  if (!point) {
    if (!l.address) continue;
    point = await geo.geocode(l.address);
  }
  if (!point) {
    console.error(`  no geocode  | ${l.title ?? l.address}`);
    continue;
  }
  const nearest = (await db.execute(sql`
    SELECT catastro, area_m2,
           ST_Distance(centroid::geography, ST_SetSRID(ST_MakePoint(${point.lon}, ${point.lat}),4326)::geography) AS dist_m
    FROM parcels
    WHERE ST_DWithin(centroid::geography, ST_SetSRID(ST_MakePoint(${point.lon}, ${point.lat}),4326)::geography, 500)
    ORDER BY dist_m ASC LIMIT 1
  `)) as unknown as Array<{ catastro: string; dist_m: number; area_m2: string }>;
  const n = nearest[0];
  if (!n) {
    console.error(`  no parcel <500m | ${l.title ?? l.address}`);
    continue;
  }
  const confidence = scoreMatch({
    distanceM: n.dist_m,
    listingAreaM2: l.area === null ? null : Number(l.area),
    parcelAreaM2: Number(n.area_m2),
  });
  if (confidence === 0) continue;
  await db
    .update(listings)
    .set({ matchedCatastro: n.catastro, matchConfidence: confidence.toFixed(2) })
    .where(eq(listings.id, l.id));
  matched++;
  console.error(`  MATCHED → ${n.catastro} (${Math.round(n.dist_m)}m, conf ${confidence}${usedCoords ? ", via coords" : ""}) | ${l.title ?? l.address}`);
}

console.error(`\nMatched ${matched} of ${unmatched.length} clasificados listings to a parcel.`);
const [{ c }] = await db
  .select({ c: sql<number>`count(*)::int` })
  .from(listings)
  .where(sql`${listings.source} = 'clasificados' AND ${listings.matchedCatastro} IS NOT NULL`);
console.error(`Total 'clasificados' listings now matched to a parcel: ${c}`);
process.exit(0);
