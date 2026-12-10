import type { Hook } from "@hono/zod-openapi";
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminAffiliateDetailSchema,
  adminAffiliateListSchema,
  adminAffiliateSchema,
  adminCommissionListSchema,
  affiliateApplicationSchema,
  affiliateDashboardSchema,
  affiliateDecisionSchema,
  affiliateFlagSchema,
  affiliateInviteSchema,
  affiliateOverviewSchema,
  applicationListSchema,
  commissionQuerySchema,
  couponListSchema,
  createCouponSchema,
  createGroupSchema,
  createInviteSchema,
  createLinkSchema,
  errorResponseSchema,
  flagActionSchema,
  flagListSchema,
  flagQuerySchema,
  groupDetailSchema,
  groupListSchema,
  inviteListSchema,
  joinQuerySchema,
  linkListSchema,
  monthSchema,
  notificationSettingsSchema,
  payoutDetailsSchema,
  payoutListSchema,
  payoutQuerySchema,
  payoutSchema,
  payoutSettingsSchema,
  programOverviewSchema,
  publicProgramSchema,
  readOnlyMessage,
  recordPayoutSchema,
  referralVisitResultSchema,
  referralVisitSchema,
  setGroupSchema,
  setRateSchema,
  statementSchema,
  updateCouponSchema,
  updateGroupSchema,
  updateLinkSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { AppEnv } from "../../lib/context.js";
import { authenticated } from "../../middleware/authenticated.js";
import type { Auth } from "../auth/auth.js";
import { type AdminActor, type AdminEnv, adminAccess } from "./access.js";
import { actorPrivacy, affiliateView } from "./privacy.js";
import { referralCookie } from "./referrals.js";
import type { Affiliates } from "./service.js";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const error = (description: string) => ({
  description,
  content: json(errorResponseSchema),
});
type Security = Record<string, string[]>[];
const signedIn: Security = [{ sessionCookie: [] }];
const adminOrToken: Security = [
  { sessionCookie: [] },
  { affiliatesReadToken: [] },
];
const affiliateParams = z.object({ affiliateId: z.string().min(1).max(200) });
const monthParams = z.object({ month: monthSchema });
const flagParams = z.object({ flagId: z.string().min(1).max(200) });
const groupParams = z.object({ groupId: z.string().min(1).max(200) });
const inviteParams = z.object({ inviteId: z.string().min(1).max(200) });
const linkParams = z.object({ linkId: z.string().min(1).max(200) });
const couponParams = z.object({ couponId: z.string().min(1).max(200) });
const affiliateLinkParams = affiliateParams.merge(linkParams);
const groupFilter = z.object({ group: z.string().min(1).max(200).optional() });
const archiveSchema = z.object({ archived: z.boolean() });

// Answers a request that fails validation with the first problem found.
function invalid<E extends { Variables: { requestId: string } }>(): Hook<
  unknown,
  E,
  string,
  unknown
> {
  return (result, c) => {
    if (!result.success)
      return c.json(
        {
          error: {
            code: "INVALID_REQUEST",
            message: result.error.issues[0]?.message ?? "Check the request",
            requestId: c.get("requestId"),
          },
        },
        400,
      );
  };
}

// What the caller sees of people: masked for a read-only account.
const view = (c: Context<AdminEnv>) =>
  affiliateView(actorPrivacy(c.get("actor")));

function adminId(actor: AdminActor) {
  // Write routes refuse the token before the handler runs.
  if (actor.kind !== "admin") throw new Error("An admin is required");
  return actor.userId;
}

// Sets the referral cookie: first-party, HttpOnly, for the group's days.
function setReferral(c: Context, value: string, days: number, secure: boolean) {
  setCookie(c, referralCookie, value, {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    secure,
    maxAge: days * 86_400,
  });
}

