import { schedules, logger } from "@trigger.dev/sdk";
import { eq } from "drizzle-orm";
import { db } from "@cw/db";
import { potSources } from "@cw/db/schema";
import { extractPotSource } from "../callable/extract-pot-source.js";

/** cron.daily-pot — 05:00 AST. Re-fetch active POT sources; extractor hash-gates. */
export const dailyPot = schedules.task({
  id: "cron.daily-pot",
  cron: { pattern: "0 5 * * *", timezone: "America/Puerto_Rico" },
  run: async () => {
    const day = new Date().toISOString().slice(0, 10);
    const active = await db.select({ id: potSources.id }).from(potSources).where(eq(potSources.isActive, true));
    logger.log(`Daily POT: re-checking ${active.length} sources`);
    if (active.length === 0) return { checked: 0 };
    await extractPotSource.batchTriggerAndWait(
      active.map((s) => ({ payload: { sourceId: s.id.toString() }, options: { idempotencyKey: `pot-extract-${s.id}-${day}` } }))
    );
    return { checked: active.length };
  },
});
