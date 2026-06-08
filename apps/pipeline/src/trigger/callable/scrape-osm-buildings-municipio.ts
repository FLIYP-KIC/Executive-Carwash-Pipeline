import { task, logger } from "@trigger.dev/sdk";
import { eq } from "drizzle-orm";
import { MunicipioPayload, parsePayload } from "../../shared/payload-schemas";
import { db } from "@cw/db";
import { osmBuildings } from "@cw/db/schema";
import { getMunicipioByCode } from "@cw/config";
import { OsmAdapter } from "../../adapters/osm-adapter";
import { overpassQueue } from "../queues";
import { standardRetry } from "../retry-policies";

export const scrapeOsmBuildingsMunicipio = task({
  id: "scrape.osm-buildings-municipio",
  queue: overpassQueue,
  retry: standardRetry,
  run: async (rawPayload: unknown) => {
    const payload = parsePayload(MunicipioPayload, rawPayload, "scrape.osm-buildings-municipio");
    const municipio = getMunicipioByCode(payload.municipioCode);
    if (!municipio) throw new Error(`Unknown municipio '${payload.municipioCode}'`);

    const adapter = new OsmAdapter(async (query) => {
      // Overpass returns 406 for requests without a recognizable User-Agent.
      // A contact UA is also Overpass etiquette.
      const res = await fetch("https://overpass-api.de/api/interpreter", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "User-Agent": "ExecutiveCarWashPR-Pipeline/1.0 (foleyb429@gmail.com)",
        },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) throw new Error(`Overpass failed: ${res.status} ${res.statusText}`);
      return (await res.json()) as { elements: never[] };
    });

    const buildings = await adapter.fetchBuildings({ bbox: municipio.bbox });
    logger.log(`OSM buildings: ${buildings.length}`, { municipioCode: payload.municipioCode });

    await db.delete(osmBuildings).where(eq(osmBuildings.municipioCode, payload.municipioCode));
    const now = new Date();
    const rows = buildings.map((b) => ({
      municipioCode: payload.municipioCode,
      osmId: b.osmId,
      geom: b.geom,
      tags: b.tags,
      fetchedAt: now,
    }));

    // Insert in chunks: a single round-trip per chunk instead of one per
    // building. Per-row inserts exceeded the 600s maxDuration for larger
    // municipios (DORADO has ~thousands of buildings).
    const INSERT_CHUNK_SIZE = 500;
    for (let i = 0; i < rows.length; i += INSERT_CHUNK_SIZE) {
      await db
        .insert(osmBuildings)
        .values(rows.slice(i, i + INSERT_CHUNK_SIZE))
        .onConflictDoNothing({ target: [osmBuildings.municipioCode, osmBuildings.osmId] });
    }
    return { buildings: buildings.length };
  },
});
