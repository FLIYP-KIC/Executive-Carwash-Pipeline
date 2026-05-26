import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  numeric,
  timestamp,
  boolean,
  index,
} from "drizzle-orm/pg-core";
import {
  geometryMultiPolygon,
  geometryPoint,
} from "../postgis-types.js";
import { municipios } from "./municipios.js";

export const parcels = pgTable(
  "parcels",
  {
    catastro: text("catastro").primaryKey(),
    municipioCode: text("municipio_code")
      .notNull()
      .references(() => municipios.code),
    geom: geometryMultiPolygon("geom").notNull(),
    centroid: geometryPoint("centroid").notNull(),
    areaM2: numeric("area_m2", { precision: 12, scale: 2 }).notNull(),
    areaAcres: numeric("area_acres", { precision: 8, scale: 4 }).generatedAlwaysAs(
      sql`(area_m2 / 4046.8564)`,
      { mode: "stored" }
    ),
    lotTier: text("lot_tier").notNull(),
    zoningCode: text("zoning_code").notNull(),
    zoningSource: text("zoning_source").notNull(),
    ownerName: text("owner_name"),
    ownerType: text("owner_type"),
    assessedValue: numeric("assessed_value", { precision: 14, scale: 2 }),
    assessedPerM2: numeric("assessed_per_m2", { precision: 10, scale: 2 }).generatedAlwaysAs(
      sql`(assessed_value / NULLIF(area_m2, 0))`,
      { mode: "stored" }
    ),
    taxStatus: text("tax_status"),
    addressStreet: text("address_street"),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastMiprSyncAt: timestamp("last_mipr_sync_at", { withTimezone: true }).notNull(),
    lastCrimSyncAt: timestamp("last_crim_sync_at", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
  },
  (t) => ({
    geomGix: index("parcels_geom_gix").using("gist", t.geom),
    centroidGix: index("parcels_centroid_gix").using("gist", t.centroid),
    municipioIdx: index("parcels_municipio_idx").on(t.municipioCode),
    lotTierIdx: index("parcels_lot_tier_idx").on(t.lotTier),
    zoningIdx: index("parcels_zoning_idx").on(t.zoningCode),
  })
);
