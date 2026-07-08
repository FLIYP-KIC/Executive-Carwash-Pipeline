import { describe, expect, test } from "vitest";
import {
  formatRunError,
  summarizeTallies,
  tallyBatch,
  tallySingle,
} from "./subtask-results";

describe("formatRunError", () => {
  test("returns message from Error instances", () => {
    expect(formatRunError(new Error("APIFY_TOKEN is not configured"))).toBe(
      "APIFY_TOKEN is not configured"
    );
  });

  test("returns strings unchanged", () => {
    expect(formatRunError("FireCrawl HTTP 401")).toBe("FireCrawl HTTP 401");
  });

  test("returns message from serialized error objects", () => {
    expect(formatRunError({ name: "Error", message: "No Google API key for geocoding" })).toBe(
      "No Google API key for geocoding"
    );
  });

  test("falls back to 'unknown error' for null and undefined", () => {
    expect(formatRunError(null)).toBe("unknown error");
    expect(formatRunError(undefined)).toBe("unknown error");
  });

  test("serializes message-less objects as JSON", () => {
    expect(formatRunError({ code: 500 })).toBe('{"code":500}');
  });
});

describe("tallySingle", () => {
  test("records no failure for an ok result", () => {
    const tally = tallySingle("clasificados", { ok: true, id: "run_1" });

    expect(tally.total).toBe(1);
    expect(tally.failures).toEqual([]);
  });

  test("records label, run id, and message for a failed result", () => {
    const tally = tallySingle("crexi-apify", {
      ok: false,
      id: "run_cmr7mkki7",
      error: new Error("APIFY_TOKEN is not configured"),
    });

    expect(tally.total).toBe(1);
    expect(tally.failures).toEqual([
      {
        label: "crexi-apify",
        runId: "run_cmr7mkki7",
        message: "APIFY_TOKEN is not configured",
      },
    ]);
  });

  test("uses null runId when the result has no id", () => {
    const tally = tallySingle("clasificados", { ok: false, error: "boom" });

    expect(tally.failures[0].runId).toBeNull();
  });
});

describe("tallyBatch", () => {
  test("records no failures when every run succeeded", () => {
    const tally = tallyBatch("listings", {
      runs: [
        { ok: true, id: "run_a" },
        { ok: true, id: "run_b" },
      ],
    });

    expect(tally.total).toBe(2);
    expect(tally.failures).toEqual([]);
  });

  test("labels failures with per-item labels when provided", () => {
    const tally = tallyBatch(
      "listings",
      {
        runs: [
          { ok: true, id: "run_a" },
          { ok: false, id: "run_b", error: "FireCrawl HTTP 401" },
          { ok: false, id: "run_c", error: "FireCrawl HTTP 401" },
        ],
      },
      ["loopnet", "red_atlas", "pr_sothebys"]
    );

    expect(tally.total).toBe(3);
    expect(tally.failures.map((f) => f.label)).toEqual([
      "listings[red_atlas]",
      "listings[pr_sothebys]",
    ]);
    expect(tally.failures[0]).toEqual({
      label: "listings[red_atlas]",
      runId: "run_b",
      message: "FireCrawl HTTP 401",
    });
  });

  test("falls back to index labels without per-item labels", () => {
    const tally = tallyBatch("pot-discovery", {
      runs: [{ ok: false, id: "run_x", error: "boom" }],
    });

    expect(tally.failures[0].label).toBe("pot-discovery[0]");
  });
});

describe("summarizeTallies", () => {
  test("reports success when every run succeeded", () => {
    const summary = summarizeTallies([
      tallySingle("clasificados", { ok: true, id: "run_1" }),
      tallyBatch("listings", { runs: [{ ok: true, id: "run_2" }] }),
    ]);

    expect(summary).toEqual({
      totalRuns: 2,
      failedRuns: 0,
      status: "success",
      errorSummary: null,
      failures: [],
    });
  });

  test("reports partial with an error summary when some runs failed", () => {
    const summary = summarizeTallies([
      tallySingle("crexi-apify", {
        ok: false,
        id: "run_ck1",
        error: "APIFY_TOKEN is not configured",
      }),
      tallySingle("clasificados", { ok: true, id: "run_ck2" }),
    ]);

    expect(summary.status).toBe("partial");
    expect(summary.totalRuns).toBe(2);
    expect(summary.failedRuns).toBe(1);
    expect(summary.errorSummary).toContain("1 of 2 subtask runs failed");
    expect(summary.errorSummary).toContain(
      "crexi-apify (run_ck1): APIFY_TOKEN is not configured"
    );
  });

  test("reports failed when every run failed", () => {
    const summary = summarizeTallies([
      tallySingle("a", { ok: false, id: "run_1", error: "x" }),
      tallyBatch("b", { runs: [{ ok: false, id: "run_2", error: "y" }] }),
    ]);

    expect(summary.status).toBe("failed");
    expect(summary.failedRuns).toBe(2);
  });

  test("treats an empty tally list as success", () => {
    const summary = summarizeTallies([]);

    expect(summary.status).toBe("success");
    expect(summary.totalRuns).toBe(0);
    expect(summary.errorSummary).toBeNull();
  });

  test("treats zero-run batches as success", () => {
    const summary = summarizeTallies([tallyBatch("pot-extract", { runs: [] })]);

    expect(summary.status).toBe("success");
    expect(summary.totalRuns).toBe(0);
  });

  test("caps the error summary at 500 characters", () => {
    const tallies = Array.from({ length: 30 }, (_, i) =>
      tallySingle(`task-${i}`, {
        ok: false,
        id: `run_${i}`,
        error: `long failure message for subtask number ${i} `.repeat(3),
      })
    );

    const summary = summarizeTallies(tallies);

    expect(summary.errorSummary!.length).toBeLessThanOrEqual(500);
    expect(summary.errorSummary!.endsWith("…")).toBe(true);
    expect(summary.errorSummary).toContain("30 of 30 subtask runs failed");
  });
});
