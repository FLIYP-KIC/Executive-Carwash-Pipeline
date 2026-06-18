import { task, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { listings } from "@cw/db/schema";
import { runActorItems } from "../../adapters/apify-client";
import { CrexiApifyAdapter } from "../../adapters/listings/crexi-apify-adapter";
import { slowRetry } from "../retry-policies";

export const scrapeCrexiApify = task({
  id: "scrape.crexi-apify",
  retry: slowRetry,
  run: async () => {
    const adapter = new CrexiApifyAdapter(runActorItems);
    const rows = await adapter.fetchListings();
    logger.log(`crexi-apify: ${rows.length} listings`);

    const now = new Date();
    let upserted = 0;
    for (const r of rows) {
      if (!r.sourceId || !r.sourceUrl) continue; // skip unusable items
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
    return { source: "crexi", upserted };
  },
});
