import {
  affiliateDecisions,
  type ExperimentAction,
  experimentTemplateIdSchema,
  experimentTemplates,
  handbookSearchQuerySchema,
  handbookSlugSchema,
  notFoundSlug,
  pagePath,
  pageRuleAudiences,
  pageRuleCreateSchema,
  pageTextInputSchema,
  pageTranslationSaveSchema,
  planIds,
  plans,
  siteLanguage,
  sitePartSlugs,
  slugFromPath,
  splitLanguage,
  toEventGoal,
  translationInstructions,
  variantWriterInputSchema,
  variantWriterLimits,
} from "@repo/contracts";
import { z } from "zod";
import type { Admin } from "../admin/service.js";
import type { Affiliates } from "../affiliates/service.js";
import type { Auth } from "../auth/auth.js";
import type { Billing } from "../billing/service.js";
import type { Experiments } from "../experiments/service.js";
import {
  type VariantWriter,
  WriterUnavailable,
} from "../experiments/writer.js";
import type { Handbook } from "../handbook/service.js";
import type { Pages } from "../pages/service.js";
import type { PageTranslations } from "../pages/translations.js";
import type { PageRules } from "../personalisation/service.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  noInput,
} from "./registry.js";

/** The services tools call, so authorization and rules stay in their modules. */
export type AgentToolServices = {
  auth: Auth;
  admin: Admin;
  affiliates: Affiliates;
  billing: Billing;
  experiments: Experiments;
  pages: Pages;
  // Page translations (PRD 54): agents translate, the server calls no model.
  translations: PageTranslations;
  pageRules: PageRules;
  // The handbook in `docs/handbook`; its tools answer 503 without one.
  handbook?: Handbook;
  // Writes test variants (PRD 52); without ANTHROPIC_API_KEY there is none
  // and write_variants answers 503.
  writer?: VariantWriter;
};

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;
const id = (what: string) =>
  z.string().min(1).max(200).describe(`The ${what}'s id`);

/**
 * The starting tools. A module adds its own by appending here; each handler
 * calls the module's service with the caller's session, never the database.
 */
