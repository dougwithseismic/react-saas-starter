import assert from "node:assert/strict";
import test from "node:test";
import {
  appPaths,
  isPreviewablePage,
  pagePreviewLinkCreateSchema,
  previewExpiryCopy,
  previewPath,
  previewTokenOf,
  previewTokenSchema,
  reservedPaths,
  scheduleProblem,
} from "@repo/contracts";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../src/lib/context.js";
import type { Logger } from "../../src/lib/logger.js";
import { errorHandler } from "../../src/middleware/error-handler.js";
import { loggedPath } from "../../src/middleware/request-log.js";
import type { Auth } from "../../src/modules/auth/auth.js";
import {
  type PreviewLinks,
  previewTokenHash,
} from "../../src/modules/pages/preview-links.js";
import { previewRoutes } from "../../src/modules/pages/preview-routes.js";

// Preview links and scheduling (PRD 81, part B): the rules both sides share.
const now = Date.parse("2026-12-01T09:00:00.000Z");
const later = (minutes: number) =>
  new Date(now + minutes * 60_000).toISOString();

test("a preview link's address and token", () => {
  const token = "a".repeat(43);
  assert.equal(previewPath(token), `/preview/${token}`);
  assert.equal(previewTokenOf(`/preview/${token}`), token);
  assert.equal(previewTokenOf(`/preview/${token}/`), token);
  assert.equal(previewTokenOf("/pricing"), null);
  assert.ok(previewTokenSchema.safeParse(token).success);
  assert.ok(!previewTokenSchema.safeParse("short").success);
  assert.ok(!previewTokenSchema.safeParse(`${"a".repeat(42)}/`).success);
  // Only the hash is stored, and it's the same each time.
  assert.equal(previewTokenHash(token), previewTokenHash(token));
  assert.notEqual(previewTokenHash(token), token);
  assert.match(previewTokenHash(token), /^[0-9a-f]{64}$/);
  // No page takes the address, and crawlers are kept off it.
  assert.ok((reservedPaths as readonly string[]).includes("preview"));
  assert.ok((appPaths as readonly string[]).includes("preview"));
});

test("which pages a link can preview, and how long it lasts", () => {
  assert.ok(isPreviewablePage("pricing"));
  assert.ok(isPreviewablePage("home"));
  assert.ok(isPreviewablePage("not-found"));
  assert.ok(!isPreviewablePage("site-header"));
  assert.ok(!isPreviewablePage("site-footer"));
  assert.ok(!isPreviewablePage("overlays/launch-offer"));
  assert.equal(pagePreviewLinkCreateSchema.parse({}).expiresInDays, 7);
  assert.equal(
    pagePreviewLinkCreateSchema.parse({ expiresInDays: 30 }).expiresInDays,
    30,
  );
  assert.ok(
    !pagePreviewLinkCreateSchema.safeParse({ expiresInDays: 3 }).success,
  );
  // How long it has left, in words.
  const hour = 3_600_000;
  const at = (ms: number) => new Date(now + ms).toISOString();
  assert.equal(previewExpiryCopy(at(7 * 24 * hour), now), "Expires in 7 days");
  assert.equal(previewExpiryCopy(at(30 * hour), now), "Expires in 30 hours");
  assert.equal(previewExpiryCopy(at(1.4 * hour), now), "Expires in 1 hour");
  // A moment after a 30-day link is made, it still says 30.
  assert.equal(
    previewExpiryCopy(at(30 * 24 * hour - 5000), now),
    "Expires in 30 days",
  );
  assert.equal(
    previewExpiryCopy(at(20 * 60_000), now),
    "Expires in under an hour",
  );
  assert.equal(previewExpiryCopy(at(-1000), now), "Expired");
});

