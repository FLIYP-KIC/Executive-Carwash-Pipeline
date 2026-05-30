import { schedules, logger } from "@trigger.dev/sdk";
import { healthCheckStaleness } from "../callable/health-check-staleness.js";

/** cron.weekly-health — Mondays 09:00 AST. Staleness + spine-privilege summary. */
export const weeklyHealth = schedules.task({
  id: "cron.weekly-health",
  cron: { pattern: "0 9 * * 1", timezone: "America/Puerto_Rico" },
  run: async () => {
    const day = new Date().toISOString().slice(0, 10);
    const result = await healthCheckStaleness.triggerAndWait(undefined, { idempotencyKey: `health-${day}` });
    logger.log("Weekly health check complete", { ok: result.ok });
    return { status: "ok" as const };
  },
});
