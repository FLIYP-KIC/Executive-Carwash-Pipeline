import { task, logger } from "@trigger.dev/sdk";
import { MunicipioPayload, parsePayload } from "../../shared/payload-schemas";
import { db } from "@cw/db";
import { competitors, trafficSegments } from "@cw/db/schema";
import { getMunicipioByCode } from "@cw/config";
import { OsmAdapter } from "../../adapters/osm-adapter";
import { overpassQueue } from "../queues";
import { standardRetry } from "../retry-policies";

interface Payload {
  municipioCode: string;
}

export const scrapeOsmMunicipio = task({
  id: "scrape.osm-municipio",
  queue: overpassQueue,
  retry: standardRetry,
  run: async (rawPayload: unknown) => {
    const payload = parsePayload(MunicipioPayload, rawPayload, "scrape.osm-municipio");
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

    const { roads, competitors: comps } = await adapter.fetchMunicipio({ bbox: municipio.bbox });
    logger.log(`OSM: ${roads.length} roads, ${comps.length} car-wash POIs`, { municipioCode: payload.municipioCode });

    const now = new Date();

    // OSM road rows are not municipio-keyed; cron.weekly-poi clears all OSM rows
    // once before the fan-out, so a straight insert here is idempotent per run.
    if (roads.length > 0) {
      await db.insert(trafficSegments).values(
        roads.map((r) => ({
          roadName: r.roadName,
          segmentName: null,
          geom: r.geom,
          aadt: null,
          roadClass: r.roadClass,
          aadtYear: null,
          source: r.source,
        }))
      );
    }

    for (const c of comps) {
      await db
        .insert(competitors)
        .values({
          source: c.source,
          sourceId: c.sourceId,
          name: c.name,
          type: c.type,
          location: c.location,
          raw: c.raw,
          lastSeenAt: now,
        })
        .onConflictDoUpdate({
          target: [competitors.source, competitors.sourceId],
          set: { name: c.name, type: c.type, location: c.location, raw: c.raw, lastSeenAt: now },
        });
    }

    return { roads: roads.length, competitors: comps.length };
  },
});
