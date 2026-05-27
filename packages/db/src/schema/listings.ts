import {
  pgTable,
  text,
  numeric,
  jsonb,
  timestamp,
  bigserial,
  unique,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";

export const listings = pgTable(
  "listings",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    source: text("source").notNull(),
    sourceId: text("source_id").notNull(),
    sourceUrl: text("source_url").notNull(),
    matchedCatastro: text("matched_catastro").references(() => parcels.catastro),
    matchConfidence: numeric("match_confidence", { precision: 3, scale: 2 }),
    askingPrice: numeric("asking_price", { precision: 14, scale: 2 }),
    pricePerM2: numeric("price_per_m2", { precision: 10, scale: 2 }),
    listingTitle: text("listing_title"),
    listingAddress: text("listing_address"),
    areaM2Listed: numeric("area_m2_listed", { precision: 12, scale: 2 }),
    brokerName: text("broker_name"),
    brokerPhone: text("broker_phone"),
    listingStatus: text("listing_status").notNull(),
    raw: jsonb("raw").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    statusIdx: index("listings_status_idx").on(t.listingStatus),
    catastroIdx: index("listings_catastro_idx").on(t.matchedCatastro),
    priceIdx: index("listings_price_idx").on(t.askingPrice),
    sourceUnique: unique("listings_source_unique").on(t.source, t.sourceId),
  })
);