// Short links at /r/<key>, outside /api so they read well when shared. The
// visit is counted and the cookie set here, so a link works without
// JavaScript and lands with attribution already in place.
export function shortLinkRoutes(affiliates: Affiliates, env: Environment) {
  return new OpenAPIHono<AppEnv>().openapi(
    createRoute({
      method: "get",
      path: "/r/{key}",
      tags: ["Affiliates"],
      request: { params: z.object({ key: z.string().max(200) }) },
      responses: {
        302: {
          description:
            "Sent on to the link's page (or the affiliate's group landing page for /r/<code>), with the referral cookie set when none is. An unknown link goes to the home page.",
        },
      },
    }),
    async (c) => {
      const result = await affiliates.shortLink(
        c.req.valid("param").key,
        c.req.header("cookie"),
        c.req.header("user-agent"),
      );
      if (result.cookie)
        setReferral(
          c,
          result.cookie.value,
          result.cookie.days,
          env.NODE_ENV === "production",
        );
      c.header("cache-control", "no-store");
      c.header("referrer-policy", "no-referrer-when-downgrade");
      return c.redirect(result.location, 302);
    },
  );
}

export function affiliateRoutes(
  auth: Auth,
  affiliates: Affiliates,
  env: Environment,
) {
  const reader = adminAccess(auth, env.AFFILIATES_READ_TOKEN, {
    allowReadToken: true,
  });
  const admin = adminAccess(auth, env.AFFILIATES_READ_TOKEN, {
    allowReadToken: false,
  });
  const adminErrors = {
    401: error("Sign in, or send a valid read token"),
    403: error("Not an admin, or the read token on a route that changes data"),
  };

  const own = new OpenAPIHono<AppEnv>({ defaultHook: invalid<AppEnv>() });
  own.use("/affiliates/me", authenticated(auth));
  own.use("/affiliates/me/*", authenticated(auth));
  const ownRoutes = own
    // Called by the web app when a page opens with ?ref=<code>. Public.
    .openapi(
      createRoute({
        method: "post",
        path: "/affiliates/visits",
        tags: ["Affiliates"],
        request: {
          body: { content: json(referralVisitSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Whether the code is a live affiliate's. When it is, and no live referral cookie is set, the response sets one.",
            content: json(referralVisitResultSchema),
          },
        },
      }),
      async (c) => {
        const { code, via } = c.req.valid("json");
        const result = await affiliates.recordVisit(
          code,
          via,
          c.req.header("cookie"),
        );
        if (result.cookie)
          setReferral(
            c,
            result.cookie.value,
            result.cookie.days,
            env.NODE_ENV === "production",
          );
        return c.json({ accepted: result.accepted }, 200);
      },
    )
    // What the application page shows: the terms, and the group from a join
    // link or an invite. Public.
    .openapi(
      createRoute({
        method: "get",
        path: "/affiliates/program",
        tags: ["Affiliates"],
        request: { query: joinQuerySchema },
        responses: {
          200: {
            description:
              "The terms and group for the default group, a join link's group (?group=<slug>) or an invite (?invite=<token>)",
            content: json(publicProgramSchema),
          },
          404: error("No such group or invite"),
        },
      }),
      async (c) => c.json(await affiliates.program(c.req.valid("query")), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/affiliates/me",
        tags: ["Affiliates"],
        security: signedIn,
        responses: {
          200: {
            description:
              "The program's terms and, once applied, the affiliate's link, numbers and latest commissions",
            content: json(affiliateOverviewSchema),
          },
          401: error("Authentication required"),
        },
      }),
      async (c) =>
        c.json(await affiliates.overview(c.get("session").user.id), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/affiliates/me",
        tags: ["Affiliates"],
        security: signedIn,
        request: {
          body: { content: json(affiliateApplicationSchema), required: true },
        },
        responses: {
          201: {
            description: "Applied; an admin decides",
            content: json(affiliateOverviewSchema),
          },
          400: error("The application is incomplete"),
          401: error("Authentication required"),
          409: error("Already applied"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.apply(c.get("session").user.id, c.req.valid("json")),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/affiliates/me/payout",
        tags: ["Affiliates"],
        security: signedIn,
        request: {
          body: { content: json(payoutSettingsSchema), required: true },
        },
        responses: {
          200: {
            description: "Payout method and details saved",
            content: json(affiliateOverviewSchema),
          },
          400: error("The details are incomplete"),
          401: error("Authentication required"),
          404: error("Not applied yet"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.updatePayout(
            c.get("session").user.id,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/affiliates/me/dashboard",
        tags: ["Affiliates"],
        security: signedIn,
        responses: {
          200: {
            description:
              "The last 30 days by day, conversion, balances and the next payout, the rate, campaign tags, the site pages to link to and email settings",
            content: json(affiliateDashboardSchema),
          },
          401: error("Authentication required"),
          404: error("Not applied yet"),
        },
      }),
      async (c) =>
        c.json(await affiliates.dashboard(c.get("session").user.id), 200),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/affiliates/me/notifications",
        tags: ["Affiliates"],
        security: signedIn,
        request: {
          body: { content: json(notificationSettingsSchema), required: true },
        },
        responses: {
          200: {
            description: "Which program emails the affiliate gets",
            content: json(notificationSettingsSchema),
          },
          400: error("The settings are incomplete"),
          401: error("Authentication required"),
          404: error("Not applied yet"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.updateNotifications(
            c.get("session").user.id,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/affiliates/me/links",
        tags: ["Affiliates"],
        security: signedIn,
        responses: {
          200: {
            description: "The affiliate's short links with their numbers",
            content: json(linkListSchema),
          },
          401: error("Authentication required"),
          404: error("Not applied yet"),
        },
      }),
      async (c) =>
        c.json(await affiliates.ownLinks(c.get("session").user.id), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/affiliates/me/links",
        tags: ["Affiliates"],
        security: signedIn,
        request: { body: { content: json(createLinkSchema), required: true } },
        responses: {
          201: {
            description:
              "Made a short link at /r/<key>, landing on the destination path",
            content: json(linkListSchema),
          },
          400: error("Not a link name or a path on this site"),
          401: error("Authentication required"),
          403: error("Not an approved affiliate"),
          404: error("Not applied yet"),
          409: error("The name is taken, or the group's link limit is reached"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.createOwnLink(
            c.get("session").user.id,
            c.req.valid("json"),
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/affiliates/me/links/{linkId}",
        tags: ["Affiliates"],
        security: signedIn,
        request: {
          params: linkParams,
          body: { content: json(updateLinkSchema), required: true },
        },
        responses: {
          200: {
            description: "Changed where the link lands",
            content: json(linkListSchema),
          },
          400: error("Not a path on this site"),
          401: error("Authentication required"),
          403: error("Not an approved affiliate"),
          404: error("No such link"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.updateOwnLink(
            c.get("session").user.id,
            c.req.valid("param").linkId,
            c.req.valid("json").destination,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/affiliates/me/links/{linkId}",
        tags: ["Affiliates"],
        security: signedIn,
        request: { params: linkParams },
        responses: {
          200: {
            description:
              "Deleted: the link stops working and its name stays used",
            content: json(linkListSchema),
          },
          401: error("Authentication required"),
          403: error("Not an approved affiliate"),
          404: error("No such link"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.deleteOwnLink(
            c.get("session").user.id,
            c.req.valid("param").linkId,
          ),
          200,
        ),
    )
    // Coupon codes (PRD 45).
    .openapi(
      createRoute({
        method: "get",
        path: "/affiliates/me/coupons",
        tags: ["Affiliates"],
        security: signedIn,
        responses: {
          200: {
            description:
              "The affiliate's coupon codes, how many customers each brought, and the discount a new code gets",
            content: json(couponListSchema),
          },
          401: error("Authentication required"),
          404: error("Not applied yet"),
        },
      }),
      async (c) =>
        c.json(await affiliates.ownCoupons(c.get("session").user.id), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/affiliates/me/coupons",
        tags: ["Affiliates"],
        security: signedIn,
        request: {
          body: { content: json(createCouponSchema), required: true },
        },
        responses: {
          201: {
            description:
              "Made a coupon code in Stripe on the group's discount; a customer who pays with it is credited to the affiliate",
            content: json(couponListSchema),
          },
          400: error("Not 3 to 20 letters or digits"),
          401: error("Authentication required"),
          403: error("Not an approved affiliate"),
          404: error("Not applied yet"),
          409: error(
            "The code is taken, the limit is reached, or the group has codes turned off",
          ),
          502: error("Stripe didn't answer"),
          503: error("Stripe isn't set up"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.createOwnCoupon(
            c.get("session").user.id,
            c.req.valid("json").code,
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/affiliates/me/coupons/{couponId}",
        tags: ["Affiliates"],
        security: signedIn,
        request: {
          params: couponParams,
          body: { content: json(updateCouponSchema), required: true },
        },
        responses: {
          200: {
            description: "Turned the code on or off in Stripe",
            content: json(couponListSchema),
          },
          401: error("Authentication required"),
          403: error("Not an approved affiliate"),
          404: error("No such code"),
          502: error("Stripe didn't answer"),
          503: error("Stripe isn't set up"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.updateOwnCoupon(
            c.get("session").user.id,
            c.req.valid("param").couponId,
            c.req.valid("json").active,
          ),
          200,
        ),
    );

  const adminRoutes = new OpenAPIHono<AdminEnv>({
    defaultHook: invalid<AdminEnv>(),
  })
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates",
        tags: ["Affiliate admin"],
        security: adminOrToken,
        middleware: [reader] as const,
        request: { query: groupFilter },
        responses: {
          200: {
            description:
              "Affiliates who have been decided on, with their numbers; ?group=<id> keeps one group's",
            content: json(adminAffiliateListSchema),
          },
          ...adminErrors,
          404: error("No such group"),
        },
      }),
      async (c) =>
        c.json(
          {
            affiliates: view(c).affiliates(
              await affiliates.affiliates({
                groupId: c.req.valid("query").group,
              }),
            ),
          },
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/overview",
        tags: ["Affiliate admin"],
        security: adminOrToken,
        middleware: [reader] as const,
        responses: {
          200: {
            description:
              "The program over the last 30 days: visits, referred sign-ups, referred revenue and commissions by day, the top affiliates, applications waiting and open flags",
            content: json(programOverviewSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(view(c).overview(await affiliates.programOverview()), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/flags",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { query: flagQuerySchema },
        responses: {
          200: {
            description: "Self-referral and fraud flags, newest first",
            content: json(flagListSchema),
          },
          400: error("Not a flag status"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          {
            flags: view(c).flags(await affiliates.flags(c.req.valid("query"))),
          },
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/affiliates/flags/{flagId}",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: flagParams,
          body: { content: json(flagActionSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Dismissed, or reversed: the referral's or course sale's unpaid commissions are reversed, and its later invoices and its person's later course sales earn nothing",
            content: json(affiliateFlagSchema),
          },
          ...adminErrors,
          404: error("No such flag"),
          409: error("Already resolved, or a flag that can't be reversed"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.resolveFlag(
            c.req.valid("param").flagId,
            c.req.valid("json").action,
            adminId(c.get("actor")),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/applications",
        tags: ["Affiliate admin"],
        security: adminOrToken,
        middleware: [reader] as const,
        request: { query: groupFilter },
        responses: {
          200: {
            description:
              "Applications waiting for a decision, newest first; ?group=<id> keeps one group's",
            content: json(applicationListSchema),
          },
          ...adminErrors,
          404: error("No such group"),
        },
      }),
      async (c) =>
        c.json(
          {
            applications: view(c).affiliates(
              await affiliates.applications({
                groupId: c.req.valid("query").group,
              }),
            ),
          },
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/groups",
        tags: ["Affiliate admin"],
        security: adminOrToken,
        middleware: [reader] as const,
        responses: {
          200: {
            description:
              "Affiliate groups: rate, cookie, how people join, landing page, link limit and members. The default first, archived last.",
            content: json(groupListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json({ groups: await affiliates.groups() }, 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/affiliates/groups",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { body: { content: json(createGroupSchema), required: true } },
        responses: {
          201: {
            description: "Made a group",
            content: json(groupDetailSchema),
          },
          400: error("The group is incomplete"),
          ...adminErrors,
          409: error("Another group uses that slug"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.createGroup(
            c.req.valid("json"),
            adminId(c.get("actor")),
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/groups/{groupId}",
        tags: ["Affiliate admin"],
        security: adminOrToken,
        middleware: [reader] as const,
        request: { params: groupParams },
        responses: {
          200: {
            description: "One group with its rate history and members",
            content: json(groupDetailSchema),
          },
          ...adminErrors,
          404: error("No such group"),
        },
      }),
      async (c) =>
        c.json(
          view(c).group(
            await affiliates.groupDetail(c.req.valid("param").groupId),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/affiliates/groups/{groupId}",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: groupParams,
          body: { content: json(updateGroupSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Saved. A new rate applies to invoices paid from now on and is kept in the history.",
            content: json(groupDetailSchema),
          },
          400: error("Not valid settings"),
          ...adminErrors,
          404: error("No such group"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.updateGroup(
            c.req.valid("param").groupId,
            c.req.valid("json"),
            adminId(c.get("actor")),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/affiliates/groups/{groupId}/default",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { params: groupParams },
        responses: {
          200: {
            description:
              "The group people join without a group link or an invite. Members of the old default stay where they are.",
            content: json(groupDetailSchema),
          },
          ...adminErrors,
          404: error("No such group"),
          409: error("The group is archived"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.makeDefaultGroup(c.req.valid("param").groupId),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/affiliates/groups/{groupId}/archive",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: groupParams,
          body: { content: json(archiveSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Archived (nobody joins or is moved in) or restored. Only an empty group that isn't the default can be archived.",
            content: json(groupDetailSchema),
          },
          ...adminErrors,
          404: error("No such group"),
          409: error("The group has members or is the default"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.archiveGroup(
            c.req.valid("param").groupId,
            c.req.valid("json").archived,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/invites",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        responses: {
          200: {
            description: "The latest 200 invites, newest first",
            content: json(inviteListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json({ invites: view(c).invites(await affiliates.invites()) }, 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/affiliates/invites",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          body: { content: json(createInviteSchema), required: true },
        },
        responses: {
          201: {
            description:
              "Invited: the address is emailed a join link that approves them into the group. An earlier unused invite to the address is revoked.",
            content: json(affiliateInviteSchema),
          },
          400: error("Not an email address"),
          ...adminErrors,
          404: error("No such group"),
          409: error("Already an affiliate, or the group is archived"),
        },
      }),
      async (c) => {
        const { email, groupId } = c.req.valid("json");
        return c.json(
          await affiliates.invite(email, groupId, adminId(c.get("actor"))),
          201,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/affiliates/invites/{inviteId}",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { params: inviteParams },
        responses: {
          200: {
            description: "Revoked: the link no longer works",
            content: json(affiliateInviteSchema),
          },
          ...adminErrors,
          404: error("No such invite"),
          409: error("Already used or revoked"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.revokeInvite(c.req.valid("param").inviteId),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/statements/{month}",
        tags: ["Affiliate admin"],
        security: adminOrToken,
        middleware: [reader] as const,
        request: { params: monthParams },
        responses: {
          200: {
            description:
              "Commissions owed, paid and pending for a month (YYYY-MM, UTC), per affiliate and currency",
            content: json(statementSchema),
          },
          400: error("Not a month"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          view(c).statement(
            await affiliates.statement(c.req.valid("param").month),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/statements/{month}/export",
        tags: ["Affiliate admin"],
        security: adminOrToken,
        middleware: [reader] as const,
        request: { params: monthParams },
        responses: {
          200: {
            description:
              "The month's statement as CSV, one line per commission owed or paid",
            content: { "text/csv": { schema: z.string() } },
          },
          400: error("Not a month"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { month } = c.req.valid("param");
        c.header("content-type", "text/csv; charset=utf-8");
        c.header(
          "content-disposition",
          `attachment; filename="affiliate-statement-${month}.csv"`,
        );
        c.header("cache-control", "no-store");
        return c.body(await affiliates.statementCsv(month), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/commissions",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { query: commissionQuerySchema },
        responses: {
          200: {
            description:
              "A page of commissions matching the filter, with totals for all of them",
            content: json(adminCommissionListSchema),
          },
          400: error("Not a commission filter"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const query = c.req.valid("query");
        const privacy = actorPrivacy(c.get("actor"));
        return c.json(
          affiliateView(privacy).commissions(
            await affiliates.commissions({
              ...query,
              sampleOnly: privacy.limitsSearch(query.q),
            }),
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/commissions/export",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { query: commissionQuerySchema },
        responses: {
          200: {
            description:
              "Every commission matching the filter, in the table's order, as CSV",
            content: { "text/csv": { schema: z.string() } },
          },
          400: error("Not a commission filter"),
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("content-type", "text/csv; charset=utf-8");
        c.header(
          "content-disposition",
          'attachment; filename="affiliate-commissions.csv"',
        );
        c.header("cache-control", "no-store");
        return c.body(
          await affiliates.commissionsCsv(c.req.valid("query")),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/payouts",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { query: payoutQuerySchema },
        responses: {
          200: {
            description: "Recorded payouts, newest first",
            content: json(payoutListSchema),
          },
          400: error("Not a month"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          {
            payouts: view(c).payouts(
              await affiliates.payouts(c.req.valid("query").month),
            ),
          },
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/affiliates/payouts",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          body: { content: json(recordPayoutSchema), required: true },
        },
        responses: {
          201: {
            description:
              "Recorded; the commissions it covers are marked paid, with who and when",
            content: json(payoutSchema),
          },
          400: error("The payout is incomplete, or the month hasn't started"),
          ...adminErrors,
          404: error("No such affiliate"),
          409: error("The amount doesn't match what is owed"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.recordPayout(
            c.req.valid("json"),
            adminId(c.get("actor")),
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/affiliates/{affiliateId}/decision",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: affiliateParams,
          body: { content: json(affiliateDecisionSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Approved (with a code and link), rejected, suspended or reinstated",
            content: json(adminAffiliateSchema),
          },
          ...adminErrors,
          404: error("No such affiliate"),
          409: error("The decision doesn't fit the affiliate's status"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.decide(
            c.req.valid("param").affiliateId,
            c.req.valid("json").decision,
            adminId(c.get("actor")),
            c.req.valid("json").groupId,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/{affiliateId}/payout-details",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { params: affiliateParams },
        responses: {
          200: {
            description: "Where to send the affiliate's payouts",
            content: json(payoutDetailsSchema),
          },
          ...adminErrors,
          404: error("No such affiliate"),
        },
      }),
      async (c) => {
        const { affiliateId } = c.req.valid("param");
        // Where someone is paid is theirs alone (PRD 114).
        if (!actorPrivacy(c.get("actor")).shows(affiliateId))
          throw new HTTPException(403, { message: readOnlyMessage });
        c.header("cache-control", "no-store");
        return c.json(await affiliates.payoutDetails(affiliateId), 200);
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/affiliates/{affiliateId}/rate",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: affiliateParams,
          body: { content: json(setRateSchema), required: true },
        },
        responses: {
          200: {
            description:
              "The affiliate's own rate, used for invoices paid from now on; null goes back to the program's terms. Recorded with who and when.",
            content: json(adminAffiliateDetailSchema),
          },
          400: error("Not a rate"),
          ...adminErrors,
          404: error("No such affiliate"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.setRate(
            c.req.valid("param").affiliateId,
            c.req.valid("json").rate,
            adminId(c.get("actor")),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/affiliates/{affiliateId}/group",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: affiliateParams,
          body: { content: json(setGroupSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Moved to the group. Its rate applies to invoices paid from now on, unless they have their own.",
            content: json(adminAffiliateDetailSchema),
          },
          ...adminErrors,
          404: error("No such affiliate or group"),
          409: error("The group is archived, or the affiliate closed"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.setGroup(
            c.req.valid("param").affiliateId,
            c.req.valid("json").groupId,
            adminId(c.get("actor")),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/{affiliateId}/coupons",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { params: affiliateParams },
        responses: {
          200: {
            description:
              "The affiliate's coupon codes, how many customers each brought, and the discount a new code gets",
            content: json(couponListSchema),
          },
          ...adminErrors,
          404: error("No such affiliate"),
        },
      }),
      async (c) => {
        const { affiliateId } = c.req.valid("param");
        return c.json(
          view(c).coupons(
            await affiliates.adminCoupons(affiliateId),
            affiliateId,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/affiliates/{affiliateId}/coupons",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: affiliateParams,
          body: { content: json(createCouponSchema), required: true },
        },
        responses: {
          201: {
            description:
              "Made a coupon code in Stripe for the affiliate on their group's discount",
            content: json(couponListSchema),
          },
          400: error("Not 3 to 20 letters or digits"),
          ...adminErrors,
          404: error("No such affiliate"),
          409: error(
            "The code is taken, the limit is reached, the affiliate isn't approved, or the group has codes turned off",
          ),
          502: error("Stripe didn't answer"),
          503: error("Stripe isn't set up"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.createAdminCoupon(
            c.req.valid("param").affiliateId,
            c.req.valid("json").code,
            adminId(c.get("actor")),
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/affiliates/{affiliateId}/coupons/{couponId}",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: affiliateParams.extend(couponParams.shape),
          body: { content: json(updateCouponSchema), required: true },
        },
        responses: {
          200: {
            description: "Turned the affiliate's code on or off in Stripe",
            content: json(couponListSchema),
          },
          ...adminErrors,
          404: error("No such code"),
          409: error("The affiliate isn't approved"),
          502: error("Stripe didn't answer"),
          503: error("Stripe isn't set up"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.updateAdminCoupon(
            c.req.valid("param").affiliateId,
            c.req.valid("param").couponId,
            c.req.valid("json").active,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/{affiliateId}/links",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { params: affiliateParams },
        responses: {
          200: {
            description: "The affiliate's short links with their numbers",
            content: json(linkListSchema),
          },
          ...adminErrors,
          404: error("No such affiliate"),
        },
      }),
      async (c) => {
        const { affiliateId } = c.req.valid("param");
        return c.json(
          view(c).links(await affiliates.adminLinks(affiliateId), affiliateId),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/affiliates/{affiliateId}/links",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: affiliateParams,
          body: { content: json(createLinkSchema), required: true },
        },
        responses: {
          201: {
            description:
              "Made a short link for the affiliate; the group's limit doesn't apply",
            content: json(linkListSchema),
          },
          400: error("Not a link name or a path on this site"),
          ...adminErrors,
          404: error("No such affiliate"),
          409: error("The name is taken, or the affiliate closed"),
        },
      }),
      async (c) =>
        c.json(
          await affiliates.createAdminLink(
            c.req.valid("param").affiliateId,
            c.req.valid("json"),
            adminId(c.get("actor")),
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/affiliates/{affiliateId}/links/{linkId}",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: {
          params: affiliateLinkParams,
          body: { content: json(updateLinkSchema), required: true },
        },
        responses: {
          200: {
            description: "Changed where the link lands",
            content: json(linkListSchema),
          },
          400: error("Not a path on this site"),
          ...adminErrors,
          404: error("No such affiliate or link"),
        },
      }),
      async (c) => {
        const { affiliateId, linkId } = c.req.valid("param");
        return c.json(
          await affiliates.updateAdminLink(
            affiliateId,
            linkId,
            c.req.valid("json").destination,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/affiliates/{affiliateId}/links/{linkId}",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { params: affiliateLinkParams },
        responses: {
          200: {
            description: "Deleted: the link stops working",
            content: json(linkListSchema),
          },
          ...adminErrors,
          404: error("No such affiliate or link"),
        },
      }),
      async (c) => {
        const { affiliateId, linkId } = c.req.valid("param");
        return c.json(
          await affiliates.deleteAdminLink(affiliateId, linkId),
          200,
        );
      },
    )
    // Last, so the fixed paths above aren't read as an affiliate id.
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/affiliates/{affiliateId}",
        tags: ["Affiliate admin"],
        security: signedIn,
        middleware: [admin] as const,
        request: { params: affiliateParams },
        responses: {
          200: {
            description:
              "One affiliate with their rate and its history, flags and campaign tags",
            content: json(adminAffiliateDetailSchema),
          },
          ...adminErrors,
          404: error("No such affiliate"),
        },
      }),
      async (c) =>
        c.json(
          view(c).detail(
            await affiliates.affiliateDetail(c.req.valid("param").affiliateId),
          ),
          200,
        ),
    );

  return new OpenAPIHono<AppEnv>()
    .route("/", ownRoutes)
    .route("/", adminRoutes);
}
