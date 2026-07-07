import { schedules, logger } from "@trigger.dev/sdk";
import { eq } from "drizzle-orm";
import { db } from "@cw/db";
import { trafficSegments } from "@cw/db/schema";
import { municipios } from "@cw/config";
import { ScrapeRunLogger } from "../../shared/scrape-run-logger.js";
import { finishScrapeRun } from "../../shared/finish-scrape-run.js";
import { tallyBatch, type SubtaskTally } from "../../shared/subtask-results.js";
import { scrapeOsmMunicipio } from "../callable/scrape-osm-municipio.js";
import { scrapePlacesMunicipio } from "../callable/scrape-places-municipio.js";
import { scrapeOsmBuildingsMunicipio } from "../callable/scrape-osm-buildings-municipio.js";
import { analyzeParcelOccupancy } from "../callable/analyze-parcel-occupancy.js";

/** cron.weekly-poi — Sundays 05:00 AST. Google Places + OSM (roads + car-wash). */
export const weeklyPoi = schedules.task({
  id: "cron.weekly-poi",
  cron: { pattern: "0 5 * * 0", timezone: "America/Puerto_Rico" },
  run: async (_p, { ctx }) => {
    const runLogger = new ScrapeRunLogger(db);
    const handle = await runLogger.start({ pipelineName: "cron.weekly-poi", triggerRunId: ctx.run.id });
    const day = new Date().toISOString().slice(0, 10);
    const codes = municipios.map((m) => m.code);

    try {
      // OSM road rows are not municipio-keyed; clear all OSM rows once before refresh.
      await db.delete(trafficSegments).where(eq(trafficSegments.source, "OSM"));

      const tallies: SubtaskTally[] = [];

      logger.log("Weekly POI: OSM fan-out");
      tallies.push(
        tallyBatch(
          "osm",
          await scrapeOsmMunicipio.batchTriggerAndWait(
            municipios.map((m) => ({
              payload: { municipioCode: m.code },
              options: { idempotencyKey: `osm-${m.code}-${day}` },
            }))
          ),
          codes
        )
      );

      logger.log("Weekly POI: Google Places fan-out");
      tallies.push(
        tallyBatch(
          "places",
          await scrapePlacesMunicipio.batchTriggerAndWait(
            municipios.map((m) => ({
              payload: { municipioCode: m.code },
              options: { idempotencyKey: `places-${m.code}-${day}` },
            }))
          ),
          codes
        )
      );

      logger.log("Weekly POI: OSM buildings fan-out");
      tallies.push(
        tallyBatch(
          "osm-buildings",
          await scrapeOsmBuildingsMunicipio.batchTriggerAndWait(
            municipios.map((m) => ({
              payload: { municipioCode: m.code },
              options: { idempotencyKey: `osm-buildings-${m.code}-${day}` },
            }))
          ),
          codes
        )
      );

      logger.log("Weekly POI: parcel occupancy fan-out");
      tallies.push(
        tallyBatch(
          "occupancy",
          await analyzeParcelOccupancy.batchTriggerAndWait(
            municipios.map((m) => ({
              payload: { municipioCode: m.code },
              options: { idempotencyKey: `occupancy-${m.code}-${day}` },
            }))
          ),
          codes
        )
      );

      return await finishScrapeRun(handle, "cron.weekly-poi", tallies);
    } catch (err) {
      await handle.finishFailed(String(err));
      throw err;
    }
  },
});
