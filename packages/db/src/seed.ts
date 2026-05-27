import "dotenv/config";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { municipios as municipioConfig } from "@cw/config";
import { municipios } from "./schema/index";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const client = postgres(databaseUrl, { max: 1 });
const db = drizzle(client);

console.log(`Seeding ${municipioConfig.length} municipios...`);

const rows = municipioConfig.map((m) => ({
  code: m.code,
  name: m.name,
  fipsCode: m.fips_code,
  priorityTier: m.priority_tier,
  centroid: {
    type: "Point" as const,
    coordinates: m.centroid,
  },
  bbox: {
    type: "Polygon" as const,
    coordinates: [
      [
        [m.bbox[0][0], m.bbox[0][1]],
        [m.bbox[1][0], m.bbox[0][1]],
        [m.bbox[1][0], m.bbox[1][1]],
        [m.bbox[0][0], m.bbox[1][1]],
        [m.bbox[0][0], m.bbox[0][1]],
      ],
    ],
  },
  searchRadiusM: m.search_radius_m,
}));

await db.insert(municipios).values(rows).onConflictDoUpdate({
  target: municipios.code,
  set: {
    name: sql`excluded.name`,
    fipsCode: sql`excluded.fips_code`,
    priorityTier: sql`excluded.priority_tier`,
    centroid: sql`excluded.centroid`,
    bbox: sql`excluded.bbox`,
    searchRadiusM: sql`excluded.search_radius_m`,
  },
});

console.log("Seeding complete.");
await client.end();
