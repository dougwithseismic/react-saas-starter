import assert from "node:assert/strict";
import test from "node:test";
import { communityPageSlug, mentionMarkdown } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

/*
 * The community (PRD 102, part A1), against a database: Admin → Community
 * (spaces, a group and the order, moderators, the address and the page),
 * who reads which space (sign-in, a plan, a course's students) and that a
 * locked space's posts never leak through the feed, search, a thread, the
 * bell or any other route; posts, replies, quotes, mentions and the one
 * notification each makes, reactions with real counts, the answer, edits
 * and their history, unread and "new since your last visit", moderators
 * kept to their own spaces with every refusal audited, soft delete and the
 * 30-day restore, and the read-only demo account. No link previews: no
 * post carries a link, so nothing leaves the machine.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;
type Route = [method: string, path: string, body?: unknown];

test("the community: spaces, posts, threads, moderators and the bell", {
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
  // A word only this run's posts use, in letters (search splits digits).
  const word = (tag: string) =>
    `${tag}${suffix.replace(/\d/g, (d) => "abcdefghij"[Number(d)] ?? "")}`;
  const users: string[] = [];
  const orgs: string[] = [];
  const spaceIds: string[] = [];
  const groupIds: string[] = [];
  const courseIds: string[] = [];
  const systemPages: string[] = [];
  const pageIds: string[] = [];
  // Read first thing in the try, so a failed read never wipes them.
  let settingsBefore: (typeof schema.communitySettings.$inferSelect)[] | null =
    null;

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200): Promise<Json> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function refused(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    return ((await response.json()) as Json).error?.message as string;
  }
  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name: `${name[0]?.toUpperCase()}${name.slice(1)} ${suffix}`,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return {
      cookie,
      id: result.user.id as string,
      name: result.user.name as string,
      email: result.user.email as string,
    };
  }
  async function auditRows(targetId: string, action: string) {
    return db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, targetId),
          eq(schema.auditLog.action, action),
        ),
      );
  }
  async function notesFor(userId: string, postId: string) {
    return db
      .select()
      .from(schema.communityNotifications)
      .where(
        and(
          eq(schema.communityNotifications.userId, userId),
          eq(schema.communityNotifications.postId, postId),
        ),
      );
  }
  const agoMs = (ms: number) => new Date(Date.now() - ms);

  try {
    settingsBefore = await db.select().from(schema.communitySettings);
    const admin = await signup("admin");
    const mod = await signup("mod");
    const ana = await signup("ana");
    const bo = await signup("bo");
    const cy = await signup("cy");
    const dee = await signup("dee");
    const viewer = await signup("viewer");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    // Bo's workspace is on Pro.
    const workspace = await ok(
      await call("POST", "/api/auth/organization/create", bo.cookie, {
        name: "Bo's",
        slug: `bo-${suffix}`,
      }),
    );
    orgs.push(workspace.id);
    await db.insert(schema.subscriptions).values({
      id: `sub_${suffix}`,
      organizationId: workspace.id,
      stripeCustomerId: `cus_${suffix}`,
      plan: "pro",
      status: "active",
      stripeEventAt: new Date(),
    });
    // A free course Cy is enrolled in, and Dee isn't.
    const courseId = `course_${suffix}`;
    await db.insert(schema.courses).values({
      id: courseId,
      slug: `launch-${suffix}`,
      title: `Launch ${suffix}`,
      status: "published",
      access: { free: true, email: false, plans: [], feature: null },
    });
    courseIds.push(courseId);
    await db.insert(schema.courseEnrolments).values({
      id: crypto.randomUUID(),
      courseId,
      userId: cy.id,
      source: "free",
    });

    /* Admin → Community ------------------------------------------------- */

    assert.equal((await call("GET", "/api/admin/community")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/community", ana.cookie)).status,
      403,
    );
    const spaceInput = (slug: string, more: Json = {}) => ({
      name: slug.replace(/-.*/, ""),
      slug: `${slug}-${suffix}`,
      type: "discussion",
      access: { signedIn: true },
      ...more,
    });
    assert.equal(
      (
        await call(
          "POST",
          "/api/admin/community/spaces",
          ana.cookie,
          spaceInput("general"),
        )
      ).status,
      403,
    );
    // "Free with your email" is for pages; the community keeps some
    // addresses; a course space needs a course that exists.
    await refused(
      await call(
        "POST",
        "/api/admin/community/spaces",
        admin.cookie,
        spaceInput("mail", { access: { email: true } }),
      ),
      400,
    );
    await refused(
      await call("POST", "/api/admin/community/spaces", admin.cookie, {
        ...spaceInput("x"),
        slug: "members",
      }),
      400,
    );
    await refused(
      await call(
        "POST",
        "/api/admin/community/spaces",
        admin.cookie,
        spaceInput("lost", { type: "course", access: { course: "nope" } }),
      ),
      400,
    );
    async function makeSpace(slug: string, more: Json = {}) {
      const input = spaceInput(slug, more);
      const made = await ok(
        await call("POST", "/api/admin/community/spaces", admin.cookie, input),
        201,
      );
      spaceIds.push(made.id);
      return { id: made.id as string, slug: input.slug };
    }
    const general = await makeSpace("general");
    const help = await makeSpace("help");
    const pro = await makeSpace("pro", { access: { plans: ["pro"] } });
    const course = await makeSpace("course", {
      type: "course",
      access: { course: courseId },
    });
    const news = await makeSpace("news", { type: "announcements" });
    const spare = await makeSpace("spare");
    assert.equal(
      (await auditRows(general.id, "community.space_created")).length,
      1,
    );

    // A group, and the order: help before general, pro in the group.
    const group = await ok(
      await call("POST", "/api/admin/community/groups", admin.cookie, {
        name: `Members ${suffix}`,
      }),
      201,
    );
    groupIds.push(group.id);
    const before = await ok(
      await call("GET", "/api/admin/community", admin.cookie),
    );
    const others = (before.spaces as Json[]).filter(
      (space) => !spaceIds.includes(space.id),
    );
    const layout = {
      groups: (before.groups as Json[]).map((g) => g.id),
      spaces: [
        ...others.map((space) => ({ id: space.id, groupId: space.groupId })),
        { id: help.id, groupId: null },
        { id: general.id, groupId: null },
        { id: news.id, groupId: null },
        { id: course.id, groupId: null },
        { id: spare.id, groupId: null },
        { id: pro.id, groupId: group.id },
      ],
    };
    // A layout missing a space is refused: someone changed it meanwhile.
    await refused(
      await call("PUT", "/api/admin/community/layout", admin.cookie, {
        ...layout,
        spaces: layout.spaces.slice(0, -1),
      }),
      409,
    );
    await ok(
      await call("PUT", "/api/admin/community/layout", admin.cookie, layout),
    );
    // An empty space can be deleted.
    await ok(
      await call(
        "DELETE",
        `/api/admin/community/spaces/${spare.id}`,
        admin.cookie,
      ),
    );

    // Moderators: Mod looks after general only.
    await refused(
      await call("POST", "/api/admin/community/moderators", admin.cookie, {
        email: viewer.email,
        spaceId: null,
      }),
      409,
    );
    const modRow = await ok(
      await call("POST", "/api/admin/community/moderators", admin.cookie, {
        email: mod.email,
        spaceId: general.id,
      }),
      201,
    );
    assert.equal(
      (await auditRows(modRow.id, "community.moderator_added")).length,
      1,
    );

    // The address: moved in site settings, never onto the app's own nor
    // over a page (or above one), which it would hide.
    await refused(
      await call("PUT", "/api/admin/community/settings", admin.cookie, {
        path: "/admin",
      }),
      400,
    );
    const clubPage = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Club rules",
        slug: `club-${suffix}/rules`,
      }),
      201,
    );
    pageIds.push(clubPage.id);
    for (const path of [`/club-${suffix}`, `/club-${suffix}/rules`])
      assert.match(
        await refused(
          await call("PUT", "/api/admin/community/settings", admin.cookie, {
            path,
          }),
          409,
        ),
        new RegExp(`/club-${suffix}/rules`),
      );
    const base = `/talk-${suffix}`;
    assert.equal(
      (
        await ok(
          await call("PUT", "/api/admin/community/settings", admin.cookie, {
            path: base.slice(1),
          }),
        )
      ).path,
      base,
    );
    // Every address under it shows the community, so no page goes there:
    // not made there, renamed there or moved there.
    const underBase = /community's address/;
    for (const slug of [base.slice(1), `${base.slice(1)}/rules`])
      assert.match(
        await refused(
          await call("POST", "/api/admin/pages", admin.cookie, {
            title: "Hidden",
            slug,
          }),
          409,
        ),
        underBase,
      );
    assert.match(
      await refused(
        await call("PATCH", `/api/admin/pages/${clubPage.id}`, admin.cookie, {
          slug: `${base.slice(1)}/rules`,
        }),
        409,
      ),
      underBase,
    );
    assert.match(
      await refused(
        await call("POST", "/api/admin/pages/move", admin.cookie, {
          moves: [{ id: clubPage.id, slug: `${base.slice(1)}/rules` }],
        }),
        409,
      ),
      underBase,
    );
    // A neighbour that only starts the same way is fine.
    const neighbour = await ok(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Talk more",
        slug: `${base.slice(1)}-more`,
      }),
      201,
    );
    pageIds.push(neighbour.id);
    // The page every address shows, from the site template.
    const installed = await ok(
      await call("POST", "/api/admin/community/page", admin.cookie),
    );
    for (const slug of installed.added as string[]) systemPages.push(slug);
    assert.equal(
      (await ok(await call("GET", "/api/admin/community", admin.cookie))).page,
      "published",
    );
    // It can't be deleted from Admin → Pages.
    const [communityPage] = await db
      .select({ id: schema.pages.id })
      .from(schema.pages)
      .where(eq(schema.pages.slug, communityPageSlug));
    assert.ok(communityPage);
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/pages/${communityPage.id}`,
          admin.cookie,
        )
      ).status,
      400,
    );

    /* Who reads what ---------------------------------------------------- */

    const overview = async (cookie?: string) =>
      ok(await call("GET", "/api/community", cookie));
    const ours = (view: Json) =>
      (view.spaces as Json[]).filter((space) => spaceIds.includes(space.id));
    const card = (view: Json, id: string) =>
      (view.spaces as Json[]).find((space) => space.id === id) as Json;

    // Signed out: the names, each locked, with what unlocks it.
    const outside = await overview();
    assert.equal(outside.signedIn, false);
    assert.equal(outside.path, base);
    assert.ok(ours(outside).every((space) => !space.open));
    assert.equal(card(outside, general.id).lock, "Sign in to read this space.");
    assert.equal(
      (await call("GET", "/api/community/notifications/count")).status,
      401,
    );

    // The order Admin → Community set: ungrouped first, then the group.
    const anaView = await overview(ana.cookie);
    assert.deepEqual(
      ours(anaView).map((space) => space.id),
      [help.id, general.id, news.id, course.id, pro.id],
    );
    assert.equal(card(anaView, pro.id).groupId, group.id);
    assert.equal(card(anaView, general.id).open, true);
    assert.equal(card(anaView, general.id).canPost, true);
    assert.equal(card(anaView, news.id).canPost, false);
    // A plan space shows the plan; a course space the course.
    assert.equal(card(anaView, pro.id).open, false);
    assert.match(card(anaView, pro.id).lock, /Pro/);
    assert.equal(card(anaView, course.id).open, false);
    assert.equal(
      card(anaView, course.id).lock,
      `For students of Launch ${suffix}. Start the course to join in.`,
    );
    assert.equal(card(await overview(bo.cookie), pro.id).open, true);
    assert.equal(card(await overview(cy.cookie), course.id).open, true);
    assert.equal(card(await overview(dee.cookie), course.id).open, false);
    assert.equal(card(await overview(mod.cookie), general.id).moderator, true);
    assert.equal(card(await overview(mod.cookie), help.id).moderator, false);

    /* New since the last visit (before anyone posts) -------------------- */

    await ok(await call("POST", "/api/community/visit", ana.cookie));
    const firstVisit = await overview(ana.cookie);
    assert.equal(firstVisit.lastVisitAt, null);
    assert.equal(firstVisit.freshCount, 0);
    // Ana was last here 31 minutes ago: this is a new visit.
    await db
      .update(schema.communityVisits)
      .set({ firstAt: agoMs(2 * 3600_000), seenAt: agoMs(31 * 60_000) })
      .where(eq(schema.communityVisits.userId, ana.id));
    await ok(await call("POST", "/api/community/visit", ana.cookie));
    const fresh0 = (await overview(ana.cookie)).freshCount as number;

    /* Posting ----------------------------------------------------------- */

    const postIn = async (
      space: string,
      cookie: string,
      body: string,
      more: Json = {},
    ) =>
      ok(
        await call("POST", `/api/community/spaces/${space}/posts`, cookie, {
          title: "",
          body,
          link: null,
          question: false,
          ...more,
        }),
        201,
      );
    const anaPost = await postIn(
      general.slug,
      ana.cookie,
      `Hello from Ana ${word("hello")}`,
      { title: "Ana says hi" },
    );
    assert.equal(anaPost.space, general.slug);
    // A title is optional in discussions only.
    await refused(
      await call(
        "POST",
        `/api/community/spaces/${news.slug}/posts`,
        admin.cookie,
        {
          title: "",
          body: "No title",
          link: null,
          question: false,
        },
      ),
      400,
    );
    // Only moderators and admins post in announcements; members reply.
    assert.match(
      await refused(
        await call(
          "POST",
          `/api/community/spaces/${news.slug}/posts`,
          ana.cookie,
          {
            title: "Mine",
            body: "Hi",
            link: null,
            question: false,
          },
        ),
        403,
      ),
      /announcements/,
    );
    const announcement = await postIn(news.slug, admin.cookie, "Big news", {
      title: "Launch day",
    });
    await ok(
      await call(
        "POST",
        `/api/community/posts/${announcement.id}/replies`,
        ana.cookie,
        { body: "Congrats", quoteId: null },
      ),
      201,
    );
    // A body that isn't the editor's (a script link) is refused.
    await refused(
      await call(
        "POST",
        `/api/community/spaces/${general.slug}/posts`,
        ana.cookie,
        {
          title: "",
          body: "[x](javascript:alert(1))",
          link: null,
          question: false,
        },
      ),
      400,
    );
    // So is one nested too deeply to draw: thousands of quotes deep
    // overflow the Markdown parser, and that's a 400, never a 500.
    for (const body of [`${"> ".repeat(11)}deep`, `${">".repeat(9000)}deep`]) {
      const response = await call(
        "POST",
        `/api/community/spaces/${general.slug}/posts`,
        ana.cookie,
        { title: "", body, link: null, question: false },
      );
      assert.equal(response.status, 400);
      assert.match(await response.text(), /nested too deeply/);
    }
    const boPost = await postIn(general.slug, bo.cookie, "Bo's first post");
    // Bo's Pro-only post mentions Ana, who can't read Pro.
    const secret = word("secret");
    const proPost = await postIn(
      pro.slug,
      bo.cookie,
      `Pro tips ${secret} for ${mentionMarkdown(ana)}`,
      { title: `Pro only ${secret}` },
    );
    // Outside discussions a post needs a title.
    const coursePost = await postIn(
      course.slug,
      cy.cookie,
      `Week one ${word("cohort")}`,
      { title: "Week one" },
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/community/spaces/${course.slug}/posts`,
          dee.cookie,
          {
            title: "",
            body: "Let me in",
            link: null,
            question: false,
          },
        )
      ).status,
      403,
    );

    // New since Ana's last visit: Bo's general post and the announcement,
    // not her own, nor Pro's or the course's.
    const afterPosts = await overview(ana.cookie);
    assert.equal(afterPosts.freshCount, fresh0 + 2);
    assert.ok(afterPosts.lastVisitAt);
    const anaFeed = await ok(
      await call(
        "GET",
        `/api/community/feed?space=${general.slug}`,
        ana.cookie,
      ),
    );
    const cardOf = (feed: Json, id: string) =>
      [...(feed.pinned as Json[]), ...(feed.posts as Json[])].find(
        (post) => post.id === id,
      ) as Json | undefined;
    assert.equal(cardOf(anaFeed, boPost.id)?.fresh, true);
    assert.equal(cardOf(anaFeed, boPost.id)?.unread, true);
    assert.equal(cardOf(anaFeed, anaPost.id)?.fresh, false);
    assert.equal(cardOf(anaFeed, anaPost.id)?.unread, false);
    const unreadBefore = card(afterPosts, general.id).unread as number;
    assert.ok(unreadBefore >= 1);
    await ok(
      await call("POST", `/api/community/posts/${boPost.id}/read`, ana.cookie),
    );
    assert.equal(
      card(await overview(ana.cookie), general.id).unread,
      unreadBefore - 1,
    );

    /* A locked space never leaks --------------------------------------- */

    const anaHome = await ok(
      await call("GET", "/api/community/feed", ana.cookie),
    );
    assert.ok(cardOf(anaHome, anaPost.id));
    assert.ok(cardOf(anaHome, boPost.id));
    assert.equal(cardOf(anaHome, proPost.id), undefined);
    assert.equal(cardOf(anaHome, coursePost.id), undefined);
    assert.equal(JSON.stringify(anaHome).includes(secret), false);
    assert.match(
      await refused(
        await call("GET", `/api/community/feed?space=${pro.slug}`, ana.cookie),
        403,
      ),
      /Pro/,
    );
    assert.equal(
      (await call("GET", `/api/community/feed?space=${pro.slug}`)).status,
      401,
    );
    // Search: nothing Ana can't read; Bo finds it.
    const anaSearch = await ok(
      await call("GET", `/api/community/search?q=${secret}`, ana.cookie),
    );
    assert.deepEqual(anaSearch.hits, []);
    const boSearch = await ok(
      await call("GET", `/api/community/search?q=${secret}`, bo.cookie),
    );
    assert.deepEqual(
      (boSearch.hits as Json[]).map((hit) => hit.postId),
      [proPost.id],
    );
    // The thread and every route about it answer as if it weren't there.
    const hidden: Route[] = [
      ["GET", `/api/community/posts/${proPost.id}`],
      ["GET", `/api/community/posts/${proPost.id}/reactions`],
      ["GET", `/api/community/posts/${proPost.id}/history`],
      ["POST", `/api/community/posts/${proPost.id}/read`],
      [
        "POST",
        `/api/community/posts/${proPost.id}/replies`,
        { body: "Hi", quoteId: null },
      ],
      ["PUT", `/api/community/posts/${proPost.id}/reactions/like`],
      ["PATCH", `/api/community/posts/${proPost.id}`, { body: "Mine now" }],
      ["POST", `/api/community/posts/${proPost.id}/hide`],
      ["DELETE", `/api/community/posts/${proPost.id}`],
    ];
    for (const [method, path, body] of hidden) {
      const response = await call(method, path, ana.cookie, body);
      assert.equal(response.status, 404, `${method} ${path}`);
      assert.equal((await response.text()).includes(secret), false);
    }
    assert.equal(
      (await call("GET", `/api/community/posts/${proPost.id}`)).status,
      404,
    );
    // A moderator of another space trying is answered the same way, and
    // recorded: someone who moderates is probing.
    for (const action of ["hide", "pin"]) {
      const response = await call(
        "POST",
        `/api/community/posts/${proPost.id}/${action}`,
        mod.cookie,
      );
      assert.equal(response.status, 404);
      assert.equal((await response.text()).includes(secret), false);
    }
    const probes = await auditRows(proPost.id, "community.moderation_refused");
    assert.deepEqual(
      probes.map((row) => [row.actorId, (row.details as Json).action]).sort(),
      [
        [mod.id, "hide"],
        [mod.id, "pin"],
      ],
    );
    assert.equal(
      (probes[0]?.details as Json | undefined)?.moderatesElsewhere,
      true,
    );
    // The bell: the mention in Pro made no notification for Ana.
    assert.equal((await notesFor(ana.id, proPost.id)).length, 0);
    const anaBell = await ok(
      await call("GET", "/api/community/notifications", ana.cookie),
    );
    assert.equal(JSON.stringify(anaBell).includes(secret), false);
    // The site's page for the thread's address is the same for everyone.
    const page = await call(
      "GET",
      `/api/pages?path=${encodeURIComponent(`${base}/${pro.slug}/${proPost.id}`)}`,
      ana.cookie,
    );
    const pageBody = await ok(page);
    assert.deepEqual(pageBody.community, {
      path: base,
      at: { view: "post", space: pro.slug, post: proPost.id },
    });
    assert.equal(pageBody.page.slug, communityPageSlug);
    assert.equal(JSON.stringify(pageBody).includes(secret), false);
    // Mentions can't name people in a space Ana can't read.
    assert.equal(
      (
        await call(
          "GET",
          `/api/community/members?space=${pro.slug}&q=${encodeURIComponent(bo.name)}`,
          ana.cookie,
        )
      ).status,
      403,
    );

    /* Replies, mentions and the bell ------------------------------------ */

    // Bo replies to Ana and mentions her (twice): one notification, a
    // mention, not a reply as well.
    const boReply = await ok(
      await call(
        "POST",
        `/api/community/posts/${anaPost.id}/replies`,
        bo.cookie,
        {
          body: `Welcome ${mentionMarkdown(ana)}! Again, ${mentionMarkdown(ana)}.`,
          quoteId: null,
        },
      ),
      201,
    );
    const mentions = await notesFor(ana.id, boReply.id);
    assert.equal(mentions.length, 1);
    assert.equal(mentions[0]?.kind, "mention");
    // Editing the reply keeps the mention and adds no notification.
    await ok(
      await call("PATCH", `/api/community/posts/${boReply.id}`, bo.cookie, {
        body: `Welcome aboard ${mentionMarkdown(ana)}!`,
      }),
    );
    assert.equal((await notesFor(ana.id, boReply.id)).length, 1);
    // Cy quotes Bo's reply: Ana hears of a reply, Bo of the quote.
    const cyReply = await ok(
      await call(
        "POST",
        `/api/community/posts/${anaPost.id}/replies`,
        cy.cookie,
        {
          body: "Same here",
          quoteId: boReply.id,
        },
      ),
      201,
    );
    assert.deepEqual(
      (await notesFor(ana.id, cyReply.id)).map((note) => note.kind),
      ["reply"],
    );
    assert.deepEqual(
      (await notesFor(bo.id, cyReply.id)).map((note) => note.kind),
      ["reply"],
    );
    // A reply to a reply isn't a thing: threads are one level deep.
    await refused(
      await call(
        "POST",
        `/api/community/posts/${boReply.id}/replies`,
        cy.cookie,
        {
          body: "Deeper",
          quoteId: null,
        },
      ),
      400,
    );
    // Names come from the server, now.
    const thread = await ok(
      await call("GET", `/api/community/posts/${anaPost.id}`, ana.cookie),
    );
    assert.equal(thread.names[ana.id], ana.name);
    assert.deepEqual(
      (thread.replies as Json[]).map((reply) => reply.id),
      [boReply.id, cyReply.id],
    );
    assert.equal(thread.replies[1].quote.author, bo.name);
    // The bell shows them, with sentences' parts and the thread's address.
    const bell = await ok(
      await call("GET", "/api/community/notifications", ana.cookie),
    );
    const mine = (bell.notifications as Json[]).filter((note) =>
      String(note.href).startsWith(`${base}/${general.slug}/${anaPost.id}`),
    );
    assert.deepEqual(
      mine.map((note) => note.kind),
      ["reply", "mention"],
    );
    assert.deepEqual(mine[1]?.actors, [bo.name]);
    assert.equal(
      mine[1]?.href,
      `${base}/${general.slug}/${anaPost.id}#reply-${boReply.id}`,
    );
    const count = await ok(
      await call("GET", "/api/community/notifications/count", ana.cookie),
    );
    assert.deepEqual(count, {
      unread: bell.unread,
      active: true,
      path: base,
      messages: 0,
    });
    assert.ok(count.unread >= 2);
    await ok(
      await call("POST", "/api/community/notifications/read", ana.cookie, {
        ids: [mine[1]?.id],
      }),
    );
    assert.equal(
      (
        await ok(
          await call("GET", "/api/community/notifications/count", ana.cookie),
        )
      ).unread,
      count.unread - 1,
    );
    await ok(
      await call("POST", "/api/community/notifications/read", ana.cookie, {}),
    );
    assert.equal(
      (
        await ok(
          await call("GET", "/api/community/notifications/count", ana.cookie),
        )
      ).unread,
      0,
    );
    // Ana can mention Bo in general: he's taken part there.
    const candidates = await ok(
      await call(
        "GET",
        `/api/community/members?space=${general.slug}&q=${encodeURIComponent(bo.name)}`,
        ana.cookie,
      ),
    );
    assert.deepEqual(candidates.people, [{ id: bo.id, name: bo.name }]);

    /* Mentions kept within bounds --------------------------------------- */

    // The same member is told of the same person once a minute at most;
    // the mention itself is kept.
    const deeFirst = await postIn(
      general.slug,
      dee.cookie,
      `Hi ${mentionMarkdown(cy)}`,
    );
    const deeAgain = await postIn(
      general.slug,
      dee.cookie,
      `Me again ${mentionMarkdown(cy)}`,
    );
    assert.equal((await notesFor(cy.id, deeFirst.id)).length, 1);
    assert.equal((await notesFor(cy.id, deeAgain.id)).length, 0);
    assert.equal(
      (
        await ok(
          await call("GET", `/api/community/posts/${deeAgain.id}`, cy.cookie),
        )
      ).names[cy.id],
      cy.name,
    );
    // A member's mentions notify so many people in ten minutes: Dee has
    // told 40 (39 more, read already, so no one's bell shows them).
    await db.insert(schema.communityNotifications).values(
      Array.from({ length: 39 }, () => ({
        id: crypto.randomUUID(),
        userId: admin.id,
        kind: "mention",
        postId: deeFirst.id,
        threadId: deeFirst.id,
        actorId: dee.id,
        actors: [dee.id],
        readAt: new Date(),
      })),
    );
    assert.match(
      await refused(
        await call(
          "POST",
          `/api/community/spaces/${general.slug}/posts`,
          dee.cookie,
          {
            title: "",
            body: `Hey ${mentionMarkdown(bo)}`,
            link: null,
            question: false,
          },
        ),
        429,
      ),
      /mentioned a lot of people/,
    );
    // Without a new mention, or keeping one a post had, it goes.
    await postIn(general.slug, dee.cookie, "No one named");
    await ok(
      await call("PATCH", `/api/community/posts/${deeFirst.id}`, dee.cookie, {
        body: `Hi again ${mentionMarkdown(cy)}`,
      }),
    );
    // Two edits at once each keep the version the other replaced.
    const edits = await Promise.all(
      ["Edit one", "Edit two"].map((body) =>
        call("PATCH", `/api/community/posts/${deeFirst.id}`, dee.cookie, {
          body,
        }),
      ),
    );
    for (const response of edits) await ok(response);
    const versions = await db
      .select({ body: schema.communityPostVersions.body })
      .from(schema.communityPostVersions)
      .where(eq(schema.communityPostVersions.postId, deeFirst.id));
    const [afterEdits] = await db
      .select({ body: schema.communityPosts.body })
      .from(schema.communityPosts)
      .where(eq(schema.communityPosts.id, deeFirst.id));
    assert.deepEqual(
      [...versions.map((row) => row.body), afterEdits?.body].sort(),
      [
        "Edit one",
        "Edit two",
        `Hi ${mentionMarkdown(cy)}`,
        `Hi again ${mentionMarkdown(cy)}`,
      ].sort(),
    );

    /* Reactions --------------------------------------------------------- */

    const reactOn = (cookie: string, key: string, on = true) =>
      call(
        on ? "PUT" : "DELETE",
        `/api/community/posts/${anaPost.id}/reactions/${key}`,
        cookie,
      );
    assert.deepEqual(await ok(await reactOn(bo.cookie, "like")), [
      { key: "like", count: 1, mine: true },
    ]);
    // Twice is still once.
    assert.deepEqual(await ok(await reactOn(bo.cookie, "like")), [
      { key: "like", count: 1, mine: true },
    ]);
    assert.deepEqual(await ok(await reactOn(cy.cookie, "like")), [
      { key: "like", count: 2, mine: true },
    ]);
    await ok(await reactOn(cy.cookie, "party"));
    // Only the fixed set.
    assert.equal((await reactOn(cy.cookie, "rocket")).status, 400);
    const seen = cardOf(
      await ok(
        await call(
          "GET",
          `/api/community/feed?space=${general.slug}`,
          ana.cookie,
        ),
      ),
      anaPost.id,
    );
    assert.deepEqual(seen?.reactions, [
      { key: "like", count: 2, mine: false },
      { key: "party", count: 1, mine: false },
    ]);
    const reactors = await ok(
      await call(
        "GET",
        `/api/community/posts/${anaPost.id}/reactions`,
        ana.cookie,
      ),
    );
    assert.deepEqual(reactors.reactions, [
      {
        key: "like",
        count: 2,
        people: [
          { id: bo.id, name: bo.name },
          { id: cy.id, name: cy.name },
        ],
      },
      { key: "party", count: 1, people: [{ id: cy.id, name: cy.name }] },
    ]);
    // Ana's reactions arrive as one notification, grouped.
    const reactionNotes = (await notesFor(ana.id, anaPost.id)).filter(
      (note) => note.kind === "reaction",
    );
    assert.equal(reactionNotes.length, 1);
    assert.deepEqual(reactionNotes[0]?.actors, [cy.id, bo.id]);
    // Reacting to your own post tells no one.
    await ok(await reactOn(ana.cookie, "love"));
    assert.equal(
      (await notesFor(ana.id, anaPost.id)).filter(
        (note) => note.kind === "reaction",
      ).length,
      1,
    );
    assert.deepEqual(await ok(await reactOn(bo.cookie, "like", false)), [
      { key: "like", count: 1, mine: false },
      { key: "love", count: 1, mine: false },
      { key: "party", count: 1, mine: false },
    ]);

    /* The answer -------------------------------------------------------- */

    const question = await postIn(general.slug, ana.cookie, "How do I start?", {
      question: true,
    });
    const answer = await ok(
      await call(
        "POST",
        `/api/community/posts/${question.id}/replies`,
        bo.cookie,
        {
          body: "Read the guide",
          quoteId: null,
        },
      ),
      201,
    );
    // Only whoever asked, or a moderator, marks it.
    await refused(
      await call(
        "PUT",
        `/api/community/posts/${question.id}/answer`,
        cy.cookie,
        {
          replyId: answer.id,
        },
      ),
      403,
    );
    assert.deepEqual(
      await ok(
        await call(
          "PUT",
          `/api/community/posts/${question.id}/answer`,
          ana.cookie,
          {
            replyId: answer.id,
          },
        ),
      ),
      { answerId: answer.id },
    );
    const answered = await ok(
      await call("GET", `/api/community/posts/${question.id}`, cy.cookie),
    );
    assert.equal(answered.post.answered, true);
    assert.equal(answered.replies[0].answer, true);
    // Not a question: no answer.
    await refused(
      await call("PUT", `/api/community/posts/${boPost.id}/answer`, bo.cookie, {
        replyId: answer.id,
      }),
      400,
    );

    /* Edits and history ------------------------------------------------- */

    // Within 15 minutes an edit is free; history keeps the text it replaced.
    const early = await ok(
      await call("PATCH", `/api/community/posts/${anaPost.id}`, ana.cookie, {
        title: "Ana says hello",
        body: "Hello again from Ana",
      }),
    );
    assert.equal(early.editedAt, null);
    // Someone else's post can't be edited.
    await refused(
      await call("PATCH", `/api/community/posts/${anaPost.id}`, bo.cookie, {
        body: "Bo was here",
      }),
      403,
    );
    // Later, it shows "edited".
    await db
      .update(schema.communityPosts)
      .set({ createdAt: agoMs(16 * 60_000) })
      .where(eq(schema.communityPosts.id, anaPost.id));
    const late = await ok(
      await call("PATCH", `/api/community/posts/${anaPost.id}`, ana.cookie, {
        body: "Hello for the third time",
      }),
    );
    assert.ok(late.editedAt);
    const edited = await ok(
      await call("GET", `/api/community/posts/${anaPost.id}`, bo.cookie),
    );
    assert.equal(edited.post.editedAt, late.editedAt);
    assert.equal(edited.post.title, "Ana says hello");
    assert.equal(edited.post.body, "Hello for the third time");
    const history = await ok(
      await call(
        "GET",
        `/api/community/posts/${anaPost.id}/history`,
        ana.cookie,
      ),
    );
    assert.deepEqual(
      (history.versions as Json[]).map((version) => [
        version.title,
        version.body,
      ]),
      [
        ["Ana says hello", "Hello again from Ana"],
        ["Ana says hi", `Hello from Ana ${word("hello")}`],
      ],
    );
    // History is for the author and moderators.
    await refused(
      await call(
        "GET",
        `/api/community/posts/${anaPost.id}/history`,
        bo.cookie,
      ),
      403,
    );
    await ok(
      await call(
        "GET",
        `/api/community/posts/${anaPost.id}/history`,
        mod.cookie,
      ),
    );

    /* Moderators, kept to their spaces ---------------------------------- */

    const helpPost = await postIn(help.slug, bo.cookie, "Help wanted");
    // Mod moderates general, not help: 403, and the refusal is audited.
    await refused(
      await call(
        "POST",
        `/api/community/posts/${helpPost.id}/hide`,
        mod.cookie,
      ),
      403,
    );
    const refusal = await auditRows(
      helpPost.id,
      "community.moderation_refused",
    );
    assert.equal(refusal.length, 1);
    assert.equal(refusal[0]?.actorId, mod.id);
    assert.equal((refusal[0]?.details as Json | undefined)?.action, "hide");
    assert.equal(
      (refusal[0]?.details as Json | undefined)?.moderatesElsewhere,
      true,
    );
    // A member trying is refused and recorded the same way.
    await refused(
      await call("POST", `/api/community/posts/${boPost.id}/pin`, ana.cookie),
      403,
    );
    assert.equal(
      (await auditRows(boPost.id, "community.moderation_refused"))[0]?.actorId,
      ana.id,
    );
    // Moving needs a moderator of both spaces.
    await refused(
      await call("POST", `/api/community/posts/${boPost.id}/move`, mod.cookie, {
        spaceId: help.id,
      }),
      403,
    );

    // In general Mod can: hide Bo's post, and members stop seeing it.
    await ok(
      await call("POST", `/api/community/posts/${boPost.id}/hide`, mod.cookie),
    );
    assert.equal(
      (await auditRows(boPost.id, "community.post_hidden")).length,
      1,
    );
    assert.equal(
      (await call("GET", `/api/community/posts/${boPost.id}`, ana.cookie))
        .status,
      404,
    );
    assert.equal(
      cardOf(
        await ok(await call("GET", "/api/community/feed", ana.cookie)),
        boPost.id,
      ),
      undefined,
    );
    const modSees = cardOf(
      await ok(
        await call(
          "GET",
          `/api/community/feed?space=${general.slug}`,
          mod.cookie,
        ),
      ),
      boPost.id,
    );
    assert.equal(modSees?.removed?.kind, "hidden");
    await ok(
      await call(
        "DELETE",
        `/api/community/posts/${boPost.id}/hide`,
        mod.cookie,
      ),
    );
    assert.equal(
      (await call("GET", `/api/community/posts/${boPost.id}`, ana.cookie))
        .status,
      200,
    );

    // Pin and close: pinned first in its space, closed to members' replies.
    await ok(
      await call("POST", `/api/community/posts/${boPost.id}/pin`, mod.cookie),
    );
    await ok(
      await call("POST", `/api/community/posts/${boPost.id}/close`, mod.cookie),
    );
    const pinnedFeed = await ok(
      await call("GET", `/api/community/feed?space=${general.slug}`, cy.cookie),
    );
    assert.deepEqual(
      (pinnedFeed.pinned as Json[]).map((post) => post.id),
      [boPost.id],
    );
    assert.equal(
      (pinnedFeed.posts as Json[]).some((post) => post.id === boPost.id),
      false,
    );
    await refused(
      await call(
        "POST",
        `/api/community/posts/${boPost.id}/replies`,
        cy.cookie,
        {
          body: "Too late?",
          quoteId: null,
        },
      ),
      409,
    );
    await ok(
      await call(
        "POST",
        `/api/community/posts/${boPost.id}/replies`,
        mod.cookie,
        {
          body: "Closing this one",
          quoteId: null,
        },
      ),
      201,
    );
    // An admin moderates everywhere, and moves it to help.
    assert.deepEqual(
      await ok(
        await call(
          "POST",
          `/api/community/posts/${boPost.id}/move`,
          admin.cookie,
          {
            spaceId: help.id,
          },
        ),
      ),
      { space: help.slug },
    );
    assert.equal(
      (await auditRows(boPost.id, "community.post_moved")).length,
      1,
    );
    const moved = await ok(
      await call("GET", `/api/community/posts/${boPost.id}`, cy.cookie),
    );
    assert.equal(moved.post.space.slug, help.slug);
    // A reply sent as its thread moves goes where the thread went.
    await Promise.all([
      call("POST", `/api/community/posts/${boPost.id}/move`, admin.cookie, {
        spaceId: general.id,
      }),
      call("POST", `/api/community/posts/${boPost.id}/replies`, admin.cookie, {
        body: "Sent mid-move",
        quoteId: null,
      }),
    ]);
    const [movedThread] = await db
      .select({ spaceId: schema.communityPosts.spaceId })
      .from(schema.communityPosts)
      .where(eq(schema.communityPosts.id, boPost.id));
    const movedReplies = await db
      .select({ spaceId: schema.communityPosts.spaceId })
      .from(schema.communityPosts)
      .where(eq(schema.communityPosts.parentId, boPost.id));
    assert.equal(movedThread?.spaceId, general.id);
    assert.ok(movedReplies.length >= 2);
    assert.ok(movedReplies.every((row) => row.spaceId === general.id));
    // A reply is read, found and moderated by its thread's space, even one
    // whose own record says otherwise (as a reply sent mid-move once could).
    const stray = word("stray");
    const strayReply = await ok(
      await call(
        "POST",
        `/api/community/posts/${proPost.id}/replies`,
        bo.cookie,
        {
          body: `Pro reply ${stray}`,
          quoteId: null,
        },
      ),
      201,
    );
    await db
      .update(schema.communityPosts)
      .set({ spaceId: general.id })
      .where(eq(schema.communityPosts.id, strayReply.id));
    assert.deepEqual(
      (
        await ok(
          await call("GET", `/api/community/search?q=${stray}`, ana.cookie),
        )
      ).hits,
      [],
    );
    assert.deepEqual(
      (
        (
          await ok(
            await call("GET", `/api/community/search?q=${stray}`, bo.cookie),
          )
        ).hits as Json[]
      ).map((hit) => [hit.replyId, hit.space.slug]),
      [[strayReply.id, pro.slug]],
    );
    for (const [method, path] of [
      ["GET", `/api/community/posts/${strayReply.id}/reactions`],
      ["PUT", `/api/community/posts/${strayReply.id}/reactions/like`],
      ["POST", `/api/community/posts/${strayReply.id}/hide`],
    ] as const)
      assert.equal(
        (await call(method, path, method === "POST" ? mod.cookie : ana.cookie))
          .status,
        404,
        `${method} ${path}`,
      );

    /* Soft delete and the 30-day restore -------------------------------- */

    // A moderator deletes Ana's question: gone for members, audited.
    await ok(
      await call("DELETE", `/api/community/posts/${question.id}`, mod.cookie),
    );
    assert.equal(
      (await auditRows(question.id, "community.post_deleted")).length,
      1,
    );
    assert.equal(
      (await call("GET", `/api/community/posts/${question.id}`, ana.cookie))
        .status,
      404,
    );
    // Its reply goes with it, in search too.
    assert.equal(
      (
        await call(
          "GET",
          `/api/community/posts/${answer.id}/reactions`,
          cy.cookie,
        )
      ).status,
      404,
    );
    const modThread = await ok(
      await call("GET", `/api/community/posts/${question.id}`, mod.cookie),
    );
    assert.equal(modThread.post.removed.kind, "deleted");
    assert.ok(modThread.post.removed.restoreUntil);
    // Only moderators restore.
    await refused(
      await call(
        "POST",
        `/api/community/posts/${question.id}/restore`,
        ana.cookie,
      ),
      404,
    );
    await ok(
      await call(
        "POST",
        `/api/community/posts/${question.id}/restore`,
        mod.cookie,
      ),
    );
    assert.equal(
      (await call("GET", `/api/community/posts/${question.id}`, ana.cookie))
        .status,
      200,
    );
    // An author deleting their own isn't moderation: not audited.
    const cyNote = await postIn(general.slug, cy.cookie, "Never mind");
    await ok(
      await call("DELETE", `/api/community/posts/${cyNote.id}`, cy.cookie),
    );
    assert.equal(
      (await auditRows(cyNote.id, "community.post_deleted")).length,
      0,
    );
    assert.equal(
      (await call("GET", `/api/community/posts/${cyNote.id}`, cy.cookie))
        .status,
      404,
    );
    // More than 30 days on, it's past restoring (and out of the moderators'
    // feed).
    await db
      .update(schema.communityPosts)
      .set({ deletedAt: agoMs(31 * 24 * 3600_000) })
      .where(eq(schema.communityPosts.id, cyNote.id));
    await refused(
      await call(
        "POST",
        `/api/community/posts/${cyNote.id}/restore`,
        mod.cookie,
      ),
      410,
    );
    // Nor can a moderator open it by its id: it's gone for everyone.
    assert.equal(
      (await call("GET", `/api/community/posts/${cyNote.id}`, mod.cookie))
        .status,
      404,
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/community/posts/${cyNote.id}/history`,
          mod.cookie,
        )
      ).status,
      404,
    );
    assert.equal(
      cardOf(
        await ok(
          await call(
            "GET",
            `/api/community/feed?space=${general.slug}`,
            mod.cookie,
          ),
        ),
        cyNote.id,
      ),
      undefined,
    );
    // A space with posts can't be deleted.
    await refused(
      await call(
        "DELETE",
        `/api/admin/community/spaces/${general.id}`,
        admin.cookie,
      ),
      409,
    );

    /* The read-only demo account --------------------------------------- */

    const demo = await overview(viewer.cookie);
    assert.equal(demo.readOnly, true);
    assert.equal(card(demo, general.id).open, true);
    const demoThread = await ok(
      await call("GET", `/api/community/posts/${anaPost.id}`, viewer.cookie),
    );
    assert.equal(demoThread.post.can.reply, false);
    assert.equal(demoThread.post.can.edit, false);
    assert.equal(
      demoThread.replyNote,
      "This account can read the community but not post in it.",
    );
    const writes: Route[] = [
      [
        "POST",
        `/api/community/spaces/${general.slug}/posts`,
        { title: "", body: "Demo", link: null, question: false },
      ],
      [
        "POST",
        `/api/community/posts/${anaPost.id}/replies`,
        { body: "Demo", quoteId: null },
      ],
      ["PUT", `/api/community/posts/${anaPost.id}/reactions/like`],
      ["POST", "/api/community/visit"],
      ["POST", `/api/community/posts/${anaPost.id}/read`],
      ["POST", "/api/community/notifications/read", {}],
    ];
    for (const [method, path, body] of writes)
      assert.equal(
        (await call(method, path, viewer.cookie, body)).status,
        403,
        `${method} ${path}`,
      );
    assert.equal(
      (
        await db
          .select()
          .from(schema.communityPosts)
          .where(eq(schema.communityPosts.authorId, viewer.id))
      ).length,
      0,
    );

    // The Mention box's lookups are limited per member: 60 a minute.
    const lookup = () =>
      call(
        "GET",
        `/api/community/members?space=${general.slug}&q=${encodeURIComponent("a")}`,
        dee.cookie,
      );
    for (let n = 0; n < 60; n++) await ok(await lookup());
    await refused(await lookup(), 429);
  } finally {
    if (spaceIds.length)
      await db
        .delete(schema.communityPosts)
        .where(inArray(schema.communityPosts.spaceId, spaceIds));
    if (spaceIds.length)
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    if (groupIds.length)
      await db
        .delete(schema.communityGroups)
        .where(inArray(schema.communityGroups.id, groupIds));
    if (settingsBefore) {
      await db.delete(schema.communitySettings);
      if (settingsBefore.length)
        await db.insert(schema.communitySettings).values(settingsBefore);
    }
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (systemPages.length)
      await db
        .delete(schema.pages)
        .where(inArray(schema.pages.slug, systemPages));
    if (courseIds.length)
      await db
        .delete(schema.courses)
        .where(inArray(schema.courses.id, courseIds));
    if (orgs.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, orgs));
    // The audit log is append-only; its rows stay.
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
