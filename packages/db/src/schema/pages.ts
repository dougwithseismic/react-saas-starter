import { sql } from "drizzle-orm";
import {
  boolean,
  check,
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

// Pages built in the admin page editor. `content` is the draft admins edit;
// `published` is the copy visitors see, set only by publishing.
export const pages = pgTable("pages", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").default("").notNull(),
  // Craft.js serialized nodes, validated by pageContentSchema.
  content: jsonb("content").$type<Record<string, unknown>>().notNull(),
  published: jsonb("published").$type<{
    title: string;
    description: string;
    content: Record<string, unknown>;
    // The page's own head code, share image and noindex (PRD 80), as
    // published. Left out when unset.
    headCode?: string;
    shareImage?: string;
    noindex?: boolean;
    // Left out of the site's own search (PRD 80, part F); set only then.
    inSiteSearch?: false;
  }>(),
  publishedAt: at("published_at"),
  // Code added to this page's <head> on the live site (PRD 80): the draft,
  // published with the page.
  headCode: text("head_code").default("").notNull(),
  // The page's own share image and whether search engines may list it
  // (PRD 80): drafts, published with the page.
  shareImage: text("share_image").default("").notNull(),
  noindex: boolean("noindex").default(false).notNull(),
  // Whether the site's own search finds it (PRD 80, part F): a draft,
  // published with the page.
  inSiteSearch: boolean("in_site_search").default(true).notNull(),
  // The visitors' password (PRD 80, part C), hashed with Better Auth's
  // scrypt. Not a draft: setting or removing it takes effect at once.
  passwordHash: text("password_hash"),
  // Shown as it is while the site is in coming soon or maintenance mode
  // (PRD 92), like the legal pages. Not a draft: it takes effect at once.
  keepOpen: boolean("keep_open").default(false).notNull(),
  // Who may read the page (PRD 94): null follows its folder; a rule of
  // null opens it to everyone, even inside a locked folder. Not a draft:
  // it takes effect at once, like the password.
  // Part B: `meter` lets a visitor read it with a free read, and `opensAt`
  // opens it to everyone at that moment (early access).
  access: jsonb("access").$type<{
    rule: Record<string, unknown> | null;
    paywall: string | null;
    visible: number;
    meter?: boolean;
    opensAt?: string | null;
  }>(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  // When an agent drafted this page (an article, PRD 59). Cleared once a
  // person edits or publishes it.
  agentDraftedAt: at("agent_drafted_at"),
  // The old site's address an agent imported this page from (PRD 66).
  // Kept after publishing, for the redirect from the old address.
  importedFrom: text("imported_from"),
  createdAt: at("created_at").defaultNow().notNull(),
  // Moves on draft edits only, so publishing does not look like a change.
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// A page's copy in one of the site's other languages (PRD 54), served at
// `/<language>/<slug>`. It mirrors the page's own draft and published
// columns; the address stays the page's, so a rename moves every language.
export const pageTranslations = pgTable(
  "page_translations",
  {
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    // A code from `siteLanguages`, like "fr" or "pt-br".
    language: text("language").notNull(),
    title: text("title").notNull(),
    description: text("description").default("").notNull(),
    content: jsonb("content").$type<Record<string, unknown>>().notNull(),
    published: jsonb("published").$type<{
      title: string;
      description: string;
      content: Record<string, unknown>;
    }>(),
    publishedAt: at("published_at"),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.pageId, table.language] })],
);

