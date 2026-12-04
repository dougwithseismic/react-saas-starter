/*
 * Podcasts' routes (PRD 122, part A). The feeds, audio and artwork sit
 * outside /api at the site's address (Caddy sends /newsletter/podcast*
 * here), so podcast apps find them; the member's feed address and Admin →
 * Newsletter → Podcast are under /api (audit/actions.ts records the save).
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type PostAccess,
  podcastAdminSchema,
  podcastAudio,
  podcastFeedInputSchema,
  podcastPrivateFeedSchema,
  podcastPublicSchema,
  podcastShowSchema,
} from "@repo/contracts";
import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../lib/context.js";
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
import { sendStored } from "../media/routes.js";
import type { Media } from "../media/service.js";
import type { Podcast } from "./podcast.js";

const tags = ["Newsletter"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
// A token is `<nonce>.<signature>`, both base64url: the dot keeps the
// literal "audio" and "artwork" folders from reading as one.
const token = "[A-Za-z0-9_-]{16,64}\\.[A-Za-z0-9_-]{32,64}";
const audioFile = new RegExp(
  `^([A-Za-z0-9-]{1,64})\\.(${Object.values(podcastAudio)
    .map((each) => each.extension)
    .join("|")})$`,
);
const artworkFile = /^([0-9a-f]{32})-([0-9a-f]{8,32})\.jpg$/;
/** A member's own feed and audio are never cached or indexed. */
const caching = (
  privately: boolean,
  seconds: number,
): Record<string, string> =>
  privately
    ? { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" }
    : { "Cache-Control": `public, max-age=${seconds}` };
/**
 * Episodes' audio and the show's artwork, public or a member's: players on
 * other sites (Apple Podcasts or Pocket Casts on the web) load them, so they
 * get the media library's cross-origin resource policy. Feeds don't need it.
 */
export const isPodcastFile = (path: string) =>
  path.startsWith("/newsletter/podcast/") && !path.endsWith(".xml");
const feedHeaders = (privately: boolean) => ({
  "Content-Type": "application/rss+xml; charset=utf-8",
  ...caching(privately, 300),
});
const gone = () =>
  new HTTPException(404, { message: "There's no podcast at this address" });
/** An audio file's name: the episode's post and its extension. */
function audioName(file: string) {
  const [, postId, extension] = audioFile.exec(file) ?? [];
  if (!postId || !extension) throw gone();
  return { postId, extension };
}

/**
 * GET (and HEAD) /newsletter/podcast.xml, a member's /newsletter/podcast/
 * <token>.xml, episodes' audio and the show's artwork. Audio answers
 * Range requests, as podcast apps and players seek and resume with them.
 * `lock` asks the paywalls whether this visitor passes a paid episode's
 * lock (signed in, on the site's player).
 */
export function podcastFileRoutes(
  podcast: Podcast,
  media: Pick<Media, "read">,
  lock: (c: Context<AppEnv>, access: PostAccess) => Promise<{ open: boolean }>,
) {
  async function serve(
    c: Context<AppEnv>,
    found: { key: string; mime: string; size: number; revision: string },
    privately: boolean,
  ) {
    const sent = await sendStored(
      c,
      media,
      {
        key: found.key,
        size: found.size,
        etag: `"${found.revision}-audio"`,
      },
      // Briefly: an episode made paid stops being served from caches soon.
      { "Content-Type": found.mime, ...caching(privately, 300) },
    );
    if (!sent) throw gone();
    return sent;
  }

  return (
    new Hono<AppEnv>()
      .get("/newsletter/podcast.xml", async (c) => {
        const feed = await podcast.publicFeed();
        if (feed === null) throw gone();
        return c.body(feed, 200, feedHeaders(false));
      })
      // The literal folders before a token's.
      .get("/newsletter/podcast/audio/:file", async (c) => {
        const { postId, extension } = audioName(c.req.param("file"));
        const found = await podcast.episodeAudio(postId, extension);
        if (!found) throw gone();
        // A paid episode plays on the site for a reader past its lock;
        // podcast apps get it through a private feed.
        if (found.paid && !(found.access && (await lock(c, found.access)).open))
          throw new HTTPException(403, {
            message:
              "This episode is for members: sign in, or listen through your private feed",
          });
        return serve(c, found, found.paid);
      })
      .get("/newsletter/podcast/artwork/:file", async (c) => {
        const [, id, revision] = artworkFile.exec(c.req.param("file")) ?? [];
        if (!id || !revision) throw gone();
        const image = await podcast.artwork(id, revision);
        if (!image) throw gone();
        return c.body(image, 200, {
          "Content-Type": "image/jpeg",
          "Content-Length": String(image.length),
          // The address changes with the artwork.
          "Cache-Control": "public, max-age=31536000, immutable",
        });
      })
      .get(`/newsletter/podcast/:token{${token}}/:file`, async (c) => {
        const { postId, extension } = audioName(c.req.param("file"));
        // Checked on every request: a cancelled plan stops paid audio, and
        // a reset address stops everything.
        const found = await podcast.privateAudio(
          c.req.param("token"),
          postId,
          extension,
        );
        if (!found) throw gone();
        return serve(c, found, true);
      })
      .get(`/newsletter/podcast/:file{${token}\\.xml}`, async (c) => {
        const feed = await podcast.privateFeed(
          c.req.param("file").replace(/\.xml$/, ""),
        );
        if (feed === null) throw gone();
        return c.body(feed, 200, feedHeaders(true));
      })
  );
}

/**
 * GET /api/newsletter/podcast (the show's public feed and listing links),
 * POST /api/newsletter/podcast/feed (a member's private feed address) and
 * Admin → Newsletter → Podcast.
 */
export function podcastRoutes(auth: Auth, podcast: Podcast) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/newsletter/podcast", requireAdmin(auth));
  // Feed addresses, per member and server: plenty for a reset or two,
  // not for a script.
  const addresses = fixedWindow({ limit: 30, windowMs: 10 * 60_000 });

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/newsletter/podcast",
        tags,
        responses: {
          200: {
            description:
              "The podcast's public feed address and its Apple Podcasts and Spotify pages, for a post's “Listen in your podcast app”",
            content: json(podcastPublicSchema),
          },
        },
      }),
      async (c) => c.json(await podcast.publicInfo(), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/newsletter/podcast/feed",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(podcastFeedInputSchema) },
        },
        responses: {
          200: {
            description:
              "This member's private feed address, made the first time: the free episodes and the paid ones their plan opens, checked on every fetch. `reset` makes a new one and stops the old one working",
            content: json(podcastPrivateFeedSchema),
          },
          401: errorResponse("Sign in to continue"),
          403: errorResponse("A read-only account can't subscribe"),
          429: errorResponse("Too many at once"),
        },
      }),
      async (c) => {
        const session = await requestSession(c, auth);
        if (!session)
          throw new HTTPException(401, { message: "Sign in to continue" });
        const taken = addresses.take(session.user.id);
        if (!taken.ok) {
          c.header("Retry-After", String(taken.retryAfter));
          throw new HTTPException(429, {
            message: "That's a lot at once. Wait a few minutes and try again.",
          });
        }
        const { reset } = c.req.valid("json");
        return c.json(await podcast.feed(session.user, { reset }), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/newsletter/podcast",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The show both feeds describe, what Apple and Spotify still need, its episodes and how many members have a private feed (never who)",
            content: json(podcastAdminSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await podcast.overview(), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/newsletter/podcast",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(podcastShowSchema) },
        },
        responses: {
          200: {
            description:
              "Saved. Artwork must be a JPEG, PNG, WebP or AVIF library image of at least 1400 pixels on each side",
            content: json(podcastAdminSchema),
          },
          400: errorResponse("The artwork isn't one Apple takes"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await podcast.save(c.get("session").user.id, c.req.valid("json")),
          200,
        ),
    );
}
