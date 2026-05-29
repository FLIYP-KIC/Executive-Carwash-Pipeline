import { schedules, logger } from "@trigger.dev/sdk";
import { municipios } from "@cw/config";
import { scrapeCensusDataset } from "../callable/scrape-census-dataset.js";
import { scrapeDtopAadt } from "../callable/scrape-dtop-aadt.js";

/** cron.monthly-data — 03:00 AST on the 1st. Census ACS + DTOP AADT refresh. */
export const monthlyData = schedules.task({
  id: "cron.monthly-data",
  cron: { pattern: "0 3 1 * *", timezone: "America/Puerto_Rico" },
  run: async () => {
    const day = new Date().toISOString().slice(0, 10);
    logger.log("Monthly data: Census fan-out for all 10 municipios");
    await scrapeCensusDataset.batchTriggerAndWait(
      municipios.map((m) => ({
        payload: { municipioCode: m.code },
        options: { idempotencyKey: `census-${m.code}-${day}` },
      }))
    );
    logger.log("Monthly data: DTOP AADT refresh");
    await scrapeDtopAadt.triggerAndWait(undefined, { idempotencyKey: `dtop-${day}` });
    return { status: "ok" as const };
  },
});
