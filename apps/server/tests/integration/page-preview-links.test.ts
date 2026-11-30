import assert from "node:assert/strict";
import test from "node:test";
import {
  and,
  count,
  createDatabase,
  desc,
  eq,
  inArray,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAudit } from "../../src/modules/audit/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  previewTokenHash,
  prunePreviewLinks,
} from "../../src/modules/pages/preview-links.js";
import {
  createPageSchedules,
  errorAttempts,
} from "../../src/modules/pages/schedules.js";
import { createPages } from "../../src/modules/pages/service.js";

// Preview links and scheduled publishing (PRD 81, part B), against a
// database.
test("preview links show the draft until revoked or expired, and schedules publish and unpublish once", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  // The header's and footer's drafts as they were, put back after.
  const restores: (() => Promise<unknown>)[] = [];
  const clearedOf = (details: unknown) =>
    (details as { schedulesCleared?: unknown } | undefined)?.schedulesCleared;
  const pageIds: string[] = [];

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function signup(name: string, role?: "admin" | "viewer") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    if (role) {
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    }
    return { cookie, id: result.user.id as string };
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? null : response.json();
  }
  async function errorOf(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    return (
      (await response.json()) as { error: { code: string; message: string } }
    ).error;
  }
  const content = (text: string) => ({
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      nodes: ["hero"],
    },
    hero: {
      type: { resolvedName: "Heading" },
      props: { text, level: 1 },
      nodes: [],
      parent: "ROOT",
    },
  });
  async function auditOf(pageId: string) {
    return db
      .select({
        action: schema.auditLog.action,
        actorId: schema.auditLog.actorId,
        details: schema.auditLog.details,
      })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, pageId))
      .orderBy(desc(schema.auditLog.createdAt));
  }
  async function newPage(cookie: string, slug: string, title: string) {
    const page = await ok(
      await call("POST", "/api/admin/pages", cookie, { title, slug }),
      201,
    );
    pageIds.push(page.id);
    return page as { id: string; updatedAt: string };
  }

  try {
    const admin = await signup("preview-admin", "admin");
    const viewer = await signup("preview-viewer", "viewer");
    const member = await signup("preview-member");

    // Preview links.
    const page = await newPage(admin.cookie, `launch-${suffix}`, "Launch");
    const saved = await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        title: "Draft launch",
        content: content("Coming soon"),
      }),
    );
    const links = `/api/admin/pages/${page.id}/preview-links`;

    // Only admins make links; viewers can see them.
    assert.equal((await call("POST", links, undefined, {})).status, 401);
    assert.equal((await call("POST", links, member.cookie, {})).status, 403);
    assert.equal((await call("POST", links, viewer.cookie, {})).status, 403);
    assert.equal((await call("GET", links, member.cookie)).status, 403);
    assert.deepEqual(
      (await ok(await call("GET", links, viewer.cookie))).links,
      [],
    );

    const before = Date.now();
    const made = await ok(
      await call("POST", links, admin.cookie, { expiresInDays: 7 }),
      201,
    );
    assert.match(made.token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(made.path, `/preview/${made.token}`);
    const lasts = Date.parse(made.link.expiresAt) - before;
    assert.ok(Math.abs(lasts - 7 * 24 * 60 * 60_000) < 60_000);
    assert.deepEqual(made.link.createdBy, {
      id: admin.id,
      name: "preview-admin",
    });
    // Only the token's hash is kept.
    const [stored] = await db
      .select()
      .from(schema.pagePreviewLinks)
      .where(eq(schema.pagePreviewLinks.id, made.link.id));
    assert.equal(stored?.tokenHash, previewTokenHash(made.token));
    assert.notEqual(stored?.tokenHash, made.token);
    // The default is seven days too.
    const plain = await ok(await call("POST", links, admin.cookie, {}), 201);
    assert.ok(
      Math.abs(
        Date.parse(plain.link.expiresAt) - Date.now() - 7 * 24 * 60 * 60_000,
      ) < 60_000,
    );

    // Signed out, the link opens the draft, kept by no one, never indexed.
    const opened = await call("GET", `/api/preview/${made.token}`);
    const preview = await ok(opened);
    assert.equal(opened.headers.get("Cache-Control"), "private, no-store");
    assert.equal(opened.headers.get("X-Robots-Tag"), "noindex, nofollow");
    assert.equal(preview.page.title, "Draft launch");
    assert.equal(preview.page.content.hero.props.text, "Coming soon");
    assert.equal(preview.page.noindex, true);
    assert.equal(preview.page.publishedAt, saved.updatedAt);
    assert.equal(preview.expiresAt, made.link.expiresAt);
    // The page isn't live: the public page route still says so.
    assert.equal(
      (await call("GET", `/api/pages?path=/launch-${suffix}`)).status,
      404,
    );
    // The draft as it is when opened.
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: content("Launching Tuesday"),
      }),
    );
    const again = await ok(await call("GET", `/api/preview/${made.token}`));
    assert.equal(again.page.content.hero.props.text, "Launching Tuesday");

    const listed = await ok(await call("GET", links, viewer.cookie));
    assert.equal(listed.links.length, 2);
    assert.equal(listed.limit, 20);
    assert.ok(!JSON.stringify(listed).includes(made.token));

    // Made and revoked are audited; the token never is.
    const madeEntries = (await auditOf(page.id)).filter(
      (entry) => entry.action === "page.preview_link_created",
    );
    assert.equal(madeEntries.length, 2);
    assert.ok(
      madeEntries.some((entry) =>
        JSON.stringify(entry.details).includes(made.link.id),
      ),
    );
    for (const entry of madeEntries) {
      assert.ok(!JSON.stringify(entry.details).includes(made.token));
      assert.ok(!JSON.stringify(entry.details).includes(plain.token));
    }

    // Revoked: 410, and viewers can't revoke.
    const revoke = `${links}/${plain.link.id}`;
    assert.equal((await call("DELETE", revoke, viewer.cookie)).status, 403);
    await ok(await call("DELETE", revoke, admin.cookie), 204);
    await ok(await call("DELETE", revoke, admin.cookie), 204);
    const revoked = await call("GET", `/api/preview/${plain.token}`);
    assert.equal((await errorOf(revoked, 410)).code, "PREVIEW_REVOKED");
    assert.equal(revoked.headers.get("Cache-Control"), "private, no-store");
    assert.equal(revoked.headers.get("X-Robots-Tag"), "noindex, nofollow");
    assert.equal(
      (await call("DELETE", `${links}/nope`, admin.cookie)).status,
      404,
    );
    assert.ok(
      (await auditOf(page.id)).some(
        (entry) =>
          entry.action === "page.preview_link_revoked" &&
          JSON.stringify(entry.details).includes(plain.link.id),
      ),
    );

    // Expired: 410, and out of the list.
    await db
      .update(schema.pagePreviewLinks)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.pagePreviewLinks.id, made.link.id));
    const expired = await call("GET", `/api/preview/${made.token}`);
    assert.equal((await errorOf(expired, 410)).code, "PREVIEW_EXPIRED");
    assert.deepEqual(
      (await ok(await call("GET", links, admin.cookie))).links,
      [],
    );

    // Never made, or not a token at all: 404.
    const missing = await call("GET", `/api/preview/${"b".repeat(43)}`);
    assert.equal((await errorOf(missing, 404)).code, "PREVIEW_NOT_FOUND");
    assert.equal(missing.headers.get("X-Robots-Tag"), "noindex, nofollow");
    assert.equal((await call("GET", "/api/preview/nope")).status, 404);

    // Deleting the page deletes its links.
    const gone = await newPage(admin.cookie, `gone-${suffix}`, "Gone");
    const goneLink = await ok(
      await call(
        "POST",
        `/api/admin/pages/${gone.id}/preview-links`,
        admin.cookie,
        {
          expiresInDays: 1,
        },
      ),
      201,
    );
    await ok(
      await call("DELETE", `/api/admin/pages/${gone.id}`, admin.cookie),
      204,
    );
    assert.equal(
      (await call("GET", `/api/preview/${goneLink.token}`)).status,
      404,
    );

    // Scheduling.
    const schedule = `/api/admin/pages/${page.id}/schedule`;
    const minutes = (n: number) => new Date(Date.now() + n * 60_000);
    assert.equal(
      (
        await call("PUT", schedule, undefined, {
          action: "publish",
          at: minutes(10).toISOString(),
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await call("PUT", schedule, viewer.cookie, {
          action: "publish",
          at: minutes(10).toISOString(),
        })
      ).status,
      403,
    );
    assert.deepEqual(await ok(await call("GET", schedule, viewer.cookie)), {
      publish: null,
      unpublish: null,
    });
    // A draft page can't come down before it goes up; times are a minute
    // to a year away.
    await errorOf(
      await call("PUT", schedule, admin.cookie, {
        action: "unpublish",
        at: minutes(60).toISOString(),
      }),
      400,
    );
    await errorOf(
      await call("PUT", schedule, admin.cookie, {
        action: "publish",
        at: new Date(Date.now() + 20_000).toISOString(),
      }),
      400,
    );
    const publishAt = minutes(10);
    const set = await ok(
      await call("PUT", schedule, admin.cookie, {
        action: "publish",
        at: publishAt.toISOString(),
      }),
    );
    assert.equal(set.at, publishAt.toISOString());
    assert.deepEqual(set.scheduledBy, { id: admin.id, name: "preview-admin" });
    await errorOf(
      await call("PUT", schedule, admin.cookie, {
        action: "unpublish",
        at: minutes(5).toISOString(),
      }),
      400,
    );
    const unpublishAt = minutes(20);
    await ok(
      await call("PUT", schedule, admin.cookie, {
        action: "unpublish",
        at: unpublishAt.toISOString(),
      }),
    );
    const both = await ok(await call("GET", schedule, viewer.cookie));
    assert.equal(both.publish.at, publishAt.toISOString());
    assert.equal(both.unpublish.at, unpublishAt.toISOString());
    const list = await ok(await call("GET", "/api/admin/pages", admin.cookie));
    const row = list.pages.find((item: { id: string }) => item.id === page.id);
    assert.deepEqual(row.schedule, {
      publishAt: publishAt.toISOString(),
      unpublishAt: unpublishAt.toISOString(),
      failed: false,
    });
    assert.ok(
      (await auditOf(page.id)).some(
        (entry) => entry.action === "page.schedule_set",
      ),
    );
    // Edits after scheduling go live with it: the draft as it is then.
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        title: "Final launch",
      }),
    );

    // The runner, as the server makes it, with the clock moved on.
    let clock = minutes(11);
    let ran = 0;
    const runner = (at: () => Date) =>
      createPageSchedules(db, {
        pages: createPages(db),
        audit: createAudit(db),
        now: at,
      });
    const schedules = runner(() => clock);
    schedules.onRun(() => {
      ran += 1;
    });
    assert.deepEqual(await schedules.run(), {
      published: 1,
      unpublished: 0,
      failed: 0,
      errors: 0,
    });
    assert.equal(ran, 1);
    const [live] = await db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, page.id));
    assert.equal(live?.published?.title, "Final launch");
    assert.equal(live?.updatedBy, admin.id);
    // A version, published by whoever scheduled it.
    const versions = await db
      .select()
      .from(schema.pageVersions)
      .where(eq(schema.pageVersions.pageId, page.id));
    assert.equal(versions.length, 1);
    assert.equal(versions[0]?.publishedBy, admin.id);
    const published = (await auditOf(page.id)).find(
      (entry) => entry.action === "page.published",
    );
    assert.ok(published);
    assert.equal(published.actorId, admin.id);
    assert.equal(
      (published.details as { scheduled?: boolean }).scheduled,
      true,
    );
    // Once: the next check finds nothing.
    assert.deepEqual(await schedules.run(), {
      published: 0,
      unpublished: 0,
      failed: 0,
      errors: 0,
    });
    assert.equal(ran, 1);
    assert.equal(
      (await ok(await call("GET", schedule, admin.cookie))).publish,
      null,
    );
    assert.equal(
      (await ok(await call("GET", `/api/pages?path=/launch-${suffix}`))).page
        .title,
      "Final launch",
    );

    // Two servers checking at once publish it once.
    const twice = await newPage(admin.cookie, `twice-${suffix}`, "Twice");
    await ok(
      await call("PUT", `/api/admin/pages/${twice.id}/schedule`, admin.cookie, {
        action: "publish",
        at: minutes(2).toISOString(),
      }),
    );
    const runs = await Promise.all([
      runner(() => minutes(3)).run(),
      runner(() => minutes(3)).run(),
    ]);
    assert.equal(runs[0].published + runs[1].published, 1);
    const [{ n } = { n: 0 }] = await db
      .select({ n: count() })
      .from(schema.pageVersions)
      .where(eq(schema.pageVersions.pageId, twice.id));
    assert.equal(n, 1);

    // The unpublish, at its time.
    clock = minutes(21);
    assert.deepEqual(await schedules.run(), {
      published: 0,
      unpublished: 1,
      failed: 0,
      errors: 0,
    });
    const [down] = await db
      .select({ published: schema.pages.published })
      .from(schema.pages)
      .where(eq(schema.pages.id, page.id));
    assert.equal(down?.published, null);
    assert.ok(
      (await auditOf(page.id)).some(
        (entry) =>
          entry.action === "page.unpublished" &&
          (entry.details as { scheduled?: boolean }).scheduled === true,
      ),
    );

    // Cancelled: nothing runs.
    await ok(
      await call("PUT", schedule, admin.cookie, {
        action: "publish",
        at: minutes(30).toISOString(),
      }),
    );
    assert.equal(
      (await call("DELETE", `${schedule}/publish`, viewer.cookie)).status,
      403,
    );
    await ok(await call("DELETE", `${schedule}/publish`, admin.cookie), 204);
    assert.equal(
      (await ok(await call("GET", schedule, admin.cookie))).publish,
      null,
    );
    assert.ok(
      (await auditOf(page.id)).some(
        (entry) =>
          entry.action === "page.schedule_cancelled" &&
          JSON.stringify(entry.details).includes("publish"),
      ),
    );
    clock = minutes(31);
    assert.equal((await schedules.run()).published, 0);
    // Nothing to cancel: 404, and nothing audited for it.
    const cancelledBefore = (await auditOf(page.id)).filter(
      (entry) => entry.action === "page.schedule_cancelled",
    ).length;
    await errorOf(
      await call("DELETE", `${schedule}/publish`, admin.cookie),
      404,
    );
    assert.equal(
      (await auditOf(page.id)).filter(
        (entry) => entry.action === "page.schedule_cancelled",
      ).length,
      cancelledBefore,
    );

    // Whoever scheduled it is no longer an admin: kept as failed, with why,
    // and not tried again.
    const other = await signup("preview-other-admin", "admin");
    await ok(
      await call("PUT", schedule, other.cookie, {
        action: "publish",
        at: minutes(40).toISOString(),
      }),
    );
    await db
      .update(schema.user)
      .set({ role: "user" })
      .where(eq(schema.user.id, other.id));
    clock = minutes(41);
    assert.deepEqual(await schedules.run(), {
      published: 0,
      unpublished: 0,
      failed: 1,
      errors: 0,
    });
    const failed = await ok(await call("GET", schedule, admin.cookie));
    assert.ok(failed.publish.failedAt);
    assert.match(failed.publish.failure, /no longer an admin/);
    assert.equal((await schedules.run()).failed, 0);
    const failedList = await ok(
      await call("GET", "/api/admin/pages", admin.cookie),
    );
    assert.equal(
      failedList.pages.find((item: { id: string }) => item.id === page.id)
        .schedule.failed,
      true,
    );
    const [stillDown] = await db
      .select({ published: schema.pages.published })
      .from(schema.pages)
      .where(eq(schema.pages.id, page.id));
    assert.equal(stillDown?.published, null);
    // Scheduling it again clears the failure.
    const retried = await ok(
      await call("PUT", schedule, admin.cookie, {
        action: "publish",
        at: minutes(50).toISOString(),
      }),
    );
    assert.equal(retried.failedAt, null);
    assert.equal(retried.failure, null);

    // Deleting a page deletes its schedules.
    await ok(
      await call("DELETE", `/api/admin/pages/${page.id}`, admin.cookie),
      204,
    );
    const [{ left } = { left: 0 }] = await db
      .select({ left: count() })
      .from(schema.pageSchedules)
      .where(and(eq(schema.pageSchedules.pageId, page.id)));
    assert.equal(left, 0);

    // The header's and footer's drafts show in every preview; neither, nor
    // an overlay, gets a link of its own.
    async function partDraft(slug: string, text: string) {
      const [found] = await db
        .select()
        .from(schema.pages)
        .where(eq(schema.pages.slug, slug));
      if (found) {
        restores.push(() =>
          db
            .update(schema.pages)
            .set({ content: found.content, updatedAt: found.updatedAt })
            .where(eq(schema.pages.id, found.id)),
        );
        await db
          .update(schema.pages)
          .set({ content: content(text) })
          .where(eq(schema.pages.id, found.id));
        return found.id;
      }
      const id = crypto.randomUUID();
      await db
        .insert(schema.pages)
        .values({ id, slug, title: slug, content: content(text) });
      pageIds.push(id);
      return id;
    }
    const headerId = await partDraft("site-header", `Header draft ${suffix}`);
    const footerId = await partDraft("site-footer", `Footer draft ${suffix}`);
    const overlayId = crypto.randomUUID();
    await db.insert(schema.pages).values({
      id: overlayId,
      slug: `overlays/preview-${suffix}`,
      title: "Overlay",
      content: content("Overlay"),
    });
    pageIds.push(overlayId);
    for (const id of [headerId, footerId, overlayId])
      await errorOf(
        await call(
          "POST",
          `/api/admin/pages/${id}/preview-links`,
          admin.cookie,
          {},
        ),
        400,
      );
    const framed = await newPage(admin.cookie, `framed-${suffix}`, "Framed");
    const framedLinks = `/api/admin/pages/${framed.id}/preview-links`;
    const framedLink = await ok(
      await call("POST", framedLinks, admin.cookie, {}),
      201,
    );
    const inFrame = await ok(
      await call("GET", `/api/preview/${framedLink.token}`),
    );
    assert.equal(
      inFrame.header.content.hero.props.text,
      `Header draft ${suffix}`,
    );
    assert.equal(
      inFrame.footer.content.hero.props.text,
      `Footer draft ${suffix}`,
    );
    assert.equal(inFrame.header.noindex, true);
    assert.equal(inFrame.footer.noindex, true);

    // At most 20 live links: an expired one doesn't count.
    const hashes = () => previewTokenHash(crypto.randomUUID());
    await db.insert(schema.pagePreviewLinks).values([
      ...Array.from({ length: 18 }, () => ({
        id: crypto.randomUUID(),
        pageId: framed.id,
        tokenHash: hashes(),
        expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
        createdBy: admin.id,
      })),
      {
        id: crypto.randomUUID(),
        pageId: framed.id,
        tokenHash: hashes(),
        expiresAt: new Date(Date.now() - 1000),
        createdBy: admin.id,
      },
    ]);
    await ok(await call("POST", framedLinks, admin.cookie, {}), 201);
    assert.equal(
      (await ok(await call("GET", framedLinks, admin.cookie))).links.length,
      20,
    );
    assert.match(
      (await errorOf(await call("POST", framedLinks, admin.cookie, {}), 409))
        .message,
      /20 live preview links/,
    );

    // Links that stopped opening a month ago are deleted; newer ones stay.
    const day = 24 * 60 * 60_000;
    const closed = (expiresAt: number, revokedAt?: number) => ({
      id: crypto.randomUUID(),
      pageId: framed.id,
      tokenHash: hashes(),
      expiresAt: new Date(Date.now() + expiresAt),
      ...(revokedAt === undefined
        ? {}
        : { revokedAt: new Date(Date.now() + revokedAt) }),
      createdBy: admin.id,
    });
    const oldExpired = closed(-31 * day);
    const oldRevoked = closed(day, -31 * day);
    const recent = closed(-2 * day);
    await db
      .insert(schema.pagePreviewLinks)
      .values([oldExpired, oldRevoked, recent]);
    assert.ok((await prunePreviewLinks(db)) >= 2);
    const kept = await db
      .select({ id: schema.pagePreviewLinks.id })
      .from(schema.pagePreviewLinks)
      .where(
        inArray(schema.pagePreviewLinks.id, [
          oldExpired.id,
          oldRevoked.id,
          recent.id,
        ]),
      );
    assert.deepEqual(
      kept.map((row) => row.id),
      [recent.id],
    );

    // A banned admin's schedule fails, and their links stop opening while
    // the ban lasts.
    const banned = await newPage(admin.cookie, `banned-${suffix}`, "Banned");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, other.id));
    const bannedLink = await ok(
      await call(
        "POST",
        `/api/admin/pages/${banned.id}/preview-links`,
        other.cookie,
        {},
      ),
      201,
    );
    await ok(
      await call(
        "PUT",
        `/api/admin/pages/${banned.id}/schedule`,
        other.cookie,
        { action: "publish", at: minutes(60).toISOString() },
      ),
    );
    await db
      .update(schema.user)
      .set({ banned: true, banExpires: null })
      .where(eq(schema.user.id, other.id));
    assert.equal(
      (
        await errorOf(
          await call("GET", `/api/preview/${bannedLink.token}`),
          410,
        )
      ).code,
      "PREVIEW_REVOKED",
    );
    clock = minutes(61);
    assert.deepEqual(await schedules.run(), {
      published: 0,
      unpublished: 0,
      failed: 1,
      errors: 0,
    });
    const bannedSchedule = await ok(
      await call("GET", `/api/admin/pages/${banned.id}/schedule`, admin.cookie),
    );
    assert.match(bannedSchedule.publish.failure, /banned/);
    const [notLive] = await db
      .select({ published: schema.pages.published })
      .from(schema.pages)
      .where(eq(schema.pages.id, banned.id));
    assert.equal(notLive?.published, null);
    // A ban that's over: the link opens again.
    await db
      .update(schema.user)
      .set({ banExpires: new Date(Date.now() - 1000) })
      .where(eq(schema.user.id, other.id));
    await ok(await call("GET", `/api/preview/${bannedLink.token}`));

    // A publish refused after it wrote (here at its last step, clearing the
    // schedule, 409) is undone by its own savepoint, and the schedule is
    // kept as failed in the transaction that goes on.
    const real = createPages(db);
    const refusedPage = await newPage(
      admin.cookie,
      `refused-${suffix}`,
      "Refused",
    );
    await ok(
      await call(
        "PUT",
        `/api/admin/pages/${refusedPage.id}/schedule`,
        admin.cookie,
        { action: "publish", at: minutes(70).toISOString() },
      ),
    );
    const refusing = createPageSchedules(db, {
      pages: {
        publish: (actorId, id, options) =>
          real.publish(actorId, id, {
            ...options,
            cleared() {
              throw new HTTPException(409, {
                message: "Refused after writing",
              });
            },
          }),
        unpublish: real.unpublish,
      },
      now: () => minutes(71),
    });
    assert.deepEqual(await refusing.run(), {
      published: 0,
      unpublished: 0,
      failed: 1,
      errors: 0,
    });
    const [undone] = await db
      .select({
        published: schema.pages.published,
        publishedAt: schema.pages.publishedAt,
      })
      .from(schema.pages)
      .where(eq(schema.pages.id, refusedPage.id));
    assert.equal(undone?.published, null);
    assert.equal(undone?.publishedAt, null);
    const [{ refusedVersions } = { refusedVersions: -1 }] = await db
      .select({ refusedVersions: count() })
      .from(schema.pageVersions)
      .where(eq(schema.pageVersions.pageId, refusedPage.id));
    assert.equal(refusedVersions, 0);
    assert.equal(
      (
        await ok(
          await call(
            "GET",
            `/api/admin/pages/${refusedPage.id}/schedule`,
            admin.cookie,
          ),
        )
      ).publish.failure,
      "Refused after writing",
    );
    // And the page's own check, as the button gets it: a case study its
    // client hasn't approved.
    const story = await newPage(admin.cookie, `story-${suffix}`, "Story");
    const storyContent = content("Story");
    await ok(
      await call("PATCH", `/api/admin/pages/${story.id}`, admin.cookie, {
        content: {
          ...storyContent,
          ROOT: { ...storyContent.ROOT, nodes: ["hero", "story"] },
          story: {
            type: { resolvedName: "CustomerStory" },
            props: { client: "Acme" },
            nodes: [],
            parent: "ROOT",
          },
        },
      }),
    );
    await ok(
      await call("PUT", `/api/admin/pages/${story.id}/schedule`, admin.cookie, {
        action: "publish",
        at: minutes(75).toISOString(),
      }),
    );
    clock = minutes(76);
    assert.equal((await schedules.run()).failed, 1);
    assert.match(
      (
        await ok(
          await call(
            "GET",
            `/api/admin/pages/${story.id}/schedule`,
            admin.cookie,
          ),
        )
      ).publish.failure,
      /approved by its client/,
    );

    // One schedule hitting an error holds up none after it: it's left out
    // for the rest of the check, retried, and failed after its tries.
    const broken = await newPage(admin.cookie, `broken-${suffix}`, "Broken");
    const fine = await newPage(admin.cookie, `fine-${suffix}`, "Fine");
    for (const [target, at] of [
      [broken, 80],
      [fine, 81],
    ] as const)
      await ok(
        await call(
          "PUT",
          `/api/admin/pages/${target.id}/schedule`,
          admin.cookie,
          { action: "publish", at: minutes(at).toISOString() },
        ),
      );
    let heard = 0;
    const flaky = createPageSchedules(db, {
      pages: {
        async publish(actorId, id, options) {
          if (id === broken.id) throw new Error("Connection reset");
          return real.publish(actorId, id, options);
        },
        unpublish: real.unpublish,
      },
      now: () => minutes(82),
    });
    flaky.onRun(() => {
      heard += 1;
    });
    assert.deepEqual(await flaky.run(), {
      published: 1,
      unpublished: 0,
      failed: 0,
      errors: 1,
    });
    assert.equal(heard, 1);
    const [fineLive] = await db
      .select({ published: schema.pages.published })
      .from(schema.pages)
      .where(eq(schema.pages.id, fine.id));
    assert.equal(fineLive?.published?.title, "Fine");
    const attemptsOf = async () =>
      (
        await db
          .select({
            attempts: schema.pageSchedules.attempts,
            failedAt: schema.pageSchedules.failedAt,
          })
          .from(schema.pageSchedules)
          .where(eq(schema.pageSchedules.pageId, broken.id))
      )[0];
    assert.equal((await attemptsOf())?.attempts, 1);
    assert.equal((await attemptsOf())?.failedAt, null);
    for (let i = 2; i < errorAttempts; i += 1)
      assert.equal((await flaky.run()).errors, 1);
    assert.deepEqual(await flaky.run(), {
      published: 0,
      unpublished: 0,
      failed: 1,
      errors: 0,
    });
    assert.equal(heard, 1);
    const brokenSchedule = await ok(
      await call("GET", `/api/admin/pages/${broken.id}/schedule`, admin.cookie),
    );
    assert.match(brokenSchedule.publish.failure, /error on the server/);
    assert.equal((await flaky.run()).failed, 0);
    // Scheduling again starts its tries over.
    await ok(
      await call(
        "PUT",
        `/api/admin/pages/${broken.id}/schedule`,
        admin.cookie,
        { action: "publish", at: minutes(90).toISOString() },
      ),
    );
    assert.equal((await attemptsOf())?.attempts, 0);
    await ok(
      await call(
        "DELETE",
        `/api/admin/pages/${broken.id}/schedule/publish`,
        admin.cookie,
      ),
      204,
    );

    // Publishing or unpublishing by hand does what the scheduled one would
    // have, so it goes, and the audit entry says so.
    const hand = await newPage(admin.cookie, `hand-${suffix}`, "By hand");
    const handSchedule = `/api/admin/pages/${hand.id}/schedule`;
    const handPublishAt = minutes(100).toISOString();
    await ok(
      await call("PUT", handSchedule, admin.cookie, {
        action: "publish",
        at: handPublishAt,
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${hand.id}/publish`, admin.cookie),
    );
    assert.equal(
      (await ok(await call("GET", handSchedule, admin.cookie))).publish,
      null,
    );
    const handPublished = (await auditOf(hand.id)).find(
      (entry) => entry.action === "page.published",
    );
    assert.deepEqual(clearedOf(handPublished?.details), [
      { pageId: hand.id, action: "publish", at: handPublishAt },
    ]);
    const handUnpublishAt = minutes(110).toISOString();
    await ok(
      await call("PUT", handSchedule, admin.cookie, {
        action: "unpublish",
        at: handUnpublishAt,
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${hand.id}/unpublish`, admin.cookie),
    );
    assert.equal(
      (await ok(await call("GET", handSchedule, admin.cookie))).unpublish,
      null,
    );
    const handUnpublished = (await auditOf(hand.id)).find(
      (entry) => entry.action === "page.unpublished",
    );
    assert.deepEqual(clearedOf(handUnpublished?.details), [
      { pageId: hand.id, action: "unpublish", at: handUnpublishAt },
    ]);
    // Several at once, from Admin → Pages, too.
    await ok(
      await call("PUT", handSchedule, admin.cookie, {
        action: "publish",
        at: handPublishAt,
      }),
    );
    const bulk = await ok(
      await call("POST", "/api/admin/pages/bulk", admin.cookie, {
        ids: [hand.id],
        action: "publish",
      }),
    );
    assert.deepEqual(bulk.done, [hand.id]);
    assert.equal(
      (await ok(await call("GET", handSchedule, admin.cookie))).publish,
      null,
    );
    const [bulkEntry] = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "page.bulk_changed"),
          eq(schema.auditLog.actorId, admin.id),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    assert.deepEqual(clearedOf(bulkEntry?.details), [
      { pageId: hand.id, action: "publish", at: handPublishAt },
    ]);
  } finally {
    for (const restore of restores) await restore();
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
