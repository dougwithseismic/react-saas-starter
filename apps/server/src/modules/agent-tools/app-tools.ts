/*
 * The buyer's agent tools (PRD 105, part C1): the `tools` in
 * apps/server/src/app/index.ts, turned into the registry's own tools. The
 * registry then treats them as it treats the starter's: listed by
 * audience and setting, called after the same checks (rate limits, enabled,
 * audience, viewers, input, approval), logged with their input's key names
 * only (unless an admin turns full capture on: PRD 113), and a write that
 * succeeds audited. Only what `run` is given differs: the caller as a
 * user, their organisation, the db, plans, a logger and a deadline,
 * instead of the session.
 */
import { type Entitlements, entitlementsFor } from "@repo/contracts";
import { asc, type Database, eq, schema } from "@repo/db";
import pino from "pino";
import type { Session } from "../../lib/context.js";
import type { Logger } from "../../lib/logger.js";
import { type CreditsClient, createCredits } from "../credits/service.js";
import { activeEntitlement, checkFeature } from "../hooks/app-routes.js";
import type { App, RegisteredTool, ToolContext } from "../hooks/define.js";
import { attemptTask, describeError, trimStack } from "../hooks/run.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

export type AppToolKit = {
  db: Database;
  logger?: Logger;
  entitlements?: (organizationId: string) => Promise<Entitlements>;
  credits?: CreditsClient;
  // The organisation the caller acts in; callerOrganization by default.
  organization?: (session: Session) => Promise<string | null>;
};

const silent = pino({ enabled: false });
const where = "An agent tool in apps/server/src/app/index.ts";

/**
 * The organisation a caller acts in: their active one while they're still
 * a member of it, else the one they joined first (as get_my_subscription
 * does), else none. A member removed from an organisation keeps it active
 * on their other sessions, and a token's session has none at all, so the
 * active one is never taken on trust.
 */
export async function callerOrganization(
  db: Database,
  session: Session,
): Promise<string | null> {
  const memberships = await db
    .select({ organizationId: schema.member.organizationId })
    .from(schema.member)
    .where(eq(schema.member.userId, session.user.id))
    .orderBy(asc(schema.member.createdAt), asc(schema.member.id));
  const active = session.session.activeOrganizationId;
  if (active && memberships.some((each) => each.organizationId === active))
    return active;
  return memberships[0]?.organizationId ?? null;
}

/**
 * A failure after which the tool's write may still land (it ran past its
 * time limit) or already did (its result couldn't be sent). `wrote`
 * settles true once the write has happened, so the registry audits it.
 */
export class UnsettledWrite extends AgentToolFailure {
  constructor(
    code: AgentToolFailure["code"],
    message: string,
    status: AgentToolFailure["status"],
    readonly wrote: Promise<boolean>,
  ) {
    super(code, message, status);
  }
}

/**
 * INTERNAL_ERROR with no detail for the agent; `cause` keeps the real
 * error for callAppTool, so the buyer's own test shows it.
 */
function internal(cause: unknown, message = "The tool could not complete") {
  return Object.assign(new AgentToolFailure("INTERNAL_ERROR", message, 500), {
    cause,
  });
}

/**
 * Runs a tool's `run` within its time limit, as the caller. Only a
 * ToolError (or the starter's own refusal, from requireEntitlement)
 * reaches the agent with its message; anything else is logged here once
 * and answers INTERNAL_ERROR. Past the time limit a tool that only reads
 * says to try again; one that writes says its outcome is unknown, and
 * how it ends is logged (and audited, when the write lands).
 */
