import { schedules, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { ScrapeRunLogger } from "../../shared/scrape-run-logger.js";
import { finishScrapeRun } from "../../shared/finish-scrape-run.js";
import { tallySingle } from "../../shared/subtask-results.js";
import { healthCheckStaleness } from "../callable/health-check-staleness.js";

/** cron.weekly-health — Mondays 09:00 AST. Staleness + spine-privilege summary. */
export const weeklyHealth = schedules.task({
  id: "cron.weekly-health",
  cron: { pattern: "0 9 * * 1", timezone: "America/Puerto_Rico" },
  run: async (_p, { ctx }) => {
    const runLogger = new ScrapeRunLogger(db);
    const handle = await runLogger.start({ pipelineName: "cron.weekly-health", triggerRunId: ctx.run.id });
    const day = new Date().toISOString().slice(0, 10);

    try {
      const result = await healthCheckStaleness.triggerAndWait(undefined, { idempotencyKey: `health-${day}` });
      const finished = await finishScrapeRun(handle, "cron.weekly-health", [
        tallySingle("health-check-staleness", result),
      ]);
      logger.log("Weekly health check complete", { status: finished.status });
      return finished;
    } catch (err) {
      await handle.finishFailed(String(err));
      throw err;
    }
  },
});
