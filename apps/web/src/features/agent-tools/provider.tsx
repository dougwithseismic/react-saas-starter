import type { AgentToolCallResult, AgentToolDescriptor } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { sessionOptions } from "../auth/queries";
import { findModelContext, type WebMcpTool } from "./model-context";
import { agentToolsOptions, callAgentTool } from "./queries";
import { createRegistrar, type DesiredTool } from "./registrar";

// One per page, so the admin page can show what is registered right now.
const registrar = createRegistrar((name, error) => {
  // Never break the page over a tool the browser refused.
  console.warn(
    `WebMCP refused the ${name} tool:`,
    error instanceof Error ? error.message : error,
  );
});
let pendingClear: ReturnType<typeof setTimeout> | undefined;

/** A tool's outcome in MCP's result shape, which agents already read. */
export function toolResult(outcome: AgentToolCallResult) {
  if (!outcome.ok)
    return {
      content: [{ type: "text", text: outcome.error.message }],
      structuredContent: { error: outcome.error },
      isError: true,
    };
  return {
    content: [{ type: "text", text: JSON.stringify(outcome.result) }],
    structuredContent: outcome.result,
    isError: false,
  };
}

/** A server tool as a WebMCP tool whose execute calls the API. */
export function serverTool(descriptor: AgentToolDescriptor): WebMcpTool {
  return {
    name: descriptor.name,
    title: descriptor.title,
    description: descriptor.description,
    inputSchema: descriptor.inputSchema,
    annotations: {
      readOnlyHint: descriptor.annotations.readOnlyHint,
      consequentialHint: !descriptor.annotations.readOnlyHint,
    },
    execute: async (input, options) =>
      toolResult(
        await callAgentTool(descriptor.name, input ?? {}, options?.signal),
      ),
  };
}

type Router = ReturnType<typeof useRouter>;

/** Tools that run in the page itself, without the server. */
export function clientTools(router: Router): WebMcpTool[] {
  return [
    {
      name: "navigate",
      title: "Navigate",
      description:
        "Opens a page of this site or app by its path, such as /pricing, /account or /admin. Use list_site_pages for the site's pages.",
      inputSchema: {
        type: "object",
        properties: {
          path: {
            type: "string",
            pattern: "^/(?![/\\\\])",
            maxLength: 300,
            description: "A path on this site, starting with /",
          },
        },
        required: ["path"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        const path = typeof input.path === "string" ? input.path : "";
        // Same-origin paths only: never //host, /\\host or a full URL.
        if (
          !/^\/(?![/\\])/.test(path) ||
          path.length > 300 ||
          new URL(path, window.location.origin).origin !==
            window.location.origin
        )
          return toolResult({
            ok: false,
            error: {
              code: "INVALID_INPUT",
              message: "Give a path on this site, starting with /",
            },
          });
        await router.navigate({ href: path });
        return toolResult({
          ok: true,
          result: { path: router.state.location.href },
        });
      },
    },
    {
      name: "get_current_page",
      title: "Get current page",
      description:
        "Returns the page the visitor is on: its path, title and main heading.",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      async execute() {
        return toolResult({
          ok: true,
          result: {
            path: router.state.location.pathname,
            search: router.state.location.searchStr,
            title: document.title,
            heading: document.querySelector("h1")?.textContent?.trim() ?? null,
          },
        });
      },
    },
  ];
}

/** Whether this browser exposes WebMCP, and the tools registered right now. */
export function useWebMcp() {
  const found = useMemo(findModelContext, []);
  const registered = useSyncExternalStore(
    registrar.subscribe,
    registrar.registered,
    registrar.registered,
  );
  return { source: found?.source ?? null, registered };
}

/**
 * Registers the visitor's tools with the browser's agent, and re-registers
 * them when they sign in or out or an admin changes the set. Mounted once at
 * the app root; renders nothing, and does nothing without WebMCP.
 */
export function AgentTools() {
  const found = useMemo(findModelContext, []);
  const router = useRouter();
  const session = useQuery({ ...sessionOptions, enabled: found !== null });
  const userId = session.data?.user.id ?? null;
  const tools = useQuery({
    ...agentToolsOptions(userId),
    enabled: found !== null && !session.isPending,
  });
  const data = tools.data?.tools;
  useEffect(() => {
    if (!found) return;
    clearTimeout(pendingClear);
    const local = clientTools(router);
    const names = new Set(local.map((tool) => tool.name));
    const desired: DesiredTool[] = [
      ...local.map((tool) => ({ tool, key: "client" })),
      ...(data ?? [])
        .filter((descriptor) => !names.has(descriptor.name))
        .map((descriptor) => ({
          tool: serverTool(descriptor),
          key: JSON.stringify(descriptor),
        })),
    ];
    registrar.sync(found.context, desired);
  }, [found, router, data]);
  useEffect(() => {
    if (!found) return;
    // Deferred, so React's mount-unmount-mount in development keeps them.
    return () => {
      pendingClear = setTimeout(() => registrar.clear(), 0);
    };
  }, [found]);
  return null;
}
