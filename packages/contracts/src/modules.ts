import { z } from "zod";

/**
 * Core vs. Optional module manifest (PRD 182).
 *
 * Replaces fragile git cherry-picking with a declarative module registry
 * (Django INSTALLED_APPS / Strapi config/plugins pattern):
 * - Core modules are always enabled (auth, organisations, billing/payments,
 *   email, hooks/outbox, analytics, site foundation, admin shell & security).
 * - Optional domain modules are toggled in one buyer-owned file:
 *   `packages/contracts/src/app/modules.ts`.
 * - Protected buyer zones (`protectedBuyerZones`) are shared with boundary
 *   checks (`pnpm check:boundaries`) and linear upgrades (`pnpm starter:upgrade`).
 */

export const moduleCategories = [
  "core",
  "commerce",
  "creator",
  "growth",
  "content",
  "support",
] as const;
export type ModuleCategory = (typeof moduleCategories)[number];
export const moduleCategorySchema = z.enum(moduleCategories);

export const coreModuleIds = [
  "auth",
  "organizations",
  "billing",
  "email",
  "hooks",
  "analytics",
  "site",
  "admin",
] as const;
export type CoreModuleId = (typeof coreModuleIds)[number];

export const optionalModuleIds = [
  "store",
  "courses",
  "community",
  "events",
  "bookings",
  "newsletter",
  "affiliates",
  "answers",
  "glossary",
  "support",
  "links",
  "experiments",
  "forms",
  "overlays",
  "paywalls",
  "audience",
  "automations",
  "roadmap",
  "credits",
  "reviews",
] as const;
export type OptionalModuleId = (typeof optionalModuleIds)[number];
export const optionalModuleIdSchema = z.enum(optionalModuleIds);

export type ModuleId = CoreModuleId | OptionalModuleId;

export const modulePresetIds = [
  "all",
  "saas",
  "creator",
  "commerce",
  "minimal",
] as const;
export type ModulePresetId = (typeof modulePresetIds)[number];
export const modulePresetIdSchema = z.enum(modulePresetIds);

export type CoreModuleDefinition = {
  readonly id: CoreModuleId;
  readonly label: string;
  readonly category: "core";
  readonly description: string;
};

export type OptionalModuleDefinition = {
  readonly id: OptionalModuleId;
  readonly label: string;
  readonly category: Exclude<ModuleCategory, "core">;
  readonly description: string;
  readonly dependsOn: readonly OptionalModuleId[];
  /** HTTP API prefixes gated with 404 MODULE_DISABLED when disabled. */
  readonly apiPrefixes: readonly string[];
  /** Admin sidebar routes hidden when disabled. */
  readonly adminPaths: readonly string[];
  /** MCP/WebMCP tool name prefixes (or exact names) hidden when disabled. */
  readonly mcpToolPatterns: readonly string[];
  /** TaskScheduler job prefixes skipped when disabled. */
  readonly schedulerPrefixes: readonly string[];
};

export const coreModuleCatalogue: readonly CoreModuleDefinition[] = [
  {
    id: "auth",
    label: "Authentication & SSO",
    category: "core",
    description:
      "Better Auth accounts, passwords, passkeys, magic links, two-factor, OAuth and enterprise SSO.",
  },
  {
    id: "organizations",
    label: "Organisations & API",
    category: "core",
    description:
      "Workspaces, member roles, invitations, customer API keys, self-serve org webhooks and Customer MCP.",
  },
  {
    id: "billing",
    label: "Billing & Payment Providers",
    category: "core",
    description:
      "Plans, entitlements, Stripe, Paddle, Lemon Squeezy, Whop, dunning, retention and gifts.",
  },
  {
    id: "email",
    label: "Transactional Email",
    category: "core",
    description:
      "React Email templates, brand designer and Resend / Amazon SES delivery.",
  },
  {
    id: "hooks",
    label: "Hooks, Jobs & Outbox",
    category: "core",
    description:
      "Transactional event outbox, buyer hooks, guards, cron jobs, /api/app routes and outbound webhooks.",
  },
  {
    id: "analytics",
    label: "Analytics & Tracking",
    category: "core",
    description:
      "First-party event store, revenue reports, dataLayer, Consent Mode v2 and /api/t/* proxy.",
  },
  {
    id: "site",
    label: "Site Builder & SEO",
    category: "core",
    description:
      "Server-rendered pages, Framer-style editor, media library, components, redirects, docs and status page.",
  },
  {
    id: "admin",
    label: "Admin Shell & Security",
    category: "core",
    description:
      "Admin console, passkey step-up, audit log, alerts, feature flags, notifications, health radar and MCP security.",
  },
] as const;

