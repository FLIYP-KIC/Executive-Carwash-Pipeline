import {
  pgTable,
  text,
  timestamp,
  bigserial,
  unique,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";
import { teamMembers } from "./team-members.js";

export const ddStages = pgTable(
  "dd_stages",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    catastro: text("catastro")
      .notNull()
      .references(() => parcels.catastro),
    stage: text("stage").notNull(),
    enteredAt: timestamp("entered_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    exitedAt: timestamp("exited_at", { withTimezone: true }),
    assignedTo: text("assigned_to").references(() => teamMembers.email),
    notes: text("notes"),
  },
  (t) => ({
    currentIdx: index("dd_stages_current_idx").on(t.stage),
    parcelStageEnteredUnique: unique("dd_stages_unique").on(
      t.catastro,
      t.stage,
      t.enteredAt
    ),
  })
);
