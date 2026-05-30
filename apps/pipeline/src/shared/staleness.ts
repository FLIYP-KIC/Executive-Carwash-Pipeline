export interface RunRecord {
  pipelineName: string;
  status: string; // 'success' | 'partial' | 'failed' | 'running'
  finishedAt: Date | null;
}

export interface PipelineHealth {
  pipelineName: string;
  lastSuccessAt: Date | null;
  ageHours: number | null;
  maxAgeHours: number;
  stale: boolean;
}

export interface StalenessReport {
  pipelines: PipelineHealth[];
  spineAlert: boolean;
  generatedAt: Date;
}

const HOUR_MS = 3_600_000;

/** Max acceptable age (hours) since last success, per pipeline cadence. */
const MAX_AGE_HOURS: Record<string, number> = {
  "cron.weekly-spine": 24 * 8, // weekly + 1 day grace
  "cron.daily-p1": 24 * 2,
  "cron.daily-scoring": 24 * 2,
  "cron.weekly-poi": 24 * 8,
  "cron.monthly-data": 24 * 35,
  "cron.weekly-market": 24 * 8,
  "cron.daily-pot": 24 * 2,
};
const DEFAULT_MAX_AGE_HOURS = 24 * 8;

export function evaluateStaleness(runs: RunRecord[], now: Date): StalenessReport {
  // Group by pipeline, newest first.
  const byPipeline = new Map<string, RunRecord[]>();
  for (const r of runs) {
    const list = byPipeline.get(r.pipelineName) ?? [];
    list.push(r);
    byPipeline.set(r.pipelineName, list);
  }
  for (const list of byPipeline.values()) {
    list.sort((a, b) => (b.finishedAt?.getTime() ?? 0) - (a.finishedAt?.getTime() ?? 0));
  }

  const pipelines: PipelineHealth[] = [];
  for (const [name, list] of byPipeline) {
    const lastSuccess = list.find((r) => r.status === "success" && r.finishedAt) ?? null;
    const lastSuccessAt = lastSuccess?.finishedAt ?? null;
    const ageHours = lastSuccessAt ? (now.getTime() - lastSuccessAt.getTime()) / HOUR_MS : null;
    const maxAgeHours = MAX_AGE_HOURS[name] ?? DEFAULT_MAX_AGE_HOURS;
    pipelines.push({
      pipelineName: name,
      lastSuccessAt,
      ageHours,
      maxAgeHours,
      stale: ageHours === null || ageHours > maxAgeHours,
    });
  }

  // Spine privilege: the 2 most recent cron.weekly-spine runs both failed.
  const spineRuns = (byPipeline.get("cron.weekly-spine") ?? []).slice(0, 2);
  const spineAlert = spineRuns.length >= 2 && spineRuns.every((r) => r.status === "failed");

  return { pipelines, spineAlert, generatedAt: now };
}
