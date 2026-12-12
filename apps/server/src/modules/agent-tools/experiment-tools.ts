import {
  type ExperimentAction,
  experimentTemplateIdSchema,
  experimentTemplates,
  isTestableSection,
  pageContentInputSchema,
  pagePath,
  pageRuleAudiences,
  pageRuleCreateSchema,
  type SerializedTree,
  sameLinks,
  sectionFields,
  sectionLabel,
  sectionTestInputSchema,
  sitePartSlugs,
  toEventGoal,
  wrapInSplitTest,
} from "@repo/contracts";
import { z } from "zod";
import type { Opportunities } from "../experiments/opportunities.js";
import type { Experiments } from "../experiments/service.js";
import type { Pages } from "../pages/service.js";
import type { PageRules } from "../personalisation/service.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  noInput,
} from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;
const id = (what: string) =>
  z.string().min(1).max(200).describe(`The ${what}'s id`);

/** Read-only experiment dashboard, opportunities, and results tools. */
export function experimentReadTools(services: {
  experiments: Experiments;
  opportunities: Opportunities;
}): AgentTool[] {
  const { experiments, opportunities } = services;
  return [
    defineTool({
      name: "get_experiments_dashboard",
      title: "Get experiments dashboard",
      description:
        "Returns every A/B experiment with its status, leader, progress and flags needing a decision, and daily activity over the last 30 days.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      async handler() {
        return experiments.dashboard();
      },
    }),
    // What to test next (PRD 65): the list Admin → Experiments shows.
    defineTool({
      name: "get_growth_opportunities",
      title: "Get growth opportunities",
      description:
        "Returns what to test next and why, best first, ranked on the server from this site's last 30 days of page views and sign-ups and its finished tests: pages with traffic and no test, pages converting well below the site's median, winners or leaders not yet on the page, tests worth retrying and audiences where a variant led. Each item has the page, its visitors, conversions and rate, a reason, a next step and a prompt to follow. Draft tests with propose_section_test or create_experiment; never start or apply them.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      async handler() {
        return opportunities.list();
      },
    }),
    defineTool({
      name: "get_experiment_results",
      title: "Get experiment results",
      description:
        "Returns one experiment's per-variant visitors, conversions, rates with intervals, uplift, chance to be best and a suggested winner.",
      audience: "admin",
      input: z.object({ experimentId: id("experiment") }).strict(),
      annotations: readOnly,
      async handler(input) {
        return experiments.results(input.experimentId);
      },
    }),
  ];
}

