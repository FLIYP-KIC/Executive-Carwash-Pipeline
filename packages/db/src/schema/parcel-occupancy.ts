import {
  pgTable,
  text,
  integer,
  numeric,
  boolean,
  jsonb,
  timestamp,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels";

export const parcelOccupancy = pgTable("parcel_occupancy", {
  catastro: text("catastro")
    .primaryKey()
    .references(() => parcels.catastro),
  buildingCoveragePct: numeric("building_coverage_pct", {
    precision: 5,
    scale: 2,
  }),
  buildingCount: integer("building_count"),
  largestBuildingM2: numeric("largest_building_m2", {
    precision: 12,
    scale: 2,
  }),
  hasNearbyBusiness: boolean("has_nearby_business"),
  osmBuildingDataAvailable: boolean("osm_building_data_available")
    .notNull()
    .default(false),
  occupancyStatus: text("occupancy_status"),
  confidence: numeric("confidence", { precision: 3, scale: 2 }),
  evidence: jsonb("evidence"),
  computedAt: timestamp("computed_at", { withTimezone: true }),
  overrideStatus: text("override_status"),
  overrideNote: text("override_note"),
  overrideBy: text("override_by"),
  overrideAt: timestamp("override_at", { withTimezone: true }),
});
