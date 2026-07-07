/**
 * Pure helpers for interpreting Trigger.dev v4 triggerAndWait /
 * batchTriggerAndWait results inside scheduled crons.
 *
 * v4 resolves with a TaskRunResult carrying an `ok` flag instead of throwing
 * when a subtask fails, so crons must inspect every result — otherwise a
 * failed subtask leaves the parent COMPLETED and scrape_runs reporting
 * success.
 */

export interface SubtaskResultLike {
  ok: boolean;
  id?: string;
  error?: unknown;
}

export interface BatchResultLike {
  runs: readonly SubtaskResultLike[];
}

export interface SubtaskFailure {
  label: string;
  runId: string | null;
  message: string;
}

export interface SubtaskTally {
  total: number;
  failures: readonly SubtaskFailure[];
}

export type RunStatus = "success" | "partial" | "failed";

export interface RunSummary {
  totalRuns: number;
  failedRuns: number;
  status: RunStatus;
  errorSummary: string | null;
  failures: readonly SubtaskFailure[];
}

const ERROR_SUMMARY_MAX_CHARS = 500;

export function formatRunError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message: unknown }).message;
    if (typeof message === "string") return message;
  }
  if (error == null) return "unknown error";
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export function tallySingle(label: string, result: SubtaskResultLike): SubtaskTally {
  return { total: 1, failures: result.ok ? [] : [toFailure(label, result)] };
}

export function tallyBatch(
  label: string,
  batch: BatchResultLike,
  itemLabels?: readonly string[]
): SubtaskTally {
  const failures = batch.runs.flatMap((run, i) =>
    run.ok ? [] : [toFailure(`${label}[${itemLabels?.[i] ?? i}]`, run)]
  );
  return { total: batch.runs.length, failures };
}

export function summarizeTallies(tallies: readonly SubtaskTally[]): RunSummary {
  const totalRuns = tallies.reduce((n, t) => n + t.total, 0);
  const failures = tallies.flatMap((t) => t.failures);
  const failedRuns = failures.length;
  const status: RunStatus =
    failedRuns === 0 ? "success" : failedRuns === totalRuns ? "failed" : "partial";

  return {
    totalRuns,
    failedRuns,
    status,
    errorSummary: buildErrorSummary(totalRuns, failures),
    failures,
  };
}

function toFailure(label: string, result: SubtaskResultLike): SubtaskFailure {
  return { label, runId: result.id ?? null, message: formatRunError(result.error) };
}

function buildErrorSummary(
  totalRuns: number,
  failures: readonly SubtaskFailure[]
): string | null {
  if (failures.length === 0) return null;
  const parts = failures.map((f) =>
    f.runId ? `${f.label} (${f.runId}): ${f.message}` : `${f.label}: ${f.message}`
  );
  const summary = `${failures.length} of ${totalRuns} subtask runs failed — ${parts.join("; ")}`;
  if (summary.length <= ERROR_SUMMARY_MAX_CHARS) return summary;
  return summary.slice(0, ERROR_SUMMARY_MAX_CHARS - 1) + "…";
}
