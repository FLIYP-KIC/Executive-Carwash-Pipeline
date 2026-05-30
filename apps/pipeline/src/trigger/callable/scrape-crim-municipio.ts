import { task, logger } from "@trigger.dev/sdk";
import { CrimMunicipioPayload, parsePayload } from "../../shared/payload-schemas";
import { eq, and, lt, or, isNull } from "drizzle-orm";
import { db } from "@cw/db";
import { parcels } from "@cw/db/schema";
import { scrapeCrimParcel } from "./scrape-crim-parcel";

interface Payload {
  municipioCode: string;
  mode: "full" | "delta";
  scrapeRunId?: string;
}

interface Result {
  recordsIn: number;
  recordsChanged: number;
  recordsFailed: number;
}

// Delta = only re-scrape parcels CRIM-synced more than 7 days ago (or never).
const DELTA_THRESHOLD_DAYS = 7;

export const scrapeCrimMunicipio = task({
  id: "scrape.crim-municipio",
  run: async (rawPayload: unknown): Promise<Result> => {
    const payload = parsePayload(CrimMunicipioPayload, rawPayload, "scrape.crim-municipio");
    const cutoff = new Date(
      Date.now() - DELTA_THRESHOLD_DAYS * 24 * 60 * 60 * 1000
    );

    const conditions =
      payload.mode === "full"
        ? [eq(parcels.municipioCode, payload.municipioCode)]
        : [
            eq(parcels.municipioCode, payload.municipioCode),
            or(
              isNull(parcels.lastCrimSyncAt),
              lt(parcels.lastCrimSyncAt, cutoff)
            ),
          ];

    const targets = await db
      .select({ catastro: parcels.catastro })
      .from(parcels)
      .where(and(...conditions));

    logger.log(`CRIM municipio fanout`, {
      municipioCode: payload.municipioCode,
      mode: payload.mode,
      target_count: targets.length,
    });

    if (targets.length === 0) {
      return { recordsIn: 0, recordsChanged: 0, recordsFailed: 0 };
    }

    const results = await scrapeCrimParcel.batchTriggerAndWait(
      targets.map((t) => ({
        payload: {
          catastro: t.catastro,
          scrapeRunId: payload.scrapeRunId,
        },
        options: {
          idempotencyKey: `crim-${t.catastro}-${new Date().toISOString().slice(0, 10)}`,
        },
      }))
    );

    let changed = 0;
    let failed = 0;
    for (const r of results.runs) {
      if (r.ok && r.output.changed) changed++;
      if (!r.ok) failed++;
    }

    return {
      recordsIn: targets.length,
      recordsChanged: changed,
      recordsFailed: failed,
    };
  },
});