test("a schedule is a minute to a year ahead, and in order", () => {
  const publish = (minutes: number) => ({
    action: "publish" as const,
    at: later(minutes),
  });
  const unpublish = (minutes: number) => ({
    action: "unpublish" as const,
    at: later(minutes),
  });
  assert.equal(scheduleProblem(publish(60), { now, live: false }), null);
  assert.match(
    scheduleProblem(publish(0.5), { now, live: false }) ?? "",
    /a minute/,
  );
  assert.match(
    scheduleProblem(publish(60 * 24 * 400), { now, live: false }) ?? "",
    /within a year/,
  );
  assert.match(
    scheduleProblem({ action: "publish", at: "soon" }, { now, live: false }) ??
      "",
    /date and time/,
  );
  // A live page can come down whenever; a draft only after it goes up.
  assert.equal(scheduleProblem(unpublish(60), { now, live: true }), null);
  assert.match(
    scheduleProblem(unpublish(60), { now, live: false }) ?? "",
    /isn't live/,
  );
  assert.match(
    scheduleProblem(unpublish(60), {
      now,
      live: false,
      publishAt: later(90),
    }) ?? "",
    /after the page's scheduled publish/,
  );
  assert.equal(
    scheduleProblem(unpublish(120), {
      now,
      live: false,
      publishAt: later(90),
    }),
    null,
  );
  assert.match(
    scheduleProblem(publish(180), {
      now,
      live: false,
      unpublishAt: later(120),
    }) ?? "",
    /before the page's scheduled unpublish/,
  );
  // A live page can come down and go back up.
  assert.equal(
    scheduleProblem(publish(180), {
      now,
      live: true,
      unpublishAt: later(120),
    }),
    null,
  );
});

test("the request log leaves a preview link's token out", () => {
  const token = "a".repeat(43);
  assert.equal(loggedPath(`/preview/${token}`), "/preview/:token");
  assert.equal(loggedPath(`/api/preview/${token}`), "/api/preview/:token");
  assert.equal(loggedPath(`/preview/${token}/`), "/preview/:token/");
  // A compare share link's (PRD 110, part B), its view, frame and sides.
  assert.equal(
    loggedPath(`/preview/compare/${token}/frame`),
    "/preview/compare/:token/frame",
  );
  assert.equal(
    loggedPath(`/api/preview/compare/${token}/before`),
    "/api/preview/compare/:token/before",
  );
  // A shared email's (PRD 146, part C).
  assert.equal(loggedPath(`/preview/email/${token}`), "/preview/email/:token");
  assert.equal(
    loggedPath(`/api/preview/email/${token}`),
    "/api/preview/email/:token",
  );
  // Other addresses as they are.
  assert.equal(loggedPath("/preview"), "/preview");
  assert.equal(loggedPath("/previews/launch"), "/previews/launch");
  assert.equal(loggedPath("/pricing"), "/pricing");
  assert.equal(
    loggedPath("/api/admin/pages/p1/preview-links/l1"),
    "/api/admin/pages/p1/preview-links/l1",
  );
});

test("the request log leaves a product feed's token out", () => {
  const token = "0123456789abcdef0123456789abcdef";
  assert.equal(
    loggedPath(`/feeds/feed_1/${token}.xml`),
    "/feeds/feed_1/:token.xml",
  );
  assert.equal(
    loggedPath(`/feeds/feed_1/${token}.csv`),
    "/feeds/feed_1/:token.csv",
  );
  assert.equal(
    loggedPath(`/feeds/feed_1/${token}.tsv`),
    "/feeds/feed_1/:token.tsv",
  );
  assert.equal(loggedPath(`/feeds/feed_1/${token}`), "/feeds/feed_1/:token");
  assert.equal(loggedPath("/feeds"), "/feeds");
  assert.equal(
    loggedPath("/api/admin/store/feeds/feed_1/token"),
    "/api/admin/store/feeds/feed_1/token",
  );
});

test("every preview answer, a 429 too, is kept by no one and never indexed", async () => {
  const links = {
    open: async () => {
      throw new HTTPException(404, { message: "No such link" });
    },
  } as unknown as PreviewLinks;
  const root = new Hono<AppEnv>();
  root.onError(errorHandler({ error() {} } as unknown as Logger));
  root.route("/api", previewRoutes({} as Auth, links));
  const token = "a".repeat(43);
  let last: Response | undefined;
  // Past the public limit of 120 a minute.
  for (let i = 0; i < 121; i += 1)
    last = await root.request(`/api/preview/${token}`);
  assert.equal(last?.status, 429);
  assert.equal(last?.headers.get("Cache-Control"), "private, no-store");
  assert.equal(last?.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(last?.headers.get("Referrer-Policy"), "no-referrer");
});
