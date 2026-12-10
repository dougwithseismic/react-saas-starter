import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminReviewSchema,
  adminReviewsQuerySchema,
  adminReviewsSchema,
  myReviewSchema,
  myReviewsSchema,
  productReviewTarget,
  type ReviewKind,
  reviewEmailSettingsSchema,
  reviewHideInputSchema,
  reviewInputSchema,
  reviewKinds,
  reviewListQuerySchema,
  reviewListSchema,
  reviewRequestsInputSchema,
  reviewRequestsSchema,
  reviewSettingsInputSchema,
  reviewSettingsSchema,
  reviewStandingSchema,
  reviewsBlockShows,
  reviewTargetsSchema,
  type SitePage,
  usesProductReviewFields,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { privacyFor, privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { fixedWindow, rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { readReviewRequestsToken } from "./mail.js";
import { reviewsView } from "./privacy.js";
import type { ReviewPerson, Reviews } from "./service.js";

const tags = ["Reviews"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const targetParams = z.object({
  kind: z.enum(reviewKinds),
  // A product's or course's id, or `community`.
  id: z.string().min(1).max(100),
});
const reviewParams = z.object({ reviewId: z.string().min(1).max(100) });
const ok = z.object({ ok: z.literal(true) });

/** Whose reviews a product's or a course's page shows; null on any other. */
function pageTarget(page: SitePage): { kind: ReviewKind; id: string } | null {
  const product = page.store?.kind === "product" && page.store.product;
  if (product && !page.store?.preview) return productReviewTarget(product);
  const course = page.course?.kind === "course" && page.course.course;
  if (course && !page.course?.preview) return { kind: "course", id: course.id };
  return null;
}

/**
 * The pages API's reviews hook (PRD 129): a product's or a course's page
 * whose published content, header, footer or in-place overlays have a
 * Reviews block for it (or a product's Reviews, or its rating fields: PRD
 * 156) carries its rating and newest reviews, for its structured data and
 * those fields. Null (nothing added) with no such block, no reviews,
 * on a draft's preview, or if reading them fails: the page still
 * answers. A read-only account reads reviewers' initials, so its answer
 * is `personal`, kept by no one.
 */
export function reviewedPages(
  reviews: Pick<Reviews, "pageReviews">,
  auth: Auth,
) {
  return async (page: SitePage, c: Context<AppEnv>) => {
    const target = pageTarget(page);
    if (!target) return null;
    const parts = [
      page.page.content,
      page.header?.content,
      page.footer?.content,
      ...(page.inPlace ?? []).map((overlay) => overlay.content),
    ];
    // A product page's rating fields (PRD 156) read them too.
    const shows =
      reviewsBlockShows(parts, target, page.store?.product?.id) ||
      (page.store?.kind === "product" && parts.some(usesProductReviewFields));
    if (!shows) return null;
    const found = await reviews
      .pageReviews(target.kind, target.id)
      .catch(() => undefined);
    if (!found) return null;
    const session = await requestSession(c, auth).catch(() => null);
    const privacy = privacyFor(session?.user);
    const shown = reviewsView(privacy).page(found);
    return {
      page:
        page.store?.kind === "product"
          ? { ...page, store: { ...page.store, reviews: shown } }
          : page.course
            ? { ...page, course: { ...page.course, reviews: shown } }
            : page,
      personal: privacy.masks,
    };
  };
}

export function reviewsRoutes(
  auth: Auth,
  reviews: Reviews,
  /** Checks the emails' "stop these" links (BETTER_AUTH_SECRET). */
  secret: string,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/reviews", requireAdmin(auth));
  app.use("/admin/reviews/*", requireAdmin(auth));
  // A link from an email, with no session: by address.
  for (const path of ["/reviews/requests", "/reviews/requests/one-click"])
    app.use(path, rateLimit({ limit: 30, windowMs: 60_000 }));

  // Each member's writes, in memory per server.
  const budgets = {
    write: fixedWindow({ limit: 10, windowMs: 10 * 60_000 }),
    dismiss: fixedWindow({ limit: 60, windowMs: 10 * 60_000 }),
  };
  function spend(
    c: Context<AppEnv>,
    budget: keyof typeof budgets,
    userId: string,
  ) {
    const taken = budgets[budget].take(userId);
    if (taken.ok) return;
    c.header("Retry-After", String(taken.retryAfter));
    throw new HTTPException(429, {
      message: "That's a lot at once. Wait a few minutes and try again.",
    });
  }

  async function personOf(c: Context<AppEnv>): Promise<ReviewPerson> {
    const session = await requestSession(c, auth);
    return session
      ? {
          id: session.user.id,
          name: session.user.name,
          email: session.user.email,
          emailVerified: session.user.emailVerified === true,
          role: session.user.role ?? "user",
        }
      : null;
  }
  async function member(c: Context<AppEnv>) {
    const person = await personOf(c);
    if (!person)
      throw new HTTPException(401, { message: "Sign in to continue" });
    return person;
  }
  const own = (c: Context<AppEnv>) => {
    c.header("Cache-Control", "private, no-store");
    c.header("X-Robots-Tag", "noindex");
  };
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;

  return (
    app
      /* Reading and writing ---------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/reviews/on/{kind}/{id}",
          tags,
          request: { params: targetParams, query: reviewListQuerySchema },
          responses: {
            200: {
              description:
                "A product's, a course's or the community's rating and newest reviews (`limit`, 6 unless given, 50 at most). Only reviews that are verified now and not hidden are listed or counted: a refunded order's review and a hidden one are in neither. Each names its reviewer by first name and initial, and says why it's verified. For the community, `id` is `community`. A read-only account reads initials. Public.",
              content: json(reviewListSchema),
            },
            404: errorResponse(
              "No such product or course, or it isn't on sale or published",
            ),
          },
        }),
        async (c) => {
          const { kind, id } = c.req.valid("param");
          // Signed out, everyone reads the same answer, kept a minute; a
          // signed-in read (a read-only account's initials, or just after
          // writing one) is never a kept copy.
          const person = c.req.header("cookie") ? await personOf(c) : null;
          c.header("Vary", "Cookie");
          c.header(
            "Cache-Control",
            person ? "private, no-store" : "public, max-age=60",
          );
          return c.json(
            reviewsView(privacyFor(person)).list(
              await reviews.list(kind, id, c.req.valid("query").limit),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/reviews/on/{kind}/{id}",
          tags,
          security: signedIn,
          request: {
            params: targetParams,
            body: { required: true, content: json(reviewInputSchema) },
          },
          responses: {
            201: {
              description:
                "Writes this member's review: a rating from 1 to 5 and a few words of plain text. The server decides whether they may, from what the store, the courses and the community recorded: a buyer of the product (a paid order that wasn't refunded in full, cancelled or taken back), a student who finished the course, or a member of the community for the days set in Admin → Reviews.",
              content: json(myReviewSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse(
              "Not a buyer, a student who finished or a long-enough member; a read-only account; or an unconfirmed email",
            ),
            404: errorResponse("No such product or course"),
            409: errorResponse("They've already reviewed it"),
            429: errorResponse("Too many reviews in a short time"),
          },
        }),
        async (c) => {
          own(c);
          const person = await member(c);
          spend(c, "write", person.id);
          const { kind, id } = c.req.valid("param");
          return c.json(
            await reviews.create(kind, id, person, c.req.valid("json")),
            201,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/reviews/mine",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Members' home's Reviews: what this member is asked to review (products bought long enough ago, courses finished, the community once they've been in it long enough; never one they reviewed or said \"not now\" to), their own reviews with what a moderator did, and whether review requests are emailed to them.",
              content: json(myReviewsSchema),
            },
            401: errorResponse("Sign in to continue"),
          },
        }),
        async (c) => {
          own(c);
          return c.json(await reviews.mine(await member(c)), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/reviews/mine/{kind}/{id}",
          tags,
          request: { params: targetParams },
          responses: {
            200: {
              description:
                "Whether this visitor can review the thing, why not if they can't, and their review of it if they've written one.",
              content: json(reviewStandingSchema),
            },
            404: errorResponse("No such product or course"),
          },
        }),
        async (c) => {
          own(c);
          const { kind, id } = c.req.valid("param");
          return c.json(
            await reviews.standing(kind, id, await personOf(c)),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/reviews/asks/{kind}/{id}/dismiss",
          tags,
          security: signedIn,
          request: { params: targetParams },
          responses: {
            200: {
              description:
                '"Not now": members\' home stops asking this member about the thing, and no email asks. They can still review it from its page.',
              content: json(ok),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("A read-only account"),
            404: errorResponse("No such product or course"),
          },
        }),
        async (c) => {
          own(c);
          const person = await member(c);
          spend(c, "dismiss", person.id);
          const { kind, id } = c.req.valid("param");
          await reviews.dismiss(kind, id, person);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/reviews/email-settings",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(reviewEmailSettingsSchema) },
          },
          responses: {
            200: {
              description:
                "Turns this member's review requests by email on or off. Members' home still asks.",
              content: json(reviewEmailSettingsSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("A read-only account"),
          },
        }),
        async (c) => {
          own(c);
          const person = await member(c);
          return c.json(
            {
              emails: await reviews.saveEmails(
                person.id,
                c.req.valid("json").emails,
              ),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/reviews/requests",
          tags,
          request: {
            body: { required: true, content: json(reviewRequestsInputSchema) },
          },
          responses: {
            200: {
              description:
                "Turns review requests by email off for the person the link was emailed to, or back on with `on: true`, without signing in. Idempotent. Public.",
              content: json(reviewRequestsSchema),
            },
            400: errorResponse("The request is not valid"),
            404: errorResponse(
              "The link isn't valid. It may have been mistyped.",
            ),
          },
        }),
        async (c) => {
          own(c);
          const { token, on } = c.req.valid("json");
          const userId = readReviewRequestsToken(secret, token);
          const saved = userId
            ? await reviews.saveEmails(userId, on).catch(() => null)
            : null;
          if (saved === null)
            throw new HTTPException(404, {
              message: "The link isn't valid. It may have been mistyped.",
            });
          return c.json({ on: saved }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/reviews/requests/one-click",
          tags,
          request: {
            query: z.object({ token: reviewRequestsInputSchema.shape.token }),
          },
          responses: {
            200: {
              description:
                "RFC 8058 one-click unsubscribe, for a review request's `List-Unsubscribe-Post` header with the token in the query: turns review requests by email off. The body is ignored. Idempotent. Public.",
              content: json(ok),
            },
            404: errorResponse("That link isn't valid"),
          },
        }),
        async (c) => {
          own(c);
          const userId = readReviewRequestsToken(
            secret,
            c.req.valid("query").token,
          );
          const saved = userId
            ? await reviews.saveEmails(userId, false).catch(() => null)
            : null;
          if (saved === null)
            throw new HTTPException(404, { message: "That link isn't valid" });
          c.set("auditSkip", true);
          return c.json({ ok: true as const }, 200);
        },
      )

      /* Admin → Reviews --------------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/reviews",
          tags,
          security: signedIn,
          request: { query: adminReviewsQuerySchema },
          responses: {
            200: {
              description:
                "Every review, newest first, 50 a page: by what it's of (`kind`, and `target` for one product or course), by state (`visible`, `hidden`, or `unverified` for one whose order was refunded or whose reviewer was banned), and by words in it or its reviewer's name or email. With how many are in each state and the things that have reviews. A read-only account reads initials and masked addresses.",
              content: json(adminReviewsSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const query = c.req.valid("query");
          const privacy = privacyOf(c);
          return c.json(
            reviewsView(privacy).adminList(
              await reviews.adminList(query, {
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
          path: "/admin/reviews/targets",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "What a Reviews block can show: the community, the products on sale and the published courses.",
              content: json(reviewTargetsSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json({ targets: await reviews.targets() }, 200),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/reviews/settings",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "The review settings: days after a paid order before its buyer is asked, days in the community before a member can review it, and whether the ask is emailed.",
              content: json(reviewSettingsSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await reviews.settings(), 200),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/reviews/settings",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(reviewSettingsInputSchema) },
          },
          responses: {
            200: {
              description: "Saves the settings given.",
              content: json(reviewSettingsSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await reviews.saveSettings(c.req.valid("json")), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/reviews/{reviewId}/hide",
          tags,
          security: signedIn,
          request: {
            params: reviewParams,
            body: { required: true, content: json(reviewHideInputSchema) },
          },
          responses: {
            200: {
              description:
                "Hides a review, with a reason its reviewer reads (in members' home and by email). It leaves pages, the count and the average at once. Its words are never changed.",
              content: json(adminReviewSchema),
            },
            ...adminErrors,
            404: errorResponse("No such review"),
            409: errorResponse("Already hidden"),
          },
        }),
        async (c) =>
          c.json(
            reviewsView(privacyOf(c)).admin(
              await reviews.hide(
                c.req.valid("param").reviewId,
                c.req.valid("json").reason,
                actor(c),
              ),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/reviews/{reviewId}/hide",
          tags,
          security: signedIn,
          request: { params: reviewParams },
          responses: {
            200: {
              description: "Shows a hidden review again.",
              content: json(adminReviewSchema),
            },
            ...adminErrors,
            404: errorResponse("No such review"),
            409: errorResponse("Not hidden"),
          },
        }),
        async (c) =>
          c.json(
            reviewsView(privacyOf(c)).admin(
              await reviews.unhide(c.req.valid("param").reviewId),
            ),
            200,
          ),
      )
  );
}
