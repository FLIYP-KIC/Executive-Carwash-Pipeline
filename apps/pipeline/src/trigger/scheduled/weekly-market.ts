import { schedules } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { municipios } from "@cw/config";
import { ScrapeRunLogger } from "../../shared/scrape-run-logger.js";
import { finishScrapeRun } from "../../shared/finish-scrape-run.js";
import { tallyBatch, tallySingle, type SubtaskTally } from "../../shared/subtask-results.js";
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
      // triggerAndWait/batchTriggerAndWait resolve with { ok } results instead
      // of throwing on subtask failure, so every result must be tallied. One
      // failed source must not abort the rest — all stages still run and the
      // aggregate lands as partial/failed in scrape_runs.
      const tallies: SubtaskTally[] = [];

      tallies.push(
        tallyBatch(
          "listings",
          await scrapeListingsSource.batchTriggerAndWait(
            LISTING_SOURCES.map((s) => ({ payload: { source: s }, options: { idempotencyKey: `listings-${s}-${day}` } }))
          ),
          LISTING_SOURCES
        )
      );

      // Crexi via Apify runs ~monthly (Apify billing is per record; weekly would be wasteful).
      // Guard: only trigger on the first weekly run of each calendar month.
      const dayOfMonth = now.getUTCDate();
      if (dayOfMonth <= 7) {
        tallies.push(
          tallySingle(
            "crexi-apify",
            await scrapeCrexiApify.triggerAndWait(undefined, { idempotencyKey: `crexi-apify-${day}` })
          )
        );
      }

      // Clasificados commercial (free plain-fetch lane) — runs every week.
      tallies.push(
        tallySingle(
          "clasificados",
          await scrapeClasificados.triggerAndWait(undefined, { idempotencyKey: `clasificados-${day}` })
        )
      );

      tallies.push(
        tallySingle(
          "match-listings",
          await matchListingToParcel.triggerAndWait(undefined, { idempotencyKey: `match-listings-${day}` })
        )
      );

      tallies.push(
        tallyBatch(
          "auctions",
          await scrapeAuctionsSource.batchTriggerAndWait(
            AUCTION_SOURCES.map((s) => ({ payload: { source: s }, options: { idempotencyKey: `auctions-${s}-${day}` } }))
          ),
          AUCTION_SOURCES
        )
      );

      tallies.push(
        tallySingle(
          "match-auctions",
          await matchAuctionToParcel.triggerAndWait(undefined, { idempotencyKey: `match-auctions-${day}` })
        )
      );

      tallies.push(
        tallyBatch(
          "pot-discovery",
          await discoverPotMunicipio.batchTriggerAndWait(
            municipios.map((m) => ({ payload: { municipioCode: m.code }, options: { idempotencyKey: `pot-disc-${m.code}-${day}` } }))
          ),
          municipios.map((m) => m.code)
        )
      );

      return await finishScrapeRun(handle, "cron.weekly-market", tallies);
    } catch (err) {
      await handle.finishFailed(String(err));
      throw err;
    }
  },
});
