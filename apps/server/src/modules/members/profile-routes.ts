import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  adminProfileInputSchema,
  adminProfileSchema,
  isProfileHandle,
  isReadOnly,
  memberProfileInputSchema,
  myProfileSchema,
  profileFieldInputSchema,
  profileFieldListSchema,
  profileFieldOrderSchema,
  profileFieldSchema,
  profileLimits,
  profileViewSchema,
} from "@repo/contracts";
import type { Context } from "hono";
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
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { readCapped } from "../forms/files.js";
import type { Profiles } from "./profiles.js";

const tags = ["Members"];
const noStore = "private, no-store";
const memberErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("A read-only account can't change its profile"),
};
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
  404: errorResponse("No such user, or they haven't saved a profile yet"),
};
const binary = {
  "application/octet-stream": {
    schema: { type: "string" as const, format: "binary" },
  },
};
const userParams = z.object({ userId: z.string().min(1).max(100) });
const fieldParams = z.object({ fieldId: z.string().min(1).max(100) });
const fieldErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const minutes = 60_000;

/**
 * Member profiles (PRD 101, part A2): the member's own (read, save, photo),
 * anyone's at their handle as the visitor may see it, and an admin's change
 * or reset of one that breaks the rules. Member routes read the session's
 * own user: no id is ever taken from the request.
 */