async function runTool(
  tool: RegisteredTool,
  input: unknown,
  session: Session | null,
  kit: AppToolKit,
  // Already settled by the registry; resolved here when not.
  settled: string | null | undefined,
) {
  const logger = (kit.logger ?? silent).child({ appTool: tool.name });
  const entitlements =
    kit.entitlements ?? (async () => entitlementsFor("free"));
  const credits = kit.credits ?? createCredits(kit.db, { logger }).client;
  const resolve =
    kit.organization ??
    ((caller: Session) => callerOrganization(kit.db, caller));
  const organizationId = !session
    ? null
    : settled !== undefined
      ? settled
      : await resolve(session);
  const writes = !tool.annotations.readOnlyHint;
  let finished:
    | { ok: true; result: unknown }
    | { ok: false; error: unknown }
    | undefined;
  const attempt = await attemptTask(async (signal) => {
    const context: ToolContext = {
      db: kit.db,
      logger,
      user: session?.user ?? null,
      organizationId,
      entitlements,
      credits,
      async requireEntitlement(feature) {
        checkFeature(feature, "requireEntitlement");
        if (!session)
          throw new AgentToolFailure(
            "UNAUTHORIZED",
            "Sign in to use this tool",
            401,
          );
        // The organisation above, its membership checked again with its plan.
        const checked = await activeEntitlement(
          { db: kit.db, entitlements },
          {
            ...session,
            session: {
              ...session.session,
              activeOrganizationId: organizationId,
            },
          },
          feature,
        );
        if (!checked.ok)
          throw new AgentToolFailure("FORBIDDEN", checked.message, 403);
        return {
          organizationId: checked.organizationId,
          entitlements: checked.entitlements,
        };
      },
      signal,
    };
    try {
      finished = { ok: true, result: await tool.run(input, context) };
    } catch (error) {
      finished = { ok: false, error };
      throw error;
    }
  }, tool.timeoutMs);

  if (attempt.outcome === "timed_out") {
    // The code can't be stopped: say how it ends, and whether it wrote.
    const wrote = attempt.ended
      .then(() => {
        if (finished?.ok) {
          logger.warn(
            { timeoutMs: tool.timeoutMs },
            `${where} finished after its time limit`,
          );
          return writes;
        }
        logger.error(
          {
            timeoutMs: tool.timeoutMs,
            error: describeError(finished?.error),
            stack: trimStack(finished?.error),
          },
          `${where} failed after its time limit`,
        );
        return false;
      })
      .catch(() => false);
    const seconds = tool.timeoutMs / 1000;
    if (!writes)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        `The tool took longer than ${seconds} s, its time limit; try again shortly`,
        503,
      );
    throw new UnsettledWrite(
      "OUTCOME_UNKNOWN",
      `The tool ran past its ${seconds} s time limit and may still finish, so whether it took effect is unknown. Check before calling it again.`,
      504,
      wrote,
    );
  }
  if (attempt.outcome !== "succeeded") {
    if (attempt.thrown instanceof AgentToolFailure) throw attempt.thrown;
    logger.error(
      { error: attempt.error, stack: attempt.stack },
      `${where} threw`,
    );
    throw internal(attempt.thrown);
  }

  const result = finished?.ok ? finished.result : undefined;
  // What can't become JSON (a BigInt, a circular object) fails here, before
  // the call is logged as a success, rather than as the response is sent.
  try {
    JSON.stringify(result);
  } catch (error) {
    logger.error(
      { error: describeError(error) },
      `${where} returned a result that can't be sent as JSON`,
    );
    if (!writes) throw internal(error);
    throw Object.assign(
      new UnsettledWrite(
        "INTERNAL_ERROR",
        "The tool ran, but its result couldn't be sent",
        500,
        Promise.resolve(true),
      ),
      { cause: error },
    );
  }
  return result;
}

/** One of the buyer's tools as a registry tool. */
export function asAgentTool(tool: RegisteredTool, kit: AppToolKit): AgentTool {
  return defineTool({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    audience: tool.audience,
    input: tool.input,
    annotations: tool.annotations,
    viewers: tool.viewers,
    limit: tool.limit,
    handler: (input, { session, organizationId }) =>
      runTool(tool, input, session, kit, organizationId),
  });
}

/**
 * The buyer's tools, ready for the registry. Throws at start-up when one
 * has a starter tool's name. `defineApp` asks for the app_ prefix and no
 * starter tool has it (a unit test holds the starter to that), so this
 * guards the rule rather than expecting a clash.
 */
export function appTools(
  app: Pick<App, "tools">,
  kit: AppToolKit,
  builtIn: AgentTool[],
): AgentTool[] {
  const taken = new Set(builtIn.map((tool) => tool.name));
  for (const tool of app.tools)
    if (taken.has(tool.name))
      throw new Error(
        `Tools: "${tool.name}" in apps/server/src/app/index.ts has the same name as one of the starter's agent tools. Rename yours.`,
      );
  return app.tools.map((tool) => asAgentTool(tool, kit));
}
