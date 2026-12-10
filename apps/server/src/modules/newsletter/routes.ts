import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminPostListSchema,
  adminPostSchema,
  archiveQuerySchema,
  archiveSchema,
  audienceCountSchema,
  dnsCheckSchema,
  growOverviewSchema,
  newsletterAddress,
  newsletterEmailHtmlSchema,
  newsletterEmailPreviewSchema,
  newsletterPageSlugList,
  newsletterPageSlugs,
  newsletterPreferencesInputSchema,
  newsletterPreferencesSchema,
  newsletterRevenueQuerySchema,
  newsletterRevenueReportSchema,
  newsletterSettingsSchema,
  okSchema,
  type PostAccess,
  pollEmailVoteInputSchema,
  pollEmailVoteSchema,
  pollViewSchema,
  pollVoteSchema,
  postCreateSchema,
  postListQuerySchema,
  postPagePreviewSchema,
  postPath,
  postResultsSchema,
  postUpdateSchema,
  presendCheckSchema,
  publishInputSchema,
  referralClaimInputSchema,
  referralPageSchema,
  referralRewardInputSchema,
  referralRewardSchema,
  referralSettingsInputSchema,
  type SiteNewsletter,
  type SitePaywall,
  segmentSchema,
  sendingOverviewSchema,
  suppressionInputSchema,
  suppressionListSchema,
  testSendResultSchema,
  welcomeEmailIdSchema,
  welcomeEmailInputSchema,
  welcomeEmailSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { pixelResponse, visitorOf } from "../../lib/tracking-pixel.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Audience } from "../audience/service.js";
import type { Auth } from "../auth/auth.js";
import { spendEmailPreview } from "../email/preview-limit.js";
import type { EmailHistory } from "../email/versions.js";
import type { Pages } from "../pages/service.js";
import type { Newsletter } from "./index.js";
import {
  type ProviderEvent,
  resendEvents,
  type SnsMessage,
  sesEvents,
  snsVerifier,
  verifySvix,
} from "./webhooks.js";

