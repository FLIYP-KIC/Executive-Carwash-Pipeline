import {
  pgTable,
  text,
  numeric,
  integer,
  smallint,
  timestamp,
  primaryKey,
} from "drizzle-orm/pg-core";
import { municipios } from "./municipios.js";

export const municipioRollups = pgTable(
  "municipio_rollups",
  {
    municipioCode: text("municipio_code")
      .notNull()
      .references(() => municipios.code),
    scoringVersion: text("scoring_version").notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    viableParcelCount: integer("viable_parcel_count").notNull(),
    medianAssessedPerM2: numeric("median_assessed_per_m2", {
      precision: 10,
      scale: 2,
    }),
    pctLotTierTight: numeric("pct_lot_tier_tight", { precision: 5, scale: 2 }),
    pctLotTierStandard: numeric("pct_lot_tier_standard", { precision: 5, scale: 2 }),
    pctLotTierGenerous: numeric("pct_lot_tier_generous", { precision: 5, scale: 2 }),
    pop3miAvg: integer("pop_3mi_avg"),
    medianHhIncomeAvg: numeric("median_hh_income_avg", { precision: 10, scale: 2 }),
    aadtMaxCorridor: integer("aadt_max_corridor"),
    aadtMaxCorridorName: text("aadt_max_corridor_name"),
    competitorCount: integer("competitor_count"),
    competitorsPer10kPop: numeric("competitors_per_10k_pop", { precision: 6, scale: 2 }),
    medianCompositeScore: smallint("median_composite_score"),
    topCompositeScore: smallint("top_composite_score"),
    attractivenessScore: smallint("attractiveness_score"),
  },
  (t) => ({
    pk: primaryKey({
      columns: [t.municipioCode, t.scoringVersion, t.computedAt],
    }),
  })
);
