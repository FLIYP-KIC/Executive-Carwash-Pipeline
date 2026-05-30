import { task, logger } from "@trigger.dev/sdk";
import { AuctionSourcePayload, parsePayload } from "../../shared/payload-schemas";
import { db } from "@cw/db";
import { auctionEvents } from "@cw/db/schema";
import { CrimSubastasAdapter } from "../../adapters/auctions/crim-subastas-adapter";
import { PridcoAdapter } from "../../adapters/auctions/pridco-adapter";
import { HaciendaAdapter } from "../../adapters/auctions/hacienda-adapter";
import { statusFor, type AuctionRow } from "../../adapters/auctions/auction-types";
import { firecrawlQueue } from "../queues";
import { heavyRetry } from "../retry-policies";

type Source = "crim_subastas" | "pridco" | "hacienda";

export const scrapeAuctionsSource = task({
  id: "scrape.auctions-source",
  queue: firecrawlQueue,
  retry: heavyRetry, // PDF parsing is the heavy profile
  run: async (rawPayload: unknown) => {
    const payload = parsePayload(AuctionSourcePayload, rawPayload, "scrape.auctions-source");
    const adapters: Record<Source, { fetchAuctions(): Promise<AuctionRow[]> }> = {
      crim_subastas: new CrimSubastasAdapter({
        username: process.env.CRIM_PORTAL_USERNAME,
        password: process.env.CRIM_PORTAL_PASSWORD,
        pdfUrl: process.env.CRIM_SUBASTAS_PDF_URL,
      }),
      pridco: new PridcoAdapter(),
      hacienda: new HaciendaAdapter(),
    };
    const adapter = adapters[payload.source];
    if (!adapter) throw new Error(`Unknown auction source '${payload.source}'`);

    const auctionRows = await adapter.fetchAuctions();
    logger.log(`${payload.source}: ${auctionRows.length} auctions`, { source: payload.source });

    const now = new Date();
    let inserted = 0;
    for (const r of auctionRows) {
      await db.insert(auctionEvents).values({
        source: r.source,
        sourceUrl: r.sourceUrl,
        matchedCatastro: null, // set by match.auction-to-parcel
        auctionType: r.auctionType,
        auctionDate: r.auctionDate,
        minimumBid: r.minimumBid?.toString(),
        status: statusFor(r.auctionDate, now),
        detailsText: r.detailsText,
        raw: { ...(r.raw as object), catastroHint: r.catastroHint },
      });
      inserted++;
    }
    return { source: payload.source, inserted };
  },
});