export const optionalModuleCatalogue: readonly OptionalModuleDefinition[] = [
  {
    id: "store",
    label: "Store & Checkout",
    category: "commerce",
    description:
      "Products, variants, categories, cart, checkout, orders, invoices, license keys and product feeds.",
    dependsOn: [],
    apiPrefixes: [
      "/api/store",
      "/api/cart",
      "/api/checkout",
      "/api/orders",
      "/api/licenses",
      "/api/admin/store",
      "/api/admin/orders",
      "/api/admin/licenses",
      "/api/admin/feeds",
      "/api/admin/ads",
    ],
    adminPaths: ["/admin/store"],
    mcpToolPatterns: ["store_", "product_", "order_", "license_", "feed_"],
    schedulerPrefixes: ["store.", "feeds.", "meta.", "ads."],
  },
  {
    id: "courses",
    label: "Courses & Lessons",
    category: "creator",
    description:
      "Modules, lessons, drip schedules, quizzes, cohorts, student analytics and completion certificates.",
    dependsOn: ["store", "paywalls"],
    apiPrefixes: ["/api/courses", "/api/admin/courses"],
    adminPaths: ["/admin/courses"],
    mcpToolPatterns: ["course_", "lesson_"],
    schedulerPrefixes: ["courses."],
  },
  {
    id: "community",
    label: "Community & Messages",
    category: "creator",
    description:
      "Member spaces, posts, threaded chat, direct messages, reactions, profiles and comment moderation.",
    dependsOn: [],
    apiPrefixes: [
      "/api/community",
      "/api/messages",
      "/api/comments",
      "/api/admin/community",
      "/api/admin/comments",
    ],
    adminPaths: ["/admin/community", "/admin/comments"],
    mcpToolPatterns: ["community_", "comment_"],
    schedulerPrefixes: ["community.", "messages."],
  },
  {
    id: "events",
    label: "Events & Tickets",
    category: "creator",
    description:
      "Public and member events, RSVPs, waitlists, paid tickets, door sales and live rooms.",
    dependsOn: ["store"],
    apiPrefixes: ["/api/events", "/api/admin/events", "/api/door"],
    adminPaths: ["/admin/events"],
    mcpToolPatterns: ["event_"],
    schedulerPrefixes: ["events."],
  },
  {
    id: "bookings",
    label: "1:1 Bookings & Packages",
    category: "commerce",
    description:
      "Availability schedules, booking types, session packages, calendar sync and paid bookings.",
    dependsOn: ["store"],
    apiPrefixes: ["/api/bookings", "/api/admin/bookings"],
    adminPaths: ["/admin/bookings"],
    mcpToolPatterns: ["booking_"],
    schedulerPrefixes: ["bookings."],
  },
  {
    id: "newsletter",
    label: "Newsletter & Podcasts",
    category: "creator",
    description:
      "Published posts, email campaigns, paid breaks, polls, recommendations and podcast feeds.",
    dependsOn: ["audience"],
    apiPrefixes: [
      "/api/newsletter",
      "/api/podcasts",
      "/api/polls",
      "/api/admin/newsletter",
      "/api/admin/campaigns",
      "/api/admin/podcasts",
    ],
    adminPaths: ["/admin/newsletter"],
    mcpToolPatterns: ["newsletter_", "campaign_"],
    schedulerPrefixes: ["newsletter."],
  },
  {
    id: "affiliates",
    label: "Affiliate Program",
    category: "growth",
    description:
      "Partner applications, referral links, groups, invoice commissions, statements and payouts.",
    dependsOn: [],
    apiPrefixes: ["/api/affiliates", "/api/admin/affiliates"],
    adminPaths: ["/admin/affiliates"],
    mcpToolPatterns: ["affiliate_"],
    schedulerPrefixes: ["affiliates."],
  },
  {
    id: "answers",
    label: "Answers Library",
    category: "content",
    description:
      "SEO question-and-answer pages by topic and author, search, RSS and structured data.",
    dependsOn: [],
    apiPrefixes: ["/api/answers", "/api/admin/answers"],
    adminPaths: ["/admin/answers"],
    mcpToolPatterns: [
      "list_answers",
      "get_answer",
      "create_answer",
      "update_answer",
      "publish_answer",
      "set_answer_access",
      "answer_",
    ],
    schedulerPrefixes: ["answers."],
  },
  {
    id: "glossary",
    label: "Glossary",
    category: "content",
    description:
      "A–Z term index, term pages, hover definitions and automatic inline term linking.",
    dependsOn: [],
    apiPrefixes: ["/api/glossary", "/api/admin/glossary"],
    adminPaths: ["/admin/glossary"],
    mcpToolPatterns: ["glossary_"],
    schedulerPrefixes: ["glossary."],
  },
  {
    id: "support",
    label: "Support Chat & Inbox",
    category: "support",
    description:
      "Site and in-app chat widget, support inbox, team routing, private notes and AI drafting.",
    dependsOn: [],
    apiPrefixes: ["/api/support", "/api/admin/support"],
    adminPaths: ["/admin/support"],
    mcpToolPatterns: ["support_"],
    schedulerPrefixes: ["support."],
  },
  {
    id: "links",
    label: "Short Links & QR Codes",
    category: "growth",
    description:
      "Dynamic /go/<key> links, QR print sheets, scheduled swaps, custom short domains and attribution.",
    dependsOn: [],
    apiPrefixes: ["/api/links", "/api/admin/links"],
    adminPaths: ["/admin/links"],
    mcpToolPatterns: [
      "list_links",
      "create_link",
      "swap_link",
      "get_link",
      "link_",
    ],
    schedulerPrefixes: ["links."],
  },
  {
    id: "experiments",
    label: "A/B & Bandit Experiments",
    category: "growth",
    description:
      "Visual split and multi-armed bandit tests on pages and sections with revenue goals.",
    dependsOn: [],
    apiPrefixes: ["/api/experiments", "/api/admin/experiments"],
    adminPaths: ["/admin/experiments"],
    mcpToolPatterns: [
      "list_experiments",
      "get_experiment",
      "create_experiment",
      "experiment_",
    ],
    schedulerPrefixes: ["experiments."],
  },
  {
    id: "forms",
    label: "Forms & Quizzes",
    category: "growth",
    description:
      "Multi-step forms, scoring quizzes, file uploads, webhook destinations and submission inbox.",
    dependsOn: [],
    apiPrefixes: ["/api/forms", "/api/admin/forms"],
    adminPaths: ["/admin/forms"],
    mcpToolPatterns: ["list_forms", "get_form", "create_form", "form_"],
    schedulerPrefixes: ["forms."],
  },
  {
    id: "overlays",
    label: "Overlays & Popups",
    category: "growth",
    description:
      "Announcement bars, slide-ins and exit-intent popups with targeting and frequency caps.",
    dependsOn: [],
    apiPrefixes: ["/api/overlays", "/api/admin/overlays"],
    adminPaths: ["/admin/overlays"],
    mcpToolPatterns: ["overlay_"],
    schedulerPrefixes: ["overlays."],
  },
  {
    id: "paywalls",
    label: "Paywalls & Members-Only",
    category: "creator",
    description:
      "Plan-gated pages, free monthly reads, email gates and paywall conversion reporting.",
    dependsOn: [],
    apiPrefixes: ["/api/paywalls", "/api/admin/paywalls"],
    adminPaths: ["/admin/paywalls"],
    mcpToolPatterns: ["paywall_", "set_page_access", "set_free_reads"],
    schedulerPrefixes: ["paywalls."],
  },
  {
    id: "audience",
    label: "Audience & Enquiries",
    category: "growth",
    description:
      "Double opt-in email subscribers, contact form enquiries and gated downloads.",
    dependsOn: [],
    apiPrefixes: ["/api/audience", "/api/admin/audience"],
    adminPaths: ["/admin/audience"],
    mcpToolPatterns: ["audience_"],
    schedulerPrefixes: ["audience."],
  },
  {
    id: "automations",
    label: "Automations & Reports",
    category: "growth",
    description:
      "Lifecycle email/tag journeys, weekly digest reports, publish alerts and site audits.",
    dependsOn: [],
    apiPrefixes: ["/api/admin/automations"],
    adminPaths: ["/admin/automations"],
    mcpToolPatterns: ["automation_"],
    schedulerPrefixes: ["automations."],
  },
  {
    id: "roadmap",
    label: "Public Roadmap & Voting",
    category: "growth",
    description:
      "Public feature board, member submissions, upvotes and MRR-weighted prioritisation.",
    dependsOn: [],
    apiPrefixes: ["/api/roadmap", "/api/admin/roadmap"],
    adminPaths: ["/admin/roadmap"],
    mcpToolPatterns: ["roadmap_"],
    schedulerPrefixes: ["roadmap."],
  },
  {
    id: "credits",
    label: "Credit Wallet & Top-Ups",
    category: "commerce",
    description:
      "Double-entry atomic credit ledger, monthly plan grants and prepaid top-up packs.",
    dependsOn: [],
    apiPrefixes: ["/api/credits", "/api/admin/credits"],
    adminPaths: ["/admin/credits"],
    mcpToolPatterns: ["credit_"],
    schedulerPrefixes: ["credits."],
  },
  {
    id: "reviews",
    label: "Verified Reviews",
    category: "commerce",
    description:
      "Verified buyer, student and member reviews with structured data and moderation.",
    dependsOn: ["store"],
    apiPrefixes: ["/api/reviews", "/api/admin/reviews"],
    adminPaths: ["/admin/reviews"],
    mcpToolPatterns: ["review_"],
    schedulerPrefixes: ["reviews."],
  },
] as const;

