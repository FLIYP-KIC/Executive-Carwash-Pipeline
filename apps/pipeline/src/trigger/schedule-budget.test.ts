import { describe, it, expect } from "vitest";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

describe("Trigger.dev free-tier budget", () => {
  it("keeps scheduled tasks at or below 10", () => {
    const scheduledDir = join(here, "scheduled");
    const files = readdirSync(scheduledDir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    // Each file defines exactly one schedules.task.
    expect(files.length).toBeLessThanOrEqual(10);
  });

  it("documents the current 8 schedules", () => {
    const scheduledDir = join(here, "scheduled");
    const files = readdirSync(scheduledDir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts")).sort();
    expect(files).toEqual([
      "daily-p1.ts",
      "daily-pot.ts",
      "daily-scoring.ts",
      "monthly-data.ts",
      "weekly-health.ts",
      "weekly-market.ts",
      "weekly-poi.ts",
      "weekly-spine.ts",
    ]);
  });
});
