import { schedules, logger } from "@trigger.dev/sdk";
import { eq } from "drizzle-orm";
import { db } from "@cw/db";
import { trafficSegments } from "@cw/db/schema";
import { municipios } from "@cw/config";
import { scrapeOsmMunicipio } from "../callable/scrape-osm-municipio.js";
import { scrapePlacesMunicipio } from "../callable/scrape-places-municipio.js";
import { scrapeOsmBuildingsMunicipio } from "../callable/scrape-osm-buildings-municipio.js";
import { analyzeParcelOccupancy } from "../callable/analyze-parcel-occupancy.js";

/** cron.weekly-poi — Sundays 05:00 AST. Google Places + OSM (roads + car-wash). */
export const weeklyPoi = schedules.task({
  id: "cron.weekly-poi",
  cron: { pattern: "0 5 * * 0", timezone: "America/Puerto_Rico" },
  run: async () => {
    const day = new Date().toISOString().slice(0, 10);

    // OSM road rows are not municipio-keyed; clear all OSM rows once before refresh.
    await db.delete(trafficSegments).where(eq(trafficSegments.source, "OSM"));

    logger.log("Weekly POI: OSM fan-out");
    await scrapeOsmMunicipio.batchTriggerAndWait(
      municipios.map((m) => ({
        payload: { municipioCode: m.code },
        options: { idempotencyKey: `osm-${m.code}-${day}` },
      }))
    );

    logger.log("Weekly POI: Google Places fan-out");
    await scrapePlacesMunicipio.batchTriggerAndWait(
      municipios.map((m) => ({
        payload: { municipioCode: m.code },
        options: { idempotencyKey: `places-${m.code}-${day}` },
      }))
    );
    logger.log("Weekly POI: OSM buildings fan-out");
    await scrapeOsmBuildingsMunicipio.batchTriggerAndWait(
      municipios.map((m) => ({
        payload: { municipioCode: m.code },
        options: { idempotencyKey: `osm-buildings-${m.code}-${day}` },
      }))
    );

    logger.log("Weekly POI: parcel occupancy fan-out");
    await analyzeParcelOccupancy.batchTriggerAndWait(
      municipios.map((m) => ({
        payload: { municipioCode: m.code },
        options: { idempotencyKey: `occupancy-${m.code}-${day}` },
      }))
    );

    return { status: "ok" as const };
  },
});
