import { task, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { trafficSegments } from "@cw/db/schema";
import { eq } from "drizzle-orm";
import { ArcGISClient } from "../../adapters/arcgis-client";
import { DtopAdapter } from "../../adapters/dtop-adapter";
import { arcgisQueue } from "../queues";
import { standardRetry } from "../retry-policies";

interface Result {
  recordsIn: number;
  skipped: boolean;
}

export const scrapeDtopAadt = task({
  id: "scrape.dtop-aadt",
  queue: arcgisQueue,
  retry: standardRetry,
  run: async (): Promise<Result> => {
    const url = process.env.DTOP_AADT_LAYER_URL;
    if (!url) {
      logger.warn("DTOP_AADT_LAYER_URL not set — skipping AADT ingest (OSM fallback covers traffic)");
      return { recordsIn: 0, skipped: true };
    }

    const adapter = new DtopAdapter(new ArcGISClient(url), {
      roadName: "ROAD_NAME",
      aadt: "AADT",
      year: "YEAR",
    });

    let rows;
    try {
      rows = await adapter.fetchSegments();
    } catch (err) {
      logger.warn("DTOP layer unreachable — skipping (OSM fallback covers traffic)", { err: String(err) });
      return { recordsIn: 0, skipped: true };
    }

    // Replace all DTOP rows (full refresh) inside a transaction.
    await db.transaction(async (tx) => {
      await tx.delete(trafficSegments).where(eq(trafficSegments.source, "DTOP"));
      if (rows.length > 0) {
        await tx.insert(trafficSegments).values(
          rows.map((r) => ({
            roadName: r.roadName,
            segmentName: r.segmentName,
            geom: r.geom,
            aadt: r.aadt,
            roadClass: null,
            aadtYear: r.aadtYear,
            source: r.source,
          }))
        );
      }
    });

    logger.log(`DTOP ingest complete: ${rows.length} segments`);
    return { recordsIn: rows.length, skipped: false };
  },
});
