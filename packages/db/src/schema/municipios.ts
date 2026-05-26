import {
  pgTable,
  text,
  integer,
  index,
} from "drizzle-orm/pg-core";
import { geometryPoint, geometryPolygon } from "../postgis-types.js";

export const municipios = pgTable(
  "municipios",
  {
    code: text("code").primaryKey(),
    name: text("name").notNull(),
    fipsCode: text("fips_code").notNull().unique(),
    priorityTier: text("priority_tier").notNull(),
    centroid: geometryPoint("centroid").notNull(),
    bbox: geometryPolygon("bbox").notNull(),
    searchRadiusM: integer("search_radius_m").notNull().default(8000),
  },
  (t) => ({
    priorityIdx: index("municipios_priority_idx").on(t.priorityTier),
  })
);
