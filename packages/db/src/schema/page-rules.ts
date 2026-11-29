import {
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { experiments } from "./experiments.js";
import { pages } from "./pages.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Personalisation (PRD 49): a page shows a variant's content to one
// audience (a device or where visitors first came from) without a test.
// The content is copied when the rule is made, so it stays as tested.
// One rule per page and audience; a newer one replaces it.
export const pageRules = pgTable(
  "page_rules",
  {
    id: text("id").primaryKey(),
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    // device, source or country (PRD 61), with values as in the test's By
    // audience panel; a country is its uppercase ISO code.
    segment: text("segment").notNull(),
    value: text("value").notNull(),
    content: jsonb("content").notNull(),
    // The variant's name, so the page can say what's showing.
    label: text("label").notNull(),
    experimentId: text("experiment_id").references(() => experiments.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    uniqueIndex("page_rules_page_audience").on(
      table.pageId,
      table.segment,
      table.value,
    ),
  ],
);
