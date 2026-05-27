import {
  pgTable,
  text,
  integer,
  timestamp,
  bigserial,
} from "drizzle-orm/pg-core";

export const scrapeRuns = pgTable("scrape_runs", {
  id: bigserial("id", { mode: "bigint" }).primaryKey(),
  pipelineName: text("pipeline_name").notNull(),
  triggerRunId: text("trigger_run_id"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  status: text("status").notNull(),
  recordsIn: integer("records_in"),
  recordsChanged: integer("records_changed"),
  recordsAdded: integer("records_added"),
  recordsFailed: integer("records_failed"),
  errorSummary: text("error_summary"),
});