export const modulePresets: Record<
  ModulePresetId,
  {
    readonly label: string;
    readonly description: string;
    readonly modules: readonly OptionalModuleId[];
  }
> = {
  all: {
    label: "All modules",
    description:
      "Every optional module enabled (default for the starter showcase and full-stack deployments).",
    modules: [...optionalModuleIds],
  },
  saas: {
    label: "B2B SaaS",
    description:
      "Core platform plus forms, experiments, support, public roadmap, credit wallet, automations, links, affiliates and audience.",
    modules: [
      "forms",
      "experiments",
      "support",
      "roadmap",
      "credits",
      "automations",
      "links",
      "affiliates",
      "audience",
    ],
  },
  creator: {
    label: "Creator platform",
    description:
      "Core platform plus store, courses, community, events, bookings, newsletter, paywalls, audience, reviews, forms, links, affiliates and automations.",
    modules: [
      "store",
      "courses",
      "community",
      "events",
      "bookings",
      "newsletter",
      "audience",
      "paywalls",
      "reviews",
      "forms",
      "links",
      "affiliates",
      "automations",
    ],
  },
  commerce: {
    label: "Digital commerce",
    description:
      "Core platform plus store, reviews, affiliates, forms, overlays, audience, automations, links, support and experiments.",
    modules: [
      "store",
      "reviews",
      "affiliates",
      "forms",
      "overlays",
      "audience",
      "automations",
      "links",
      "support",
      "experiments",
    ],
  },
  minimal: {
    label: "Minimal core",
    description:
      "Only the core platform (auth, organisations, billing, email, hooks, analytics, site foundation and admin shell).",
    modules: [],
  },
};

