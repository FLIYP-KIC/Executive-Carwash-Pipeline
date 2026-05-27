import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  integer,
  numeric,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { geometryMultiPolygon } from "../postgis-types.js";
import { municipios } from "./municipios.js";

export const censusBlockgroups = pgTable(
  "census_blockgroups",
  {
    geoid: text("geoid").primaryKey(),
    municipioCode: text("municipio_code")
      .notNull()
      .references(() => municipios.code),
    geom: geometryMultiPolygon("geom").notNull(),
    population: integer("population"),
    households: integer("households"),
    vehiclesTotal: integer("vehicles_total"),
    vehiclesPerHh: numeric("vehicles_per_hh", { precision: 4, scale: 2 }).generatedAlwaysAs(
      sql`(vehicles_total::NUMERIC / NULLIF(households, 0))`
    ),
    medianHhIncome: numeric("median_hh_income", { precision: 10, scale: 2 }),
    popAge25To74: integer("pop_age_25_74"),
    popAge55To74: integer("pop_age_55_74"),
    jobsCount: integer("jobs_count"),
    businessCount: integer("business_count"),
    acsVintage: text("acs_vintage"),
    lastUpdatedAt: timestamp("last_updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    geomGix: index("census_geom_gix").using("gist", t.geom),
  })
);
