import { schedules, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { municipios } from "@cw/config";
import { ScrapeRunLogger } from "../../shared/scrape-run-logger.js";
import { scrapeListingsSource } from "../callable/scrape-listings-source.js";
import { matchListingToParcel } from "../callable/match-listing-to-parcel.js";
import { scrapeAuctionsSource } from "../callable/scrape-auctions-source.js";
import { matchAuctionToParcel } from "../callable/match-auction-to-parcel.js";
import { discoverPotMunicipio } from "../callable/discover-pot-municipio.js";
import { scrapeCrexiApify } from "../callable/scrape-crexi-apify.js";
import { scrapeClasificados } from "../callable/scrape-clasificados.js";

// "crexi" now flows through scrape.crexi-apify (Apify lane); kept out of this
// legacy FireCrawl-stub path to avoid double-scraping / duplicate rows.
const LISTING_SOURCES = ["loopnet", "red_atlas", "pr_sothebys"] as const;
const AUCTION_SOURCES = ["crim_subastas", "pridco", "hacienda"] as const;

/** cron.weekly-market — Sundays 06:00 AST. Listings + auctions + POT discovery. */
export const weeklyMarket = schedules.task({
  id: "cron.weekly-market",
  cron: { pattern: "0 6 * * 0", timezone: "America/Puerto_Rico" },
  run: async (_p, { ctx }) => {
    const runLogger = new ScrapeRunLogger(db);
    const handle = await runLogger.start({ pipelineName: "cron.weekly-market", triggerRunId: ctx.run.id });
    const now = new Date();
    const day = now.toISOString().slice(0, 10);

    try {
      await scrapeListingsSource.batchTriggerAndWait(
        LISTING_SOURCES.map((s) => ({ payload: { source: s }, options: { idempotencyKey: `listings-${s}-${day}` } }))
      );

      // Crexi via Apify runs ~monthly (Apify billing is per record; weekly would be wasteful).
      // Guard: only trigger on the first weekly run of each calendar month.
      const dayOfMonth = now.getUTCDate();
      if (dayOfMonth <= 7) {
        await scrapeCrexiApify.triggerAndWait(undefined, { idempotencyKey: `crexi-apify-${day}` });
      }

      // Clasificados commercial (free plain-fetch lane) — runs every week.
      await scrapeClasificados.triggerAndWait(undefined, { idempotencyKey: `clasificados-${day}` });

      await matchListingToParcel.triggerAndWait(undefined, { idempotencyKey: `match-listings-${day}` });

      await scrapeAuctionsSource.batchTriggerAndWait(
        AUCTION_SOURCES.map((s) => ({ payload: { source: s }, options: { idempotencyKey: `auctions-${s}-${day}` } }))
      );
      await matchAuctionToParcel.triggerAndWait(undefined, { idempotencyKey: `match-auctions-${day}` });

      await discoverPotMunicipio.batchTriggerAndWait(
        municipios.map((m) => ({ payload: { municipioCode: m.code }, options: { idempotencyKey: `pot-disc-${m.code}-${day}` } }))
      );

      await handle.finishSuccess({});
      return { status: "success" as const };
    } catch (err) {
      await handle.finishFailed(String(err));
      throw err;
    }
  },
});
