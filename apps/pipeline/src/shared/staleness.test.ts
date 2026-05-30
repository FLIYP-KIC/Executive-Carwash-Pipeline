import { describe, it, expect } from "vitest";
import { evaluateStaleness, type RunRecord } from "./staleness";

const now = new Date("2026-05-29T12:00:00Z");

function run(p: Partial<RunRecord>): RunRecord {
  return { pipelineName: "cron.weekly-spine", status: "success", finishedAt: now, ...p };
}

describe("evaluateStaleness", () => {
  it("flags a pipeline whose last success is older than its max-age", () => {
    const old = new Date("2026-05-01T00:00:00Z"); // ~28 days old
    const report = evaluateStaleness([run({ pipelineName: "cron.weekly-spine", finishedAt: old })], now);
    const spine = report.pipelines.find((p) => p.pipelineName === "cron.weekly-spine");
    expect(spine?.stale).toBe(true);
  });

  it("does not flag a fresh pipeline", () => {
    const report = evaluateStaleness([run({ pipelineName: "cron.daily-scoring", finishedAt: now })], now);
    const s = report.pipelines.find((p) => p.pipelineName === "cron.daily-scoring");
    expect(s?.stale).toBe(false);
  });

  it("raises spine alert when MIPR failed on the 2 most recent runs", () => {
    const runs = [
      run({ pipelineName: "cron.weekly-spine", status: "failed", finishedAt: now }),
      run({ pipelineName: "cron.weekly-spine", status: "failed", finishedAt: new Date("2026-05-22T04:00:00Z") }),
    ];
    const report = evaluateStaleness(runs, now);
    expect(report.spineAlert).toBe(true);
  });

  it("no spine alert when the most recent spine run succeeded", () => {
    const runs = [
      run({ pipelineName: "cron.weekly-spine", status: "success", finishedAt: now }),
      run({ pipelineName: "cron.weekly-spine", status: "failed", finishedAt: new Date("2026-05-22T04:00:00Z") }),
    ];
    expect(evaluateStaleness(runs, now).spineAlert).toBe(false);
  });
});
