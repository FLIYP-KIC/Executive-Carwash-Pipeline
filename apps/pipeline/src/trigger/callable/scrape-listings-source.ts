import { task, logger } from "@trigger.dev/sdk";
import { ListingSourcePayload, parsePayload } from "../../shared/payload-schemas";
import { db } from "@cw/db";
import { listings } from "@cw/db/schema";
import { FireCrawlClient } from "../../adapters/firecrawl-client";
import { LoopNetAdapter } from "../../adapters/listings/loopnet-adapter";
import { CrexiAdapter } from "../../adapters/listings/crexi-adapter";
import { RedAtlasAdapter } from "../../adapters/listings/red-atlas-adapter";
import { PrSothebysAdapter } from "../../adapters/listings/pr-sothebys-adapter";
import type { ListingRow } from "../../adapters/listings/listing-types";
import { firecrawlQueue } from "../queues";
import { slowRetry } from "../retry-policies";

type Source = "loopnet" | "crexi" | "red_atlas" | "pr_sothebys";

interface Payload {
  source: Source;
}

export const scrapeListingsSource = task({
  id: "scrape.listings-source",
  queue: firecrawlQueue,
  retry: slowRetry,
  run: async (rawPayload: unknown) => {
    const payload = parsePayload(ListingSourcePayload, rawPayload, "scrape.listings-source");
    const baseUrl = process.env.FIRECRAWL_BASE_URL;
    if (!baseUrl) throw new Error("FIRECRAWL_BASE_URL is not configured");
    const fc = new FireCrawlClient(baseUrl, process.env.FIRECRAWL_API_KEY ?? null);

    const adapters: Record<Source, { fetchListings(): Promise<ListingRow[]> }> = {
      loopnet: new LoopNetAdapter(fc),
      crexi: new CrexiAdapter(fc),
      red_atlas: new RedAtlasAdapter(fc),
      pr_sothebys: new PrSothebysAdapter(fc),
    };
    const adapter = adapters[payload.source];
    if (!adapter) throw new Error(`Unknown listing source '${payload.source}'`);

    const rows = await adapter.fetchListings();
    logger.log(`${payload.source}: ${rows.length} listings`, { source: payload.source });

    const now = new Date();
    let upserted = 0;
    for (const r of rows) {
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
    return { source: payload.source, upserted };
  },
});
