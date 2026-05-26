import {
  pgTable,
  text,
  smallint,
  integer,
  bigint,
  numeric,
  timestamp,
  boolean,
  date,
  bigserial,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";

export const scores = pgTable(
  "scores",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    catastro: text("catastro")
      .notNull()
      .references(() => parcels.catastro),
    scoringVersion: text("scoring_version").notNull(),
    lotScore: smallint("lot_score").notNull(),
    trafficScore: smallint("traffic_score").notNull(),
    trafficAadtMax: integer("traffic_aadt_max"),
    nearestHighway: text("nearest_highway"),
    distanceToRoadM: integer("distance_to_road_m"),
    demographicsScore: smallint("demographics_score").notNull(),
    pop3mi: integer("pop_3mi"),
    medianHhIncome: numeric("median_hh_income", { precision: 10, scale: 2 }),
    vehiclesPerHh: numeric("vehicles_per_hh", { precision: 4, scale: 2 }),
    pctAge25To74: numeric("pct_age_25_74", { precision: 5, scale: 2 }),
    pctAge55To74: numeric("pct_age_55_74", { precision: 5, scale: 2 }),
    competitionScore: smallint("competition_score").notNull(),
    nearestWashId: bigint("nearest_wash_id", { mode: "bigint" }),
    nearestWashType: text("nearest_wash_type"),
    nearestWashM: integer("nearest_wash_m"),
    modernExpress2mi: smallint("modern_express_2mi").notNull(),
    availabilityScore: smallint("availability_score").notNull(),
    hasActiveListing: boolean("has_active_listing").notNull().default(false),
    listingCount: smallint("listing_count").notNull().default(0),
    lowestAskingPrice: numeric("lowest_asking_price", { precision: 14, scale: 2 }),
    nextAuctionDate: date("next_auction_date"),
    isTaxDelinquent: boolean("is_tax_delinquent").notNull().default(false),
    compositeScore: smallint("composite_score").notNull(),
    scoredAt: timestamp("scored_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    catastroVersionIdx: index("scores_catastro_version_idx").on(
      t.catastro,
      t.scoringVersion,
      t.scoredAt
    ),
    compositeIdx: index("scores_composite_idx").on(t.compositeScore),
  })
);
