import {
  affiliateDecisions,
  commissionSorts,
  commissionStatusSchema,
  pageHasAddress,
  pagePath,
  pageProtection,
  planIds,
  plans,
} from "@repo/contracts";
import { z } from "zod";
import { privacyFor } from "../../lib/demo-privacy.js";
import type { Admin } from "../admin/service.js";
import { affiliateView } from "../affiliates/privacy.js";
import type { Affiliates } from "../affiliates/service.js";
import type { Auth } from "../auth/auth.js";
import type { Billing } from "../billing/service.js";
import { lessonLockOf } from "../courses/locks.js";
import type { Pages } from "../pages/service.js";
import { type AgentTool, defineTool, noInput } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;
const id = (what: string) =>
  z.string().min(1).max(200).describe(`The ${what}'s id`);

/** Public, signed-in user, and admin overview tools. */
export function accountTools(services: {
  auth: Auth;
  admin: Admin;
  affiliates: Affiliates;
  billing: Billing;
  pages: Pages;
}): AgentTool[] {
  const { auth, admin, affiliates, billing, pages } = services;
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
      demo: "content",
      async handler() {
        const { pages: all } = await pages.list();
        const lessons = await pages.lessons.of(all);
        return {
          pages: all
            // Not those behind a password (PRD 80, parts C and H), nor a
            // draft course's lessons (PRD 99).
            .filter(
              (page) =>
                page.status === "published" &&
                pageHasAddress(page.slug) &&
                pageProtection(page) === null &&
                !lessonLockOf(page, lessons)?.hidden,
            )
            .map((page) => ({ title: page.title, path: pagePath(page.slug) })),
        };
      },
    }),
    defineTool({
      name: "get_pricing",
      title: "Get pricing",
      description:
        "Returns each plan with its price, trial length and what it includes (seats, projects, features). A plan can be bought yearly only when it's in soldYearly; yearlyPrice is just its label.",
      audience: "public",
      input: noInput,
      annotations: readOnly,
      demo: "content",
      async handler() {
        return {
          billingEnabled: billing.enabled,
          plans: planIds.map((planId) => plans[planId]),
          soldYearly: billing.plans().yearly,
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
      demo: "content",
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
  ];
}

/** Admin affiliate moderation and commission tools. */
export function affiliateAdminTools(services: {
  affiliates: Affiliates;
}): AgentTool[] {
  const { affiliates } = services;
  return [
    defineTool({
      name: "list_affiliate_applications",
      title: "List affiliate applications",
      description:
        "Lists affiliate applications waiting for a decision, with each applicant's website and pitch.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      async handler(_input, { session }) {
        return {
          applications: affiliateView(privacyFor(session.user)).affiliates(
            await affiliates.applications(),
          ),
        };
      },
    }),
    defineTool({
      name: "list_commissions",
      title: "List commissions",
      description:
        "Lists affiliate commissions, 50 a page, with totals per currency and status for everything the filter matches. Filter by status (pending, approved, paid, reversed), affiliate, group, campaign tag, earned dates (YYYY-MM-DD, UTC, both included) or a search over the affiliate, customer and invoice; sort by earned, amount, affiliate, status, approves or paid. Approved commissions are owed; record payouts in Admin → Affiliates.",
      audience: "admin",
      input: z
        .object({
          status: z.array(commissionStatusSchema).max(4).optional(),
          affiliateId: id("affiliate").optional(),
          groupId: id("group").optional(),
          tag: z.string().trim().min(1).max(100).optional(),
          from: z.iso.date().optional(),
          to: z.iso.date().optional(),
          q: z.string().trim().max(200).optional(),
          sort: z.enum(commissionSorts).optional(),
          dir: z.enum(["asc", "desc"]).optional(),
          page: z.number().int().min(1).max(1000).optional(),
        })
        .strict(),
      annotations: readOnly,
      async handler(input, { session }) {
        const privacy = privacyFor(session.user);
        return affiliateView(privacy).commissions(
          await affiliates.commissions({
            ...input,
            pageSize: 50,
            sampleOnly: privacy.limitsSearch(input.q),
          }),
        );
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
  ];
}
