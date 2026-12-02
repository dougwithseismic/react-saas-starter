/*
 * The buyer's agent tools (PRD 105, part C1): the `tools` in
 * apps/server/src/app/index.ts, turned into the registry's own tools. The
 * registry then treats them as it treats the starter's: listed by
 * audience and setting, called after the same checks (rate limits, enabled,
 * audience, viewers, input, approval), logged without input, and a write
 * that succeeds audited. Only what `run` is given differs: the caller as a
 * user, the db, plans, a logger and a deadline, instead of the session.
 */
import { type Entitlements, entitlementsFor } from "@repo/contracts";
import type { Database } from "@repo/db";
import pino from "pino";
import type { Session } from "../../lib/context.js";
import type { Logger } from "../../lib/logger.js";
import { activeEntitlement, checkFeature } from "../hooks/app-routes.js";
import type { App, RegisteredTool, ToolContext } from "../hooks/define.js";
import { attemptTask } from "../hooks/run.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

export type AppToolKit = {
  db: Database;
  logger?: Logger;
  entitlements?: (organizationId: string) => Promise<Entitlements>;
};

const silent = pino({ enabled: false });

/** Runs a tool's `run` within its time limit, as the caller. */
async function runTool(
  tool: RegisteredTool,
  input: unknown,
  session: Session | null,
  kit: AppToolKit,
) {
  const logger = (kit.logger ?? silent).child({ appTool: tool.name });
  const entitlements =
    kit.entitlements ?? (async () => entitlementsFor("free"));
  let result: unknown;
  const attempt = await attemptTask(async (signal) => {
    const context: ToolContext = {
      db: kit.db,
      logger,
      user: session?.user ?? null,
      organizationId: session?.session.activeOrganizationId ?? null,
      entitlements,
      async requireEntitlement(feature) {
        checkFeature(feature, "requireEntitlement");
        if (!session)
          throw new AgentToolFailure(
            "UNAUTHORIZED",
            "Sign in to use this tool",
            401,
          );
        const checked = await activeEntitlement(
          { db: kit.db, entitlements },
          session,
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
    result = await tool.run(input, context);
  }, tool.timeoutMs);
  if (attempt.outcome === "succeeded") return result;
  if (attempt.outcome === "timed_out")
    throw new AgentToolFailure(
      "TOOL_ERROR",
      `The tool took longer than ${tool.timeoutMs / 1000} s, its time limit; try again shortly`,
      503,
    );
  // A refusal reaches the agent as it is; anything else reaches it as
  // INTERNAL_ERROR with no message, so the log is where the buyer sees why.
  if (!(attempt.thrown instanceof AgentToolFailure))
    logger.error(
      { error: attempt.error, stack: attempt.stack },
      "An agent tool in apps/server/src/app/index.ts threw",
    );
  throw attempt.thrown;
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
    handler: (input, { session }) => runTool(tool, input, session, kit),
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