export type ModulesConfigInput = {
  /** Base preset of optional modules. Defaults to `"all"`. */
  preset?: ModulePresetId;
  /** Per-module overrides on top of the preset (`true` to enable, `false` to disable). */
  modules?: Partial<Record<OptionalModuleId, boolean>>;
};

export type ModuleEnabledReason =
  | "core"
  | "preset"
  | "explicit"
  | "dependency"
  | "disabled";

export type ResolvedOptionalModule = {
  id: OptionalModuleId;
  label: string;
  category: Exclude<ModuleCategory, "core">;
  description: string;
  enabled: boolean;
  reason: Exclude<ModuleEnabledReason, "core">;
  requiredBy: OptionalModuleId[];
  dependsOn: readonly OptionalModuleId[];
  apiPrefixes: readonly string[];
  adminPaths: readonly string[];
};

export type ResolvedPlatformModules = {
  preset: ModulePresetId;
  enabled: ReadonlySet<OptionalModuleId>;
  optional: readonly ResolvedOptionalModule[];
};

const optionalById = new Map<OptionalModuleId, OptionalModuleDefinition>(
  optionalModuleCatalogue.map((mod) => [mod.id, mod]),
);

/**
 * Resolves a buyer's module configuration (`preset` + per-module overrides)
 * into a deterministic set of active optional modules, validating dependency
 * constraints and computing transitive prerequisites.
 */
