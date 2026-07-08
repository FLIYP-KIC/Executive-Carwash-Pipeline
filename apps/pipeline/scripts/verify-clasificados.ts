// apps/pipeline/scripts/verify-clasificados.ts
//
// Operator end-to-end verify (Phase 1B): runs the REAL Clasificados adapter against
// the live site (small maxDetailFetches), upserts into the PRODUCTION `listings`
// table via @cw/db — the same code path scrape.clasificados uses — and prints what
// landed. Confirms cloud reachability + the full path before the schedule relies on it.
//
// Usage (from repo root):
//   pnpm --filter @cw/scraper exec tsx "<absolute path to this file>"
// Requires DATABASE_URL in the workspace-root .env. Cost: $0 (free source).

import { config } from "dotenv";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, "../../../.env") });

const { sql, eq } = await import("drizzle-orm");
const { db } = await import("@cw/db");
const { listings } = await import("@cw/db/schema");
const { ClasificadosAdapter, defaultClasificadosFetcher, CLASIFICADOS_MAX_PAGES } = await import(
  "../src/adapters/listings/clasificados-adapter.js"
);

await db.execute(sql`select 1`);
console.error("Production DB connection OK.");

const VERIFY_MAX_DETAIL = 8; // small, quick verify

const existing = await db
  .selectDistinct({ sourceId: listings.sourceId })
  .from(listings)
  .where(
    sql`${listings.source} = 'clasificados' AND jsonb_exists(${listings.raw}, 'detailFetchedAt')`
  );
const knownDetailIds = new Set(existing.map((r) => r.sourceId));
console.error(`Already detail-enriched clasificados ids: ${knownDetailIds.size}`);

const adapter = new ClasificadosAdapter(defaultClasificadosFetcher(), undefined, (url, err) =>
  console.error(`clasificados: fetch failed, skipping: ${url}`, err)
);
const rows = await adapter.fetchListings({
  knownDetailIds,
  maxDetailFetches: VERIFY_MAX_DETAIL,
  maxPages: CLASIFICADOS_MAX_PAGES,
});
const enriched = rows.filter((r) => (r.raw as Record<string, unknown>).detailFetchedAt).length;
const withCoords = rows.filter((r) => (r.raw as Record<string, unknown>).lat != null).length;
console.error(`Ingested ${rows.length} card rows (${enriched} detail-enriched, ${withCoords} with coordinates).`);

const now = new Date();
let upserted = 0;
for (const r of rows) {
  if (!r.sourceId || !r.sourceUrl) continue;
  await db
    .insert(listings)
    .values({
      source: r.source,
      sourceId: r.sourceId,
      sourceUrl: r.sourceUrl,
      askingPrice: r.askingPrice?.toString(),
      listingTitle: r.listingTitle,
      listingAddress: r.listingAddress,
      areaM2Listed: r.areaM2Listed?.toString(),
      brokerName: r.brokerName,
      brokerPhone: r.brokerPhone,
      listingStatus: r.listingStatus,
      raw: r.raw,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: [listings.source, listings.sourceId],
      set: {
        sourceUrl: r.sourceUrl,
        askingPrice: r.askingPrice?.toString(),
        listingTitle: r.listingTitle,
        listingAddress: r.listingAddress,
        areaM2Listed: r.areaM2Listed?.toString(),
        brokerName: r.brokerName,
        listingStatus: r.listingStatus,
        raw: sql`${listings.raw} || ${JSON.stringify(r.raw)}::jsonb`,
        lastSeenAt: now,
      },
    });
  upserted++;
}
console.error(`Upserted ${upserted} clasificados listings into production Supabase.`);

const [{ c }] = await db
  .select({ c: sql<number>`count(*)::int` })
  .from(listings)
  .where(eq(listings.source, "clasificados"));
console.error(`Total 'clasificados' listings now in DB: ${c}`);

const sample = await db
  .select({ title: listings.listingTitle, price: listings.askingPrice, address: listings.listingAddress })
  .from(listings)
  .where(eq(listings.source, "clasificados"))
  .limit(8);
console.error("Sample landed:");
for (const s of sample) {
  console.error(`  - ${s.title ?? "(no title)"} | $${s.price ?? "?"} | ${s.address ?? ""}`);
}

process.exit(0);
