import { schedules, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { ScrapeRunLogger } from "../../shared/scrape-run-logger.js";
import { finishScrapeRun } from "../../shared/finish-scrape-run.js";
import { tallySingle, type SubtaskTally } from "../../shared/subtask-results.js";
import { scoreComputeBatch } from "../callable/score-compute-batch.js";
import { scoreRollups } from "../callable/score-rollups.js";
import { notifyChanges } from "../callable/notify-changes.js";

/** cron.daily-scoring — 06:00 AST. Recompute all scores, then rollups. */
export const dailyScoring = schedules.task({
  id: "cron.daily-scoring",
  cron: { pattern: "0 6 * * *", timezone: "America/Puerto_Rico" },
  run: async (_p, { ctx }) => {
    const runLogger = new ScrapeRunLogger(db);
    const handle = await runLogger.start({ pipelineName: "cron.daily-scoring", triggerRunId: ctx.run.id });
    const day = new Date().toISOString().slice(0, 10);

    try {
      const tallies: SubtaskTally[] = [];

      logger.log("Daily scoring: compute-batch (all municipios)");
      tallies.push(
        tallySingle(
          "score-compute-batch",
          await scoreComputeBatch.triggerAndWait({}, { idempotencyKey: `score-batch-${day}` })
        )
      );

      logger.log("Daily scoring: rollups");
      tallies.push(
        tallySingle(
          "score-rollups",
          await scoreRollups.triggerAndWait(undefined, { idempotencyKey: `score-rollups-${day}` })
        )
      );

      logger.log("Daily scoring: change digest");
      tallies.push(
        tallySingle("notify-changes", await notifyChanges.triggerAndWait({}, { idempotencyKey: `notify-${day}` }))
      );

      return await finishScrapeRun(handle, "cron.daily-scoring", tallies);
    } catch (err) {
      await handle.finishFailed(String(err));
      throw err;
    }
  },
});
