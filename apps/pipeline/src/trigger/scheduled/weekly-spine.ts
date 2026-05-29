import { schedules, logger } from "@trigger.dev/sdk/v3";
import { db } from "@cw/db";
import { municipios, p2Municipios } from "@cw/config";
import { scrapeMiprMunicipio } from "../callable/scrape-mipr-municipio.js";
import { scrapeCrimMunicipio } from "../callable/scrape-crim-municipio.js";
import { ScrapeRunLogger } from "../../shared/scrape-run-logger.js";

/**
 * cron.weekly-spine — Sundays at 04:00 America/Puerto_Rico
 *
 * Fan-out:
 *  1. MIPR full refresh for all 10 municipios (parcels + zoning)
 *  2. CRIM delta refresh for P2 municipios
 *     (P1 CRIM is handled separately by cron.daily-p1)
 *
 * A single scrape_run row wraps the whole run; sub-tasks receive the
 * parent scrapeRunId so their change_log rows link back to it.
 */
export const weeklySpine = schedules.task({
  id: "cron.weekly-spine",
  cron: {
    pattern: "0 4 * * 0",
    timezone: "America/Puerto_Rico",
  },
  run: async (_payload, { ctx }) => {
    const runLogger = new ScrapeRunLogger(db);
    const handle = await runLogger.start({
      pipelineName: "cron.weekly-spine",
      triggerRunId: ctx.run.id,
    });

    try {
      // ── 1. MIPR fan-out ────────────────────────────────────────────────
      logger.log("Starting MIPR fan-out for all 10 municipios");
      const miprResults = await scrapeMiprMunicipio.batchTriggerAndWait(
        municipios.map((m) => ({
          payload: {
            municipioCode: m.code,
            scrapeRunId: handle.id.toString(),
          },
          options: {
            idempotencyKey: `mipr-${m.code}-${todayIso()}`,
          },
        }))
      );

      const miprAdded = sumOutput(miprResults, "recordsAdded");
      const miprChanged = sumOutput(miprResults, "recordsChanged");
      const miprFailed = sumOutput(miprResults, "recordsFailed");
      const miprFailedRuns = miprResults.runs.filter((r) => !r.ok).length;

      logger.log("MIPR fan-out complete", {
        added: miprAdded,
        changed: miprChanged,
        failed: miprFailed,
        failedRuns: miprFailedRuns,
      });

      // ── 2. CRIM delta fan-out for P2 ───────────────────────────────────
      logger.log("Starting CRIM delta fan-out for P2 municipios");
      const crimResults = await scrapeCrimMunicipio.batchTriggerAndWait(
        p2Municipios.map((m) => ({
          payload: {
            municipioCode: m.code,
            mode: "delta" as const,
            scrapeRunId: handle.id.toString(),
          },
          options: {
            idempotencyKey: `crim-municipio-${m.code}-${todayIso()}`,
          },
        }))
      );

      const crimChanged = sumOutput(crimResults, "recordsChanged");
      const crimFailed = sumOutput(crimResults, "recordsFailed");
      const crimFailedRuns = crimResults.runs.filter((r) => !r.ok).length;

      logger.log("CRIM delta fan-out complete", {
        changed: crimChanged,
        failed: crimFailed,
        failedRuns: crimFailedRuns,
      });

      // ── 3. Resolve overall status ───────────────────────────────────────
      const totalFailedRuns = miprFailedRuns + crimFailedRuns;
      const totalRuns = miprResults.runs.length + crimResults.runs.length;

      if (totalFailedRuns === totalRuns) {
        await handle.finishFailed("All MIPR and CRIM runs failed");
        return { status: "failed" as const };
      }

      if (totalFailedRuns > 0) {
        await handle.finishPartial({
          recordsAdded: miprAdded,
          recordsChanged: miprChanged + crimChanged,
          recordsFailed: miprFailed + crimFailed,
          errorSummary: `${totalFailedRuns} of ${totalRuns} sub-runs failed`,
        });
        return { status: "partial" as const };
      }

      await handle.finishSuccess({
        recordsAdded: miprAdded,
        recordsChanged: miprChanged + crimChanged,
        recordsFailed: miprFailed + crimFailed,
      });
      return { status: "success" as const };
    } catch (err) {
      await handle.finishFailed(String(err));
      throw err;
    }
  },
});

// ── Helpers ───────────────────────────────────────────────────────────────

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function sumOutput<K extends string>(
  results: { runs: Array<{ ok: boolean; output?: Record<K, number> }> },
  key: K
): number {
  let total = 0;
  for (const r of results.runs) {
    if (r.ok && r.output) total += r.output[key] ?? 0;
  }
  return total;
}
