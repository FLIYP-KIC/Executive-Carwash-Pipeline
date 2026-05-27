import {
  pgTable,
  text,
  timestamp,
  primaryKey,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";
import { teamMembers } from "./team-members.js";

export const parcelTags = pgTable(
  "parcel_tags",
  {
    catastro: text("catastro")
      .notNull()
      .references(() => parcels.catastro),
    tag: text("tag").notNull(),
    addedBy: text("added_by")
      .notNull()
      .references(() => teamMembers.email),
    addedAt: timestamp("added_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.catastro, t.tag] }),
    tagIdx: index("parcel_tags_tag_idx").on(t.tag),
  })
);