export function startingTools(services: AgentToolServices): AgentTool[] {
  const {
    auth,
    admin,
    affiliates,
    billing,
    experiments,
    pages,
    translations,
    pageRules,
  } = services;
  const language = (code: string) => ({
    code,
    name: siteLanguage(code)?.name ?? code,
  });
  const handbook = () => {
    if (!services.handbook)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "The handbook isn't loaded on this server",
        503,
      );
    return services.handbook;
  };
  return [
    // Public.
    defineTool({
      name: "list_site_pages",
      title: "List site pages",
      description:
        "Lists the public pages of the marketing site with their titles and addresses.",
      audience: "public",
      input: noInput,
      annotations: readOnly,
      async handler() {
        const all = await pages.list();
        return {
          pages: all
            .filter(
              (page) =>
                page.status === "published" &&
                !sitePartSlugs.includes(page.slug) &&
                page.slug !== notFoundSlug,
            )
            .map((page) => ({ title: page.title, path: pagePath(page.slug) })),
        };
      },
    }),
    defineTool({
      name: "get_pricing",
      title: "Get pricing",
      description:
        "Returns each plan with its price, trial length and what it includes (seats, projects, features).",
      audience: "public",
      input: noInput,
      annotations: readOnly,
      async handler() {
        return {
          billingEnabled: billing.enabled,
          plans: planIds.map((planId) => plans[planId]),
        };
      },
    }),
    defineTool({
      name: "get_affiliate_terms",
      title: "Get affiliate terms",
      description:
        "Returns the affiliate program's terms for someone joining without a group link: commission rate, how long it is paid, the cookie window, refund hold and payout minimums.",
      audience: "public",
      input: noInput,
      annotations: readOnly,
      async handler() {
        return { terms: (await affiliates.program({})).terms };
      },
    }),

    // Signed-in users.
    defineTool({
      name: "get_my_account",
      title: "Get my account",
      description:
        "Returns the signed-in user's name, email, role and the organisations they belong to.",
      audience: "user",
      input: noInput,
      annotations: readOnly,
      async handler(_input, { session, headers }) {
        const organisations = await auth.api.listOrganizations({ headers });
        return {
          user: {
            id: session.user.id,
            name: session.user.name,
            email: session.user.email,
            emailVerified: session.user.emailVerified,
            role: session.user.role ?? "user",
          },
          activeOrganizationId: session.session.activeOrganizationId ?? null,
          organisations: organisations.map((organisation) => ({
            id: organisation.id,
            name: organisation.name,
            slug: organisation.slug,
          })),
        };
      },
    }),
    defineTool({
      name: "get_my_subscription",
      title: "Get my subscription",
      description:
        "Returns an organisation's plan, subscription status and entitlements. Uses the active organisation, or the user's first, when no id is given. The user must be a member.",
      audience: "user",
      input: z
        .object({ organizationId: id("organisation").optional() })
        .strict(),
      annotations: readOnly,
      async handler(input, { session, headers }) {
        let organizationId =
          input.organizationId ?? session.session.activeOrganizationId;
        if (!organizationId) {
          const organisations = await auth.api.listOrganizations({ headers });
          organizationId = organisations[0]?.id;
        }
        if (!organizationId)
          return { organization: null, message: "No organisation yet" };
        return billing.summary(organizationId, session.user.id);
      },
    }),
    defineTool({
      name: "get_my_affiliate_summary",
      title: "Get my affiliate summary",
      description:
        "Returns the signed-in user's affiliate status, link, earnings and latest commissions, or just the terms if they haven't applied.",
      audience: "user",
      input: noInput,
      annotations: readOnly,
      async handler(_input, { session }) {
        return affiliates.overview(session.user.id);
      },
    }),

    // Admins.
    defineTool({
      name: "get_admin_overview",
      title: "Get admin overview",
      description:
        "Returns counts of users, organisations, active subscriptions, pages and affiliates.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      async handler() {
        return admin.overview();
      },
    }),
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
    defineTool({
      name: "list_affiliate_applications",
      title: "List affiliate applications",
      description:
        "Lists affiliate applications waiting for a decision, with each applicant's website and pitch.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      async handler() {
        return { applications: await affiliates.applications() };
      },
    }),
    defineTool({
      name: "decide_affiliate_application",
      title: "Decide an affiliate application",
      description:
        "Approves, rejects, suspends or reinstates an affiliate. Approving gives them a referral code.",
      audience: "admin",
      input: z
        .object({
          affiliateId: id("affiliate"),
          decision: z.enum(affiliateDecisions),
        })
        .strict(),
      annotations: writes,
      async handler(input, { session }) {
        return affiliates.decide(
          input.affiliateId,
          input.decision,
          session.user.id,
        );
      },
    }),
    // AI-written variants (PRD 52), used by the editor's "Write variants".
    defineTool({
      name: "write_variants",
      title: "Write variants",
      description: `Rewrites a section's text into up to ${variantWriterLimits.variants} variants worth A/B testing. Send the text field by field (key, label, text); each variant returns every field with the same key, so structure, links and images stay as they are. Writes nothing: start a test with the variants you like. Limited to ${variantWriterLimits.perHour} calls an hour per admin.`,
      audience: "admin",
      input: variantWriterInputSchema,
      annotations: { ...readOnly, openWorldHint: true },
      // It changes nothing, but each call is a paid model call: viewers
      // can't, and each admin gets a budget per hour.
      viewers: false,
      limit: { limit: variantWriterLimits.perHour, windowMs: 3_600_000 },
      async handler(input) {
        const writer = services.writer;
        if (!writer)
          throw new AgentToolFailure(
            "TOOL_ERROR",
            "Writing variants needs an Anthropic API key. Set ANTHROPIC_API_KEY on the server.",
            503,
          );
        const written = await writer.write(input).catch((error: unknown) => {
          if (error instanceof WriterUnavailable)
            throw new AgentToolFailure("TOOL_ERROR", error.message, 503);
          throw error;
        });
        if (!written.variants.length)
          throw new AgentToolFailure(
            "CONFLICT",
            "The writer didn't come back with anything new. Try another instruction.",
            409,
          );
        return written;
      },
    }),
    // Translating the site (PRD 54): an agent reads a page's words and
    // saves its translation into the language's draft.
    defineTool({
      name: "get_page_text",
      title: "Get page text",
      description:
        "Returns a site page's words for translating into one of the site's other languages: every text field as key, label and text in the default language, with the existing translation's text where there is one, the translation's status and baseUpdatedAt to send back with save_page_translation. Find pages with list_site_pages; the header, footer and not-found page need their pageId.",
      audience: "admin",
      input: pageTextInputSchema,
      annotations: readOnly,
      async handler(input) {
        const site = await pages.languages();
        const all = await pages.list();
        const slug = input.path
          ? slugFromPath(splitLanguage(input.path, site.languages).path)
          : null;
        const page = all.find((entry) =>
          input.pageId ? entry.id === input.pageId : entry.slug === slug,
        );
        if (!page)
          throw new AgentToolFailure(
            "NOT_FOUND",
            input.pageId
              ? "There's no page with that id"
              : "There's no page at that address",
            404,
          );
        const text = await translations.text(page.id, input.language);
        const addressed =
          !sitePartSlugs.includes(page.slug) && page.slug !== notFoundSlug;
        return {
          page: {
            id: page.id,
            title: page.title,
            path: addressed ? pagePath(page.slug) : null,
          },
          language: language(input.language),
          defaultLanguage: language(site.defaultLanguage),
          siteLanguages: site.languages.map(language),
          translation: text.translation && {
            status: text.translation.status,
            hasUnpublishedChanges: text.translation.hasUnpublishedChanges,
            updatedAt: text.translation.updatedAt,
          },
          baseUpdatedAt: text.baseUpdatedAt,
          instructions: translationInstructions,
          fields: text.fields,
        };
      },
    }),
    defineTool({
      name: "save_page_translation",
      title: "Save a page translation",
      description:
        "Saves translated text into a page's draft in one of the site's other languages, by the keys get_page_text returned, starting the translation if there's none. Only text changes: blocks, links and images stay as they are, and a field whose Markdown link or web addresses differ from the original's is refused. Never publishes: a person reviews and publishes it in the editor. Refused with CONFLICT when the draft changed since get_page_text (a person editing wins); read it again and retry.",
      audience: "admin",
      input: pageTranslationSaveSchema,
      annotations: writes,
      async handler(input, { session }) {
        const translation = await translations.saveText(
          session.user.id,
          input.pageId,
          input.language,
          input.fields,
          input.baseUpdatedAt,
        );
        return {
          translation,
          editor: `/admin/pages/${encodeURIComponent(input.pageId)}/edit?language=${input.language}`,
          message: `Saved ${input.fields.length} field${input.fields.length === 1 ? "" : "s"} to the ${language(input.language).name} draft. Nothing is published until a person publishes it in the editor.`,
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
        const page = (await pages.list()).find(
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
      description: `Shows a finished page test's variant to one audience from now on, without testing: a device (${pageRuleAudiences.device.join(", ")}) or a source (${pageRuleAudiences.source.join(", ")}). Replaces any rule for the same page and audience. Use get_experiment_results to pick the variant.`,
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

    // The handbook: how every part of the product works and how to change it.
    defineTool({
      name: "list_handbook_pages",
      title: "List handbook pages",
      description:
        "Lists the handbook's pages: how each part of this product works, where it lives in the code, how to change it and the rules not to break. Read a page with read_handbook_page.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      async handler() {
        const pages = await handbook().list();
        return {
          pages: pages.map(({ slug, title, summary, area }) => ({
            slug,
            title,
            summary,
            area,
          })),
        };
      },
    }),
    defineTool({
      name: "read_handbook_page",
      title: "Read a handbook page",
      description:
        "Returns one handbook page as Markdown, by its slug from list_handbook_pages. The page 'reference' lists every API route, environment variable and page block.",
      audience: "admin",
      input: z
        .object({
          slug: handbookSlugSchema.describe("The page's slug, e.g. billing"),
        })
        .strict(),
      annotations: readOnly,
      async handler(input) {
        const page = await handbook().page(input.slug);
        if (!page)
          throw new AgentToolFailure(
            "NOT_FOUND",
            `There's no handbook page called ${input.slug}`,
            404,
          );
        return {
          slug: page.slug,
          title: page.title,
          source: page.source,
          markdown: page.markdown,
        };
      },
    }),
    defineTool({
      name: "search_handbook",
      title: "Search the handbook",
      description:
        "Finds handbook pages that mention a word or phrase, with the nearest heading and the matching line.",
      audience: "admin",
      input: handbookSearchQuerySchema.strict(),
      annotations: readOnly,
      async handler(input) {
        return { results: await handbook().search(input.q) };
      },
    }),
  ];
}
