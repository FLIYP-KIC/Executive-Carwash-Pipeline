import {
  pgTable,
  text,
  timestamp,
  bigserial,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";
import { teamMembers } from "./team-members.js";

export const parcelNotes = pgTable(
  "parcel_notes",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    catastro: text("catastro")
      .notNull()
      .references(() => parcels.catastro),
    author: text("author")
      .notNull()
      .references(() => teamMembers.email),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    catastroIdx: index("parcel_notes_catastro_idx").on(t.catastro, t.createdAt),
  })
);
