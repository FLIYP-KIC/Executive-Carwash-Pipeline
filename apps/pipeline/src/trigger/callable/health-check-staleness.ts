import { task, logger } from "@trigger.dev/sdk";
import { sql } from "drizzle-orm";
import { db } from "@cw/db";
import { evaluateStaleness, type RunRecord } from "../../shared/staleness";
import { standardRetry } from "../retry-policies";

async function rows<T>(query: Promise<unknown>): Promise<T[]> {
  return (await query) as unknown as T[];
}

export const healthCheckStaleness = task({
  id: "health.check-staleness",
  retry: standardRetry,
  run: async () => {
    // Last 50 finished runs is plenty to evaluate per-pipeline recency.
    const recent = await rows<{ pipeline_name: string; status: string; finished_at: string | null }>(db.execute(sql`
      SELECT pipeline_name, status, finished_at
      FROM scrape_runs
      WHERE finished_at IS NOT NULL
      ORDER BY finished_at DESC
      LIMIT 50
    `));

    const records: RunRecord[] = recent.map((r) => ({
      pipelineName: r.pipeline_name,
      status: r.status,
      finishedAt: r.finished_at ? new Date(r.finished_at) : null,
    }));

    const report = evaluateStaleness(records, new Date());
    const staleNames = report.pipelines.filter((p) => p.stale).map((p) => p.pipelineName);

    if (report.spineAlert) logger.error("SPINE ALERT: cron.weekly-spine failed on 2 consecutive runs");
    if (staleNames.length > 0) logger.warn("Stale pipelines", { stale: staleNames });
    else logger.log("All pipelines fresh");

    return {
      staleCount: staleNames.length,
      stale: staleNames,
      spineAlert: report.spineAlert,
    };
  },
});
