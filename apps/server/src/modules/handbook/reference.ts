/*
 * The handbook's reference page, generated from the code on each request so
 * it can't drift: the API routes from the OpenAPI document, the server's
 * environment variables from its schema, the blocks the page editor offers
 * from the contracts, and the agent tools from their registry.
 */
import {
  basicBlockNames,
  experimentBlockNames,
  layoutBlockNames,
  siteBlockNames,
} from "@repo/contracts";
import type { z } from "zod";

type Operation = {
  summary?: string;
  description?: string;
  tags?: string[];
  security?: unknown[];
  responses?: Record<string, { description?: string } | undefined>;
};
export type OpenApiLike = { paths?: Record<string, object | undefined> };

const methods = ["get", "post", "put", "patch", "delete"] as const;

const cell = (text: string) =>
  text.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();

export function routesMarkdown(document: OpenApiLike) {
  const groups = new Map<string, string[]>();
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    if (!item) continue;
    for (const method of methods) {
      const operation = (item as Record<string, Operation | undefined>)[method];
      if (!operation) continue;
      const tag = operation.tags?.[0] ?? "Other";
      // Routes here describe themselves through their success response.
      const success = Object.entries(operation.responses ?? {}).find(([code]) =>
        code.startsWith("2"),
      )?.[1];
      const what =
        operation.summary ??
        operation.description ??
        success?.description ??
        "";
      const auth = operation.security?.length ? "signed in" : "public";
      const rows = groups.get(tag) ?? [];
      rows.push(
        `| \`${method.toUpperCase()}\` | \`${path}\` | ${auth} | ${cell(what)} |`,
      );
      groups.set(tag, rows);
    }
  }
  if (groups.size === 0) return "No routes are registered.";
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([tag, rows]) =>
        `### ${tag}\n\n| Method | Path | Access | What it does |\n| --- | --- | --- | --- |\n${rows.join("\n")}`,
    )
    .join("\n\n");
}

// Names only: a variable's value never leaves the server. A variable is
// required when the schema refuses it missing.
export function environmentMarkdown(schema: z.ZodObject) {
  const rows = Object.entries(schema.shape).map(([name, field]) => {
    const missing = (field as z.ZodType).safeParse(undefined);
    const state = !missing.success
      ? "required"
      : missing.data === undefined
        ? "optional"
        : "has a default";
    return `| \`${name}\` | ${state} |`;
  });
  return `| Variable | When unset |\n| --- | --- |\n${rows.join("\n")}`;
}

export function blocksMarkdown() {
  const list = (names: readonly string[]) =>
    names.map((name) => `\`${name}\``).join(", ");
  return [
    `- **Layout primitives** (any page, nestable, styled per breakpoint): ${list([...basicBlockNames, ...layoutBlockNames])}.`,
    `- **Site sections** (the marketing template): ${list(siteBlockNames)}.`,
    `- **Experiments**: ${list(experimentBlockNames)}. A \`SplitTest\` holds one \`SplitArm\` per variant.`,
    "",
    "The server stores and the renderer resolves only these names (`pageComponentNames` in `packages/contracts/src/pages.ts`). A new block needs its name there and a component in the web app's resolver; see [Site editor and pages](site-editor).",
  ].join("\n");
}

/** What the reference shows of an agent tool. */
export type ReferenceTool = {
  name: string;
  title: string;
  audience: string;
  description: string;
  annotations: { readOnlyHint?: boolean };
};

export function agentToolsMarkdown(tools: ReferenceTool[]) {
  if (tools.length === 0) return "No agent tools are registered.";
  const cell = (text: string) => text.replace(/\|/g, "\\|");
  const rows = tools.map(
    (tool) =>
      `| \`${tool.name}\` | ${tool.audience} | ${tool.annotations.readOnlyHint ? "reads" : "writes"} | ${cell(tool.description)} |`,
  );
  return `| Tool | Who | Kind | What it does |\n| --- | --- | --- | --- |\n${rows.join("\n")}`;
}

export function referenceMarkdown(input: {
  document: OpenApiLike;
  environment: z.ZodObject;
  tools?: ReferenceTool[];
}) {
  return `Generated from the running code each time it's opened, so it always matches this build.

## API routes

Every route in the OpenAPI document, grouped by tag. "Signed in" routes need a session cookie; admin routes also check the user's \`role\` on the server. The interactive reference is at \`/docs/api\` and the raw document at \`/openapi.json\`.

${routesMarkdown(input.document)}

## Environment variables

The server reads these at start-up (\`apps/server/src/config/env.ts\`) and refuses to start when a required one is missing or malformed.

${environmentMarkdown(input.environment)}

## Page editor blocks

${blocksMarkdown()}

## Agent tools

Browser agents get these through WebMCP on the site, and other agents through MCP at \`POST /api/mcp\`; each caller sees only the tools for who they are. Tools that write are off until an admin turns them on at Admin → Agents, where descriptions can be reworded too. See [Agent tools](agent-tools).

${agentToolsMarkdown(input.tools ?? [])}
`;
}
