import {
  pgTable,
  text,
  numeric,
  integer,
  timestamp,
  jsonb,
  bigserial,
  unique,
  index,
} from "drizzle-orm/pg-core";
import { geometryPoint } from "../postgis-types.js";

export const competitors = pgTable(
  "competitors",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    source: text("source").notNull(),
    sourceId: text("source_id").notNull(),
    name: text("name").notNull(),
    type: text("type").notNull(),
    location: geometryPoint("location").notNull(),
    address: text("address"),
    rating: numeric("rating", { precision: 2, scale: 1 }),
    ratingCount: integer("rating_count"),
    raw: jsonb("raw").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    locationGix: index("competitors_location_gix").using("gist", t.location),
    typeIdx: index("competitors_type_idx").on(t.type),
    sourceUnique: unique("competitors_source_unique").on(t.source, t.sourceId),
  })
);