/** Experiment creation, section test proposals, audience targeting, and lifecycle tools (PRD 51, 57). */
export function experimentWriteTools(services: {
  experiments: Experiments;
  pages: Pages;
  pageRules: PageRules;
}): AgentTool[] {
  const { experiments, pages, pageRules } = services;
  return [
    // Agent-written tests (PRD 57): a section becomes a draft split test.
    defineTool({
      name: "propose_section_test",
      title: "Propose a section test",
      description:
        "Drafts a one-section A/B test on a site page from your rewrites of that section: the section as it is stays the control and each variant gets the text you send, by the keys get_page_text returned for that section. Only text changes; a field whose Markdown link or web addresses differ from the original's is refused. Never starts the test: a person reviews it, publishes the page and starts it (or set_experiment_status, when that tool is on).",
      audience: "admin",
      input: sectionTestInputSchema,
      annotations: writes,
      async handler(input, { session }) {
        const page = await pages.get(input.pageId).catch(() => null);
        if (!page)
          throw new AgentToolFailure(
            "NOT_FOUND",
            "There's no page with that id",
            404,
          );
        if (sitePartSlugs.includes(page.slug))
          throw new AgentToolFailure(
            "INVALID_INPUT",
            "The header and footer can't hold a test; pick a section of a page",
            400,
          );
        const tree = page.content as SerializedTree;
        if (!isTestableSection(tree, input.sectionId))
          throw new AgentToolFailure(
            "NOT_FOUND",
            `The page has no section ${input.sectionId} to test (a section already in a test can't hold another). Read get_page_text again for its sections.`,
            404,
          );
        const original = new Map(
          sectionFields(tree, input.sectionId).map((field) => [
            field.key,
            field,
          ]),
        );
        const unknown = new Set<string>();
        const relinked = new Set<string>();
        for (const variant of input.variants)
          for (const field of variant.fields) {
            const before = original.get(field.key);
            if (!before) unknown.add(field.key);
            else if (!sameLinks(before.text, field.text, before.format))
              relinked.add(before.label);
          }
        if (unknown.size)
          throw new AgentToolFailure(
            "INVALID_INPUT",
            `These keys aren't text in that section: ${[...unknown].join(", ")}. Use the keys get_page_text returned for it.`,
            400,
          );
        if (relinked.size)
          throw new AgentToolFailure(
            "INVALID_INPUT",
            `Keep the link addresses as they are in: ${[...relinked].join(", ")}.`,
            400,
          );
        const names = input.variants.map((variant) => variant.name);
        if (
          new Set(["control", ...names.map((name) => name.toLowerCase())])
            .size !==
          names.length + 1
        )
          throw new AgentToolFailure(
            "INVALID_INPUT",
            "Give each variant its own name, other than Control",
            400,
          );
        const label = sectionLabel(tree, input.sectionId);
        // The PRD 52 path: a block test with one named arm per variant.
        const experiment = await experiments.create(session.user.id, {
          name: (input.name ?? `${label} on ${page.title}`).slice(0, 120),
          hypothesis: `Rewriting the ${label.toLowerCase()}'s text gets more ${input.goal === "subscribe" ? "subscriptions" : "sign-ups"}.`,
          kind: "block",
          pageId: page.id,
          goal: toEventGoal({ type: input.goal }),
          allocation: input.allocation,
          reward: "conversions",
          context: null,
          arms: names,
        });
        try {
          const { tree: content } = wrapInSplitTest(
            tree,
            input.sectionId,
            {
              id: experiment.id,
              arms: experiment.variants.map(({ key, name }) => ({ key, name })),
            },
            input.variants,
          );
          // A page full to its limit, or text past it, can't take the arms.
          const checked = pageContentInputSchema.safeParse(content);
          if (!checked.success)
            throw new AgentToolFailure(
              "INVALID_INPUT",
              checked.error.issues[0]?.message ??
                "The test doesn't fit the page",
              400,
            );
          await pages.update(session.user.id, page.id, {
            content: checked.data,
          });
        } catch (error) {
          // No test without its split test on the page.
          await experiments.remove(experiment.id).catch(() => undefined);
          throw error;
        }
        const experimentId = encodeURIComponent(experiment.id);
        return {
          experiment: {
            id: experiment.id,
            name: experiment.name,
            status: experiment.status,
            variants: experiment.variants.map(({ key, name }) => ({
              key,
              name,
            })),
          },
          editor: `/admin/pages/${encodeURIComponent(page.id)}/edit`,
          results: `/admin/experiments/${experimentId}`,
          message: `Drafted "${experiment.name}" with ${names.length} variant${names.length === 1 ? "" : "s"} against the original. Nothing runs until a person publishes the page and starts the test.`,
        };
      },
    }),
    // The growth loop (PRD 51): draft a test, show a winner to an audience.
    defineTool({
      name: "create_experiment",
      title: "Create experiment",
      description: `Drafts an A/B test on a published site page from one change: ${Object.entries(
        experimentTemplates,
      )
        .map(([key, template]) => `${key} (${template.label.toLowerCase()})`)
        .join(
          ", ",
        )}. Variant B gets the text you give. The test stays a draft until someone starts it (set_experiment_status).`,
      audience: "admin",
      input: z
        .object({
          page: z
            .string()
            .min(1)
            .max(200)
            .describe(
              'The page\'s address, e.g. "/pricing" (see list_site_pages)',
            ),
          name: z.string().trim().min(1).max(120),
          hypothesis: z.string().trim().max(500).optional(),
          change: experimentTemplateIdSchema.describe("What Variant B changes"),
          text: z
            .string()
            .trim()
            .min(1)
            .max(200)
            .describe(
              "The new headline, the new button label or the pricing highlight",
            ),
          goal: z
            .enum(["signup", "subscribe"])
            .default("signup")
            .describe(
              "What counts as a conversion (a button test counts its clicks)",
            ),
        })
        .strict(),
      annotations: writes,
      async handler(input, { session }) {
        const page = (await pages.list()).pages.find(
          (entry) =>
            entry.status === "published" &&
            !sitePartSlugs.includes(entry.slug) &&
            (pagePath(entry.slug) === input.page || entry.slug === input.page),
        );
        if (!page)
          throw new AgentToolFailure(
            "NOT_FOUND",
            "No published page at that address",
            404,
          );
        return experiments.create(session.user.id, {
          name: input.name,
          hypothesis: input.hypothesis ?? "",
          kind: "page",
          pageId: page.id,
          goal: toEventGoal({ type: input.goal }),
          allocation: "split",
          reward: "conversions",
          context: null,
          template: { id: input.change, text: input.text },
        });
      },
    }),
    defineTool({
      name: "show_variant_to_audience",
      title: "Show a variant to an audience",
      description: `Shows a finished page test's variant to one audience from now on, without testing: a device (${pageRuleAudiences.device.join(", ")}) a source (${pageRuleAudiences.source.join(", ")}) or a country (a two-letter ISO code such as DE; the site needs a country header in Site settings). Replaces any rule for the same page and audience. Use get_experiment_results to pick the variant.`,
      audience: "admin",
      input: pageRuleCreateSchema,
      annotations: writes,
      async handler(input, { session }) {
        return pageRules.create(input, session.user.id);
      },
    }),
    defineTool({
      name: "set_experiment_status",
      title: "Set experiment status",
      description:
        "Starts, pauses, resumes or completes an experiment. Completing can name the winning variant.",
      audience: "admin",
      input: z
        .object({
          experimentId: id("experiment"),
          action: z.enum(["start", "pause", "resume", "complete"]),
          winnerVariantId: z
            .string()
            .max(100)
            .nullable()
            .optional()
            .describe("Only for complete: the winning variant's id, or null"),
        })
        .strict(),
      annotations: writes,
      async handler(input) {
        const action: ExperimentAction =
          input.action === "complete"
            ? {
                action: "complete",
                winnerVariantId: input.winnerVariantId ?? null,
              }
            : { action: input.action };
        return experiments.act(input.experimentId, action);
      },
    }),
  ];
}
