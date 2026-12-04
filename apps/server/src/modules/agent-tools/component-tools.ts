/*
 * Reusable components for agents (PRD 78): read them, and place one on a
 * page an agent drafts. Both tools only read, for admins; writing variants
 * is PRD 109's. An instance an agent places is checked here against the
 * component it names, so a page is never saved with one that can't render.
 */
import {
  activeProps,
  componentInstanceBlock,
  instanceIssue,
} from "@repo/contracts";
import { z } from "zod";
import type { Components } from "../components/service.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  noInput,
} from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;

type Deps = { components?: Pick<Components, "list"> };

const getInputSchema = z
  .object({
    componentId: z
      .string()
      .min(1)
      .max(100)
      .describe("The component's id from list_components"),
  })
  .strict();

function service(components: Deps["components"]) {
  if (!components)
    throw new AgentToolFailure(
      "TOOL_ERROR",
      "Components aren't available here",
      503,
    );
  return components;
}

/**
 * Refuses a page's instances when a component, variant or value doesn't
 * fit: the section's number and what to fix.
 */
export async function checkPlacedInstances(
  components: Deps["components"],
  sections: readonly { block: string; props: Record<string, unknown> }[],
) {
  const placed = sections.flatMap((section, index) =>
    section.block === componentInstanceBlock ? [{ section, index }] : [],
  );
  if (placed.length === 0) return;
  const known = new Map(
    (await service(components).list()).components.map((each) => [
      each.id,
      each,
    ]),
  );
  for (const { section, index } of placed) {
    const props = section.props as {
      component: string;
      variant: string | null;
      values: Record<string, unknown>;
    };
    const component = known.get(props.component);
    const issue = component
      ? instanceIssue(
          { props: activeProps(component), variants: component.variants },
          props,
        )
      : `There's no component "${props.component}": use an id from list_components`;
    if (issue)
      throw new AgentToolFailure(
        "INVALID_INPUT",
        `Section ${index + 1}${component ? ` (${component.name})` : ""}: ${issue}`,
        400,
      );
  }
}

export function componentTools({ components }: Deps): AgentTool[] {
  return [
    defineTool({
      name: "list_components",
      title: "List components",
      description:
        "Lists the site's reusable components (in the page editor, Insert → Components): each one's id and name, its props (the fields an instance sets, by key, with their kind and options), its variants (id, name, whether it's still a draft that live pages don't show, its note and how many settings it changes), whether its draft has changes not yet published, the pages its instances are on (each page's instances, and whether the live page has one), how many split tests (running or finished, and draft), audiences and page templates hold one, and the components whose layers hold an instance of it (`inside`). Place one on a page you draft with import_page as a ComponentInstance section. Read one's layers with get_component.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      // The site's own content: only who edited it is masked (PRD 114).
      demo: "content",
      async handler() {
        const { components: list } = await service(components).list();
        return {
          components: list.map((component) => ({
            id: component.id,
            name: component.name,
            props: activeProps(component).map(
              ({ key, label, kind, options }) => ({
                key,
                label,
                kind,
                ...(options ? { options } : {}),
              }),
            ),
            variants: component.variants.map((variant) => ({
              id: variant.id,
              name: variant.name,
              draft: variant.draft,
              ...(variant.note ? { note: variant.note } : {}),
              changes: variant.overrides.length,
            })),
            publishedAt: component.publishedAt,
            hasUnpublishedChanges: component.hasUnpublishedChanges,
            usage: component.usage,
            elsewhere: component.elsewhere,
            inside: component.inside,
          })),
        };
      },
    }),
    defineTool({
      name: "get_component",
      title: "Get component",
      description:
        "Returns one component as the editor has it (its draft): its layers as a Craft.js tree (ROOT holds one layer, the main), its props with the layer and setting each one fills and its default, its variants with the settings each changes (layer, prop path and value, applied over the main), and the pages it's used on. Find ids with list_components.",
      audience: "admin",
      input: getInputSchema,
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        const { components: list } = await service(components).list();
        const component = list.find((each) => each.id === input.componentId);
        if (!component)
          throw new AgentToolFailure("NOT_FOUND", "No such component", 404);
        // A prop whose layer was removed waits for the next publish, unused.
        return { component: { ...component, props: activeProps(component) } };
      },
    }),
  ];
}
