import { schedules, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { municipios } from "@cw/config";
import { ScrapeRunLogger } from "../../shared/scrape-run-logger.js";
import { finishScrapeRun } from "../../shared/finish-scrape-run.js";
import { tallyBatch, tallySingle, type SubtaskTally } from "../../shared/subtask-results.js";
import { scrapeCensusDataset } from "../callable/scrape-census-dataset.js";
import { scrapeDtopAadt } from "../callable/scrape-dtop-aadt.js";

/** cron.monthly-data — 03:00 AST on the 1st. Census ACS + DTOP AADT refresh. */
export const monthlyData = schedules.task({
  id: "cron.monthly-data",
  cron: { pattern: "0 3 1 * *", timezone: "America/Puerto_Rico" },
  run: async (_p, { ctx }) => {
    const runLogger = new ScrapeRunLogger(db);
    const handle = await runLogger.start({ pipelineName: "cron.monthly-data", triggerRunId: ctx.run.id });
    const day = new Date().toISOString().slice(0, 10);

    try {
      const tallies: SubtaskTally[] = [];

      logger.log("Monthly data: Census fan-out for all 10 municipios");
      tallies.push(
        tallyBatch(
          "census",
          await scrapeCensusDataset.batchTriggerAndWait(
            municipios.map((m) => ({
              payload: { municipioCode: m.code },
              options: { idempotencyKey: `census-${m.code}-${day}` },
            }))
          ),
          municipios.map((m) => m.code)
        )
      );

      logger.log("Monthly data: DTOP AADT refresh");
      tallies.push(
        tallySingle("dtop-aadt", await scrapeDtopAadt.triggerAndWait(undefined, { idempotencyKey: `dtop-${day}` }))
      );

      return await finishScrapeRun(handle, "cron.monthly-data", tallies);
    } catch (err) {
      await handle.finishFailed(String(err));
      throw err;
    }
  },
});
