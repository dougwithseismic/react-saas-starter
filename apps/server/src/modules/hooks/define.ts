/*
 * The buyer's code, wired in (PRD 105): the types `apps/server/src/app/
 * index.ts` is written with, and `defineApp`, which checks a definition
 * once at startup. Registration is explicit: an event's hooks are listed
 * under its name, and the payload type comes from the event's schema; a
 * job is listed under its name with its schedule; routes are functions
 * that add OpenAPI routes under /api/app; tools (part C1) are agent tools
 * served over MCP and WebMCP beside the starter's.
 */
import type { OpenAPIHono } from "@hono/zod-openapi";
import {
  type AgentToolAnnotations,
  type AgentToolAudience,
  type AgentToolErrorCode,
  type AppEventName,
  type AppEventPayload,
  agentToolAudiences,
  appToolNameSchema,
  type CreateNotificationInput,
  type EmailData,
  type EmailKind,
  type Entitlements,
  type Feature,
  type GuardName,
  hookLimits,
  isAppEventName,
  jobLimits,
} from "@repo/contracts";
import type { Database } from "@repo/db";
import { Cron } from "croner";
import cronstrue from "cronstrue";
import type { z } from "zod";
import type { Session } from "../../lib/context.js";
import type { Logger } from "../../lib/logger.js";
import { AgentToolFailure, inputJsonSchema } from "../agent-tools/registry.js";
import type { CreditsClient } from "../credits/service.js";
import type { NotifyResult } from "../notifications/service.js";

export type { CreditsClient };

export type HookLogger = Pick<Logger, "debug" | "info" | "warn" | "error">;

/** What a hook's email shows: its template's fields, all optional. */
export type HookEmailData = Partial<EmailData>;

/** What every hook is given alongside the event's payload. */
export type HookContext<N extends AppEventName = AppEventName> = {
  db: Database;
  /** Tagged with the hook and the event. */
  logger: HookLogger;
  /**
   * Sends one of the product's emails by its template's name (packages/
   * emails), with the fields it shows: `send("notice", to, { subject, body,
   * url })`. Throws when email isn't set up or the provider refuses it, so
   * the run is retried.
   */
  email: {
    send(template: EmailKind, to: string, data?: HookEmailData): Promise<void>;
  };
  /** Records an event in first-party analytics; scalar properties only. */
  track(
    event: string,
    properties?: Record<string, unknown>,
    userId?: string | null,
  ): void;
  /** Sends an in-app (and optional email) notification respecting user preferences (PRD 168). */
  notify(input: CreateNotificationInput): Promise<NotifyResult>;
  /** Credit wallet operations (PRD 169): inspect balance, spend, grant, or refund. */
  credits: CreditsClient;
  /** An organisation's plan's features and limits right now. */
  entitlements(organizationId: string): Promise<Entitlements>;
  event: {
    /** The same on every attempt: use it as the idempotency key. */
    id: string;
    name: N;
    occurredAt: Date;
    /** 1 on the first try, then 2, 3… (Retry now counts too). */
    attempt: number;
    /** Sent from Admin → Developers or `pnpm hooks:fire`, not a real one. */
    test: boolean;
    /**
     * Replayed from the outbox in Admin → Developers: the same event (and
     * `id`) run again on purpose. Skip your "done already" check when this
     * is true and you want the work done again.
     */
    replay: boolean;
  };
  /** Aborted when the hook's time is up; pass it to fetch. */
  signal: AbortSignal;
};

export type HookFunction<N extends AppEventName> = (
  payload: AppEventPayload<N>,
  context: HookContext<N>,
) => unknown;

/** A named function, or `{ name, timeoutMs, run }` to set its timeout. */
export type Hook<N extends AppEventName> =
  | HookFunction<N>
  | { name?: string; timeoutMs?: number; run: HookFunction<N> };

export type GuardResult = { allow: true } | { allow: false; message: string };
export type GuardInput = {
  beforeSignUp: {
    email: string;
    name: string;
    /** The visitor's address, as the server's proxy reports it. */
    ip: string | null;
    /** From the country header named in Site settings, when there is one. */
    country: string | null;
  };
  beforeOrganizationCreate: { name: string; userId: string };
};
export type GuardContext = {
  db: Database;
  logger: HookLogger;
  /** Aborted after 5 seconds, when the guard has refused anyway. */
  signal: AbortSignal;
};
export type Guard<G extends GuardName> = (
  input: GuardInput[G],
  context: GuardContext,
) => GuardResult | Promise<GuardResult>;

