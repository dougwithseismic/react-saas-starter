/*
 * The handbook's reference page, generated from the code on each request so
 * it can't drift: the API routes from the OpenAPI document, the server's
 * environment variables from its schema, and the blocks the page editor
 * offers from the contracts.
 */
import {
  basicBlockNames,
  experimentBlockNames,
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
    `- **Basic blocks** (any page): ${list(basicBlockNames)}.`,
    `- **Site sections** (the marketing template): ${list(siteBlockNames)}.`,
    `- **Experiments**: ${list(experimentBlockNames)}. A \`SplitTest\` holds one \`SplitArm\` per variant.`,
    "",
    "The server stores and the renderer resolves only these names (`pageComponentNames` in `packages/contracts/src/pages.ts`). A new block needs its name there and a component in the web app's resolver; see [Site editor and pages](site-editor).",
  ].join("\n");
}

export function referenceMarkdown(input: {
  document: OpenApiLike;
  environment: z.ZodObject;
}) {
  return `Generated from the running code each time it's opened, so it always matches this build.

## API routes

Every route in the OpenAPI document, grouped by tag. "Signed in" routes need a session cookie; admin routes also check the user's \`role\` on the server. The interactive reference is at \`/docs\` and the raw document at \`/openapi.json\`.

${routesMarkdown(input.document)}

## Environment variables

The server reads these at start-up (\`apps/server/src/config/env.ts\`) and refuses to start when a required one is missing or malformed.

${environmentMarkdown(input.environment)}

## Page editor blocks

${blocksMarkdown()}
`;
}
