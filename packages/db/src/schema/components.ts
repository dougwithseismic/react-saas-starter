import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

/** A component's main tree, props and variants, as componentDataSchema reads them. */
type ComponentData = {
  tree: Record<string, unknown>;
  props: Record<string, unknown>[];
  variants: Record<string, unknown>[];
};

// Reusable components (PRD 78). `draft` is what the editor shows (draft
// variants included); `published` is what live pages render, set only by
// publishing, with draft variants left out. Pages hold instances by id,
// never a copy. The name isn't a draft: renaming shows at once. A deleted
// component keeps its row and versions, `deleted_at` set: an instance met
// later (an old page version restored) becomes its last published layers.
export const siteComponents = pgTable(
  "site_components",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    draft: jsonb("draft").$type<ComponentData>().notNull(),
    published: jsonb("published").$type<ComponentData>(),
    publishedAt: at("published_at"),
    publishedBy: text("published_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    // Moves on draft edits only, so publishing doesn't look like a change.
    updatedAt: at("updated_at").defaultNow().notNull(),
    deletedAt: at("deleted_at"),
    deletedBy: text("deleted_by").references(() => user.id, {
      onDelete: "set null",
    }),
    // When the purge last found a deleted one still held: it looks again a
    // day later, rather than every hour.
    purgeCheckedAt: at("purge_checked_at"),
  },
  (t) => [
    // One component of a name at a time; a deleted one's name is free.
    uniqueIndex("site_components_name_idx")
      .on(sql`lower(${t.name})`)
      .where(sql`${t.deletedAt} is null`),
  ],
);

// Every publish of a component, as page versions keep a page's (PRD 81):
// the published copy as it was, numbered per component. Restoring copies a
// snapshot into the draft, never straight to live. The last 100 are kept.
export const siteComponentVersions = pgTable(
  "site_component_versions",
  {
    id: text("id").primaryKey(),
    componentId: text("component_id")
      .notNull()
      .references(() => siteComponents.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    name: text("name").notNull(),
    snapshot: jsonb("snapshot").$type<ComponentData>().notNull(),
    publishedBy: text("published_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("site_component_versions_number_idx").on(
      t.componentId,
      t.number,
    ),
  ],
);

// Who has a component's main open in the editor, as page_presence keeps a
// page's (PRD 83): the soft lock others see while someone edits it. Once
// it's deleted, a save that still held one of its instances notes its user
// here (tab "save"), and the purge waits a week after the last.
export const siteComponentPresence = pgTable(
  "site_component_presence",
  {
    componentId: text("component_id")
      .notNull()
      .references(() => siteComponents.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tab: text("tab").notNull(),
    seenAt: at("seen_at").notNull(),
    editingAt: at("editing_at"),
  },
  (t) => [
    primaryKey({ columns: [t.componentId, t.userId, t.tab] }),
    index("site_component_presence_seen_idx").on(t.seenAt),
  ],
);