export function memberProfileRoutes(auth: Auth, profiles: Profiles) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  const member = createMiddleware<AppEnv>(async (c, next) => {
    const session = await requestSession(c, auth);
    if (!session)
      throw new HTTPException(401, { message: "Sign in to continue" });
    c.set("session", session);
    await next();
  });
  app.use("/members/profile", member);
  app.use("/members/profile/*", member);
  app.use("/admin/members/profiles/*", requireAdmin(auth));
  // PRD 124: the fields every profile asks for (the routes at the end).
  app.use("/admin/members/profile-fields", requireAdmin(auth));
  app.use("/admin/members/profile-fields/*", requireAdmin(auth));
  // Each member's saves and photos, pressed by hand.
  const budgets = {
    save: fixedWindow({ limit: 30, windowMs: 10 * minutes }),
    photo: fixedWindow({ limit: 10, windowMs: 10 * minutes }),
  };
  function spend(c: Context<AppEnv>, budget: keyof typeof budgets) {
    const taken = budgets[budget].take(c.get("session").user.id);
    if (taken.ok) return;
    c.header("Retry-After", String(taken.retryAfter));
    throw new HTTPException(429, {
      message: "That's a lot at once. Wait a few minutes and try again.",
    });
  }
  const account = (c: Context<AppEnv>) => {
    const { id, name, createdAt } = c.get("session").user;
    return { id, name, createdAt: new Date(createdAt) };
  };
  const mine = {
    200: {
      description: "Their profile now",
      content: json(myProfileSchema),
    },
    ...memberErrors,
  };

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/members/profile",
        tags,
        security: signedIn,
        responses: {
          ...mine,
          200: {
            description:
              "The signed-in member's own profile. Before they first save it, `saved` is false and the handle is a free one made from their name. Never kept.",
            content: json(myProfileSchema),
          },
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        const readOnly = isReadOnly(c.get("session").user.role);
        return c.json(await profiles.mine(account(c), readOnly), 200);
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/members/profile",
        tags,
        security: signedIn,
        request: { body: { content: json(memberProfileInputSchema) } },
        responses: {
          ...mine,
          409: errorResponse(
            "Someone has that handle, or they changed theirs less than a month ago",
          ),
          429: errorResponse("Too many saves at once"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        spend(c, "save");
        return c.json(
          await profiles.save(account(c), c.req.valid("json")),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/members/profile/avatar",
        tags,
        security: signedIn,
        request: { body: { required: true, content: binary } },
        responses: {
          ...mine,
          200: {
            description:
              "Sets their photo from the image sent as the body (JPEG, PNG, WebP, AVIF or GIF, under 900 KB): cropped square without its metadata and kept as a private file in the media library. The photo it replaces is deleted.",
            content: json(myProfileSchema),
          },
          409: errorResponse("They haven't saved their profile yet"),
          413: errorResponse("Larger than a photo can be"),
          415: errorResponse("Not an image a photo can be"),
          422: errorResponse("The image couldn't be read"),
          429: errorResponse("Too many photos at once"),
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        spend(c, "photo");
        const bytes = await readCapped(
          c.req.raw,
          profileLimits.avatarBytes,
          "That photo is too large: use one under 900 KB.",
        );
        return c.json(await profiles.setAvatar(account(c), bytes), 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/members/profile/avatar",
        tags,
        security: signedIn,
        responses: {
          ...mine,
          200: {
            description: "Takes their photo off and deletes it",
            content: json(myProfileSchema),
          },
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        return c.json(await profiles.removeAvatar(account(c)), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/members/profiles/{handle}",
        tags,
        request: { params: z.object({ handle: z.string().min(1).max(100) }) },
        responses: {
          200: {
            description:
              "The profile at a handle as this visitor may see it: anyone a public one, the community's members a members-only one (signed-in accounts, and where the community approves new members first, only those let in, with admins, moderators and the member), and only its member and admins a hidden one. An old handle answers `moved` with the current one. Never kept, and kept out of search engines.",
            content: json(profileViewSchema),
          },
          404: errorResponse(
            "No profile there this visitor may see: missing, hidden and members-only look alike",
          ),
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        c.header("X-Robots-Tag", "noindex");
        const handle = c.req.valid("param").handle.toLowerCase();
        const session = await requestSession(c, auth);
        const view = isProfileHandle(handle)
          ? await profiles.view(
              handle,
              session ? { id: session.user.id, role: session.user.role } : null,
            )
          : null;
        if (!view)
          throw new HTTPException(404, {
            message: "There's no profile here you can see",
          });
        return c.json(view, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/members/profiles/{userId}",
        tags,
        security: signedIn,
        request: { params: userParams },
        responses: {
          200: {
            description:
              "A member's profile, saved or not. A read-only account sees a real member's names by their initials, the handle by its first letter, and who sees it, but not its bio, location, links or photo (`masked`); the demo's sample members and its own account read in full.",
            content: json(adminProfileSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        c.header("Cache-Control", noStore);
        return c.json(
          await profiles.forAdmin(c.req.valid("param").userId, privacyOf(c)),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/members/profiles/{userId}",
        tags,
        security: signedIn,
        request: {
          params: userParams,
          body: { content: json(adminProfileInputSchema) },
        },
        responses: {
          200: {
            description:
              "Changes a profile that breaks the rules: any of its fields, or takes its photo off. A new handle leaves no redirect and doesn't hold the member to the monthly limit. Audited.",
            content: json(adminProfileSchema),
          },
          ...adminErrors,
          409: errorResponse("Someone else has that handle"),
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        // Which fields changed, not what the member wrote.
        c.set("auditDetails", { fields: Object.keys(input) });
        return c.json(
          await profiles.adminUpdate(c.req.valid("param").userId, input),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/members/profiles/{userId}/reset",
        tags,
        security: signedIn,
        request: { params: userParams },
        responses: {
          200: {
            description:
              "Resets a profile: a new `member-…` handle (the old ones stop redirecting) and no display name, bio, location, links or photo. Who sees it stays. Audited.",
            content: json(adminProfileSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const { profile, handle } = await profiles.reset(
          c.req.valid("param").userId,
        );
        // The handle it had, which the log keeps; the new one is random.
        c.set("auditDetails", { handle });
        return c.json(profile, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/members/profile-fields",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The fields every member's profile asks for, in order: text, one of a list, or a link. A private one shows only to admins and the member.",
            content: json(profileFieldListSchema),
          },
          ...fieldErrors,
        },
      }),
      async (c) => c.json({ fields: await profiles.fields.list() }, 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/members/profile-fields",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(profileFieldInputSchema) },
        },
        responses: {
          201: {
            description: "Adds a field to every profile, last. Audited.",
            content: json(profileFieldSchema),
          },
          ...fieldErrors,
          409: errorResponse("Twelve fields already"),
        },
      }),
      async (c) => {
        const made = await profiles.fields.create(c.req.valid("json"));
        c.set("auditDetails", { kind: made.kind, private: made.private });
        return c.json(made, 201);
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/members/profile-fields/{fieldId}",
        tags,
        security: signedIn,
        request: {
          params: fieldParams,
          body: { required: true, content: json(profileFieldInputSchema) },
        },
        responses: {
          200: {
            description:
              "Changes a field. A new kind clears everyone's answers to it; an answer taken off a list is cleared for those who chose it. Audited.",
            content: json(profileFieldSchema),
          },
          ...fieldErrors,
          404: errorResponse("No such field"),
        },
      }),
      async (c) => {
        const saved = await profiles.fields.update(
          c.req.valid("param").fieldId,
          c.req.valid("json"),
        );
        c.set("auditDetails", { kind: saved.kind, private: saved.private });
        return c.json(saved, 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/members/profile-fields/{fieldId}",
        tags,
        security: signedIn,
        request: { params: fieldParams },
        responses: {
          200: {
            description:
              "Deletes a field and every member's answer to it. Audited.",
            content: json(z.object({ ok: z.literal(true) })),
          },
          ...fieldErrors,
          404: errorResponse("No such field"),
        },
      }),
      async (c) => {
        const gone = await profiles.fields.remove(c.req.valid("param").fieldId);
        c.set("auditDetails", { label: gone.label });
        return c.json({ ok: true as const }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/members/profile-fields/order",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(profileFieldOrderSchema) },
        },
        responses: {
          200: {
            description:
              "Puts the fields in this order: every field's id, once. Audited.",
            content: json(profileFieldListSchema),
          },
          ...fieldErrors,
          400: errorResponse("Not every field once"),
        },
      }),
      async (c) => {
        const { ids } = c.req.valid("json");
        c.set("auditDetails", { ids });
        return c.json({ fields: await profiles.fields.reorder(ids) }, 200);
      },
    );
}