export function resolveModules(
  input: ModulesConfigInput = {},
): ResolvedPlatformModules {
  const preset: ModulePresetId = input.preset ?? "all";
  if (!(preset in modulePresets)) {
    throw new Error(
      `Unknown module preset "${String(preset)}". Use one of: ${modulePresetIds.join(", ")}.`,
    );
  }
  const overrides = input.modules ?? {};
  for (const key of Object.keys(overrides)) {
    if (!optionalById.has(key as OptionalModuleId)) {
      throw new Error(
        `Unknown optional module "${key}" in defineModules(). Use one of: ${optionalModuleIds.join(", ")}.`,
      );
    }
  }

  const presetSet = new Set<OptionalModuleId>(modulePresets[preset].modules);
  const enabled = new Set<OptionalModuleId>();
  const reason = new Map<
    OptionalModuleId,
    Exclude<ModuleEnabledReason, "core">
  >();
  const requiredBy = new Map<OptionalModuleId, Set<OptionalModuleId>>();

  for (const mod of optionalModuleCatalogue) {
    const override = overrides[mod.id];
    if (override === true) {
      enabled.add(mod.id);
      reason.set(mod.id, "explicit");
    } else if (override === false) {
      reason.set(mod.id, "disabled");
    } else if (presetSet.has(mod.id)) {
      enabled.add(mod.id);
      reason.set(mod.id, "preset");
    } else {
      reason.set(mod.id, "disabled");
    }
  }

  // Transitive dependency resolution: any enabled module pulls in its prerequisites.
  const queue = [...enabled];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;
    const def = optionalById.get(current);
    if (!def) continue;
    for (const dep of def.dependsOn) {
      if (overrides[dep] === false) {
        const currentExplicit = overrides[current] === true;
        if (currentExplicit) {
          throw new Error(
            `Module conflict: "${current}" is enabled but requires "${dep}", which is explicitly disabled.`,
          );
        }
        // When a preset module's dependency was explicitly disabled by the buyer,
        // disable the dependent preset module rather than overriding the buyer's false.
        enabled.delete(current);
        reason.set(current, "disabled");
        break;
      }
      let holders = requiredBy.get(dep);
      if (!holders) {
        holders = new Set();
        requiredBy.set(dep, holders);
      }
      holders.add(current);
      if (!enabled.has(dep)) {
        enabled.add(dep);
        reason.set(dep, "dependency");
        queue.push(dep);
      }
    }
  }

  // Clean up any requiredBy references from modules that were disabled above.
  for (const [dep, holders] of requiredBy) {
    for (const holder of [...holders]) {
      if (!enabled.has(holder)) holders.delete(holder);
    }
    if (holders.size === 0 && reason.get(dep) === "dependency") {
      enabled.delete(dep);
      reason.set(dep, "disabled");
    }
  }

  const optional: ResolvedOptionalModule[] = optionalModuleCatalogue.map(
    (mod) => ({
      id: mod.id,
      label: mod.label,
      category: mod.category,
      description: mod.description,
      enabled: enabled.has(mod.id),
      reason: enabled.has(mod.id)
        ? (reason.get(mod.id) ?? "preset")
        : "disabled",
      requiredBy: [...(requiredBy.get(mod.id) ?? [])].sort(),
      dependsOn: mod.dependsOn,
      apiPrefixes: mod.apiPrefixes,
      adminPaths: mod.adminPaths,
    }),
  );

  return { preset, enabled, optional };
}

/** Buyer-facing helper exported for `packages/contracts/src/app/modules.ts`. */
export function defineModules(
  input: ModulesConfigInput = {},
): ResolvedPlatformModules {
  return resolveModules(input);
}

export function isModuleEnabled(
  manifest: Pick<ResolvedPlatformModules, "enabled">,
  id: ModuleId,
): boolean {
  if ((coreModuleIds as readonly string[]).includes(id)) return true;
  return manifest.enabled.has(id as OptionalModuleId);
}

/** Matches an HTTP pathname to its owning optional module (or null for Core). */
export function moduleForApiPath(pathname: string): OptionalModuleId | null {
  for (const mod of optionalModuleCatalogue) {
    for (const prefix of mod.apiPrefixes) {
      if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
        return mod.id;
      }
    }
  }
  return null;
}

/** Matches an admin sidebar/screen pathname to its owning optional module (or null for Core). */
export function moduleForAdminPath(pathname: string): OptionalModuleId | null {
  for (const mod of optionalModuleCatalogue) {
    for (const prefix of mod.adminPaths) {
      if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
        return mod.id;
      }
    }
  }
  return null;
}

