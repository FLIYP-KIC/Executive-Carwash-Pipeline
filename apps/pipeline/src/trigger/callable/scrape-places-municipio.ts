import { task, logger } from "@trigger.dev/sdk";
import { MunicipioPayload, parsePayload } from "../../shared/payload-schemas";
import { db } from "@cw/db";
import { competitors } from "@cw/db/schema";
import { getMunicipioByCode } from "@cw/config";
import { PlacesAdapter } from "../../adapters/places-adapter";
import { placesQueue } from "../queues";
import { standardRetry } from "../retry-policies";

interface Payload {
  municipioCode: string;
}

export const scrapePlacesMunicipio = task({
  id: "scrape.places-municipio",
  queue: placesQueue,
  retry: standardRetry,
  run: async (rawPayload: unknown) => {
    const payload = parsePayload(MunicipioPayload, rawPayload, "scrape.places-municipio");
    const apiKey = process.env.GOOGLE_PLACES_API_KEY;
    if (!apiKey) throw new Error("GOOGLE_PLACES_API_KEY is not configured");
    const municipio = getMunicipioByCode(payload.municipioCode);
    if (!municipio) throw new Error(`Unknown municipio '${payload.municipioCode}'`);

    const adapter = new PlacesAdapter(async (body) => {
      const res = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask":
            "places.id,places.displayName,places.location,places.rating,places.userRatingCount,places.types,places.formattedAddress",
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`Places failed: ${res.status} ${res.statusText}`);
      return (await res.json()) as { places?: never[] };
    });

    const rows = await adapter.searchNearby({
      center: municipio.centroid,
      radiusM: municipio.search_radius_m,
    });
    logger.log(`Places: ${rows.length} car washes`, { municipioCode: payload.municipioCode });

    const now = new Date();
    for (const c of rows) {
      await db
        .insert(competitors)
        .values({
          source: c.source,
          sourceId: c.sourceId,
          name: c.name,
          type: c.type,
          location: c.location,
          address: c.address,
          rating: c.rating?.toString(),
          ratingCount: c.ratingCount,
          raw: c.raw,
          lastSeenAt: now,
        })
        .onConflictDoUpdate({
          target: [competitors.source, competitors.sourceId],
          set: {
            name: c.name, type: c.type, location: c.location, address: c.address,
            rating: c.rating?.toString(), ratingCount: c.ratingCount, raw: c.raw, lastSeenAt: now,
          },
        });
    }
    return { competitors: rows.length };
  },
});