/** What every scheduled job is given. */
export type JobContext = {
  db: Database;
  /** Tagged with the job and the run. */
  logger: HookLogger;
  /** The product's emails, as hooks send them. */
  email: HookContext["email"];
  /** Records an event in first-party analytics; scalar properties only. */
  track: HookContext["track"];
  /** Sends an in-app (and optional email) notification respecting user preferences (PRD 168). */
  notify: HookContext["notify"];
  /** Credit wallet operations (PRD 169): inspect balance, spend, grant, or refund. */
  credits: CreditsClient;
  /** An organisation's plan's features and limits right now. */
  entitlements(organizationId: string): Promise<Entitlements>;
  job: {
    name: string;
    /** This run's id, the same for the whole run. */
    runId: string;
    /**
     * The due time this run is for (the latest one, when the servers were
     * down for several); when it was asked for, for a manual run.
     */
    dueAt: Date;
    /** Run now in Admin → Developers, or `pnpm jobs:run`. */
    manual: boolean;
  };
  /** Aborted when the job's time is up; pass it to fetch. */
  signal: AbortSignal;
};

export type JobFunction = (context: JobContext) => unknown;

/**
 * A job: a five-field cron schedule (minute, hour, day of month, month,
 * day of week; or @hourly, @daily, @weekly, @monthly, @yearly), read in
 * UTC unless `timeZone` names another, and the function to run.
 */
export type Job = {
  cron: string;
  run: JobFunction;
  /** 30 seconds unless set; between 1 second and 5 minutes, like a hook's. */
  timeoutMs?: number;
  /** An IANA time zone ("Europe/London") the schedule is read in. */
  timeZone?: string;
};

/**
 * Adds your own routes under /api/app, on an OpenAPIHono: register them
 * with `routes.openapi(appRoute({ ... }), handler)`, guarded by
 * `requireUser`, `requireAdmin` or `requireEntitlement(feature)`.
 */
// biome-ignore lint/suspicious/noExplicitAny: each function adds its own routes' types
export type AppRoutes = (routes: OpenAPIHono<any>) => unknown;

/** Who called a tool: the signed-in person, with their `role`. */
export type ToolUser = Session["user"];

/** What every agent tool's `run` is given alongside its checked input. */
export type ToolContext<A extends AgentToolAudience = AgentToolAudience> = {
  db: Database;
  /** Tagged with the tool. */
  logger: HookLogger;
  /**
   * Who called it, by their session or personal access token, with their
   * `role`; null only for a public tool called signed out.
   */
  user: A extends "public" ? ToolUser | null : ToolUser;
  /**
   * The organisation the caller acts in, as a member: their active one
   * while they still belong to it, else the one they joined first (a
   * personal access token has no active one), else null.
   */
  organizationId: string | null;
  /** An organisation's plan's features and limits right now. */
  entitlements(organizationId: string): Promise<Entitlements>;
  /** Credit wallet operations (PRD 169): inspect balance, spend, grant, or refund. */
  credits: CreditsClient;
  /**
   * `organizationId` and its plan, when the caller is a member and the plan
   * has `feature` (from `featureIds` in packages/contracts/src/billing.ts).
   * Refuses the call otherwise: 401 signed out, 403 with no organisation,
   * for someone who isn't a member, or on a plan without it.
   */
  requireEntitlement(
    feature: Feature,
  ): Promise<{ organizationId: string; entitlements: Entitlements }>;
  /** Aborted when the tool's time is up; pass it to fetch. */
  signal: AbortSignal;
};

/**
 * An agent tool: listed and called over MCP (the endpoint and personal
 * access tokens) and WebMCP, beside the starter's own tools, with the same
 * checks, limits, call log and audit.
 */
export type Tool<
  S extends z.ZodType = z.ZodType,
  A extends AgentToolAudience = AgentToolAudience,
