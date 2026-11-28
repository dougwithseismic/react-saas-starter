import {
  affiliateDecisions,
  type ExperimentAction,
  handbookSearchQuerySchema,
  handbookSlugSchema,
  notFoundSlug,
  pagePath,
  planIds,
  plans,
  sitePartSlugs,
} from "@repo/contracts";
import { z } from "zod";
import type { Admin } from "../admin/service.js";
import type { Affiliates } from "../affiliates/service.js";
import type { Auth } from "../auth/auth.js";
import type { Billing } from "../billing/service.js";
import type { Experiments } from "../experiments/service.js";
import type { Handbook } from "../handbook/service.js";
import type { Pages } from "../pages/service.js";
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
  // The handbook in `docs/handbook`; its tools answer 503 without one.
  handbook?: Handbook;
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
  const { auth, admin, affiliates, billing, experiments, pages } = services;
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