/** Matches an MCP/WebMCP tool name to its owning optional module (or null for Core or buyer app_* tools). */
export function moduleForToolName(toolName: string): OptionalModuleId | null {
  if (toolName.startsWith("app_")) return null;
  for (const mod of optionalModuleCatalogue) {
    for (const pattern of mod.mcpToolPatterns) {
      if (pattern.endsWith("_")) {
        if (toolName.startsWith(pattern)) return mod.id;
      } else if (toolName === pattern) {
        return mod.id;
      }
    }
  }
  return null;
}

/** Matches a TaskScheduler worker name to its owning optional module (or null for Core). */
export function moduleForTaskName(taskName: string): OptionalModuleId | null {
  for (const mod of optionalModuleCatalogue) {
    for (const prefix of mod.schedulerPrefixes) {
      if (taskName.startsWith(prefix)) return mod.id;
    }
  }
  return null;
}

/**
 * Canonical list of buyer-owned protected zones. Upstream upgrades never
 * overwrite files inside these paths, and `pnpm check:boundaries` enforces
 * clean isolation across them.
 */
export const protectedBuyerZones = [
  {
    id: "modules",
    path: "packages/contracts/src/app/modules.ts",
    kind: "file",
    purpose:
      "Declarative module preset and per-module toggles (defineModules).",
  },
  {
    id: "blocks-contract",
    path: "packages/contracts/src/app/blocks.ts",
    kind: "file",
    purpose: "Custom page-editor block prop schemas (defineAppBlock).",
  },
  {
    id: "app-schema",
    path: "packages/db/src/schema/app/",
    kind: "dir",
    purpose:
      "Buyer custom database tables in the isolated PostgreSQL `app` schema.",
  },
  {
    id: "app-migrations",
    path: "packages/db/drizzle-app/",
    kind: "dir",
    purpose:
      "Independent Drizzle SQL migrations tracked in `drizzle.__app_migrations`.",
  },
  {
    id: "server-app",
    path: "apps/server/src/app/",
    kind: "dir",
    purpose:
      "Buyer hooks, guards, cron jobs, /api/app routes, MCP tools and analytics filters (defineApp).",
  },
  {
    id: "web-blocks",
    path: "apps/web/src/app/blocks.tsx",
    kind: "file",
    purpose: "React views for custom page-editor blocks.",
  },
  {
    id: "web-extensions",
    path: "apps/web/src/app/extensions.tsx",
    kind: "file",
    purpose:
      "Custom Admin (/admin/app/*) and member (/app/*) pages registered via defineWebApp.",
  },
] as const;

// ---------------------------------------------------------------------------
// API DTO schemas
// ---------------------------------------------------------------------------

export const publicPlatformModulesSchema = z.object({
  preset: modulePresetIdSchema,
  enabled: z.array(optionalModuleIdSchema),
  disabled: z.array(optionalModuleIdSchema),
});
export type PublicPlatformModules = z.infer<typeof publicPlatformModulesSchema>;

export const platformModuleSummarySchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum(["core", "optional"]),
  category: moduleCategorySchema,
  description: z.string(),
  enabled: z.boolean(),
  reason: z.enum(["core", "preset", "explicit", "dependency", "disabled"]),
  dependsOn: z.array(z.string()),
  requiredBy: z.array(z.string()),
  apiPrefixes: z.array(z.string()),
  adminPaths: z.array(z.string()),
});
export type PlatformModuleSummary = z.infer<typeof platformModuleSummarySchema>;

export const appTableSummarySchema = z.object({
  name: z.string(),
  schema: z.string(),
  columns: z.array(z.string()),
});
export type AppTableSummary = z.infer<typeof appTableSummarySchema>;

export const protectedZoneSummarySchema = z.object({
  id: z.string(),
  path: z.string(),
  kind: z.enum(["file", "dir"]),
  purpose: z.string(),
});
export type ProtectedZoneSummary = z.infer<typeof protectedZoneSummarySchema>;

export const adminPlatformOverviewSchema = z.object({
  preset: modulePresetIdSchema,
  presetLabel: z.string(),
  presetDescription: z.string(),
  coreCount: z.number().int().nonnegative(),
  optionalTotal: z.number().int().nonnegative(),
  optionalEnabled: z.number().int().nonnegative(),
  modules: z.array(platformModuleSummarySchema),
  appTables: z.array(appTableSummarySchema),
  protectedZones: z.array(protectedZoneSummarySchema),
  release: z
    .object({
      version: z.string().nullable(),
      base: z.string().nullable(),
      upgradedAt: z.string().nullable(),
    })
    .nullable(),
});
export type AdminPlatformOverview = z.infer<typeof adminPlatformOverviewSchema>;
