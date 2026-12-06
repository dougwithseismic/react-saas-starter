import assert from "node:assert/strict";
import test from "node:test";
import {
  emptyBuckets,
  type VideoDetail,
  type VideoList,
  type VideoMarker,
  videoAnalyticsLimits,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createVideos } from "../../src/modules/videos/service.js";
import { testIp } from "./client-ip.js";

/*
 * Video analytics (PRD 132), against a database: the player's views kept
 * by visitor and only ever filled in, the people and places not counted,
 * Admin → Analytics → Videos' list and curves, markers, and the public
 * timeline (markers only).
 */

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

/** An 11-character YouTube id of its own per run. */
const youtubeId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 11);

function slices(from: number, to: number, count = 1) {
  const buckets = emptyBuckets();
  for (let index = from; index <= to; index++) buckets[index] = count;
  return buckets;
}

test("video views are kept by visitor, only filled in, and read back as curves", {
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
  const videos = createVideos(db);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const ip = testIp();
  const users: string[] = [];
  const first = `youtube:${youtubeId()}` as const;
  const second = `vimeo:${String(Date.now()).slice(-9)}` as const;
  const unseen = `youtube:${youtubeId()}` as const;
  const capped = `youtube:${youtubeId()}` as const;
  const keys = [first, second, unseen, capped];

  async function account(name: string, role?: string) {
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
  const call = (
    method: string,
    path: string,
    options: { cookie?: string; body?: unknown; agent?: string | null } = {},
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: ip,
        ...(options.agent === null
          ? {}
          : { "user-agent": options.agent ?? browser }),
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  const visitor = () => `exp_vid=${crypto.randomUUID()}`;
  const view = (overrides: Record<string, unknown> = {}) => ({
    id: crypto.randomUUID(),
    video: first,
    path: "/pricing",
    title: "Pricing walkthrough",
    age: 30_000,
    duration: 100,
    watched: 20,
    deepest: 10,
    buckets: slices(0, 9),
    seeks: [],
    skips: 0,
    completed: false,
    ...overrides,
  });
  const send = (body: unknown, cookie?: string, agent?: string | null) =>
    call("POST", "/api/videos/views", { body, cookie, agent });
  const stored = async (id: string) =>
    (
      await db
        .select()
        .from(schema.videoViews)
        .where(eq(schema.videoViews.id, id))
    )[0];
  const cleanUp = async () => {
    await db.delete(schema.videos).where(inArray(schema.videos.key, keys));
  };

  try {
    await cleanUp();

    // A visitor's first copy is kept: the page without its query, the
    // device from the browser, the start from the view's age.
    const alice = visitor();
    const opened = view({ path: "/pricing?plan=pro#faq" });
    const before = Date.now();
    assert.equal((await send(opened, alice)).status, 204);
    let row = await stored(opened.id);
    assert.ok(row);
    assert.equal(row.path, "/pricing");
    assert.equal(row.device, "desktop");
    assert.equal(row.videoKey, first);
    assert.equal(row.visitorId, alice.slice("exp_vid=".length));
    assert.equal(row.coverage, 0.1);
    assert.ok(Math.abs(row.startedAt.getTime() - (before - 30_000)) < 5_000);
    const [video] = await db
      .select()
      .from(schema.videos)
      .where(eq(schema.videos.key, first));
    assert.equal(video?.title, "Pricing walkthrough");
    assert.equal(video?.duration, 100);

    // A later, fuller copy fills it in; a stale one takes nothing back.
    const fuller = {
      ...opened,
      age: 90_000,
      watched: 60,
      deepest: 50,
      buckets: slices(0, 49),
      seeks: [{ from: 30, to: 80 }],
      skips: 1,
      completed: true,
      title: undefined,
    };
    assert.equal((await send(fuller, alice)).status, 204);
    assert.equal((await send({ ...opened, watched: 5 }, alice)).status, 204);
    row = await stored(opened.id);
    assert.equal(row?.watched, 60);
    assert.equal(row?.deepest, 50);
    assert.equal(row?.coverage, 0.5);
    assert.equal(row?.skips, 1);
    assert.equal(row?.completed, true);
    assert.deepEqual(row?.seeks, [{ from: 30, to: 80 }]);
    assert.equal(row?.buckets.filter((count) => count > 0).length, 50);
    // A copy without a title keeps the one the video had.
    const [renamed] = await db
      .select()
      .from(schema.videos)
      .where(eq(schema.videos.key, first));
    assert.equal(renamed?.title, "Pricing walkthrough");

    // Watched is capped at the video's length times the slice cap.
    const greedy = view({ watched: 100 * 60 });
    assert.equal((await send(greedy, visitor())).status, 204);
    assert.equal(
      (await stored(greedy.id))?.watched,
      100 * videoAnalyticsLimits.slicePlays,
    );
    await db
      .delete(schema.videoViews)
      .where(eq(schema.videoViews.id, greedy.id));

    // Someone else's copy of the view, or another video's, changes nothing.
    assert.equal(
      (await send({ ...fuller, watched: 99, deepest: 99 }, visitor())).status,
      204,
    );
    assert.equal(
      (await send({ ...fuller, video: second, watched: 99 }, alice)).status,
      204,
    );
    row = await stored(opened.id);
    assert.equal(row?.watched, 60);
    assert.equal(row?.videoKey, first);

    // Not counted: bots, no browser, the app's own screens, admins.
    const admin = await account("videos-admin", "admin");
    const member = await account("videos-member");
    const viewer = await account("videos-viewer", "viewer");
    const ignored = [
      [view(), visitor(), "Googlebot/2.1 (+http://www.google.com/bot.html)"],
      [view(), visitor(), null],
      [view({ path: "/admin/videos" }), visitor(), browser],
      [view({ path: "/account" }), visitor(), browser],
      [view(), `${visitor()}; ${admin.cookie}`, browser],
    ] as const;
    for (const [body, cookie, agent] of ignored) {
      assert.equal((await send(body, cookie, agent)).status, 204);
      assert.equal(await stored(body.id), undefined, JSON.stringify(agent));
    }
    // A member and a read-only account are visitors like anyone.
    const byMember = view({ path: "/demo" });
    assert.equal(
      (await send(byMember, `${visitor()}; ${member.cookie}`)).status,
      204,
    );
    assert.ok(await stored(byMember.id));
    const byViewer = view();
    assert.equal(
      (await send(byViewer, `${visitor()}; ${viewer.cookie}`)).status,
      204,
    );
    assert.ok(await stored(byViewer.id));
    await db
      .delete(schema.videoViews)
      .where(inArray(schema.videoViews.id, [byMember.id, byViewer.id]));

    // Malformed: refused.
    for (const body of [
      view({ id: "nope" }),
      view({ video: "loom:0123456789abcdef0123456789abcdef" }),
      view({ buckets: [1, 2, 3] }),
      view({ duration: 0 }),
      {},
    ])
      assert.equal((await send(body, visitor())).status, 400);

    // Admin → Analytics → Videos: admins only; a read-only account reads.
    assert.equal((await call("GET", "/api/admin/videos")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/videos", { cookie: member.cookie }))
        .status,
      403,
    );
    assert.equal(
      (await call("GET", "/api/admin/videos", { cookie: viewer.cookie }))
        .status,
      200,
    );
    assert.equal(
      (
        await call("POST", `/api/admin/videos/${first}/markers`, {
          cookie: viewer.cookie,
          body: { at: 1, label: "Nope" },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("GET", `/api/admin/videos/${first}`, {
          cookie: member.cookie,
        })
      ).status,
      403,
    );

    // Four views of the second video by three visitors (100 s: a slice a
    // second).
    const xavier = visitor();
    const seeded = [
      [
        view({
          video: second,
          watched: 50,
          deepest: 50,
          buckets: slices(0, 49),
        }),
        xavier,
      ],
      [
        view({
          video: second,
          watched: 120,
          deepest: 100,
          buckets: slices(0, 99).map((count, index) =>
            index >= 20 && index <= 29 ? 3 : count,
          ),
          completed: true,
        }),
        xavier,
      ],
      [
        view({
          video: second,
          watched: 20,
          deepest: 70,
          buckets: slices(0, 9).map((count, index) =>
            index >= 60 && index <= 69 ? 1 : count,
          ),
          // Back, within one slice, and over slices already jumped.
          seeks: [
            { from: 10.5, to: 60.2 },
            { from: 65, to: 20 },
            { from: 30.1, to: 30.9 },
            { from: 40.5, to: 45.5 },
          ],
          skips: 1,
        }),
        visitor(),
      ],
      [
        view({
          video: second,
          path: "/demo",
          watched: 25,
          deepest: 25,
          buckets: slices(0, 24),
        }),
        visitor(),
      ],
    ] as const;
    for (const [body, cookie] of seeded)
      assert.equal((await send(body, cookie)).status, 204);

    const listed = await call("GET", "/api/admin/videos?days=7", {
      cookie: admin.cookie,
    });
    assert.equal(listed.status, 200);
    const list = (await listed.json()) as VideoList;
    assert.equal(list.days, 7);
    const summary = list.videos.find((each) => each.video === second);
    assert.ok(summary);
    assert.equal(summary.provider, "vimeo");
    assert.equal(summary.title, "Pricing walkthrough");
    assert.equal(summary.duration, 100);
    assert.equal(summary.views, 4);
    assert.equal(summary.viewers, 3);
    assert.equal(summary.averageWatched, 53.75);
    assert.equal(summary.averageCoverage, 0.4875);
    assert.equal(summary.averageDepth, 0.6125);
    assert.equal(summary.completion, 0.25);
    assert.equal(summary.skipRate, 0.25);
    assert.ok(summary.lastViewedAt);
    const firstSummary = list.videos.find((each) => each.video === first);
    assert.equal(firstSummary?.views, 1);
    assert.equal(firstSummary?.provider, "youtube");

    // Its curves. Keys hold a colon: sent as it is or encoded.
    for (const path of [
      `/api/admin/videos/${second}`,
      `/api/admin/videos/${encodeURIComponent(second)}?days=90`,
    ]) {
      const response = await call("GET", path, { cookie: admin.cookie });
      assert.equal(response.status, 200, path);
    }
    const detail = (await (
      await call("GET", `/api/admin/videos/${second}?days=30`, {
        cookie: admin.cookie,
      })
    ).json()) as VideoDetail;
    assert.equal(detail.days, 30);
    assert.equal(detail.summary.views, 4);
    assert.equal(detail.retention.length, 100);
    assert.equal(detail.retention[0], 1);
    assert.equal(detail.retention[15], 0.75);
    assert.equal(detail.retention[30], 0.5);
    assert.equal(detail.retention[55], 0.25);
    assert.equal(detail.retention[65], 0.5);
    assert.equal(detail.retention[80], 0.25);
    // Rewatches only: the one view that played 20 to 29 three times went
    // back twice, so two plays in four views; a part played once is 0.
    assert.equal(detail.replays[5], 0);
    assert.equal(detail.replays[22], 0.5);
    assert.equal(detail.replays[27], 0.5);
    assert.equal(detail.replays[90], 0);
    // The skip from 10.5 s to 60.2 s jumped over slices 11 to 59, once per
    // view however many seeks cross them; going back skips nothing.
    assert.equal(detail.skipped[10], 0);
    assert.equal(detail.skipped[11], 0.25);
    assert.equal(detail.skipped[42], 0.25);
    assert.equal(detail.skipped[59], 0.25);
    assert.equal(detail.skipped[60], 0);
    assert.equal(detail.skipped[62], 0);
    assert.deepEqual(detail.milestones, [
      { percent: 25, share: 1 },
      { percent: 50, share: 0.75 },
      { percent: 75, share: 0.25 },
      { percent: 90, share: 0.25 },
      { percent: 100, share: 0.25 },
    ]);
    // Where the three unfinished views stopped: 25, 50 and 70 s, a quarter
    // each. The skip from 10.5 s isn't one, though retention dips there.
    assert.deepEqual(
      detail.drops.map((drop) => [drop.percent, drop.fall]),
      [
        [25, 0.25],
        [50, 0.25],
        [70, 0.25],
      ],
    );
    assert.deepEqual(detail.peak, { from: 20, to: 30 });
    assert.deepEqual(detail.pages, [
      { path: "/pricing", views: 3 },
      { path: "/demo", views: 1 },
    ]);
    assert.deepEqual(detail.markers, []);
    assert.equal(detail.path, null);

    // One page's views: the numbers and curves narrow, the pages don't.
    const onDemo = (await (
      await call(
        "GET",
        `/api/admin/videos/${second}?path=${encodeURIComponent("/demo")}`,
        { cookie: admin.cookie },
      )
    ).json()) as VideoDetail;
    assert.equal(onDemo.path, "/demo");
    assert.equal(onDemo.summary.views, 1);
    assert.equal(onDemo.retention[10], 1);
    assert.equal(onDemo.retention[30], 0);
    assert.deepEqual(
      onDemo.drops.map((drop) => drop.percent),
      [25],
    );
    assert.deepEqual(onDemo.pages, detail.pages);
    assert.equal(
      (
        await call("GET", `/api/admin/videos/${second}?path=demo`, {
          cookie: admin.cookie,
        })
      ).status,
      400,
    );

    // A video nobody has watched yet answers with zeros; a bad key is 400.
    const empty = (await (
      await call("GET", `/api/admin/videos/${unseen}`, { cookie: admin.cookie })
    ).json()) as VideoDetail;
    assert.equal(empty.summary.views, 0);
    assert.equal(empty.summary.title, null);
    assert.equal(empty.summary.lastViewedAt, null);
    assert.deepEqual(empty.retention, emptyBuckets());
    assert.deepEqual(empty.drops, []);
    assert.equal(empty.peak, null);
    assert.equal(
      (
        await call("GET", "/api/admin/videos/youtube:short", {
          cookie: admin.cookie,
        })
      ).status,
      400,
    );

    // Markers: checked, added (a video with no views gets its row), changed
    // and deleted.
    for (const body of [
      { at: 10, label: "" },
      { at: -1, label: "Before" },
      { at: 10, label: "x".repeat(videoAnalyticsLimits.label + 1) },
      { label: "No time" },
    ])
      assert.equal(
        (
          await call("POST", `/api/admin/videos/${unseen}/markers`, {
            cookie: admin.cookie,
            body,
          })
        ).status,
        400,
        JSON.stringify(body),
      );
    const add = async (key: string, body: unknown) => {
      const response = await call("POST", `/api/admin/videos/${key}/markers`, {
        cookie: admin.cookie,
        body,
      });
      assert.equal(response.status, 201, await response.clone().text());
      return (await response.json()) as VideoMarker;
    };
    const cta = await add(unseen, { at: 42.5, label: "  CTA shows  " });
    assert.equal(cta.label, "CTA shows");
    assert.equal(cta.public, false);
    assert.equal(cta.video, unseen);
    const pricing = await add(unseen, {
      at: 12,
      label: "Pricing slide",
      public: true,
    });
    const [madeRow] = await db
      .select()
      .from(schema.videos)
      .where(eq(schema.videos.key, unseen));
    assert.ok(madeRow);
    const withMarkers = (await (
      await call("GET", `/api/admin/videos/${unseen}`, { cookie: admin.cookie })
    ).json()) as VideoDetail;
    assert.deepEqual(
      withMarkers.markers.map((marker) => marker.label),
      ["Pricing slide", "CTA shows"],
    );

    const patched = await call("PATCH", `/api/admin/videos/markers/${cta.id}`, {
      cookie: admin.cookie,
      body: { label: "Book a call", public: true },
    });
    assert.equal(patched.status, 200);
    const changed = (await patched.json()) as VideoMarker;
    assert.equal(changed.label, "Book a call");
    assert.equal(changed.public, true);
    assert.equal(changed.at, 42.5);
    assert.equal(
      (
        await call("PATCH", "/api/admin/videos/markers/missing", {
          cookie: admin.cookie,
          body: { label: "Gone" },
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await call("PATCH", `/api/admin/videos/markers/${cta.id}`, {
          cookie: admin.cookie,
          body: { at: -5 },
        })
      ).status,
      400,
    );

    // The public timeline: public markers only, cached, no curves.
    await call("PATCH", `/api/admin/videos/markers/${pricing.id}`, {
      cookie: admin.cookie,
      body: { public: false },
    });
    const timeline = await call("GET", `/api/videos/${unseen}/timeline`);
    assert.equal(timeline.status, 200);
    assert.equal(timeline.headers.get("cache-control"), "public, max-age=300");
    assert.deepEqual(await timeline.json(), {
      markers: [{ id: cta.id, at: 42.5, label: "Book a call" }],
    });
    assert.equal(
      (await call("GET", "/api/videos/vimeo:abc/timeline")).status,
      400,
    );
    // A video with views still shows visitors no curve.
    assert.deepEqual(
      await (await call("GET", `/api/videos/${second}/timeline`)).json(),
      { markers: [] },
    );

    assert.equal(
      (
        await call("DELETE", `/api/admin/videos/markers/${cta.id}`, {
          cookie: admin.cookie,
        })
      ).status,
      204,
    );
    assert.equal(
      (
        await call("DELETE", `/api/admin/videos/markers/${cta.id}`, {
          cookie: admin.cookie,
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await call("DELETE", `/api/admin/videos/markers/${pricing.id}`, {
          cookie: member.cookie,
        })
      ).status,
      403,
    );

    // Fifty markers is the most a video has.
    for (let index = 0; index < videoAnalyticsLimits.markers; index++)
      await videos.markers.create(
        capped,
        { at: index, label: `M${index}`, public: false },
        null,
      );
    const full = await call("POST", `/api/admin/videos/${capped}/markers`, {
      cookie: admin.cookie,
      body: { at: 99, label: "One more" },
    });
    assert.equal(full.status, 409);
    assert.match(
      ((await full.json()) as { error: { message: string } }).error.message,
      /up to 50 markers/,
    );

    // Views past the retention window are pruned; newer ones stay.
    const old = view({ video: second });
    await videos.recordView(old, {
      visitorId: crypto.randomUUID(),
      device: "phone",
    });
    await db
      .update(schema.videoViews)
      .set({
        startedAt: new Date(
          Date.now() - (videoAnalyticsLimits.retentionDays + 1) * 86_400_000,
        ),
      })
      .where(eq(schema.videoViews.id, old.id));
    // Out of the window: the list doesn't count it.
    const again = (await (
      await call("GET", "/api/admin/videos?days=90", { cookie: admin.cookie })
    ).json()) as VideoList;
    assert.equal(again.videos.find((each) => each.video === second)?.views, 4);
    await videos.prune();
    assert.equal(await stored(old.id), undefined);
    assert.ok(await stored(opened.id));
  } finally {
    await cleanUp();
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
