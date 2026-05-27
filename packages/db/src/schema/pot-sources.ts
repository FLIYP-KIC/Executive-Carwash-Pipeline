import {
  pgTable,
  text,
  timestamp,
  boolean,
  bigserial,
  unique,
} from "drizzle-orm/pg-core";
import { municipios } from "./municipios.js";

export const potSources = pgTable(
  "pot_sources",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    municipioCode: text("municipio_code")
      .notNull()
      .references(() => municipios.code),
    url: text("url").notNull(),
    sourceType: text("source_type").notNull(),
    contentHash: text("content_hash"),
    lastFetchedAt: timestamp("last_fetched_at", { withTimezone: true }),
    lastChangedAt: timestamp("last_changed_at", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
  },
  (t) => ({
    municipioUrlUnique: unique("pot_sources_municipio_url_unique").on(
      t.municipioCode,
      t.url
    ),
  })
);
