import { schedules, logger } from "@trigger.dev/sdk/v3";
import { db } from "@cw/db";
import { p1Municipios } from "@cw/config";
import { scrapeCrimMunicipio } from "../callable/scrape-crim-municipio.js";
import { ScrapeRunLogger } from "../../shared/scrape-run-logger.js";

/**
 * cron.daily-p1 — Daily at 04:00 America/Puerto_Rico
 *
 * CRIM delta refresh for the 3 P1 municipios (Carolina, Caguas, Dorado).
 * Runs every day so ownership, assessed value, and tax-status changes for
 * priority parcels are caught within 24 hours.
 *
 * Weekly full MIPR + P2 CRIM is handled by cron.weekly-spine.
 */
export const dailyP1 = schedules.task({
  id: "cron.daily-p1",
  cron: {
    pattern: "0 4 * * *",
    timezone: "America/Puerto_Rico",
  },
  run: async (_payload, { ctx }) => {
    const runLogger = new ScrapeRunLogger(db);
    const handle = await runLogger.start({
      pipelineName: "cron.daily-p1",
      triggerRunId: ctx.run.id,
    });

    try {
      logger.log("Starting daily P1 CRIM refresh", {
        municipios: p1Municipios.map((m) => m.code),
      });

      const results = await scrapeCrimMunicipio.batchTriggerAndWait(
        p1Municipios.map((m) => ({
          payload: {
            municipioCode: m.code,
            mode: "delta" as const,
            scrapeRunId: handle.id.toString(),
          },
          options: {
            idempotencyKey: `crim-p1-${m.code}-${new Date()
              .toISOString()
              .slice(0, 10)}`,
          },
        }))
      );

      let changed = 0;
      let failed = 0;
      let failedRuns = 0;

      for (const r of results.runs) {
        if (r.ok && r.output) {
          changed += r.output.recordsChanged ?? 0;
          failed += r.output.recordsFailed ?? 0;
        } else {
          failedRuns++;
        }
      }

      logger.log("P1 CRIM refresh complete", {
        changed,
        failed,
        failedRuns,
        totalRuns: results.runs.length,
      });

      if (failedRuns === results.runs.length) {
        await handle.finishFailed("All P1 CRIM runs failed");
        return { status: "failed" as const };
      }

      if (failedRuns > 0) {
        await handle.finishPartial({
          recordsChanged: changed,
          recordsFailed: failed,
          errorSummary: `${failedRuns} of ${results.runs.length} P1 runs failed`,
        });
        return { status: "partial" as const };
      }

      await handle.finishSuccess({
        recordsChanged: changed,
        recordsFailed: failed,
      });
      return { status: "success" as const };
    } catch (err) {
      await handle.finishFailed(String(err));
      throw err;
    }
  },
});
