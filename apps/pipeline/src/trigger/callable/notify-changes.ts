import { task, logger } from "@trigger.dev/sdk";
import { sql } from "drizzle-orm";
import { db } from "@cw/db";
import { buildChangeDigest, type ChangeRow } from "../../shared/change-digest";
import { ComputeBatchPayload, parsePayload } from "../../shared/payload-schemas";
import { standardRetry } from "../retry-policies";

async function rows<T>(query: Promise<unknown>): Promise<T[]> {
  return (await query) as unknown as T[];
}

export const notifyChanges = task({
  id: "notify.changes",
  retry: standardRetry,
  // Payload is optional/unused beyond validation; reuse the permissive schema.
  run: async (rawPayload: unknown) => {
    parsePayload(ComputeBatchPayload, rawPayload ?? {}, "notify.changes");
    const recent = await rows<{ change_type: string; delta_summary: string; catastro: string | null }>(db.execute(sql`
      SELECT change_type, delta_summary, catastro
      FROM change_log
      WHERE detected_at >= (NOW() - INTERVAL '24 hours')
      ORDER BY detected_at DESC
      LIMIT 500
    `));
    const digest = buildChangeDigest(
      recent.map((r): ChangeRow => ({
        changeType: r.change_type as ChangeRow["changeType"],
        deltaSummary: r.delta_summary,
        catastro: r.catastro,
      }))
    );
    logger.log("Change digest (last 24h)", { total: digest.total, byType: digest.byType });
    // Email delivery deferred to Month 2 (base-spec §13). Digest is logged for now.
    return { total: digest.total, byType: digest.byType };
  },
});
