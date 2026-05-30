import { schedules, logger } from "@trigger.dev/sdk";
import { scoreComputeBatch } from "../callable/score-compute-batch.js";
import { scoreRollups } from "../callable/score-rollups.js";
import { notifyChanges } from "../callable/notify-changes.js";

/** cron.daily-scoring — 06:00 AST. Recompute all scores, then rollups. */
export const dailyScoring = schedules.task({
  id: "cron.daily-scoring",
  cron: { pattern: "0 6 * * *", timezone: "America/Puerto_Rico" },
  run: async () => {
    logger.log("Daily scoring: compute-batch (all municipios)");
    await scoreComputeBatch.triggerAndWait({});
    logger.log("Daily scoring: rollups");
    await scoreRollups.triggerAndWait();
    logger.log("Daily scoring: change digest");
    await notifyChanges.triggerAndWait({});
    return { status: "ok" as const };
  },
});
