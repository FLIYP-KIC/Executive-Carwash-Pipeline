import { task, logger } from "@trigger.dev/sdk";
import { CatastroPayload, parsePayload } from "../../shared/payload-schemas";
import { eq } from "drizzle-orm";
import { db } from "@cw/db";
import { parcels, changeLog } from "@cw/db/schema";
import { FireCrawlClient } from "../../adapters/firecrawl-client";
import { CrimAdapter } from "../../adapters/crim-adapter";
import { diffParcel } from "../../shared/change-log-differ";
import { crimQueue } from "../queues";
import { slowRetry } from "../retry-policies";

interface Payload {
  catastro: string;
  scrapeRunId?: string;
}

interface Result {
  catastro: string;
  changed: boolean;
}

export const scrapeCrimParcel = task({
  id: "scrape.crim-parcel",
  queue: crimQueue,
  retry: slowRetry,
  run: async (rawPayload: unknown): Promise<Result> => {
    const payload = parsePayload(CatastroPayload, rawPayload, "scrape.crim-parcel");
    const firecrawlBase = process.env.FIRECRAWL_BASE_URL;
    const firecrawlKey = process.env.FIRECRAWL_API_KEY ?? null;
    const crimBase = process.env.CRIM_CONSULTATION_URL;

    if (!firecrawlBase || !crimBase) {
      throw new Error("FIRECRAWL_BASE_URL and CRIM_CONSULTATION_URL required");
    }

    const adapter = new CrimAdapter(
      new FireCrawlClient(firecrawlBase, firecrawlKey),
      crimBase
    );

    const fresh = await adapter.fetchParcel(payload.catastro);
    if (!fresh) {
      logger.warn("CRIM returned no data", { catastro: payload.catastro });
      return { catastro: payload.catastro, changed: false };
    }

    const existing = await db
      .select({
        catastro: parcels.catastro,
        ownerName: parcels.ownerName,
        assessedValue: parcels.assessedValue,
        taxStatus: parcels.taxStatus,
        zoningCode: parcels.zoningCode,
      })
      .from(parcels)
      .where(eq(parcels.catastro, payload.catastro))
      .then((rows) => rows[0]);

    if (!existing) {
      // CRIM scrape requested for a catastro we don't track from MIPR — skip.
      logger.warn("Catastro not in parcels table", {
        catastro: payload.catastro,
      });
      return { catastro: payload.catastro, changed: false };
    }

    const scrapeRunId = payload.scrapeRunId
      ? BigInt(payload.scrapeRunId)
      : null;

    const diffs = diffParcel(
      {
        catastro: payload.catastro,
        ownerName: existing.ownerName ?? null,
        assessedValue: existing.assessedValue ?? null,
        taxStatus: existing.taxStatus ?? null,
        zoningCode: existing.zoningCode,
      },
      {
        catastro: payload.catastro,
        ownerName: fresh.ownerName,
        assessedValue:
          fresh.assessedValue !== null
            ? fresh.assessedValue.toString()
            : null,
        taxStatus: fresh.taxStatus === "unknown" ? null : fresh.taxStatus,
        zoningCode: existing.zoningCode,
      },
      scrapeRunId
    );

    await db
      .update(parcels)
      .set({
        ownerName: fresh.ownerName,
        ownerType: fresh.ownerType,
        assessedValue:
          fresh.assessedValue !== null ? fresh.assessedValue.toString() : null,
        taxStatus: fresh.taxStatus === "unknown" ? null : fresh.taxStatus,
        addressStreet: fresh.addressStreet,
        lastCrimSyncAt: new Date(),
      })
      .where(eq(parcels.catastro, payload.catastro));

    if (diffs.length > 0) {
      await db.insert(changeLog).values(diffs);
    }

    return { catastro: payload.catastro, changed: diffs.length > 0 };
  },
});
