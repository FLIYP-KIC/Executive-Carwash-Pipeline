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
  maxDuration: 600, // enumeration pages + capped detail fetches, ~1s apart
  run: async () => {
    // Skip ids already stored so we only spend detail fetches on new listings.
    const existing = await db
      .selectDistinct({ sourceId: listings.sourceId })
      .from(listings)
      .where(sql`${listings.source} = 'clasificados'`);
    const knownIds = new Set(existing.map((r) => r.sourceId));
    logger.log(`clasificados: ${knownIds.size} ids already stored`);

    const adapter = new ClasificadosAdapter(defaultClasificadosFetcher(), undefined, (url, err) =>
      logger.warn(`clasificados: fetch failed, skipping`, { url, err: String(err) })
    );
    const rows = await adapter.fetchListings({
      knownIds,
      maxDetailFetches: CLASIFICADOS_MAX_DETAIL_PER_RUN,
      maxPages: CLASIFICADOS_MAX_PAGES,
    });
    logger.log(`clasificados: ${rows.length} new listings enriched`);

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
            raw: r.raw,
            lastSeenAt: now,
          },
        });
      upserted++;
    }
    return { source: "clasificados", upserted };
  },
});
