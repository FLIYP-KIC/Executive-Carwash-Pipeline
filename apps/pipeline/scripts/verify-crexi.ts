// apps/pipeline/scripts/verify-crexi.ts
//
// Operator end-to-end verify (Phase 1A, plan Task 8): runs the REAL Crexi adapter
// against the live Apify actor (maxItems capped at 10 for a quick verify), upserts
// into the PRODUCTION `listings` table via @cw/db — the same code path that
// scrape.crexi-apify uses — and prints what landed.
//
// NOTE: @cw/db reads DATABASE_URL at import time, and ESM hoists static imports
// above top-level code, so we load dotenv first and then DYNAMICALLY import the
// DB + adapter modules.
//
// Usage (from repo root):
//   pnpm --filter @cw/scraper exec tsx "<absolute path to this file>"
// Requires APIFY_TOKEN + DATABASE_URL in the workspace-root .env. Cost: ~$0.40.

import { config } from "dotenv";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
config({ path: resolve(__dirname, "../../../.env") });

// Dynamic imports AFTER dotenv has populated process.env.
const { sql, eq } = await import("drizzle-orm");
const { db } = await import("@cw/db");
const { listings } = await import("@cw/db/schema");
const { runActorItems } = await import("../src/adapters/apify-client.js");
const { crexiApifyToListingRow, CREXI_ACTOR_ID, CREXI_PR_INPUT, CREXI_RUN_OPTIONS } = await import(
  "../src/adapters/listings/crexi-apify-adapter.js"
);

// Fail fast if the production DB is unreachable, before spending ~7 min on the actor.
await db.execute(sql`select 1`);
console.error("Production DB connection OK.");

const VERIFY_MAX = 10; // small, quick verify run (~6-7 min)

console.error(`Running Crexi actor for PR (maxItems ${VERIFY_MAX})... this takes ~6-7 min`);
const items = await runActorItems(
  CREXI_ACTOR_ID,
  { ...CREXI_PR_INPUT, maxItems: VERIFY_MAX },
  CREXI_RUN_OPTIONS
);
const rows = items.map((it) => crexiApifyToListingRow(it as never));
console.error(`Mapped ${rows.length} Crexi listings.`);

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
        raw: r.raw,
        lastSeenAt: now,
      },
    });
  upserted++;
}
console.error(`Upserted ${upserted} Crexi listings into production Supabase.`);

const [{ c }] = await db
  .select({ c: sql<number>`count(*)::int` })
  .from(listings)
  .where(eq(listings.source, "crexi"));
console.error(`Total 'crexi' listings now in DB: ${c}`);

const sample = await db
  .select({ title: listings.listingTitle, price: listings.askingPrice, address: listings.listingAddress })
  .from(listings)
  .where(eq(listings.source, "crexi"))
  .limit(8);
console.error("Sample landed:");
for (const s of sample) {
  console.error(`  - ${s.title ?? "(no title)"} | $${s.price ?? "?"} | ${s.address ?? ""}`);
}

process.exit(0);
