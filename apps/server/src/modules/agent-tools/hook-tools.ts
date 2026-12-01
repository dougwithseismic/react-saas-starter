/*
 * Hooks for agents (PRD 105): read-only, so a coding agent can debug a hook
 * it wrote in apps/server/src/app/index.ts. It sees the events it can hook,
 * what's registered and how the runs went. Payloads, errors and stacks go
 * to admins only, as in Admin → Developers.
 */
import {
  appEventNames,
  appEvents,
  hookRunQuerySchema,
  webhookEventIds,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEvents } from "../hooks/service.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  noInput,
} from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;

const runsInputSchema = hookRunQuerySchema
  .extend({
    runId: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        "A run's id: its payload and every attempt's outcome, duration, error and stack. Leave out to list the latest runs.",
      ),
  })
  .strict();

export function hookTools({
  appEvents: service,
}: {
  appEvents?: AppEvents;
}): AgentTool[] {
  const hooks = () => {
    if (!service)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Hooks aren't available here",
        503,
      );
    return service;
  };
  return [
    defineTool({
      name: "list_app_events",
      title: "List the app's events",
      description:
        "Every event a hook in apps/server/src/app/index.ts can run on: its name (the key under `hooks`), when it's sent, whether webhooks offer it too, and a sample payload with the exact shape the hook is given. Hooks run after the change is saved, at least once, retried for about a day if they throw.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      async handler() {
        return {
          events: appEventNames.map((name) => ({
            name,
            label: appEvents[name].label,
            description: appEvents[name].description,
            sentWhen: appEvents[name].sentWhen,
            webhook: (webhookEventIds as readonly string[]).includes(name),
            sample: appEvents[name].sample,
          })),
          file: "apps/server/src/app/index.ts",
          docs: "/docs/hooks",
        };
      },
    }),
    defineTool({
      name: "list_hooks",
      title: "List hooks and guards",
      description:
        "The hooks registered in code, by event (each one's name, timeout, last run and failures in the last 7 days), and the guards (beforeSignUp, beforeOrganizationCreate): whether one is registered and its recent refusals and failures. Events with no hook are left out.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      async handler(_input, { session }) {
        const overview = await hooks().overview(session.user.role === "admin");
        return {
          hooks: overview.events.flatMap((event) => event.hooks),
          guards: overview.guards,
          admin: "/admin/developers",
        };
      },
    }),
    defineTool({
      name: "hook_runs",
      title: "Read hook runs",
      description:
        "The latest 50 hook runs, newest first, filtered by event, hook or status (pending, succeeded, failed), each with its attempts so far and when it next tries. With a runId: that run's payload and every attempt's outcome, duration, error and stack trace (admins only), to see why a hook failed. Retry it from Admin → Developers, or run it locally with `pnpm hooks:fire <event>`.",
      audience: "admin",
      input: runsInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const { runId, ...query } = input;
        if (!runId) return hooks().runs(query);
        try {
          return {
            ...(await hooks().run(runId, session.user.role === "admin")),
            admin: `/admin/developers?run=${encodeURIComponent(runId)}`,
          };
        } catch (error) {
          if (error instanceof HTTPException && error.status === 404)
            throw new AgentToolFailure("NOT_FOUND", "No run has that id", 404);
          throw error;
        }
      },
    }),
  ];
}
