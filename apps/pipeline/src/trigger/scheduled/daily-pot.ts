import { schedules, logger } from "@trigger.dev/sdk";
import { eq } from "drizzle-orm";
import { db } from "@cw/db";
import { potSources } from "@cw/db/schema";
import { ScrapeRunLogger } from "../../shared/scrape-run-logger.js";
import { finishScrapeRun } from "../../shared/finish-scrape-run.js";
import { tallyBatch } from "../../shared/subtask-results.js";
import { extractPotSource } from "../callable/extract-pot-source.js";

/** cron.daily-pot — 05:00 AST. Re-fetch active POT sources; extractor hash-gates. */
export const dailyPot = schedules.task({
  id: "cron.daily-pot",
  cron: { pattern: "0 5 * * *", timezone: "America/Puerto_Rico" },
  run: async (_p, { ctx }) => {
    const runLogger = new ScrapeRunLogger(db);
    const handle = await runLogger.start({ pipelineName: "cron.daily-pot", triggerRunId: ctx.run.id });
    const day = new Date().toISOString().slice(0, 10);

    try {
      const active = await db.select({ id: potSources.id }).from(potSources).where(eq(potSources.isActive, true));
      logger.log(`Daily POT: re-checking ${active.length} sources`);
      if (active.length === 0) {
        await handle.finishSuccess({});
        return { checked: 0, status: "success" as const };
      }

      const batch = await extractPotSource.batchTriggerAndWait(
        active.map((s) => ({ payload: { sourceId: s.id.toString() }, options: { idempotencyKey: `pot-extract-${s.id}-${day}` } }))
      );
      const finished = await finishScrapeRun(handle, "cron.daily-pot", [
        tallyBatch("pot-extract", batch, active.map((s) => s.id.toString())),
      ]);
      return { checked: active.length, ...finished };
    } catch (err) {
      await handle.finishFailed(String(err));
      throw err;
    }
  },
});
