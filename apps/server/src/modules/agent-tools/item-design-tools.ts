/*
 * Designs for agents (PRD 155, part C; PRD 156, parts A2 and C2): list a
 * source's designs (list_event_designs, list_product_designs,
 * list_category_designs, list_course_designs) and choose the one an item's
 * page is drawn with, as its Page design card does. Events choose with
 * their own tool (a series' date can take its later dates with it);
 * products, categories and courses with choose_product_design,
 * choose_category_design and choose_course_design. Choosing is a write: off until an admin
 * turns it on in Admin → Agent tools, and audited as the admin's choice.
 */
import { type DesignSourceId, designSources } from "@repo/contracts";
import { z } from "zod";
import type { AuditAlso } from "../../lib/context.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

/** A source's designs as the tools read them. */
type DesignList = {
  designs: {
    id: string;
    title: string;
    isDefault: boolean;
    published: boolean;
    uses: number;
  }[];
  following: number;
};
/** Every design's id and name. */
type DesignNames = () => Promise<{ id: string; title: string }[]>;

const unavailable = (source: DesignSourceId) =>
  new AgentToolFailure(
    "TOOL_ERROR",
    `${designSources[source].one[0]?.toUpperCase()}${designSources[source].one.slice(1)} designs aren't available here`,
    503,
  );

/** What the tools say a design is: by id or name, or "default". */
export const designField = (source: DesignSourceId) =>
  z
    .string()
    .min(1)
    .max(200)
    .describe(
      `The design's id or name, from list_${source}_designs, or "default" for whichever design is the default`,
    );

/** list_<source>_designs: the designs, as the source's Designs tab lists them. */
export function designListTool(
  source: DesignSourceId,
  list: (() => Promise<DesignList>) | undefined,
): AgentTool {
  const { one, many, area } = designSources[source];
  return defineTool({
    name: `list_${source}_designs`,
    title: `List the ${one} page designs`,
    description: `The designs ${many}' pages are drawn with, as Admin → ${area} → Designs lists them: each one's id, name, whether it's the default (every ${one} without a design of its own uses it) or a draft (its ${many} show the default until it's published), and how many ${many} chose it. Designs are pages, edited in the page editor with the ${one}'s fields; choose one with choose_${source}_design.`,
    audience: "admin",
    input: z.object({}).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false },
    async handler() {
      if (!list) throw unavailable(source);
      const found = await list();
      return {
        designs: found.designs.map((design) => ({
          id: design.id,
          name: design.title,
          isDefault: design.isDefault,
          draft: !design.published,
          [many]: design.uses,
          edit: `/admin/pages/${design.id}/edit`,
        })),
        onDefault: found.following,
      };
    },
  });
}

/**
 * The design an agent named, by id or name (null for "default"); refused
 * when none or several are called that.
 */
export async function designNamed(
  source: DesignSourceId,
  names: DesignNames,
  named: string,
) {
  const wanted = named.trim();
  if (wanted.toLowerCase() === "default") return null;
  const matches = (await names()).filter(
    (design) =>
      design.id === wanted ||
      design.title.toLowerCase() === wanted.toLowerCase(),
  );
  const [found, ...more] = matches;
  if (!found)
    throw new AgentToolFailure(
      "NOT_FOUND",
      `There's no ${designSources[source].one} design called ${wanted}: list_${source}_designs has their names`,
      404,
    );
  if (more.length)
    throw new AgentToolFailure(
      "CONFLICT",
      `${matches.length} designs are called ${wanted}: give the id`,
      409,
    );
  return found.id;
}

/**
 * list_<source>_designs and choose_<source>_design, for a source whose
 * items choose alone (a product, a category, a course).
 */
export function itemDesignTools({
  source,
  designs,
  chosen,
  review,
}: {
  source: Exclude<DesignSourceId, "event">;
  designs?: {
    list: () => Promise<DesignList>;
    names: DesignNames;
    choose: (
      id: string,
      input: { designId: string | null },
    ) => Promise<{
      id: string;
      designId: string | null;
      design: string | null;
      item: string;
    }>;
  };
  /** The audit entry a choice records, as the item's own route does. */
  chosen: Pick<AuditAlso, "action" | "targetType">;
  /** Where an admin reviews the item. */
  review: (id: string) => string;
}): AgentTool[] {
  const { one } = designSources[source];
  return [
    designListTool(source, designs?.list),
    defineTool({
      name: `choose_${source}_design`,
      title: `Choose a ${one}'s page design`,
      description: `Sets the design a ${one}'s page is drawn with, as the Page design card in its editor does: one of list_${source}_designs' designs by id or name, or "default" to follow the default. It changes the page at once if the ${one} is on the site.`,
      audience: "admin",
      input: z
        .object({
          id: z
            .string()
            .min(1)
            .max(200)
            .describe(`The ${one}'s id or address (its slug)`),
          design: designField(source),
        })
        .strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
      async handler(input, { auditAlso }) {
        if (!designs) throw unavailable(source);
        const designId = await designNamed(source, designs.names, input.design);
        const made = await designs.choose(input.id, { designId });
        const design = made.design ?? "Default";
        auditAlso({
          action: chosen.action,
          targetType: chosen.targetType,
          targetId: made.id,
          targetLabel: made.item,
          details: { designId: made.designId, design },
        });
        return {
          [one]: made.id,
          design,
          designId: made.designId,
          review: review(made.id),
        };
      },
    }),
  ];
}