> = {
  /**
   * What agents call it: `app_` and then snake_case, up to 64 characters
   * (`app_weekly_sign_ups`). The starter's tools never start with `app_`,
   * so yours can't shadow one.
   */
  name: string;
  title: string;
  /** What it does and when to use it: the agent reads this to choose. */
  description: string;
  /**
   * Who sees and calls it, checked on the server: "public" (anyone, signed
   * out too), "user" (anyone signed in) or "admin" (whoever opens the
   * admin panel by their role: admins, and viewers for a tool that only
   * reads). A tool that writes can't be "public": its calls are audited
   * as the person who made them.
   */
  audience: A;
  /** A zod object; agents get it as JSON Schema and `run` gets it checked. */
  input: S;
  /**
   * `{ readOnlyHint: true, destructiveHint: false }` for a tool that only
   * reads. One that writes (`readOnlyHint: false`) is off until an admin
   * turns it on in Admin → Agents, can wait for an admin's approval (and
   * then runs as the person who asked), and each call that succeeds is in
   * the audit log. Past its time limit it answers OUTCOME_UNKNOWN, since
   * it may still finish.
   */
  annotations: AgentToolAnnotations;
  /** False keeps viewers out of a read that costs money. */
  viewers?: boolean;
  /** Calls per signed-in user, on top of the limits every tool shares. */
  limit?: { limit: number; windowMs: number };
  /** 30 seconds unless set; between 1 second and 5 minutes, like a hook's. */
  timeoutMs?: number;
  /** Returns what the agent gets: anything JSON can hold. */
  run: (input: z.output<S>, context: ToolContext<A>) => unknown;
};

/** Declares a tool with its input and its context typed. */
export function defineTool<S extends z.ZodType, A extends AgentToolAudience>(
  tool: Tool<S, A>,
): Tool {
  return tool as unknown as Tool;
}

const toolErrorStatus = {
  INVALID_INPUT: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
} as const satisfies Partial<Record<AgentToolErrorCode, number>>;

/**
 * Thrown from a tool's `run` to refuse with a reason the agent should see:
 * the code and message reach it as they are. Anything else a tool throws
 * (an HTTPException too) reaches the agent as INTERNAL_ERROR with no
 * message, and the server log gets the error and its stack.
 */
export class ToolError extends AgentToolFailure {
  constructor(code: keyof typeof toolErrorStatus, message: string) {
    super(code, message, toolErrorStatus[code]);
    this.name = "ToolError";
  }
}

/**
 * An MCP analytics event on its way to PostHog (PRD 113): its name
 * (`$mcp_tool_call`, `$mcp_tools_list`…), who it's about (a user id or a
 * hashed caller key, never an email) and PostHog's `$mcp_*` properties.
 */
export type PostHogEvent = {
  event: string;
  distinctId: string;
  properties: Record<string, unknown>;
};

export type AppAnalytics = {
  /**
   * Sees each MCP event before it goes to PostHog. Return it, changed or
   * not, or null to drop it; it may be async. One that throws or takes
   * longer than 50 ms drops the event (logged once), so a failing scrubber
   * never sends what it was meant to remove. It runs after the agent's call
   * has been answered and logged. Keep synchronous work small: while it
   * runs nothing else on the server can, so a slow loop or regex holds up
   * every request for as long as it takes (the event is still dropped).
   * Wait for slow work (a lookup) with `await` instead.
   */
  beforeSend?(
    event: PostHogEvent,
  ): PostHogEvent | null | Promise<PostHogEvent | null>;
};

export type AppDefinition = {
  hooks?: { [N in AppEventName]?: Hook<N>[] };
  guards?: { [G in GuardName]?: Guard<G> };
  /** Scheduled jobs by name: `{ nightlyReport: { cron, run } }`. */
  jobs?: Record<string, Job>;
  /** Your API routes, mounted under /api/app. */
  routes?: AppRoutes[];
  /** Your agent tools, made with `defineTool`. */
  tools?: Tool[];
  /** What MCP analytics sends to PostHog: `{ beforeSend(event) }`. */
  analytics?: AppAnalytics;
};

export type RegisteredHook = {
  event: AppEventName;
  name: string;
  timeoutMs: number;
  run: HookFunction<AppEventName>;
};

export type RegisteredJob = {
  name: string;
  cron: string;
  timeZone: string;
  /** The schedule in plain words, with its time zone. */
  schedule: string;
  timeoutMs: number;
  run: JobFunction;
  /** The first due time after `at`; null when there's none. */
  nextAfter(at: Date): Date | null;
  /** The latest due time at or before `at`; null when there's none. */
  latestBy(at: Date): Date | null;
};

export type RegisteredTool = Tool & { timeoutMs: number };

/** A checked definition: every hook named, timed and looked up by event. */
export type App = {
  hooks: RegisteredHook[];
  find(event: string, name: string): RegisteredHook | undefined;
  forEvent(event: AppEventName): RegisteredHook[];
  guards: { [G in GuardName]?: Guard<G> };
  jobs: RegisteredJob[];
  job(name: string): RegisteredJob | undefined;
  routes: AppRoutes[];
  tools: RegisteredTool[];
  tool(name: string): RegisteredTool | undefined;
  analytics: AppAnalytics;
};

const hookName = /^[A-Za-z_$][\w$.:-]{0,99}$/;

