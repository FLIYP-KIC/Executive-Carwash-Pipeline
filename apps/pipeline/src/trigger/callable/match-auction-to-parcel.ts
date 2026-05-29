import { task, logger } from "@trigger.dev/sdk";
import { sql, eq } from "drizzle-orm";
import { db } from "@cw/db";
import { auctionEvents } from "@cw/db/schema";
import { confidenceForCatastro } from "../../shared/auction-matcher";
import { standardRetry } from "../retry-policies";

interface UnmatchedRow {
  id: string;
  hint: string | null;
}

async function rows<T>(query: Promise<unknown>): Promise<T[]> {
  return (await query) as unknown as T[];
}

export const matchAuctionToParcel = task({
  id: "match.auction-to-parcel",
  retry: standardRetry,
  run: async () => {
    // Auctions with a catastroHint that exists in parcels → exact match.
    const unmatched = await rows<UnmatchedRow>(db.execute(sql`
      SELECT id, raw->>'catastroHint' AS hint
      FROM auction_events
      WHERE matched_catastro IS NULL
    `));

    let matched = 0;
    for (const a of unmatched) {
      if (!a.hint) continue;
      const exists = await rows<{ catastro: string }>(db.execute(sql`
        SELECT catastro FROM parcels WHERE catastro = ${a.hint} LIMIT 1
      `));
      if (exists.length === 0) continue;
      await db.update(auctionEvents)
        .set({ matchedCatastro: a.hint, matchConfidence: confidenceForCatastro(true).toFixed(2) })
        .where(eq(auctionEvents.id, BigInt(a.id)));
      matched++;
    }
    logger.log(`Matched ${matched} auctions to parcels`, {});
    return { matched };
  },
});
