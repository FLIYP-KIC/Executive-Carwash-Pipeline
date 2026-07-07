import { logger } from "@trigger.dev/sdk";
import type { ScrapeRunHandle } from "./scrape-run-logger.js";
import {
  summarizeTallies,
  type RunStatus,
  type SubtaskTally,
} from "./subtask-results.js";

export interface FinishedRun {
  status: RunStatus;
  failedRuns: number;
  totalRuns: number;
}

/**
 * Logs every failed subtask run and closes the scrape_runs row with the
 * matching status: success (none failed), partial (some failed — the cron
 * still completed the other sources), or failed (all failed).
 */
export async function finishScrapeRun(
  handle: ScrapeRunHandle,
  pipelineName: string,
  tallies: readonly SubtaskTally[]
): Promise<FinishedRun> {
  const summary = summarizeTallies(tallies);

  for (const f of summary.failures) {
    logger.error(`${pipelineName}: subtask failed — ${f.label}`, {
      runId: f.runId ?? undefined,
      error: f.message,
    });
  }

  if (summary.status === "failed") {
    await handle.finishFailed(summary.errorSummary ?? "all subtask runs failed");
  } else if (summary.status === "partial") {
    await handle.finishPartial({ errorSummary: summary.errorSummary ?? "" });
  } else {
    await handle.finishSuccess({});
  }

  return {
    status: summary.status,
    failedRuns: summary.failedRuns,
    totalRuns: summary.totalRuns,
  };
}
