import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  atMembersHome,
  memberEmailSchema,
  memberSubscribeInputSchema,
  membersHomePageSlug,
  membersHomeSchema,
  membersHomeSettingsAnswerSchema,
  membersHomeSettingsSchema,
  membersHomeSiteSchema,
  memberTopicsInputSchema,
} from "@repo/contracts";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { Viewers } from "../paywalls/access.js";
import type { SiteSettingsStore } from "../seo/settings.js";
import type { MembersHomeService } from "./service.js";

const tags = ["Members"];
const noStore = "private, no-store";
const memberErrors = { 401: errorResponse("Sign in to continue") };
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

/**
 * Members' home (PRD 101, part A): the signed-in member's own page and
 * their newsletter choices, the landing choice the sign-in form reads, and
 * its settings in Admin → Site settings. Every member route reads the
 * session's own user: no id is ever taken from the request.
 */
export function membersRoutes(
  auth: Auth,
  members: MembersHomeService,
  viewers: Pick<Viewers, "of">,
  settings: Pick<SiteSettingsStore, "current">,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // The session read once and shared with the lock viewer.
  const member = createMiddleware<AppEnv>(async (c, next) => {
    const session = await requestSession(c, auth);
    if (!session)
      throw new HTTPException(401, { message: "Sign in to continue" });
    c.set("session", session);
    await next();
  });
  app.use("/members/home", member);
  app.use("/members/home/*", member);
  // A subscribe sends an email; a member presses these by hand.
  app.use(
    "/members/home/email/*",
    rateLimit({ limit: 20, windowMs: 10 * 60 * 1000 }),
  );
  app.use("/admin/site/members-home", requireAdmin(auth));
  const user = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) => {
    const { id, name, email, emailVerified } = c.get("session").user;
    return { id, name, email, emailVerified };
  };
  const emailAnswer = {
    200: {
      description: "Their newsletter subscription now",
      content: json(memberEmailSchema),
    },
    ...memberErrors,
    403: errorResponse("Their account's address isn't verified yet"),
    404: errorResponse("Their address isn't on the newsletter's list"),
  };
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/members/home",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The signed-in member's own home: where to pick up, their courses, downloads (with fresh links that expire), membership, orders and newsletter, and what the site offers when they have none of those. Never kept.",
            content: json(membersHomeSchema),
          },
          ...memberErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        const home = await members.home(
          user(c),
          await viewers.of(c),
          c.get("session"),
        );
        // The shared demo login's workspace, if it isn't the demo's own,
        // is someone's (PRD 114): by its initials.
        const privacy = privacyOf(c);
        const workspace = home.membership?.organization;
        if (!home.membership || !workspace || !privacy.masks)
          return c.json(home, 200);
        return c.json(
          {
            ...home,
            membership: {
              ...home.membership,
              organization: {
                ...workspace,
                name: privacy.name(workspace.name, workspace.id),
              },
            },
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/members/home/email",
        tags,
        security: signedIn,
        request: { body: { content: json(memberTopicsInputSchema) } },
        responses: emailAnswer,
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        const { topics } = c.req.valid("json");
        return c.json(await members.saveTopics(user(c), topics), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/members/home/email/unsubscribe",
        tags,
        security: signedIn,
        responses: emailAnswer,
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        return c.json(await members.unsubscribe(user(c)), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/members/home/email/resubscribe",
        tags,
        security: signedIn,
        responses: {
          ...emailAnswer,
          409: errorResponse("They never agreed to the newsletter"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        return c.json(await members.resubscribe(user(c)), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/members/home/email/subscribe",
        tags,
        security: signedIn,
        request: { body: { content: json(memberSubscribeInputSchema) } },
        responses: {
          200: {
            description:
              "A confirmation email is on its way to their account's address (or it was already confirmed)",
            content: json(memberEmailSchema),
          },
          ...memberErrors,
          403: errorResponse("Their account's address isn't verified yet"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        const saved = await settings.current();
        const { consent, elapsedMs } = c.req.valid("json");
        const email = await members.subscribe(user(c), {
          consent,
          elapsedMs,
          page: saved.membersHome.path,
        });
        return c.json(email, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/site/members-home",
        tags,
        responses: {
          200: {
            description:
              "Members' home's address, where members land after signing in from the site (`home`, `app` or `back`, the page they came from), and whether members' home is ready (its page exists and is published; until then sign-ins land in the app). Public.",
            content: json(membersHomeSiteSchema),
          },
        },
      }),
      async (c) => {
        c.header("Cache-Control", "public, max-age=60");
        return c.json(await members.site(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/members-home",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: "Members' home's settings",
            content: json(membersHomeSettingsAnswerSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await members.settings(), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/site/members-home",
        tags,
        security: signedIn,
        request: { body: { content: json(membersHomeSettingsSchema) } },
        responses: {
          200: {
            description: "Saved",
            content: json(membersHomeSettingsAnswerSchema),
          },
          ...adminErrors,
          409: errorResponse(
            "A page, or a language's pages, already use that address",
          ),
        },
      }),
      async (c) =>
        c.json(
          await members.saveSettings(
            c.get("session").user.id,
            c.req.valid("json"),
          ),
          200,
        ),
    );
}

/**
 * For the pages API: members' home's address answers with its system page,
 * for whoever asks, once that page is ready. The page's blocks then ask for
 * the member's own home; a signed-out visitor sees the sign-in prompt.
 * Until it's ready the address shows what it did before (at /home, the home
 * page).
 */
export function membersHomePages(
  settings: Pick<SiteSettingsStore, "current">,
  ready: () => Promise<boolean>,
) {
  return async (path: string) => {
    const { membersHome } = await settings.current();
    if (!atMembersHome(membersHome, path) || !(await ready())) return null;
    return { slug: membersHomePageSlug, path: membersHome.path };
  };
}
