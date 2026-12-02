/*
 * The buyer's code, wired in (PRD 105): the types `apps/server/src/app/
 * index.ts` is written with, and `defineApp`, which checks a definition
 * once at startup. Registration is explicit: an event's hooks are listed
 * under its name, and the payload type comes from the event's schema; a
 * job is listed under its name with its schedule; routes are functions
 * that add OpenAPI routes under /api/app.
 */
import type { OpenAPIHono } from "@hono/zod-openapi";
import {
  type AppEventName,
  type AppEventPayload,
  type Entitlements,
  type GuardName,
  hookLimits,
  isAppEventName,
  jobLimits,
} from "@repo/contracts";
import type { Database } from "@repo/db";
import { Cron } from "croner";
import cronstrue from "cronstrue";
import type { Logger } from "../../lib/logger.js";

export type HookLogger = Pick<Logger, "debug" | "info" | "warn" | "error">;

/** What every hook is given alongside the event's payload. */
export type HookContext<N extends AppEventName = AppEventName> = {
  db: Database;
  /** Tagged with the hook and the event. */
  logger: HookLogger;
  /**
   * Sends a Loops transactional email: the template's id from Loops, the
   * address, and the template's data variables. Throws when Loops isn't set
   * up or refuses it, so the run is retried.
   */
  email: {
    send(
      template: string,
      to: string,
      data?: Record<string, string | number | boolean>,
    ): Promise<void>;
  };
  /** Records an event in first-party analytics; scalar properties only. */
  track(
    event: string,
    properties?: Record<string, unknown>,
    userId?: string | null,
  ): void;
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
  /** Loops transactional email, as hooks send it. */
  email: HookContext["email"];
  /** Records an event in first-party analytics; scalar properties only. */
  track: HookContext["track"];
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

export type AppDefinition = {
  hooks?: { [N in AppEventName]?: Hook<N>[] };
  guards?: { [G in GuardName]?: Guard<G> };
  /** Scheduled jobs by name: `{ nightlyReport: { cron, run } }`. */
  jobs?: Record<string, Job>;
  /** Your API routes, mounted under /api/app. */
  routes?: AppRoutes[];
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

/** A checked definition: every hook named, timed and looked up by event. */
export type App = {
  hooks: RegisteredHook[];
  find(event: string, name: string): RegisteredHook | undefined;
  forEvent(event: AppEventName): RegisteredHook[];
  guards: { [G in GuardName]?: Guard<G> };
  jobs: RegisteredJob[];
  job(name: string): RegisteredJob | undefined;
  routes: AppRoutes[];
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

/**
 * Checks a definition once, when the server starts: every hook needs a
 * name (a named function, or `{ name, run }`), unique for its event, since
 * runs are recorded and retried by it; timeouts stay between 1 second and
 * 5 minutes.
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
  return {
    hooks,
    find: (event, name) =>
      hooks.find((hook) => hook.event === event && hook.name === name),
    forEvent: (event) => hooks.filter((hook) => hook.event === event),
    guards: { ...definition.guards },
    jobs,
    job: (name) => jobs.find((job) => job.name === name),
    routes: [...routes],
  };
}

/** No hooks, guards, jobs or routes: the app as it ships. */
export const emptyApp = defineApp();