// Copy edits an agent proposed for a page (PRD 58), waiting for an admin to
// review them in the editor. `fields` holds each changed field with the text
// the agent read, its new text and whether it was accepted or declined;
// `base_updated_at` is the draft the agent read, moved on by each accept.
export const pageEdits = pgTable(
  "page_edits",
  {
    id: text("id").primaryKey(),
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    // pending, accepted, partial, declined or replaced.
    status: text("status").notNull(),
    note: text("note").notNull(),
    fields: jsonb("fields")
      .$type<
        {
          key: string;
          sectionId: string;
          sectionLabel: string;
          label: string;
          before: string;
          text: string;
          status: "pending" | "accepted" | "declined";
        }[]
      >()
      .notNull(),
    baseUpdatedAt: at("base_updated_at").notNull(),
    // Who the agent acted as.
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    decidedBy: text("decided_by").references(() => user.id, {
      onDelete: "set null",
    }),
    decidedAt: at("decided_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("page_edits_page_status_idx").on(table.pageId, table.status),
    index("page_edits_status_created_idx").on(table.status, table.createdAt),
  ],
);

// Folder passwords (PRD 80, part H). A folder is the start its pages'
// addresses share ("blog" for blog/launch), so the row is keyed by it. Every
// page in the folder, the folder's own page included, asks for it unless it
// has its own password or a deeper folder has one. Hashed with Better Auth's
// scrypt, not a draft, and dropped when the folder has no pages left.
export const pageFolderPasswords = pgTable("page_folder_passwords", {
  folder: text("folder").primaryKey(),
  passwordHash: text("password_hash").notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Folder locks (PRD 94), kept like folder passwords: every page in the
// folder, its own page included, follows the deepest locked folder over it
// unless the page sets its own access. Dropped when the folder has no pages
// left.
export const pageFolderAccess = pgTable("page_folder_access", {
  folder: text("folder").primaryKey(),
  access: jsonb("access")
    .$type<{
      rule: Record<string, unknown> | null;
      paywall: string | null;
      visible: number;
      meter?: boolean;
      opensAt?: string | null;
    }>()
    .notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Pages saved as templates (PRD 80, part H): a page's draft content and the
// settings a new page can share (head code, search switches), never its
// address, password or translations. "New page" starts from one.
export const pageTemplates = pgTable(
  "page_templates",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description").default("").notNull(),
    // Craft.js serialized nodes, as the page's draft had them.
    content: jsonb("content").$type<Record<string, unknown>>().notNull(),
    // Its top-level sections' names when saved, for the picker's preview.
    sections: jsonb("sections").$type<string[]>().notNull(),
    settings: jsonb("settings")
      .$type<{ headCode: string; noindex: boolean; inSiteSearch: boolean }>()
      .notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [index("page_templates_created_idx").on(t.createdAt)],
);

// Every publish of a page (PRD 81, part A): what visitors saw from then on,
// numbered per page. `snapshot` is the published copy as it was; `changes`
// is what moved since the version before, worked out on publish. Restoring
// copies a snapshot into the draft, never straight to live. The last 100 per
// page are kept; the weekly prune drops older ones.
export const pageVersions = pgTable(
  "page_versions",
  {
    id: text("id").primaryKey(),
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    // The page's address when published; restoring leaves the address alone.
    slug: text("slug").notNull(),
    snapshot: jsonb("snapshot")
      .$type<NonNullable<typeof pages.$inferSelect.published>>()
      .notNull(),
    changes: jsonb("changes")
      .$type<{
        added: number;
        changed: number;
        removed: number;
        moved: number;
        fields: string[];
        // The page's first publish, or the live copy from before history.
        first?: true;
        baseline?: true;
      }>()
      .notNull(),
    publishedBy: text("published_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("page_versions_page_number_idx").on(t.pageId, t.number)],
);

// Links that show a page's draft to anyone who has one (PRD 81, part B),
// at /preview/<token>. Only the token's sha256 is kept, so a link can be
// copied once, when it's made. A revoked or expired link answers 410.
// A compare share link (PRD 110, part B) is one too, opening at
// /preview/compare/<token>: it names the two sides of the page it shows
// (compare's side ids), both or neither, and never opens the draft alone.
export const pagePreviewLinks = pgTable(
  "page_preview_links",
  {
    id: text("id").primaryKey(),
    // A page's link, or an email's (PRD 146, part C) by its key: one of the two.
    pageId: text("page_id").references(() => pages.id, {
      onDelete: "cascade",
    }),
    email: text("email"),
    tokenHash: text("token_hash").notNull().unique(),
    compareBefore: text("compare_before"),
    compareAfter: text("compare_after"),
    expiresAt: at("expires_at").notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    revokedAt: at("revoked_at"),
  },
  (t) => [
    index("page_preview_links_page_idx").on(t.pageId),
    index("page_preview_links_email_idx").on(t.email),
    check(
      "page_preview_links_one_place",
      sql`(${t.pageId} is null) <> (${t.email} is null)`,
    ),
    check(
      "page_preview_links_compare_pair",
      sql`(${t.compareBefore} is null) = (${t.compareAfter} is null)`,
    ),
  ],
);

// A page's scheduled publish or unpublish (PRD 81, part B), one of each at
// most. The server runs due ones every minute as the admin who scheduled
// them, then deletes them; a refused one stays, failed, with the reason.
// `attempts` counts runs that hit an error (the database, a bug); after a
// few it fails too, so one bad row can't hold up the rest.
export const pageSchedules = pgTable(
  "page_schedules",
  {
    id: text("id").primaryKey(),
    pageId: text("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    action: text("action", { enum: ["publish", "unpublish"] }).notNull(),
    runAt: at("run_at").notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    failedAt: at("failed_at"),
    failure: text("failure"),
    attempts: integer("attempts").default(0).notNull(),
    // The components (PRD 78) to publish with a scheduled publish, as
    // Publish asks: their ids, chosen when it was scheduled.
    components: jsonb("components").$type<string[]>().default([]).notNull(),
  },
  (t) => [
    uniqueIndex("page_schedules_page_action_idx").on(t.pageId, t.action),
    index("page_schedules_run_at_idx").on(t.runAt),
  ],
);

// Old addresses of published pages (PRD 33). Pointing at the page rather
// than its new slug keeps a page renamed twice reachable from both old
// addresses. `from_path` is the old address, e.g. "/old-pricing".
export const pageRedirects = pgTable("page_redirects", {
  fromPath: text("from_path").primaryKey(),
  pageId: text("page_id")
    .notNull()
    .references(() => pages.id, { onDelete: "cascade" }),
  createdAt: at("created_at").defaultNow().notNull(),
});

// The site's own settings (PRD 33): one row, id "site". Empty strings mean
// "use the default" (the home page's title and description, generated share
// cards, no extra robots lines, no verification tag).
export const siteSettings = pgTable("site_settings", {
  id: text("id").primaryKey(),
  name: text("name").default("").notNull(),
  summary: text("summary").default("").notNull(),
  shareImage: text("share_image").default("").notNull(),
  robots: text("robots").default("").notNull(),
  googleVerification: text("google_verification").default("").notNull(),
  // Localised pages (PRD 54): the language today's addresses are in, and
  // the other languages, each served under its own prefix.
  defaultLanguage: text("default_language").default("en").notNull(),
  languages: jsonb("languages").$type<string[]>().default([]).notNull(),
  // Country targeting (PRD 61): the request header the site's proxy puts
  // the visitor's country in, such as cf-ipcountry. Empty is off.
  countryHeader: text("country_header").default("").notNull(),
  // Custom code (PRD 80) added to every live site page: at the end of
  // <head>, and at the end of <body>. Never on app screens or previews.
  headCode: text("head_code").default("").notNull(),
  bodyEndCode: text("body_end_code").default("").notNull(),
  // The browser tab's icon and the home-screen icon (PRD 80), on the site
  // and the app. Empty is none.
  favicon: text("favicon").default("").notNull(),
  appIcon: text("app_icon").default("").notNull(),
  // Cookie consent (PRD 80, part D): off, a notice, or opt-in, where
  // analytics, tests and custom code wait for the visitor's yes.
  consent: jsonb("consent")
    .$type<{
      mode: "off" | "notice" | "opt-in";
      regional: boolean;
      text: string;
      policyUrl: string;
    }>()
    .default({ mode: "off", regional: false, text: "", policyUrl: "" })
    .notNull(),
  // Response headers (PRD 80, part E) added to the site's pages and files by
  // address: "/*", a section ("/blog/*") or one page.
  headers: jsonb("headers")
    .$type<{ path: string; name: string; value: string }[]>()
    .default([])
    .notNull(),
  // The site's time zone (PRD 88, part B), for overlay rules' dates, days
  // and hours. An IANA name, like Europe/Berlin.
  timeZone: text("time_zone").default("UTC").notNull(),
  // Overlays' site-wide rules (PRD 88, part B): quiet time (off, one per
  // visit, or one every few minutes) and the priority order, by id.
  overlayRules: jsonb("overlay_rules")
    .$type<{
      quiet: "off" | "visit" | "minutes";
      minutes: number;
      order: string[];
    }>()
    .default({ quiet: "off", minutes: 10, order: [] })
    .notNull(),
  // The paywall (PRD 94) every lock without its own uses: its page id.
  // Empty is none, which falls back to the first paywall.
  defaultPaywall: text("default_paywall").default("").notNull(),
  // The design (PRD 155, part C) each source's items without one of their
  // own are drawn with: a page id by source ("event", and "product" and
  // "category", PRD 156). None, or one gone, is the source's first design
  // (the Event page, the Product page, the Category page).
  designDefaults: jsonb("design_defaults")
    .$type<Partial<Record<string, string>>>()
    .default({})
    .notNull(),
  // Free reads (PRD 94, part B): how many locked pages a visitor without
  // access may read a month, on the locks that allow it. 0 is off.
  paywallMeter: jsonb("paywall_meter")
    .$type<{ reads: number }>()
    .default({ reads: 3 })
    .notNull(),
  // Members' home (PRD 101): its address, and where members land after
  // signing in from the site (home, the app, or the page they came from).
  membersHome: jsonb("members_home")
    .$type<{ path: string; landing: "home" | "app" | "back" }>()
    .default({ path: "/home", landing: "home" })
    .notNull(),
  // Ship (PRD 112, part B): publish only a review board approved at the
  // version it's at. Off by default.
  shipRequiresApproval: boolean("ship_requires_approval")
    .default(false)
    .notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// The site's styles (PRD 77, part B): one row, id "site". `draft` is what
// the editor's Styles tab edits and its canvas shows; `published` is what
// visitors get, null until the first publish (the template's own styles).
// Both are a SiteStyles; reading merges in any built-in style a later
// template adds (resolveSiteStyles in site-styles.ts).
export const siteStyles = pgTable("site_styles", {
  id: text("id").primaryKey(),
  draft: jsonb("draft").$type<Record<string, unknown>>().notNull(),
  published: jsonb("published").$type<Record<string, unknown>>(),
  publishedAt: at("published_at"),
  publishedBy: text("published_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Files served at fixed addresses (PRD 80, part E): /ads.txt,
// /.well-known/security.txt and the like, which outside services look for
// there. Text only; the content type comes from the address.
export const siteFiles = pgTable("site_files", {
  path: text("path").primaryKey(),
  content: text("content").notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Redirects admins add (PRD 80), beside renamed pages' own. `from_path` is a
// site path, or a prefix ending in `/*` that matches everything under it;
// `to_path` is a site path (ending in `/*` to carry the rest across) or an
// https address. Hits are counted in memory and written once a minute.
export const siteRedirects = pgTable(
  "site_redirects",
  {
    id: text("id").primaryKey(),
    fromPath: text("from_path").notNull().unique(),
    toPath: text("to_path").notNull(),
    status: integer("status").default(301).notNull(),
    hits: integer("hits").default(0).notNull(),
    lastHitAt: at("last_hit_at"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [index("site_redirects_created_idx").on(t.createdAt)],
);
