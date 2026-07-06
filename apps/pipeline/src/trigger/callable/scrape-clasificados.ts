import { task, logger } from "@trigger.dev/sdk";
import { sql } from "drizzle-orm";
import { db } from "@cw/db";
import { listings } from "@cw/db/schema";
import {
  ClasificadosAdapter,
  defaultClasificadosFetcher,
  CLASIFICADOS_MAX_DETAIL_PER_RUN,
  CLASIFICADOS_MAX_PAGES,
} from "../../adapters/listings/clasificados-adapter";
import { slowRetry } from "../retry-policies";

export const scrapeClasificados = task({
  id: "scrape.clasificados",
  retry: slowRetry,
  maxDuration: 600, // 10-min budget: fetches stop at the 8-min deadlineAt below; rest covers the ~1,117 sequential upserts
  run: async () => {
    // Only ids already detail-enriched are skipped by the detail pass; every
    // enumerated card still refreshes weekly (price/address/lastSeenAt).
    const existing = await db
      .selectDistinct({ sourceId: listings.sourceId })
      .from(listings)
      .where(
        sql`${listings.source} = 'clasificados' AND jsonb_exists(${listings.raw}, 'detailFetchedAt')`
      );
    const knownDetailIds = new Set(existing.map((r) => r.sourceId));
    logger.log(`clasificados: ${knownDetailIds.size} ids already detail-enriched`);

    const adapter = new ClasificadosAdapter(defaultClasificadosFetcher(), undefined, (url, err) =>
      logger.warn(`clasificados: fetch failed, skipping`, { url, err: String(err) })
    );
    const rows = await adapter.fetchListings({
      knownDetailIds,
      maxDetailFetches: CLASIFICADOS_MAX_DETAIL_PER_RUN,
      maxPages: CLASIFICADOS_MAX_PAGES,
      deadlineAt: Date.now() + 480_000, // 8 min of the 10-min budget; rest for upserts
    });
    logger.log(`clasificados: ${rows.length} listings ingested (cards + bounded enrichment)`);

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
            brokerPhone: r.brokerPhone,
            listingStatus: r.listingStatus,
            raw: sql`${listings.raw} || ${JSON.stringify(r.raw)}::jsonb`,
            lastSeenAt: now,
          },
        });
      upserted++;
    }
    return { source: "clasificados", upserted };
  },
});
