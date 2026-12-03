/*
 * The design map for agents (PRD 107): read-only, so a coding agent can find
 * a component by name, see where it's used and know which file to open
 * before it changes anything. The same manifest Admin → Design draws, and
 * the site's pages with the blocks each one uses. Paths and lines only.
 */
import {
  type DesignRecord,
  designKinds,
  isDesignComponent,
} from "@repo/contracts";
import { z } from "zod";
import type { Design } from "../design/service.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;

/** Records listed per call, and matches shown in full. */
const listLimit = 100;
const detailLimit = 20;

const inputSchema = z
  .object({
    q: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .describe(
        "Part of a name, code name, id or file, e.g. PricingPlans, Button or /admin/pages. Matches come back with their props and where they're used.",
      ),
    kind: z
      .enum(designKinds)
      .optional()
      .describe(
        "Only app routes, site blocks, UI kit components or feature components",
      ),
  })
  .strict();

function matches(record: DesignRecord, q: string) {
  const query = q.toLowerCase();
  return [record.name, record.code, record.id, record.file].some((value) =>
    value.toLowerCase().includes(query),
  );
}

export function designTools({ design }: { design?: Design }): AgentTool[] {
  const service = () => {
    if (!design)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "The design map isn't available here",
        503,
      );
    return design;
  };
  return [
    defineTool({
      name: "get_design_map",
      title: "Get the design map",
      description:
        "The product's design map, as Admin → Design shows it: every app route, site block, UI kit component and feature component (the app's own, with a workshop; id, name, file and line), and the site's pages with their state (draft, published, scheduled, locked, in an experiment) and the blocks each one uses. Search with q to get a component's props, what it renders and where it's used, before you open its file.",
      audience: "admin",
      input: inputSchema,
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        const map = service();
        const [manifest, pages] = await Promise.all([
          map.manifest(),
          map.pages(),
        ]);
        if (!manifest)
          throw new AgentToolFailure(
            "TOOL_ERROR",
            "The design manifest hasn't been built. Run pnpm design:manifest.",
            503,
          );
        const counts = Object.fromEntries(
          designKinds.map((kind) => [
            kind,
            manifest.records.filter((record) => record.kind === kind).length,
          ]),
        );
        const found = manifest.records.filter(
          (record) =>
            (!input.kind || record.kind === input.kind) &&
            (!input.q || matches(record, input.q)),
        );
        const routesRendering = (id: string) =>
          manifest.records
            .filter((record) => record.renders.includes(id))
            .map((record) => record.path ?? record.id);
        const pagesUsing = (block: string) =>
          pages
            .filter((page) => page.nodes.some((node) => node.block === block))
            .map((page) => page.path);
        return {
          generatedAt: manifest.generatedAt,
          counts,
          records: found.slice(0, listLimit).map((record, index) => {
            const summary = {
              id: record.id,
              kind: record.kind,
              name: record.name,
              code: record.code,
              group: record.group,
              file: record.file,
              line: record.line,
              ...(record.path ? { path: record.path } : {}),
              ...(isDesignComponent(record.kind) ? { uses: record.uses } : {}),
            };
            if (!input.q || index >= detailLimit) return summary;
            return {
              ...summary,
              ...(record.about ? { about: record.about } : {}),
              ...(record.module ? { module: record.module } : {}),
              props: record.props,
              moreProps: record.moreProps,
              ...(record.kind === "route" ? { renders: record.renders } : {}),
              ...(isDesignComponent(record.kind)
                ? { usedBy: routesRendering(record.id) }
                : {}),
              ...(record.kind === "block"
                ? { usedOn: pagesUsing(record.code) }
                : {}),
            };
          }),
          more: Math.max(0, found.length - listLimit),
          pages: pages.map((page) => {
            const blocks = new Map<string, number>();
            for (const node of page.nodes)
              blocks.set(node.block, (blocks.get(node.block) ?? 0) + 1);
            return {
              path: page.path,
              title: page.title,
              status: page.status,
              hasUnpublishedChanges: page.hasUnpublishedChanges,
              publishAt: page.publishAt,
              unpublishAt: page.unpublishAt,
              locked: page.locked,
              password: page.password,
              experiments: page.experiments,
              blocks: Object.fromEntries(blocks),
            };
          }),
        };
      },
    }),
  ];
}