/** "At 03:00 (UTC)": the schedule as Admin → Developers shows it. */
function describe(cron: string, timeZone: string) {
  let words: string;
  try {
    words = cronstrue.toString(cron, {
      use24HourTimeFormat: true,
      verbose: false,
    });
  } catch {
    words = cron;
  }
  return `${words} (${timeZone})`;
}

/**
 * The app with the starter's own jobs beside the buyer's (the media bin's
 * purge, PRD 131): they run on the same runner, once across servers, and
 * show in Admin → Developers. A buyer's job of the same name wins.
 */
export function withStarterJobs(app: App, jobs: Record<string, Job>): App {
  const added = Object.entries(jobs)
    .filter(([name]) => !app.job(name))
    .map(([name, job]) => registerJob(name, job));
  if (!added.length) return app;
  const all = [...app.jobs, ...added];
  return {
    ...app,
    jobs: all,
    job: (name) => all.find((job) => job.name === name),
  };
}

/** Checks one job and works out its schedule. */
function registerJob(name: string, job: Job): RegisteredJob {
  if (!hookName.test(name))
    throw new Error(
      `Jobs: name each job with letters, digits, _ . : - up to 100 characters ("${name}" isn't)`,
    );
  if (!job || typeof job.run !== "function")
    throw new Error(`Jobs: "${name}" has no function to run`);
  const cron = typeof job.cron === "string" ? job.cron.trim() : "";
  const timeZone = job.timeZone?.trim() || "UTC";
  let schedule: Cron;
  try {
    schedule = new Cron(cron, {
      paused: true,
      mode: "5-part",
      timezone: timeZone,
    });
    if (!schedule.nextRun(new Date())) throw new Error("it never falls due");
  } catch (error) {
    throw new Error(
      `Jobs: "${name}" needs a five-field cron schedule ("0 3 * * *") and a real time zone: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const timeoutMs = job.timeoutMs ?? jobLimits.defaultTimeoutMs;
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < jobLimits.minTimeoutMs ||
    timeoutMs > jobLimits.maxTimeoutMs
  )
    throw new Error(
      `Jobs: "${name}" needs a timeoutMs between ${jobLimits.minTimeoutMs} and ${jobLimits.maxTimeoutMs}`,
    );
  return {
    name,
    cron,
    timeZone,
    schedule: describe(cron, timeZone),
    timeoutMs,
    run: job.run,
    nextAfter: (at) => schedule.nextRun(at),
    // Croner counts a run earlier in the same second as the reference, so
    // a millisecond on makes "at or before" exact.
    latestBy: (at) =>
      schedule.previousRuns(1, new Date(at.getTime() + 1))[0] ?? null,
  };
}

/** Checks one agent tool, as the registry checks the starter's. */
function registerTool(tool: Tool, seen: Set<string>): RegisteredTool {
  const name = typeof tool?.name === "string" ? tool.name : "";
  const which = name ? `"${name}"` : "a tool";
  if (!appToolNameSchema.safeParse(name).success)
    throw new Error(
      `Tools: name each tool app_ and then snake_case, up to 64 characters, like app_weekly_sign_ups (${name ? `"${name}" isn't` : "one has no name"}). The app_ prefix keeps your tools apart from the starter's.`,
    );
  if (seen.has(name)) throw new Error(`Tools: two tools are named "${name}"`);
  seen.add(name);
  if (typeof tool.run !== "function")
    throw new Error(`Tools: ${which} has no function to run`);
  if (!tool.title?.trim() || !tool.description?.trim())
    throw new Error(
      `Tools: ${which} needs a title and a description (the agent reads them to choose a tool)`,
    );
  if (!agentToolAudiences.includes(tool.audience))
    throw new Error(
      `Tools: ${which} needs an audience: ${agentToolAudiences.map((each) => `"${each}"`).join(", ")}`,
    );
  if (
    typeof tool.annotations?.readOnlyHint !== "boolean" ||
    typeof tool.annotations.destructiveHint !== "boolean"
  )
    throw new Error(
      `Tools: ${which} needs annotations saying whether it only reads: { readOnlyHint: true, destructiveHint: false }`,
    );
  // A write is audited as the person who made it; signed out, there's none.
  if (tool.audience === "public" && !tool.annotations.readOnlyHint)
    throw new Error(
      `Tools: ${which} writes, so it can't have the "public" audience: a signed-out caller's change couldn't be audited. Give it audience "user" or "admin", or set readOnlyHint: true if it only reads.`,
    );
  let objectInput = false;
  try {
    objectInput = inputJsonSchema(tool.input).type === "object";
  } catch {}
  if (!objectInput)
    throw new Error(
      `Tools: ${which} needs a zod object as its input, like z.object({}).strict()`,
    );
  const timeoutMs = tool.timeoutMs ?? hookLimits.defaultTimeoutMs;
  if (
    !Number.isInteger(timeoutMs) ||
    timeoutMs < hookLimits.minTimeoutMs ||
    timeoutMs > hookLimits.maxTimeoutMs
  )
    throw new Error(
      `Tools: ${which} needs a timeoutMs between ${hookLimits.minTimeoutMs} and ${hookLimits.maxTimeoutMs}`,
    );
  if (
    tool.limit &&
    !(
      Number.isInteger(tool.limit.limit) &&
      tool.limit.limit > 0 &&
      Number.isInteger(tool.limit.windowMs) &&
      tool.limit.windowMs > 0
    )
  )
    throw new Error(
      `Tools: ${which} needs a limit of whole calls per whole milliseconds, like { limit: 10, windowMs: 60_000 }`,
    );
  return { ...tool, timeoutMs };
}

/**
 * Checks a definition once, when the server starts: every hook needs a
 * name (a named function, or `{ name, run }`), unique for its event, since
 * runs are recorded and retried by it; every tool needs a unique app_
 * name, a zod object input and its annotations, and one that writes can't
 * be public; timeouts stay between 1 second and 5 minutes.
 */
export function defineApp(definition: AppDefinition = {}): App {
  const hooks: RegisteredHook[] = [];
  for (const [event, list] of Object.entries(definition.hooks ?? {})) {
    if (!isAppEventName(event))
      throw new Error(`Hooks: "${event}" isn't one of the app's events`);
    const seen = new Set<string>();
    for (const hook of (list ?? []) as Hook<typeof event>[]) {
      const run = typeof hook === "function" ? hook : hook.run;
      const name =
        (typeof hook === "function" ? hook.name : hook.name) || run.name;
      if (typeof run !== "function")
        throw new Error(`Hooks: a hook for ${event} has no function to run`);
      if (!name || !hookName.test(name))
        throw new Error(
          `Hooks: give each hook for ${event} a name (a named function, or { name, run }) of letters, digits, _ . : - up to 100 characters`,
        );
      if (seen.has(name))
        throw new Error(`Hooks: two hooks for ${event} are named "${name}"`);
      seen.add(name);
      const timeoutMs =
        (typeof hook === "function" ? undefined : hook.timeoutMs) ??
        hookLimits.defaultTimeoutMs;
      if (
        !Number.isInteger(timeoutMs) ||
        timeoutMs < hookLimits.minTimeoutMs ||
        timeoutMs > hookLimits.maxTimeoutMs
      )
        throw new Error(
          `Hooks: "${name}" on ${event} needs a timeoutMs between ${hookLimits.minTimeoutMs} and ${hookLimits.maxTimeoutMs}`,
        );
      hooks.push({
        event,
        name,
        timeoutMs,
        run: run as HookFunction<AppEventName>,
      });
    }
  }
  const jobs = Object.entries(definition.jobs ?? {}).map(([name, job]) =>
    registerJob(name, job),
  );
  const routes = definition.routes ?? [];
  if (!Array.isArray(routes) || routes.some((add) => typeof add !== "function"))
    throw new Error(
      "Routes: list functions that add routes, as in routes: [hello]",
    );
  const listed = definition.tools ?? [];
  if (!Array.isArray(listed))
    throw new Error(
      "Tools: list tools made with defineTool, as in tools: [signUpsThisWeek]",
    );
  const seenTools = new Set<string>();
  const tools = listed.map((tool) => registerTool(tool, seenTools));
  const analytics = definition.analytics ?? {};
  if (
    typeof analytics !== "object" ||
    (analytics.beforeSend !== undefined &&
      typeof analytics.beforeSend !== "function")
  )
    throw new Error(
      "Analytics: give beforeSend as a function, as in analytics: { beforeSend(event) { return event; } }",
    );
  return {
    hooks,
    find: (event, name) =>
      hooks.find((hook) => hook.event === event && hook.name === name),
    forEvent: (event) => hooks.filter((hook) => hook.event === event),
    guards: { ...definition.guards },
    jobs,
    job: (name) => jobs.find((job) => job.name === name),
    routes: [...routes],
    tools,
    tool: (name) => tools.find((tool) => tool.name === name),
    analytics: { beforeSend: analytics.beforeSend },
  };
}

/** No hooks, guards, jobs, routes or tools: the app as it ships. */
export const emptyApp = defineApp();
