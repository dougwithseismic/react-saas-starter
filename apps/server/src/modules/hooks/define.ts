/*
 * The buyer's code, wired in (PRD 105): the types `apps/server/src/app/
 * index.ts` is written with, and `defineApp`, which checks a definition
 * once at startup. Registration is explicit: an event's hooks are listed
 * under its name, and the payload type comes from the event's schema.
 */
import {
  type AppEventName,
  type AppEventPayload,
  type Entitlements,
  type GuardName,
  hookLimits,
  isAppEventName,
} from "@repo/contracts";
import type { Database } from "@repo/db";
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

export type AppDefinition = {
  hooks?: { [N in AppEventName]?: Hook<N>[] };
  guards?: { [G in GuardName]?: Guard<G> };
};

export type RegisteredHook = {
  event: AppEventName;
  name: string;
  timeoutMs: number;
  run: HookFunction<AppEventName>;
};

/** A checked definition: every hook named, timed and looked up by event. */
export type App = {
  hooks: RegisteredHook[];
  find(event: string, name: string): RegisteredHook | undefined;
  forEvent(event: AppEventName): RegisteredHook[];
  guards: { [G in GuardName]?: Guard<G> };
};

const hookName = /^[A-Za-z_$][\w$.:-]{0,99}$/;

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
  return {
    hooks,
    find: (event, name) =>
      hooks.find((hook) => hook.event === event && hook.name === name),
    forEvent: (event) => hooks.filter((hook) => hook.event === event),
    guards: { ...definition.guards },
  };
}

/** No hooks and no guards: the app as it ships. */
export const emptyApp = defineApp();
