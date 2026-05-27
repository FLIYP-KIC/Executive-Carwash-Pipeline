import {
  pgTable,
  text,
  timestamp,
  bigserial,
  bigint,
} from "drizzle-orm/pg-core";
import { geometryMultiPolygon } from "../postgis-types.js";
import { municipios } from "./municipios.js";
import { potSources } from "./pot-sources.js";

export const potRules = pgTable("pot_rules", {
  id: bigserial("id", { mode: "bigint" }).primaryKey(),
  municipioCode: text("municipio_code")
    .notNull()
    .references(() => municipios.code),
  sourceId: bigint("source_id", { mode: "bigint" }).references(
    () => potSources.id
  ),
  ruleType: text("rule_type").notNull(),
  zoneGeom: geometryMultiPolygon("zone_geom"),
  ruleText: text("rule_text").notNull(),
  extractedAt: timestamp("extracted_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
