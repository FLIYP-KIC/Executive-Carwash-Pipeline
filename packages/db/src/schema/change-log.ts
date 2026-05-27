import {
  pgTable,
  text,
  jsonb,
  timestamp,
  bigserial,
  bigint,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";
import { scrapeRuns } from "./scrape-runs.js";

export const changeLog = pgTable(
  "change_log",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    catastro: text("catastro").references(() => parcels.catastro),
    changeType: text("change_type").notNull(),
    fieldName: text("field_name"),
    oldValue: jsonb("old_value"),
    newValue: jsonb("new_value"),
    deltaSummary: text("delta_summary"),
    detectedAt: timestamp("detected_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    scrapeRunId: bigint("scrape_run_id", { mode: "bigint" }).references(
      () => scrapeRuns.id
    ),
  },
  (t) => ({
    detectedIdx: index("change_log_detected_idx").on(t.detectedAt),
    catastroIdx: index("change_log_catastro_idx").on(t.catastro, t.detectedAt),
  })
);
