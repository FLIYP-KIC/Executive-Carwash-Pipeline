import {
  pgTable,
  bigserial,
  text,
  jsonb,
  timestamp,
  unique,
  index,
} from "drizzle-orm/pg-core";
import { geometryMultiPolygon } from "../postgis-types";

export const osmBuildings = pgTable(
  "osm_buildings",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    municipioCode: text("municipio_code").notNull(),
    osmId: text("osm_id").notNull(),
    geom: geometryMultiPolygon("geom").notNull(),
    tags: jsonb("tags").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    osmUnique: unique("osm_buildings_municipio_osm_unique").on(
      t.municipioCode,
      t.osmId
    ),
    geomGix: index("osm_buildings_geom_gix").using("gist", t.geom),
    municipioIdx: index("osm_buildings_municipio_idx").on(t.municipioCode),
  })
);
