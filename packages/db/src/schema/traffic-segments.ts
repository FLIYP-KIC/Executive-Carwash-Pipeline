import {
  pgTable,
  text,
  integer,
  smallint,
  timestamp,
  bigserial,
  index,
} from "drizzle-orm/pg-core";
import { geometryLineString } from "../postgis-types";

export const trafficSegments = pgTable(
  "traffic_segments",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    roadName: text("road_name").notNull(),
    segmentName: text("segment_name"),
    geom: geometryLineString("geom").notNull(),
    aadt: integer("aadt"), // nullable: NULL for OSM rows
    roadClass: text("road_class"), // set for OSM rows; NULL for DTOP
    aadtYear: smallint("aadt_year"), // nullable: NULL for OSM rows
    source: text("source").notNull(), // 'DTOP' | 'OSM'
    importedAt: timestamp("imported_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    geomGix: index("traffic_geom_gix").using("gist", t.geom),
  })
);