const tags = ["Newsletter"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const postParams = z.object({ postId: z.string().min(1).max(200) });
const welcomeParams = z.object({ id: welcomeEmailIdSchema });
const rewardParams = z.object({ rewardId: z.string().min(1).max(200) });
const blocked = errorResponse(
  "The post can't go out yet, or sending is blocked: the message says what to fix",
);

/**
 * Whether the request comes from someone who may see drafts on the site:
 * an admin. The demo viewer gets the visitors' 404, so no draft's words
 * (or fields, PRD 156) reach a shared account.
 */
async function seesDrafts(c: Context<AppEnv>, auth: Auth) {
  const session = await requestSession(c, auth);
  return session?.user.role === "admin";
}

/**
 * The pages API's hook (PRD 100): what a newsletter address shows, or null
 * when the address isn't one. The archive at /newsletter, or a post with
 * the part below its break only for a reader who passes its lock (`lock`
 * asks the paywalls). An admin sees a draft, marked as a preview and kept
 * by no one.
 */
export function newsletterPages(
  newsletter: Pick<Newsletter["posts"], "page" | "archiveOf">,
  auth: Auth,
  lock: (
    c: Context<AppEnv>,
    access: PostAccess,
  ) => Promise<{
    open: boolean;
    signedIn: boolean;
    paywall: SitePaywall | null;
  }>,
) {
  return async (
    path: string,
    c: Context<AppEnv>,
  ): Promise<{
    slug: string;
    path: string;
    private: boolean;
    newsletter: SiteNewsletter;
    paywalled?: boolean;
    signedIn?: boolean;
    paywalls?: SitePaywall[];
  } | null> => {
    const at = newsletterAddress(path);
    if (!at) return null;
    if (at.kind === "archive")
      return {
        slug: newsletterPageSlugs.archive,
        path: "/newsletter",
        private: false,
        newsletter: {
          kind: "archive",
          archive: await newsletter.archiveOf({ offset: 0 }),
        },
      };
    const admin = c.req.header("cookie") ? await seesDrafts(c, auth) : false;
    const shown = await newsletter.page(at.slug, {
      admin,
      lock: (access) => lock(c, access),
    });
    return {
      slug: shown.slug,
      path: postPath(at.slug),
      private: shown.preview,
      newsletter: shown.newsletter,
      ...(shown.paywalled ? { paywalled: true } : {}),
      ...(shown.signedIn !== undefined ? { signedIn: shown.signedIn } : {}),
      ...(shown.paywalls ? { paywalls: shown.paywalls } : {}),
    };
  };
}

/**
 * The server renderer's hook: an admin opening a post visitors can't see
 * yet gets the shell, which loads the draft with their cookies.
 */
export function newsletterOpens(
  newsletter: Pick<Newsletter["posts"], "hidden">,
  auth: Auth,
) {
  return async (path: string, c: Context<AppEnv>) => {
    const at = newsletterAddress(path);
    if (at?.kind !== "post" || !c.req.header("cookie")) return false;
    if (!(await newsletter.hidden(at.slug))) return false;
    return seesDrafts(c, auth);
  };
}

/** Admin → Newsletter, the archive's Load more, preferences and the provider's webhooks. */
export function newsletterRoutes(
  auth: Auth,
  { posts, sending, welcome, referrals, revenue, polls }: Newsletter,
  {
    pages,
    audience,
    env,
    verifySns,
    logger,
    history,
    paywallFor,
  }: {
    pages: Pick<Pages, "installTemplate">;
    audience: Pick<Audience, "byUnsubscribeToken">;
    env: Pick<Environment, "RESEND_WEBHOOK_SECRET" | "AWS_SES_SNS_TOPIC_ARN">;
    /** SNS's signature check; tests pass one with their own certificate. */
    verifySns?: (message: SnsMessage) => Promise<boolean>;
    logger?: Pick<Logger, "warn">;
    /** A campaign's or a designed post's email history (PRD 146, part C). */
    history?: EmailHistory;
    /**
     * The paywall a reader without a previewed post's lock sees (PRD 156,
     * part B); without it, the fallback's.
     */
    paywallFor?: (access: PostAccess) => Promise<SitePaywall | null>;
  },
) {
  /**
   * Account mail that bounced or was marked as spam (PRD 116): a warning,
   * without the address, so a reset that never arrived can be traced by
   * the provider's id. Returns the rest, the newsletter's: account mail
   * never touches its list or suppressions.
   */
  function warnAccountMail(events: ProviderEvent[]) {
    for (const event of events) {
      if (event.stream !== "account" || event.kind === "delivered") continue;
      const reason =
        event.kind === "complained"
          ? "complaint"
          : event.suppressed
            ? "suppressed"
            : event.hard
              ? "hard_bounce"
              : "soft_bounce";
      logger?.warn(
        { providerId: event.providerId, reason },
        "An account email wasn't delivered",
      );
    }
    return events.filter((event) => event.stream !== "account");
  }

  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/newsletter", requireAdmin(auth));
  app.use("/admin/newsletter/*", requireAdmin(auth));
  // A test send emails real inboxes: a handful an hour.
  app.use(
    "/admin/newsletter/posts/:postId/test",
    rateLimit({ limit: 10, windowMs: 60 * 60 * 1000 }),
  );
  app.use(
    "/admin/newsletter/welcome/:id/test",
    rateLimit({ limit: 10, windowMs: 60 * 60 * 1000 }),
  );
  app.use(
    "/newsletter/preferences",
    rateLimit({ limit: 30, windowMs: 10 * 60 * 1000 }),
  );
  app.use(
    "/newsletter/referrals",
    rateLimit({ limit: 30, windowMs: 10 * 60 * 1000 }),
  );
  app.use(
    "/newsletter/referrals/claim",
    rateLimit({ limit: 10, windowMs: 10 * 60 * 1000 }),
  );
  app.use(
    "/newsletter/poll-votes",
    rateLimit({ limit: 30, windowMs: 10 * 60 * 1000 }),
  );
  // A member's vote on the site; reading the poll stays unlimited.
  app.on(
    "PUT",
    "/newsletter/posts/:postId/poll",
    rateLimit({ limit: 30, windowMs: 10 * 60 * 1000 }),
  );
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  const sns =
    verifySns ??
    (env.AWS_SES_SNS_TOPIC_ARN ? snsVerifier(env.AWS_SES_SNS_TOPIC_ARN) : null);
  const subscriberOf = async (token: string) => {
    const found = await audience.byUnsubscribeToken(token);
    if (!found)
      throw new HTTPException(404, {
        message: "This link isn't valid. Use the newest email's link.",
      });
    return found;
  };

  // The provider's webhooks: signed raw bodies, not browser requests.
  app.post("/newsletter/webhooks/resend", async (c) => {
    const secret = env.RESEND_WEBHOOK_SECRET;
    if (!secret)
      throw new HTTPException(404, {
        message: "Resend's webhook isn't set up",
      });
    const body = await c.req.text();
    const genuine = verifySvix(
      secret,
      {
        id: c.req.header("svix-id"),
        timestamp: c.req.header("svix-timestamp"),
        signature: c.req.header("svix-signature"),
      },
      body,
    );
    if (!genuine)
      throw new HTTPException(401, { message: "The signature doesn't match" });
    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      throw new HTTPException(400, { message: "The body isn't JSON" });
    }
    const applied = await sending.applyEvents(
      warnAccountMail(resendEvents(payload)),
    );
    return c.json({ received: true, applied }, 200);
  });
  app.post("/newsletter/webhooks/ses", async (c) => {
    if (!sns)
      throw new HTTPException(404, { message: "SES's webhook isn't set up" });
    let message: SnsMessage;
    try {
      message = JSON.parse(await c.req.text()) as SnsMessage;
    } catch {
      throw new HTTPException(400, { message: "The body isn't JSON" });
    }
    if (!(await sns(message)))
      throw new HTTPException(401, { message: "The signature doesn't match" });
    if (message.Type === "SubscriptionConfirmation" && message.SubscribeURL) {
      // Only AWS's own address, from a message signed for our topic.
      const url = new URL(message.SubscribeURL);
      if (
        url.protocol === "https:" &&
        /^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/.test(url.hostname)
      )
        await fetch(url, { signal: AbortSignal.timeout(5000) }).catch(
          () => null,
        );
      return c.json({ received: true, applied: 0 }, 200);
    }
    if (message.Type !== "Notification")
      return c.json({ received: true, applied: 0 }, 200);
    const applied = await sending.applyEvents(
      warnAccountMail(sesEvents(message.Message)),
    );
    return c.json({ received: true, applied }, 200);
  });

  return (
    app
      // --- Public ------------------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/newsletter/archive",
          tags,
          request: { query: archiveQuerySchema },
          responses: {
            200: {
              description:
                "Published posts on the web, newest first, by search and topic, for the archive's Load more. Public.",
              content: json(archiveSchema),
            },
          },
        }),
        async (c) => {
          c.header("Cache-Control", "public, max-age=60");
          return c.json(await posts.archiveOf(c.req.valid("query")), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/newsletter/preferences",
          tags,
          request: {
            query: z.object({ token: z.string().trim().min(16).max(200) }),
          },
          responses: {
            200: {
              description:
                "What a subscriber gets, from the token in an email's “Manage what you get” link. No sign-in: the link proves the address.",
              content: json(newsletterPreferencesSchema),
            },
            404: errorResponse("The link isn't valid"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          const found = await subscriberOf(c.req.valid("query").token);
          const preferences = await posts.preferences(found.id);
          if (!preferences)
            throw new HTTPException(404, { message: "This link isn't valid." });
          return c.json(preferences, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/newsletter/preferences",
          tags,
          request: {
            body: {
              required: true,
              content: json(newsletterPreferencesInputSchema),
            },
          },
          responses: {
            200: {
              description:
                "Saves the topics a subscriber wants (null: every topic), from their email's link.",
              content: json(newsletterPreferencesSchema),
            },
            404: errorResponse("The link isn't valid"),
          },
        }),
        async (c) => {
          const input = c.req.valid("json");
          const found = await subscriberOf(input.token);
          await posts.savePreferences(found.id, input.topics);
          const preferences = await posts.preferences(found.id);
          if (!preferences)
            throw new HTTPException(404, { message: "This link isn't valid." });
          return c.json(preferences, 200);
        },
      )
      // --- Polls (PRD 120) ---------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/newsletter/posts/{postId}/poll",
          tags,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "A post's poll as this reader sees it: the counts once they've voted (or it closed), or only for the team when the poll says so. Public.",
              content: json(pollViewSchema),
            },
            404: errorResponse("The post isn't on the site, or has no poll"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          const session = await requestSession(c, auth);
          return c.json(
            await polls.view(
              c.req.valid("param").postId,
              session?.user ?? null,
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/newsletter/posts/{postId}/poll",
          tags,
          security: signedIn,
          request: {
            params: postParams,
            body: { required: true, content: json(pollVoteSchema) },
          },
          responses: {
            200: {
              description:
                "Votes, in place of this member's last vote; no answers takes it back.",
              content: json(pollViewSchema),
            },
            400: errorResponse("An answer isn't in the poll, or too many"),
            401: errorResponse("Sign in to vote"),
            403: errorResponse(
              "This account can't vote, or the post isn't published yet",
            ),
            404: errorResponse("The post isn't on the site, or has no poll"),
            409: errorResponse("The poll has closed"),
          },
        }),
        async (c) => {
          const session = await requestSession(c, auth);
          if (!session)
            throw new HTTPException(401, { message: "Sign in to vote." });
          return c.json(
            await polls.vote(
              c.req.valid("param").postId,
              session.user,
              c.req.valid("json").choices,
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/newsletter/poll-votes",
          tags,
          request: {
            body: { required: true, content: json(pollEmailVoteInputSchema) },
          },
          responses: {
            200: {
              description:
                "A vote from an email's poll link: the page it opens sends the link's token. Without `choices` it votes for the linked answer (not when a scanner seems to have followed the link); with them it changes the vote. No sign-in: the token says whose.",
              content: json(pollEmailVoteSchema),
            },
            400: errorResponse("An answer isn't in the poll, or too many"),
            404: errorResponse("The link isn't valid"),
            409: errorResponse("The poll has closed"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          return c.json(
            await polls.emailVote(c.req.valid("json"), {
              agent: c.req.header("user-agent"),
            }),
            200,
          );
        },
      )
      // --- Admin: posts ------------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/page-preview",
          tags,
          security: signedIn,
          request: {
            query: z.object({
              post: z.string().max(200).optional().openapi({
                description:
                  "The post's address (its slug); left out, the newest published post.",
              }),
            }),
          },
          responses: {
            200: {
              description:
                "What the page editor previews the Post page with (PRD 156, part B): the posts with a page on the web (drafts and scheduled ones included), and the one shown as a reader without its paid part sees it, its paywall in place of the rest.",
              content: json(postPagePreviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const { post: slug } = c.req.valid("query");
          // Drafts and scheduled posts only for an admin: a content
          // editor designs with the published ones.
          const drafts = await seesDrafts(c, auth);
          const listed = posts.pageItems({ drafts });
          // Never the paid part, whoever asks: below the break the canvas
          // draws the paywall a signed-out reader gets.
          const pageAt = (at: string) =>
            posts
              .page(at, {
                admin: drafts,
                lock: async (access) => ({
                  open: false,
                  signedIn: false,
                  paywall: paywallFor ? await paywallFor(access) : null,
                }),
              })
              .catch((error) => {
                if (error instanceof HTTPException && error.status === 404)
                  return null;
                throw error;
              });
          const privacy = privacyOf(c);
          const [items, page] = await Promise.all([
            listed,
            slug
              ? pageAt(slug)
              : listed.then((items) => {
                  // The newest published one the asker may see.
                  const first = items.find(
                    (item) =>
                      item.status === "published" &&
                      (!privacy.masks || privacy.shows(item.id)),
                  );
                  return first ? pageAt(first.slug) : null;
                }),
          ]);
          const shown =
            page?.newsletter.kind === "post"
              ? { post: page.newsletter.post, preview: page.preview }
              : null;
          if (!privacy.masks) return c.json({ items, shown }, 200);
          // A read-only account designs with the sample post: a real
          // one's words, address and cover stay hidden. Its picks go by
          // id, which finds nothing to show.
          return c.json(
            {
              items: items.map((item) =>
                privacy.shows(item.id)
                  ? item
                  : {
                      ...item,
                      slug: item.id,
                      title: privacy.text(item.title, item.id),
                      cover: null,
                    },
              ),
              shown: shown && privacy.shows(shown.post.id) ? shown : null,
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/posts",
          tags,
          security: signedIn,
          request: { query: postListQuerySchema },
          responses: {
            200: {
              description:
                "Posts, last edited first, by status or title, with each status's count, their sends and clicks, and the audience's size",
              content: json(adminPostListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await posts.list(c.req.valid("query")), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/posts",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(postCreateSchema) },
          },
          responses: {
            201: {
              description: "A new draft post with its title and address",
              content: json(adminPostSchema),
            },
            409: errorResponse("Another post uses that address"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await posts.create(actor(c), c.req.valid("json")), 201),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/posts/{postId}",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description: "A post, its settings and its send",
              content: json(adminPostSchema),
            },
            404: errorResponse("No such post"),
            ...adminErrors,
          },
        }),
        async (c) => c.json(await posts.post(c.req.valid("param").postId), 200),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/newsletter/posts/{postId}",
          tags,
          security: signedIn,
          request: {
            params: postParams,
            body: { required: true, content: json(postUpdateSchema) },
          },
          responses: {
            200: {
              description:
                "Saved. A save from an older copy (`baseUpdatedAt`) is refused with CONFLICT; a published post keeps its address.",
              content: json(adminPostSchema),
            },
            400: errorResponse("A field isn't valid"),
            404: errorResponse("No such post"),
            409: errorResponse(
              "Someone else saved it, or the address is taken",
            ),
            ...adminErrors,
          },
        }),
        async (c) => {
          const post = await posts.update(
            actor(c),
            c.req.valid("param").postId,
            c.req.valid("json"),
          );
          await history?.post(post, actor(c));
          return c.json(post, 200);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/newsletter/posts/{postId}",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: { description: "Deleted", content: json(okSchema) },
            400: errorResponse("It was emailed, so it stays for its results"),
            404: errorResponse("No such post"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const removed = await posts.remove(c.req.valid("param").postId);
          c.set("auditDetails", { title: removed.title });
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/posts/{postId}/publish",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "Published now. On its first publish, a post that goes by email starts its send to every confirmed subscriber in its segment, once each. Refused while sending is blocked (the records, the provider, the postal address), with what to fix.",
              content: json(adminPostSchema),
            },
            400: blocked,
            404: errorResponse("No such post"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { post, send } = await posts.publish(
            actor(c),
            c.req.valid("param").postId,
          );
          if (send) {
            const session = c.get("session");
            await sending.sendStarted(send, await posts.row(post.id), {
              actorId: session.user.id,
              actorEmail: session.user.email,
            });
          }
          c.set("auditDetails", { sendId: send?.id ?? null });
          return c.json(post, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/posts/{postId}/schedule",
          tags,
          security: signedIn,
          request: {
            params: postParams,
            body: {
              required: true,
              content: json(publishInputSchema.required()),
            },
          },
          responses: {
            200: {
              description:
                "Scheduled to publish (and send) at a time in the future; a time less than a minute away is refused. This is how an admin confirms an agent's request.",
              content: json(adminPostSchema),
            },
            400: blocked,
            404: errorResponse("No such post"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const { at } = c.req.valid("json");
          const { post } = await posts.publish(
            actor(c),
            c.req.valid("param").postId,
            at,
          );
          c.set("auditDetails", { at });
          return c.json(post, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/posts/{postId}/unschedule",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "Back to a draft: a scheduled post, or an agent's schedule request",
              content: json(adminPostSchema),
            },
            400: errorResponse("It isn't scheduled"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await posts.unschedule(actor(c), c.req.valid("param").postId),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/posts/{postId}/archive",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description: "Off the site and the archive; its results stay",
              content: json(adminPostSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await posts.archive(actor(c), c.req.valid("param").postId),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/posts/{postId}/send/cancel",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "Stops the post's send: emails not yet sent are skipped. It can't be sent again.",
              content: json(adminPostSchema),
            },
            400: errorResponse("There's no send to cancel"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const send = await sending.cancelSend(c.req.valid("param").postId);
          c.set("auditDetails", { sendId: send.id });
          return c.json(await posts.post(c.req.valid("param").postId), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/posts/{postId}/send/resume",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description: "Resumes a paused send, once nothing blocks it",
              content: json(adminPostSchema),
            },
            400: blocked,
            ...adminErrors,
          },
        }),
        async (c) => {
          const send = await sending.resumeSend(c.req.valid("param").postId);
          c.set("auditDetails", { sendId: send.id });
          return c.json(await posts.post(c.req.valid("param").postId), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/posts/{postId}/audience",
          tags,
          security: signedIn,
          request: {
            params: postParams,
            query: z.object({ segment: z.string().max(2000).optional() }),
          },
          responses: {
            200: {
              description:
                "The exact recipients the send would have now: confirmed subscribers in the segment, less suppressed addresses, split into free and paid by the post's lock. `segment` (JSON) counts another segment.",
              content: json(audienceCountSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const raw = c.req.valid("query").segment;
          let segment: z.infer<typeof segmentSchema> | undefined;
          if (raw) {
            try {
              segment = segmentSchema.parse(JSON.parse(raw));
            } catch {
              throw new HTTPException(400, {
                message: "The segment isn't valid",
              });
            }
          }
          return c.json(
            await posts.audience(c.req.valid("param").postId, segment),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/email-preview",
          tags,
          security: signedIn,
          request: {
            body: {
              required: true,
              content: json(newsletterEmailPreviewSchema),
            },
          },
          responses: {
            200: {
              description:
                "The editor's draft as subscribers get it, drawn in the email brand (PRD 145) and filled as a test fills it. Saves nothing.",
              content: json(newsletterEmailHtmlSchema),
            },
            429: errorResponse("Too many previews in a minute"),
            ...adminErrors,
          },
        }),
        async (c) => {
          spendEmailPreview(c, c.get("session").user.id);
          const { post, webPath, copy } = c.req.valid("json");
          const { html } = await sending.previewHtml(
            {
              ...post,
              cover: post.cover?.src.trim() ? post.cover : null,
              // A draft's poll has no ids yet; its vote links go nowhere.
              poll: post.poll && {
                ...post.poll,
                id: "preview",
                anonymous: false,
                answers: post.poll.answers.map((answer, index) => ({
                  id: `answer-${index}`,
                  label: answer.label,
                })),
              },
              slug: "",
              // A campaign's email is titled by its subject, as it sends.
              subject: post.subject?.trim() || post.title,
              campaign: post.campaign || undefined,
              webPath,
            },
            copy,
          );
          return c.json({ html }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/posts/{postId}/check",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "The pre-send check: alt text, links to this site that go nowhere, the size against Gmail's clipping, images against words, spam phrasing, the subject and the postal address",
              content: json(presendCheckSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await sending.presend(c.req.valid("param").postId), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/posts/{postId}/test",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "Sends the post to you and the test list (the free copy too, when it has a paywall break). Allowed before the domain's records pass.",
              content: json(testSendResultSchema),
            },
            400: blocked,
            429: errorResponse("Too many test sends; try again later"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const result = await sending.testSend(
            c.req.valid("param").postId,
            c.get("session").user.email,
          );
          c.set("auditDetails", { sentTo: result.sentTo });
          return c.json(result, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/posts/{postId}/results",
          tags,
          security: signedIn,
          request: { params: postParams },
          responses: {
            200: {
              description:
                "What the send did: delivered, bounces, complaints, unsubscribes, opens (including Apple Mail privacy opens, with machine opens counted apart), clicks per link with scanners left out, and new subscribers it brought",
              content: json(postResultsSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await sending.results(c.req.valid("param").postId), 200),
      )
      // --- Admin: sending ----------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/sending",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "The provider, the sending settings, the domain's last record check and whether sending is blocked, the warm-up, health over 30 days and suppressions",
              content: json(sendingOverviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const overview = await sending.overview();
          const privacy = privacyOf(c);
          // Who test sends go to are people (PRD 114).
          return c.json(
            {
              ...overview,
              settings: {
                ...overview.settings,
                testEmails: overview.settings.testEmails.map((email) =>
                  privacy.email(email),
                ),
              },
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/newsletter/settings",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(newsletterSettingsSchema) },
          },
          responses: {
            200: {
              description:
                "Saved: who it's from, the sending domain (its records are checked again when it changes), the postal address, the test list and the warm-up",
              content: json(sendingOverviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          await sending.saveSettings(actor(c), c.req.valid("json"));
          return c.json(await sending.overview(), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/dns-check",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Looks up the sending domain's SPF, DKIM, DMARC and return path now, and keeps the result",
              content: json(dnsCheckSchema.nullable()),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const check = await sending.checkDns();
          c.set("auditDetails", { passes: check?.passes ?? false });
          return c.json(check, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/resume",
          tags,
          security: signedIn,
          responses: {
            200: {
              description: "Resumes sending after a pause for complaints",
              content: json(sendingOverviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          await sending.resumeSending();
          return c.json(await sending.overview(), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/suppressions",
          tags,
          security: signedIn,
          request: {
            query: z.object({
              page: z.coerce.number().int().min(1).max(10_000).default(1),
            }),
          },
          responses: {
            200: {
              description:
                "Addresses never mailed: hard bounces, complaints, repeated soft bounces and admins' own",
              content: json(suppressionListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const privacy = privacyOf(c);
          const list = await sending.suppressions(c.req.valid("query").page);
          // An address held back is a person's; an admin's note may say
          // who they are (PRD 114).
          return c.json(
            {
              ...list,
              suppressions: list.suppressions.map((row) => ({
                ...row,
                email: privacy.email(row.email),
                detail:
                  row.reason === "manual"
                    ? privacy.text(row.detail)
                    : privacy.emailsIn(row.detail),
              })),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/suppressions",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(suppressionInputSchema) },
          },
          responses: {
            200: { description: "Suppressed", content: json(okSchema) },
            ...adminErrors,
          },
        }),
        async (c) => {
          const { email, detail } = c.req.valid("json");
          await sending.addSuppression(actor(c), email, detail);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/newsletter/suppressions/{email}",
          tags,
          security: signedIn,
          request: { params: z.object({ email: z.string().min(3).max(320) }) },
          responses: {
            200: {
              description: "No longer suppressed",
              content: json(okSchema),
            },
            400: errorResponse("Bounces and complaints stay suppressed"),
            404: errorResponse("That address isn't suppressed"),
            ...adminErrors,
          },
        }),
        async (c) => {
          await sending.removeSuppression(c.req.valid("param").email);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/pages",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Adds the Newsletter post and archive pages the site doesn't have, published, from the site template. Ones already there are left alone.",
              content: json(z.object({ added: z.array(z.string()) })),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const { created: added } = await pages.installTemplate(actor(c), {
            only: newsletterPageSlugList,
          });
          c.set("auditDetails", { added });
          return c.json({ added }, 200);
        },
      )
      // --- Admin: growing it (part B) ------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/grow",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Welcome emails with their counts, referrals' settings, milestones and totals, and why nothing sends now. Counts only: no subscriber's address.",
              content: json(growOverviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const [sendingBlock, welcomeEmails, grown] = await Promise.all([
            sending.block(),
            welcome.list(),
            referrals.overview(),
          ]);
          // A coupon's promotion code works for whoever reads it, and the
          // demo login is anyone (PRD 114).
          const privacy = privacyOf(c);
          const rewards = grown.referrals.rewards.map((reward) => ({
            ...reward,
            code: privacy.text(reward.code, reward.id),
          }));
          return c.json(
            {
              sendingBlock,
              welcome: welcomeEmails,
              ...grown,
              referrals: { ...grown.referrals, rewards },
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/newsletter/welcome/{id}",
          tags,
          security: signedIn,
          request: {
            params: welcomeParams,
            body: { required: true, content: json(welcomeEmailInputSchema) },
          },
          responses: {
            200: {
              description:
                "Saves a welcome email. Turning it off skips everyone still waiting for it; a new delay moves them by the change.",
              content: json(welcomeEmailSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const { id } = c.req.valid("param");
          return c.json(
            await welcome.save(actor(c), id, c.req.valid("json")),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/welcome/{id}/test",
          tags,
          security: signedIn,
          request: { params: welcomeParams },
          responses: {
            200: {
              description:
                "Sends the saved welcome email to you and the test list. Its links aren't tracked.",
              content: json(testSendResultSchema),
            },
            400: blocked,
            429: errorResponse("Too many test sends; try again later"),
            ...adminErrors,
          },
        }),
        async (c) => {
          const result = await welcome.test(
            c.req.valid("param").id,
            c.get("session").user.email,
          );
          c.set("auditDetails", { sentTo: result.sentTo });
          return c.json(result, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/newsletter/referrals",
          tags,
          security: signedIn,
          request: {
            body: {
              required: true,
              content: json(referralSettingsInputSchema),
            },
          },
          responses: {
            200: {
              description:
                "Turns referrals on or off. While off, links count nothing and emails don't show “Refer a friend”.",
              content: json(referralSettingsInputSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await referrals.setOn(actor(c), c.req.valid("json").on), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/newsletter/rewards",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(referralRewardInputSchema) },
          },
          responses: {
            200: {
              description:
                "Adds a milestone: the confirmed referrals it takes and its reward",
              content: json(referralRewardSchema),
            },
            400: errorResponse(
              "Too many milestones, or its download or course was deleted",
            ),
            409: errorResponse(
              "Another milestone has that number of referrals",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await referrals.createReward(actor(c), c.req.valid("json")),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/newsletter/rewards/{rewardId}",
          tags,
          security: signedIn,
          request: {
            params: rewardParams,
            body: { required: true, content: json(referralRewardInputSchema) },
          },
          responses: {
            200: { description: "Saved", content: json(referralRewardSchema) },
            400: errorResponse("Its download or course was deleted"),
            404: errorResponse("The milestone was deleted"),
            409: errorResponse(
              "Another milestone has that number of referrals",
            ),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await referrals.updateReward(
              actor(c),
              c.req.valid("param").rewardId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/newsletter/rewards/{rewardId}",
          tags,
          security: signedIn,
          request: { params: rewardParams },
          responses: {
            200: {
              description:
                "Deletes a milestone. Subscribers who unlocked it no longer see it.",
              content: json(okSchema),
            },
            404: errorResponse("The milestone was deleted"),
            ...adminErrors,
          },
        }),
        async (c) => {
          await referrals.deleteReward(c.req.valid("param").rewardId);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/newsletter/revenue",
          tags,
          security: signedIn,
          request: { query: newsletterRevenueQuerySchema },
          responses: {
            200: {
              description:
                "Analytics → Newsletter: each post's visits from its emails and the sign-ups, payments, orders and revenue they led to, first and last touch. Counts and sums only.",
              content: json(newsletterRevenueReportSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await revenue(c.req.valid("query").days), 200),
      )
      // --- Public: a subscriber's own referrals ---------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/newsletter/referrals",
          tags,
          request: {
            query: z.object({ token: z.string().trim().min(16).max(200) }),
          },
          responses: {
            200: {
              description:
                "A subscriber's own referral link, count and rewards, from the token in an email's “Refer a friend” link. No one else's referrals are listed.",
              content: json(referralPageSchema),
            },
            404: errorResponse("The link isn't valid"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", "private, no-store");
          return c.json(await referrals.page(c.req.valid("query").token), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/newsletter/referrals/claim",
          tags,
          request: {
            body: { required: true, content: json(referralClaimInputSchema) },
          },
          responses: {
            200: {
              description:
                "Enrols the subscriber in a course they unlocked. Needs an account with their address, verified.",
              content: json(referralPageSchema),
            },
            400: errorResponse(
              "Nothing to claim, or the address needs a verified account first",
            ),
            404: errorResponse("The link isn't valid"),
          },
        }),
        async (c) => {
          const { token, rewardId } = c.req.valid("json");
          return c.json(await referrals.claim(token, rewardId), 200);
        },
      )
  );
}

/**
 * The branded redirect and the open pixel, on the site's own address
 * (outside /api): /l/<token> counts a click and goes on to the link, tagged
 * to the post; /l/o/<token>.gif counts an open.
 */
export function newsletterTrackingRoutes(sending: Newsletter["sending"]) {
  return new Hono<AppEnv>()
    .get("/l/o/:token", async (c) => {
      await sending
        .open(c.req.param("token"), visitorOf(c))
        .catch(() => undefined);
      return pixelResponse(c);
    })
    .get("/l/:token", async (c) => {
      const url = await sending.click(c.req.param("token"), visitorOf(c));
      if (!url)
        return c.text("This link isn't valid.", 404, {
          "Cache-Control": "no-store",
        });
      c.header("Cache-Control", "no-store");
      c.header("Referrer-Policy", "no-referrer-when-downgrade");
      c.header("X-Robots-Tag", "noindex");
      return c.redirect(url, 302);
    });
}
