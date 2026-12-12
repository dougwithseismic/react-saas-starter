/*
 * Declarative API reference registry for highlighted code blocks.
 *
 * Keeps code hover cards lightweight (no browser TypeScript compiler or WASM
 * highlighter) while giving readers IDE-like documentation on hover/focus.
 * App lifecycle events are derived straight from `@repo/contracts` (`appEvents`)
 * so every event's hover card stays in sync with the contract automatically.
 */
import { appEvents } from "@repo/contracts";

export type CodeApiRefKind =
  | "function"
  | "type"
  | "method"
  | "property"
  | "middleware"
  | "event"
  | "module"
  | "feature"
  | "cli"
  | "header";

export type CodeApiRef = {
  /** Monospace heading shown at the top of the hover card. */
  title: string;
  /** Category pill shown next to the heading. */
  kind: CodeApiRefKind;
  /** Optional concise TypeScript signature. */
  signature?: string;
  /** Plain-English explanation of what the symbol does. */
  summary: string;
  /** Optional internal docs path to jump to. */
  href?: string;
  /** Optional link text (defaults to "Read docs"). */
  hrefLabel?: string;
};

const staticApiRefs: Record<string, CodeApiRef> = {
  /* Modules ------------------------------------------------------------ */
  "../modules/hooks/index.js": {
    title: "../modules/hooks/index.js",
    kind: "module",
    summary:
      "The typed authoring entry for your business code — exports defineApp, Hook, Guard, Job, appRoute, defineTool, middleware, and in-memory test helpers.",
    href: "/docs/hooks",
    hrefLabel: "Hooks guide",
  },
  "@repo/contracts": {
    title: "@repo/contracts",
    kind: "module",
    summary:
      "Shared Zod schemas, DTOs, plans, entitlements, feature flags, and event definitions imported by both the server and web app.",
    href: "/docs/hooks",
  },
  "@repo/db": {
    title: "@repo/db",
    kind: "module",
    summary:
      "Drizzle ORM client, Postgres table schema, migrations, and query helpers (`eq`, `and`, `desc`, `count`, `gte`, `schema`).",
  },
  "@repo/ui": {
    title: "@repo/ui",
    kind: "module",
    summary:
      "Shared UI primitives (`Button`, `DataTable`, `Combobox`, `Dialog`, `Tabs`) separated from feature behavior and styled with theme tokens.",
  },
  zod: {
    title: "zod",
    kind: "module",
    summary:
      "Schema validation library used across contracts, `/api/app` OpenAPI routes, MCP agent tools, and custom page-editor blocks.",
  },

  /* defineApp & authoring primitives ----------------------------------- */
  defineApp: {
    title: "defineApp",
    kind: "function",
    signature: "(config: AppDefinition) => VerifiedApp",
    summary:
      "Registers your hooks, guards, cron jobs, `/api/app` routes, MCP agent tools, and analytics filters in `apps/server/src/app/index.ts`. Validated once at server startup.",
    href: "/docs/hooks#write-your-first-hook",
    hrefLabel: "Write a hook",
  },
  Hook: {
    title: "Hook<EventName>",
    kind: "type",
    signature: "(payload: AppEventPayload<N>, ctx: HookContext<N>) => unknown",
    summary:
      "Typed background handler for an app event. The event name autocompletes and types the payload automatically. Retried up to 8 times over ~24 hours if it throws.",
    href: "/docs/hooks#write-your-first-hook",
    hrefLabel: "Hook lifecycle",
  },
  Guard: {
    title: "Guard<GuardName>",
    kind: "type",
    signature:
      "(input: GuardInput[G], ctx: GuardContext) => GuardResult | Promise<GuardResult>",
    summary:
      "Synchronous gate that runs before sign-up or organisation creation. Return `{ allow: true }` or `{ allow: false, message }` within 5 seconds.",
    href: "/docs/hooks#guards-say-no-before-it-happens",
    hrefLabel: "Guards",
  },
  Job: {
    title: "Job",
    kind: "type",
    signature:
      "{ cron: string; timeZone?: string; timeoutMs?: number; run: (ctx: JobContext) => unknown }",
    summary:
      "Scheduled background task on a five-field cron expression. Runs once per due time across all server instances with advisory locking and full run history.",
    href: "/docs/hooks#jobs-run-your-code-on-a-schedule",
    hrefLabel: "Scheduled jobs",
  },
  AppRoutes: {
    title: "AppRoutes",
    kind: "type",
    signature: "(routes: OpenAPIHono<AppEnv>) => unknown",
    summary:
      "Registers custom OpenAPI endpoints mounted under `/api/app`. Appears automatically in the Scalar API reference under App.",
    href: "/docs/hooks#routes-your-own-api",
    hrefLabel: "App routes",
  },
  appRoute: {
    title: "appRoute",
    kind: "function",
    signature: "createRoute({ method, path, middleware, request, responses })",
    summary:
      "Defines a typed OpenAPI route with Zod request/response schemas and server-side auth, entitlement, flag, and rate-limit middleware.",
    href: "/docs/hooks#routes-your-own-api",
    hrefLabel: "App routes",
  },
  "routes.openapi": {
    title: "routes.openapi",
    kind: "method",
    signature: "(route: RouteConfig, handler: (c) => Response) => OpenAPIHono",
    summary:
      "Attaches a validated handler to an OpenAPI route definition. Input is parsed before your handler runs and `c.req.valid(...)` is fully typed.",
    href: "/docs/hooks#routes-your-own-api",
  },
  json: {
    title: "json",
    kind: "function",
    signature: "<T extends ZodType>(schema: T) => OpenApiJsonContent<T>",
    summary:
      "Shorthand for `{ 'application/json': { schema } }` inside `appRoute` request bodies and response definitions.",
  },
  defineTool: {
    title: "defineTool",
    kind: "function",
    signature: "(config: AppToolConfig<Input>) => AppTool",
    summary:
      "Defines a custom AI agent tool exposed over MCP and WebMCP beside the starter's built-in tools. Name must start with `app_` and inputs are validated with Zod.",
    href: "/docs/hooks#tools-your-own-tools-for-ai-agents",
    hrefLabel: "Agent tools",
  },
  ToolError: {
    title: "ToolError",
    kind: "function",
    signature:
      "new ToolError(code: 'INVALID_INPUT' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT', message: string)",
    summary:
      "Returns a structured, safe error message to the calling AI agent. Any other thrown error is masked as 'The tool could not complete' and logged on the server.",
    href: "/docs/hooks#tools-your-own-tools-for-ai-agents",
  },
  defineAppBlock: {
    title: "defineAppBlock",
    kind: "function",
    signature: "(config: { name, title, description, props, example })",
    summary:
      "Declares a custom React block for the Framer-style page editor in `packages/contracts/src/app/blocks.ts`. Generates the Style panel from its Zod schema.",
    href: "/docs/hooks#blocks-your-own-blocks-for-the-page-editor",
    hrefLabel: "Custom blocks",
  },
  AppBlockViews: {
    title: "AppBlockViews",
    kind: "type",
    summary:
      "Type-safe map of every `defineAppBlock` name in `appBlocks` to its React view component in `apps/web/src/app/blocks.tsx`. Missing views fail `pnpm check-types`.",
    href: "/docs/hooks#blocks-your-own-blocks-for-the-page-editor",
  },
  PostHogEvent: {
    title: "PostHogEvent",
    kind: "type",
    summary:
      "Structured analytics event passed to `analytics.beforeSend` before forwarding MCP tool analytics to PostHog. Return the event or `null` to drop it.",
    href: "/docs/hooks#what-goes-to-posthog",
  },
  beforeSend: {
    title: "analytics.beforeSend",
    kind: "method",
    signature: "(event: PostHogEvent) => PostHogEvent | null | Promise<...>",
    summary:
      "Inspect, redact, or drop MCP analytics events before they leave for PostHog. Has a 50 ms budget and never slows down the tool call itself.",
    href: "/docs/hooks#what-goes-to-posthog",
  },
  fireAppEvent: {
    title: "fireAppEvent",
    kind: "function",
    signature:
      "(app, eventName, payload, options?: { db? }) => Promise<Result>",
    summary:
      "In-memory test helper that runs registered hooks for an event without starting a server and captures every email, analytics event, and result.",
    href: "/docs/hooks#try-it-on-your-machine",
    hrefLabel: "Testing hooks",
  },
  callAppTool: {
    title: "callAppTool",
    kind: "function",
    signature:
      "(app, toolName, input, options?: { user?, organizationId?, db? })",
    summary:
      "In-memory test helper that invokes one of your `defineTool` agent tools with full audience, role, schema, and entitlement checks.",
    href: "/docs/hooks#try-it-on-your-machine",
    hrefLabel: "Testing tools",
  },

  /* Hook / Job / Tool context (`ctx.*`) -------------------------------- */
  "ctx.db": {
    title: "ctx.db",
    kind: "property",
    signature: "Database (Drizzle ORM)",
    summary:
      "The server's Drizzle Postgres instance for reading and writing your own tables alongside the starter's schema.",
  },
  "ctx.logger": {
    title: "ctx.logger",
    kind: "property",
    signature: "{ debug, info, warn, error }",
    summary:
      "Structured Pino logger pre-tagged with the hook, job, guard, or tool name and the active event or run ID.",
  },
  "ctx.email.send": {
    title: "ctx.email.send",
    kind: "method",
    signature:
      "(template: EmailKind, to: string, data?: HookEmailData) => Promise<void>",
    summary:
      "Sends one of the repo's React Email templates (`'notice'`, `'order'`, etc.) with type-checked fields. Deduplicated across retries unless the event is replayed.",
    href: "/docs/hooks#what-a-hook-gets",
  },
  "ctx.track": {
    title: "ctx.track",
    kind: "method",
    signature:
      "(event: string, properties?: Record<string, unknown>, userId?: string | null) => void",
    summary:
      "Records a first-party analytics event into Postgres (and PostHog when configured). Accepts scalar properties.",
  },
  "ctx.notify": {
    title: "ctx.notify",
    kind: "method",
    signature: "(input: CreateNotificationInput) => Promise<NotifyResult>",
    summary:
      "Delivers an in-app bell notification (pushed live over SSE) and optional email fallback while respecting the recipient's per-category notification preferences.",
    href: "/docs/hooks#what-a-hook-gets",
  },
  "ctx.credits": {
    title: "ctx.credits",
    kind: "property",
    signature: "{ balance, spend, grant, refund }",
    summary:
      "Atomic prepaid credit wallet client backed by row-locked Postgres transactions (`credit_balances` & `credit_ledger`). Available on hooks, jobs, and agent tools.",
    href: "/docs/hooks#what-a-hook-gets",
  },
  "ctx.credits.spend": {
    title: "ctx.credits.spend",
    kind: "method",
    signature:
      "({ organizationId, amount, reason, idempotencyKey? }) => Promise<{ balance, entry, deduplicated }>",
    summary:
      "Atomically deducts `amount` credits from an organisation's wallet with `SELECT ... FOR UPDATE`. Deduplicates repeated idempotency keys and throws 402 `INSUFFICIENT_CREDITS` when balance is too low.",
    href: "/docs/hooks#what-a-hook-gets",
  },
  "ctx.entitlements": {
    title: "ctx.entitlements",
    kind: "method",
    signature: "(organizationId: string) => Promise<Entitlements>",
    summary:
      "Reads an organisation's active plan features, seat limits, and API call allowances straight from server-side billing state.",
  },
  "ctx.event": {
    title: "ctx.event",
    kind: "property",
    signature: "{ id, name, occurredAt, attempt, test, replay }",
    summary:
      "Delivery metadata for the current hook run. Use `ctx.event.id` as an idempotency key so retries never duplicate side effects.",
  },
  "ctx.event.id": {
    title: "ctx.event.id",
    kind: "property",
    signature: "string",
    summary:
      "Stable UUID for the outbox event — identical across every retry attempt. Pass it as an idempotency key to downstream APIs.",
  },
  "ctx.signal": {
    title: "ctx.signal",
    kind: "property",
    signature: "AbortSignal",
    summary:
      "Aborts when the hook, job, guard, or tool hits its time limit (or during graceful server shutdown). Pass it to `fetch(..., { signal: ctx.signal })`.",
  },
  "ctx.job": {
    title: "ctx.job",
    kind: "property",
    signature: "{ name: string; runId: string; dueAt: Date; manual: boolean }",
    summary:
      "Metadata for the current cron job execution, including its scheduled `dueAt` timestamp and whether an admin triggered it via Run now.",
  },
  "ctx.job.dueAt": {
    title: "ctx.job.dueAt",
    kind: "property",
    signature: "Date",
    summary:
      "The exact scheduled time this cron run was due for — use it instead of `new Date()` to compute deterministic reporting windows.",
  },
  "ctx.user": {
    title: "ctx.user",
    kind: "property",
    signature: "Session['user'] | null",
    summary:
      "The authenticated user invoking the agent tool, including their app-wide `role`. Null only for `public` tools called while signed out.",
  },
  "ctx.organizationId": {
    title: "ctx.organizationId",
    kind: "property",
    signature: "string | null",
    summary:
      "The caller's active organisation (verified for membership), or their first organisation when calling with a personal access token.",
  },
  "ctx.requireEntitlement": {
    title: "ctx.requireEntitlement",
    kind: "method",
    signature:
      "(feature: Feature) => Promise<{ organizationId, entitlements }>",
    summary:
      "Asserts the caller's organisation plan includes `feature` inside an agent tool, throwing a structured `FORBIDDEN` tool error otherwise.",
  },

  /* Route middleware & Hono request/context helpers -------------------- */
  requireUser: {
    title: "requireUser",
    kind: "middleware",
    summary:
      "Requires a signed-in session cookie (returns 401 when signed out) and populates `c.var.user` and `c.var.session`.",
    href: "/docs/hooks#routes-your-own-api",
  },
  requireAdmin: {
    title: "requireAdmin",
    kind: "middleware",
    summary:
      "Requires an admin or viewer role (viewers are read-only). Writes also enforce recent passkey step-up and append to the audit log.",
    href: "/docs/hooks#routes-your-own-api",
  },
  requireEntitlement: {
    title: "requireEntitlement",
    kind: "middleware",
    signature: "(feature: Feature) => MiddlewareHandler",
    summary:
      "Authenticates via session cookie or organisation API key (`Bearer org_live_...`), checks the organisation's plan includes `feature`, and returns 403 `UPGRADE_REQUIRED` otherwise.",
    href: "/docs/hooks#routes-your-own-api",
  },
  meterUsage: {
    title: "meterUsage",
    kind: "middleware",
    signature: "(metric: 'apiCalls') => MiddlewareHandler",
    summary:
      "Counts each call against the organisation's monthly allowance (shown on Billing), returning 402 past the hard cap on fixed tiers or reporting overage to Stripe on Team.",
    href: "/docs/hooks#routes-your-own-api",
  },
  requireCredits: {
    title: "requireCredits",
    kind: "middleware",
    signature: "(amount: number, reason: string) => MiddlewareHandler",
    summary:
      "Atomically deducts `amount` credits from the caller's active organisation before running the route handler, answering `402 INSUFFICIENT_CREDITS` when balance is too low.",
    href: "/docs/hooks#routes-your-own-api",
  },
  spendCredits: {
    title: "spendCredits",
    kind: "function",
    signature:
      "(c: Context, { amount, reason, organizationId?, idempotencyKey? }) => Promise<CreditMutationResult>",
    summary:
      "Deducts a dynamic number of credits inside any `/api/app/*` handler with row-locked Postgres atomicity and optional idempotency deduplication.",
    href: "/docs/hooks#routes-your-own-api",
  },
  requireFlag: {
    title: "requireFlag",
    kind: "middleware",
    signature: "(key: string) => MiddlewareHandler",
    summary:
      "Evaluates a runtime feature flag for the active user, organisation, and plan tier; returns 404 when disabled so unfinished features stay safely gated.",
    href: "/docs/hooks#routes-your-own-api",
  },
  isFlagEnabled: {
    title: "isFlagEnabled",
    kind: "function",
    signature: "(c: Context, key: string) => Promise<boolean>",
    summary:
      "Evaluates a runtime feature flag inline inside any route handler using the request's user ID, organisation ID, and plan tier.",
  },
  useFlag: {
    title: "useFlag",
    kind: "function",
    signature: "(key: string, defaultValue?: boolean) => boolean",
    summary:
      "React hook that reads a server-evaluated feature flag for the current signed-in user and organisation (backed by TanStack Query).",
  },
  useFlags: {
    title: "useFlags",
    kind: "function",
    signature: "() => Record<string, boolean>",
    summary:
      "React hook returning the full evaluated map of runtime feature flags for the current session.",
  },
  rateLimit: {
    title: "rateLimit",
    kind: "middleware",
    signature: "({ limit: number, windowMs: number }) => MiddlewareHandler",
    summary:
      "Caps requests per IP address inside a sliding window and answers `429 Too Many Requests` with `Retry-After` past the limit.",
    href: "/docs/hooks#routes-your-own-api",
  },
  notify: {
    title: "notify",
    kind: "function",
    signature:
      "(c: Context, input: CreateNotificationInput) => Promise<NotifyResult>",
    summary:
      "Sends an in-app bell notification (and optional email) directly from a custom `/api/app` route handler.",
    href: "/docs/hooks#routes-your-own-api",
  },
  "c.req.valid": {
    title: "c.req.valid",
    kind: "method",
    signature: "('json' | 'query' | 'param') => ParsedInput",
    summary:
      "Returns the Zod-validated request payload with full TypeScript inference matching your `appRoute` schema.",
  },
  "c.var.db": {
    title: "c.var.db",
    kind: "property",
    signature: "Database (Drizzle ORM)",
    summary: "Drizzle Postgres client injected onto every Hono route context.",
  },
  "c.var.logger": {
    title: "c.var.logger",
    kind: "property",
    signature: "Logger",
    summary: "Request-scoped structured logger tagged with the request ID.",
  },
  "c.var.user": {
    title: "c.var.user",
    kind: "property",
    signature: "Session['user']",
    summary:
      "The authenticated user populated by `requireUser`, `requireAdmin`, or `requireEntitlement`.",
  },
  "c.var.organizationId": {
    title: "c.var.organizationId",
    kind: "property",
    signature: "string",
    summary:
      "The active organisation ID resolved from the user's session or the Bearer organisation API key.",
  },
  "c.var.entitlements": {
    title: "c.var.entitlements",
    kind: "property",
    signature: "Entitlements",
    summary:
      "The organisation's resolved plan features and limits populated by `requireEntitlement`.",
  },

  /* Features, guards & constants --------------------------------------- */
  beforeSignUp: {
    title: "beforeSignUp",
    kind: "feature",
    signature: "Guard<'beforeSignUp'>",
    summary:
      "Runs before a new account is created across password, magic link, passkey, OAuth, and SSO sign-ups. Receives `{ email, name, ip, country }`.",
    href: "/docs/hooks#guards-say-no-before-it-happens",
  },
  beforeOrganizationCreate: {
    title: "beforeOrganizationCreate",
    kind: "feature",
    signature: "Guard<'beforeOrganizationCreate'>",
    summary:
      "Runs before a user creates a new organisation. Receives `{ name, userId }` and can refuse with a custom message.",
    href: "/docs/hooks#guards-say-no-before-it-happens",
  },
  apiAccess: {
    title: "apiAccess",
    kind: "feature",
    summary:
      "Plan entitlement granting access to `/api/app/*` routes, organisation API keys (`org_live_…`), and self-serve organisation webhooks (included on Pro and Team).",
  },
  apiCalls: {
    title: "apiCalls",
    kind: "feature",
    summary:
      "Metered usage counter tracked per organisation billing cycle via `meterUsage('apiCalls')` and shown on Organisation → Billing.",
  },
  prioritySupport: {
    title: "prioritySupport",
    kind: "feature",
    summary:
      "Plan entitlement marking an organisation's support conversations as priority in Admin → Support.",
  },
  auditLog: {
    title: "auditLog",
    kind: "feature",
    summary:
      "Plan entitlement unlocking the organisation-scoped security audit log tab (included on Team).",
  },
  notice: {
    title: '"notice"',
    kind: "feature",
    summary:
      "Built-in React Email template in `packages/emails` accepting `{ name, subject, body, url, cta }` styled automatically with your Admin → Emails brand.",
  },

  /* CLI commands ------------------------------------------------------- */
  "pnpm hooks:fire": {
    title: "pnpm hooks:fire <event>",
    kind: "cli",
    summary:
      "Runs every local hook registered for `<event>` against your local database using its sample payload (or `--payload file.json`) and logs the test run.",
    href: "/docs/hooks#try-it-on-your-machine",
  },
  "pnpm jobs:run": {
    title: "pnpm jobs:run <job>",
    kind: "cli",
    summary:
      "Executes a registered cron job immediately in the foreground against your local database, marked Manual in Admin → Developers.",
    href: "/docs/hooks#try-it-on-your-machine",
  },
  "pnpm verify": {
    title: "pnpm verify",
    kind: "cli",
    summary:
      "Full local quality gate: Biome lint, TypeScript 7 type checks, unit/integration tests, production + SSR builds, site stylesheet guard, and docs coverage check.",
  },
  "pnpm db:migrate": {
    title: "pnpm db:migrate",
    kind: "cli",
    summary:
      "Applies pending Drizzle SQL migrations from `packages/db/drizzle` to the database in `DATABASE_URL`.",
  },
  "pnpm db:generate": {
    title: "pnpm db:generate",
    kind: "cli",
    summary:
      "Generates a new sequential Drizzle SQL migration and snapshot from changes in `packages/db/src/schema`.",
  },
  "pnpm starter:take": {
    title: "pnpm starter:take",
    kind: "cli",
    summary:
      "Lists new PRDs shipped upstream since you cloned the starter and cherry-picks a chosen PRD cleanly onto a new branch with regenerated migrations.",
  },
};

/**
 * Complete API reference map: static starter symbols + every lifecycle event
 * automatically hydrated from `@repo/contracts`'s `appEvents` catalogue.
 */
export const codeApiReference: Readonly<Record<string, CodeApiRef>> = (() => {
  const map: Record<string, CodeApiRef> = { ...staticApiRefs };
  for (const [name, meta] of Object.entries(appEvents)) {
    if (!map[name]) {
      map[name] = {
        title: `"${name}"`,
        kind: "event",
        signature: `Hook<"${name}">`,
        summary: `${meta.description} Sent when: ${meta.sentWhen}`,
        href: "/docs/hooks#the-events",
        hrefLabel: "All app events",
      };
    }
  }
  return map;
})();

export function lookupCodeApiRef(key: string): CodeApiRef | undefined {
  return Object.hasOwn(codeApiReference, key)
    ? codeApiReference[key]
    : undefined;
}
