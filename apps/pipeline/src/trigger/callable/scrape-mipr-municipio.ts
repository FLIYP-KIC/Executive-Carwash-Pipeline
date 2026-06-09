import { task, logger } from "@trigger.dev/sdk";
import { MunicipioPayload, parsePayload } from "../../shared/payload-schemas";
import { inArray } from "drizzle-orm";
import { db } from "@cw/db";
import { parcels, changeLog } from "@cw/db/schema";
import { getViableZoningCodes, getMunicipioByCode } from "@cw/config";
import { ArcGISClient } from "../../adapters/arcgis-client";
import { MiprAdapter, type MiprParcelRow } from "../../adapters/mipr-adapter";
import { diffParcel } from "../../shared/change-log-differ";
import { arcgisQueue } from "../queues";
import { standardRetry } from "../retry-policies";

interface Payload {
  municipioCode: string;
  scrapeRunId?: string; // bigint serialized
}

interface Result {
  recordsIn: number;
  recordsAdded: number;
  recordsChanged: number;
  recordsFailed: number;
}

export const scrapeMiprMunicipio = task({
  id: "scrape.mipr-municipio",
  queue: arcgisQueue,
  retry: standardRetry,
  run: async (rawPayload: unknown): Promise<Result> => {
    const payload = parsePayload(MunicipioPayload, rawPayload, "scrape.mipr-municipio");
    const baseUrl = process.env.MIPR_LAYER_URL;
    if (!baseUrl) {
      throw new Error("MIPR_LAYER_URL is not configured");
    }

    const municipio = getMunicipioByCode(payload.municipioCode);
    if (!municipio) {
      throw new Error(
        `Unknown municipio code '${payload.municipioCode}' — check packages/config/municipios.yaml`
      );
    }

    const adapter = new MiprAdapter(
      new ArcGISClient(baseUrl),
      getViableZoningCodes(municipio.code)
    );
    const fresh = await adapter.fetchMunicipioParcels({
      code: municipio.code,
      miprName: municipio.mipr_name,
    });
    logger.log(`MIPR returned ${fresh.length} viable parcels`, {
      municipioCode: payload.municipioCode,
      miprName: municipio.mipr_name,
    });

    let added = 0;
    let changed = 0;
    let failed = 0;

    const scrapeRunId = payload.scrapeRunId
      ? BigInt(payload.scrapeRunId)
      : null;

    const existingRows = fresh.length === 0
      ? []
      : await db
          .select({
            catastro: parcels.catastro,
            zoningCode: parcels.zoningCode,
          })
          .from(parcels)
          .where(
            inArray(
              parcels.catastro,
              fresh.map((p) => p.catastro)
            )
          );

    const existingMap = new Map(existingRows.map((r) => [r.catastro, r]));

    const now = new Date();
    for (const row of fresh) {
      try {
        const wasExisting = existingMap.has(row.catastro);
        await upsertParcel(row, now);

        if (!wasExisting) {
          added++;
          await db.insert(changeLog).values({
            catastro: row.catastro,
            changeType: "new_parcel",
            fieldName: null,
            oldValue: null,
            newValue: { catastro: row.catastro },
            deltaSummary: `New parcel ${row.catastro}`,
            scrapeRunId,
          });
        } else {
          const before = existingMap.get(row.catastro);
          if (before) {
            const diffs = diffParcel(
              { catastro: row.catastro, zoningCode: before.zoningCode },
              { catastro: row.catastro, zoningCode: row.zoningCode },
              scrapeRunId
            );
            if (diffs.length > 0) {
              changed++;
              await db.insert(changeLog).values(diffs);
            }
          }
        }
      } catch (err) {
        failed++;
        logger.error("Parcel upsert failed", {
          catastro: row.catastro,
          err: String(err),
        });
      }
    }

    return {
      recordsIn: fresh.length,
      recordsAdded: added,
      recordsChanged: changed,
      recordsFailed: failed,
    };
  },
});

async function upsertParcel(row: MiprParcelRow, now: Date): Promise<void> {
  await db
    .insert(parcels)
    .values({
      catastro: row.catastro,
      municipioCode: row.municipioCode,
      geom: row.geom,
      centroid: row.centroid,
      areaM2: row.areaM2.toString(),
      lotTier: row.lotTier,
      zoningCode: row.zoningCode,
      zoningSource: row.zoningSource,
      lastMiprSyncAt: now,
    })
    .onConflictDoUpdate({
      target: parcels.catastro,
      set: {
        geom: row.geom,
        centroid: row.centroid,
        areaM2: row.areaM2.toString(),
        lotTier: row.lotTier,
        zoningCode: row.zoningCode,
        zoningSource: row.zoningSource,
        lastMiprSyncAt: now,
      },
    });
}
