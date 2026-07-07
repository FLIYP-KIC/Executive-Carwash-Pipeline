import { beforeEach, describe, expect, test, vi } from "vitest";
import { finishScrapeRun } from "./finish-scrape-run";
import type { ScrapeRunHandle } from "./scrape-run-logger";
import { tallyBatch, tallySingle } from "./subtask-results";

vi.mock("@trigger.dev/sdk", () => ({
  logger: { error: vi.fn() },
}));

const { logger } = await import("@trigger.dev/sdk");

function fakeHandle() {
  const calls: string[] = [];
  const handle: ScrapeRunHandle = {
    id: 1n,
    finishSuccess: vi.fn(async () => {
      calls.push("success");
    }),
    finishPartial: vi.fn(async () => {
      calls.push("partial");
    }),
    finishFailed: vi.fn(async () => {
      calls.push("failed");
    }),
  };
  return { handle, calls };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("finishScrapeRun", () => {
  test("finishes success and logs nothing when all subtasks succeeded", async () => {
    const { handle } = fakeHandle();

    const result = await finishScrapeRun(handle, "cron.weekly-market", [
      tallySingle("clasificados", { ok: true, id: "run_1" }),
    ]);

    expect(result.status).toBe("success");
    expect(handle.finishSuccess).toHaveBeenCalledTimes(1);
    expect(handle.finishPartial).not.toHaveBeenCalled();
    expect(handle.finishFailed).not.toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  test("finishes partial with error summary and logs each failure", async () => {
    const { handle } = fakeHandle();

    const result = await finishScrapeRun(handle, "cron.weekly-market", [
      tallySingle("crexi-apify", {
        ok: false,
        id: "run_ck1",
        error: "APIFY_TOKEN is not configured",
      }),
      tallyBatch("listings", { runs: [{ ok: true, id: "run_ck2" }] }, ["loopnet"]),
    ]);

    expect(result).toEqual({ status: "partial", failedRuns: 1, totalRuns: 2 });
    expect(handle.finishPartial).toHaveBeenCalledWith({
      errorSummary: expect.stringContaining("crexi-apify (run_ck1): APIFY_TOKEN is not configured"),
    });
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      "cron.weekly-market: subtask failed — crexi-apify",
      { runId: "run_ck1", error: "APIFY_TOKEN is not configured" }
    );
  });

  test("finishes failed when every subtask failed", async () => {
    const { handle } = fakeHandle();

    const result = await finishScrapeRun(handle, "cron.daily-scoring", [
      tallySingle("score-compute-batch", { ok: false, id: "run_1", error: "boom" }),
      tallySingle("score-rollups", { ok: false, id: "run_2", error: "boom" }),
    ]);

    expect(result.status).toBe("failed");
    expect(handle.finishFailed).toHaveBeenCalledWith(expect.stringContaining("2 of 2 subtask runs failed"));
    expect(logger.error).toHaveBeenCalledTimes(2);
  });

  test("treats an empty tally list as success", async () => {
    const { handle } = fakeHandle();

    const result = await finishScrapeRun(handle, "cron.daily-pot", []);

    expect(result).toEqual({ status: "success", failedRuns: 0, totalRuns: 0 });
    expect(handle.finishSuccess).toHaveBeenCalledTimes(1);
  });
});
