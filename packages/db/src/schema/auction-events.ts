import {
  pgTable,
  text,
  numeric,
  date,
  jsonb,
  timestamp,
  bigserial,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";

export const auctionEvents = pgTable(
  "auction_events",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    source: text("source").notNull(),
    sourceUrl: text("source_url").notNull(),
    matchedCatastro: text("matched_catastro").references(() => parcels.catastro),
    matchConfidence: numeric("match_confidence", { precision: 3, scale: 2 }),
    auctionType: text("auction_type").notNull(),
    auctionDate: date("auction_date"),
    minimumBid: numeric("minimum_bid", { precision: 14, scale: 2 }),
    status: text("status").notNull(),
    detailsText: text("details_text"),
    raw: jsonb("raw").notNull(),
    detectedAt: timestamp("detected_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    dateIdx: index("auction_events_date_idx").on(t.auctionDate),
    catastroIdx: index("auction_events_catastro_idx").on(t.matchedCatastro),
  })
);
