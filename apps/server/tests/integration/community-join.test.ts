import assert from "node:assert/strict";
import test from "node:test";
import { and, createDatabase, eq, inArray, isNull, schema } from "@repo/db";
import { generateVAPIDKeys } from "web-push";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { hiddenInDemo } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createCommunityMail } from "../../src/modules/community/mail.js";
import {
  createCommunityPush,
  type PushSender,
  pushKeysFrom,
} from "../../src/modules/community/push.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { fakeTransport } from "../../src/modules/email/transport.js";
import { testIp } from "./client-ip.js";

/*
 * Questions before joining and profile fields (PRD 124, part A), against
 * a database. The community, or one space, asks a few questions first:
 * whoever took part already is let in when it's turned on; a request
 * waits in the queue for an admin (the community's) or the space's
 * moderators, who approve or decline it; the member hears in the bell,
 * by email and by push; a decline holds for a week; turning it off lets
 * in everyone waiting. Profile fields are the owner's, filled in by
 * members, on their page and in the directory (not the private ones),
 * where a list's answers filter it. The read-only demo sees neither the
 * names nor the answers.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

test("asking to join, the queue's decisions and profile fields", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const vapid = generateVAPIDKeys();
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "mailto:owner@example.com",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const spaceIds: string[] = [];
  const fieldIds: string[] = [];
  let settingsBefore: (typeof schema.communitySettings.$inferSelect)[] | null =
    null;
  const transport = fakeTransport();
  const community = createCommunity(db);
  const mail = createCommunityMail(db, {
    community,
    transport: () => transport,
    block: async () => null,
    origin: env.APP_ORIGIN,
    siteName: "Starter",
    secret: env.BETTER_AUTH_SECRET,
  });
  const pushed: { endpoint: string; payload: Json }[] = [];
  const sender: PushSender = async (target, payload) => {
    pushed.push({ endpoint: target.endpoint, payload: JSON.parse(payload) });
    return { ok: true };
  };
  const push = createCommunityPush(db, {
    community,
    keys: pushKeysFrom(env),
    sender,
  });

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
  const to = (email: string) =>
    transport.sent().filter((message) => message.to === email);
  const auditRows = (targetId: string, action: string) =>
    db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, targetId),
          eq(schema.auditLog.action, action),
        ),
      );
  const overview = async (who: { cookie: string }) =>
    ok(await call("GET", "/api/community", who.cookie));
  const queue = async (who: { cookie: string }) =>
    ok(await call("GET", "/api/community/moderation", who.cookie));
  const bell = async (who: { cookie: string }) =>
    ok(await call("GET", "/api/community/notifications", who.cookie));
  const saveSettings = async (body: Json) =>
    ok(await call("PUT", "/api/admin/community/settings", admin.cookie, body));
  const askCommunity = (who: { cookie: string }, answers: Json[] = []) =>
    call("POST", "/api/community/join", who.cookie, { answers });
  const askSpace = (
    slug: string,
    who: { cookie: string },
    answers: Json[] = [],
  ) =>
    call("POST", `/api/community/spaces/${slug}/join`, who.cookie, { answers });
  const decide = (
    id: string,
    action: "approve" | "decline",
    who: { cookie: string },
  ) => call("POST", `/api/community/join-requests/${id}/${action}`, who.cookie);
  const requestOf = async (userId: string, spaceId: string | null) => {
    const r = schema.communityJoinRequests;
    const rows = await db
      .select()
      .from(r)
      .where(
        and(
          eq(r.userId, userId),
          spaceId === null ? isNull(r.spaceId) : eq(r.spaceId, spaceId),
        ),
      );
    return rows;
  };

  const admin = await signup("admin");
  try {
    settingsBefore = await db.select().from(schema.communitySettings);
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
    await saveSettings({ join: { on: false, questions: [] } });

    const space = async (slug: string) => {
      const made = await ok(
        await call("POST", "/api/admin/community/spaces", admin.cookie, {
          name: `${slug} ${suffix}`,
          slug: `${slug}-${suffix}`,
          type: "discussion",
          access: { signedIn: true },
        }),
        201,
      );
      spaceIds.push(made.id);
      return { id: made.id as string, slug: `${slug}-${suffix}` };
    };
    const general = await space("general");
    const club = await space("club");
    await ok(
      await call("POST", "/api/admin/community/moderators", admin.cookie, {
        email: mod.email,
        spaceId: club.id,
      }),
      201,
    );
    // Ana takes part before anything's asked: she visits and posts in Club.
    await ok(await call("POST", "/api/community/visit", ana.cookie));
    const anaPost = await ok(
      await call(
        "POST",
        `/api/community/spaces/${club.slug}/posts`,
        ana.cookie,
        {
          title: "Hello",
          body: "Hi, all",
          link: null,
          question: false,
        },
      ),
      201,
    );
    assert.ok(anaPost.id);

    /* The community asks first ------------------------------------------- */

    const questions = [
      {
        id: "why",
        label: "What brings you here?",
        kind: "text",
        options: [],
        required: true,
      },
      {
        id: "stage",
        label: "Where are you at?",
        kind: "choice",
        options: ["Idea", "Selling"],
        required: false,
      },
    ];
    // What can't be saved isn't.
    await refused(
      await call("PUT", "/api/admin/community/settings", admin.cookie, {
        join: {
          on: true,
          questions: [{ ...questions[1], options: ["Only one"] }],
        },
      }),
      400,
    );
    await refused(
      await call("PUT", "/api/admin/community/settings", ana.cookie, {
        join: { on: true, questions },
      }),
      403,
    );
    const saved = await saveSettings({ join: { on: true, questions } });
    assert.equal(saved.join.on, true);
    assert.equal(saved.join.questions.length, 2);

    // Ana took part already: she's let in, quietly.
    assert.equal((await overview(ana)).join, null);
    const [anaIn] = await requestOf(ana.id, null);
    assert.equal(anaIn?.status, "approved");
    assert.equal(anaIn?.source, "existing");
    // Bo is new: every space is locked to him, with the questions to answer.
    const boView = await overview(bo);
    assert.equal(boView.join.status, "none");
    assert.deepEqual(
      boView.join.questions.map((each: Json) => each.id),
      ["why", "stage"],
    );
    const boGeneral = boView.spaces.find(
      (each: Json) => each.id === general.id,
    );
    assert.equal(boGeneral.open, false);
    assert.match(boGeneral.lock, /Ask to join the community/);
    await refused(
      await call("GET", `/api/community/feed?space=${general.slug}`, bo.cookie),
      403,
    );
    await refused(
      await call(
        "POST",
        `/api/community/spaces/${general.slug}/posts`,
        bo.cookie,
        {
          title: "Hi",
          body: "Let me in",
          link: null,
          question: false,
        },
      ),
      403,
    );
    // Staff and the demo aren't asked.
    assert.equal((await overview(admin)).join, null);
    assert.equal((await overview(viewer)).join, null);

    // Answers are checked: the required one, and a choice from the list.
    assert.match(
      await refused(await askCommunity(bo), 400),
      /What brings you here/,
    );
    assert.match(
      await refused(
        await askCommunity(bo, [
          { questionId: "why", answer: "To learn" },
          { questionId: "stage", answer: "Retired" },
        ]),
        400,
      ),
      /Choose an answer/,
    );
    const asked = await ok(
      await askCommunity(bo, [
        { questionId: "why", answer: "To learn from other sellers" },
        { questionId: "stage", answer: "Idea" },
        { questionId: "gone", answer: "Ignored" },
      ]),
      201,
    );
    assert.equal(asked.status, "pending");
    assert.match(
      await refused(
        await askCommunity(bo, [{ questionId: "why", answer: "Again" }]),
        409,
      ),
      /waiting for approval/,
    );
    assert.equal((await overview(bo)).join.status, "pending");
    // Someone already in has nothing to ask.
    await refused(
      await askCommunity(ana, [{ questionId: "why", answer: "Hi" }]),
      409,
    );

    /* The queue ----------------------------------------------------------- */

    const adminQueue = await queue(admin);
    const boRequest = adminQueue.joins.find(
      (each: Json) => each.person.id === bo.id,
    );
    assert.ok(boRequest, "admins decide the community's requests");
    assert.equal(boRequest.space, null);
    assert.equal(boRequest.person.name, bo.name);
    // Kept with the questions as they were asked, in order, without the extra.
    assert.deepEqual(boRequest.answers, [
      { label: "What brings you here?", answer: "To learn from other sellers" },
      { label: "Where are you at?", answer: "Idea" },
    ]);
    assert.ok((await overview(admin)).queue >= 1);
    // A space's moderator doesn't decide the community's.
    assert.ok(
      !(await queue(mod)).joins.some((each: Json) => each.id === boRequest.id),
    );
    await refused(await decide(boRequest.id, "approve", mod), 403);
    assert.equal(
      (await auditRows(bo.id, "community.moderation_refused")).length,
      1,
    );
    // Someone who moderates nowhere doesn't learn it's there.
    await refused(await decide(boRequest.id, "approve", ana), 404);
    // The demo moderates nowhere: it has no queue, and decides nothing.
    await refused(
      await call("GET", "/api/community/moderation", viewer.cookie),
      403,
    );
    await refused(await decide(boRequest.id, "approve", viewer), 403);

    // An admin lets him in, once.
    const approved = await ok(await decide(boRequest.id, "approve", admin));
    assert.equal(approved.userId, bo.id);
    await refused(await decide(boRequest.id, "approve", admin), 409);
    const [boAudit] = await auditRows(bo.id, "community.join_approved");
    assert.equal(boAudit?.actorId, admin.id);
    assert.equal((await overview(bo)).join, null);
    await ok(
      await call("GET", `/api/community/feed?space=${general.slug}`, bo.cookie),
    );
    // He hears in the bell, by email and by push, once each.
    const boBell = await bell(bo);
    const boNote = boBell.notifications.find(
      (each: Json) => each.kind === "join",
    );
    assert.equal(boNote?.detail, "join_approved");
    assert.equal(boNote?.read, false);
    assert.equal(
      (
        await ok(
          await call("GET", "/api/community/notifications/count", bo.cookie),
        )
      ).unread,
      1,
    );
    await mail.tick();
    assert.equal(to(bo.email).length, 1);
    assert.match(
      to(bo.email)[0]?.subject ?? "",
      /^You're in: Starter's community/,
    );
    await mail.tick();
    assert.equal(to(bo.email).length, 1);
    await ok(
      await call("POST", "/api/community/notifications/read", bo.cookie, {}),
    );
    assert.equal((await bell(bo)).notifications[0]?.read, true);

    // Cy asks and is declined: told when they can ask again, and held to it.
    await ok(
      await askCommunity(cy, [{ questionId: "why", answer: "Selling art" }]),
      201,
    );
    await ok(
      await call("POST", "/api/community/push/subscriptions", cy.cookie, {
        endpoint: `https://fcm.googleapis.com/fcm/send/cy-${suffix}`,
        keys: {
          p256dh: generateVAPIDKeys().publicKey,
          auth: Buffer.from(
            crypto.getRandomValues(new Uint8Array(16)),
          ).toString("base64url"),
        },
      }),
    );
    const cyRequest = (await queue(admin)).joins.find(
      (each: Json) => each.person.id === cy.id,
    );
    await ok(await decide(cyRequest.id, "decline", admin));
    const cyState = (await overview(cy)).join;
    assert.equal(cyState.status, "declined");
    const retry = new Date(cyState.retryAt).getTime() - Date.now();
    assert.ok(retry > 6.9 * 86_400_000 && retry <= 7 * 86_400_000);
    assert.match(
      (await overview(cy)).spaces[0]?.lock ?? "",
      /wasn't approved\. You can ask again from/,
    );
    await refused(
      await askCommunity(cy, [{ questionId: "why", answer: "Please" }]),
      409,
    );
    assert.equal((await auditRows(cy.id, "community.join_declined")).length, 1);
    await mail.tick();
    assert.match(
      to(cy.email)[0]?.text ?? "",
      /wasn't approved\. You can ask again from/,
    );
    await push.tick();
    const cyPush = pushed.filter((each) =>
      each.endpoint.includes(`cy-${suffix}`),
    );
    assert.equal(cyPush.length, 1);
    assert.match(cyPush[0]?.payload.title ?? "", /wasn't approved/);
    await push.tick();
    assert.equal(
      pushed.filter((each) => each.endpoint.includes(`cy-${suffix}`)).length,
      1,
    );
    // A week on, they can ask again.
    await db
      .update(schema.communityJoinRequests)
      .set({ decidedAt: new Date(Date.now() - 8 * 86_400_000) })
      .where(eq(schema.communityJoinRequests.id, cyRequest.id));
    assert.equal((await overview(cy)).join.status, "none");
    await ok(
      await askCommunity(cy, [{ questionId: "why", answer: "Second try" }]),
      201,
    );

    /* A space asks its own ----------------------------------------------- */

    // Club's readers who leave no post: Fay reads its feed (she's visited
    // and the community let her in), Gus follows it, Hal reacted there.
    // Dee has visited too, but the community hasn't let her in, so she
    // couldn't read it.
    const fay = await signup("fay");
    const gus = await signup("gus");
    const hal = await signup("hal");
    await db
      .insert(schema.communityVisits)
      .values([{ userId: fay.id }, { userId: dee.id }]);
    await db.insert(schema.communityJoinRequests).values({
      id: crypto.randomUUID(),
      userId: fay.id,
      spaceId: null,
      status: "approved",
      source: "existing",
      answers: [],
      decidedAt: new Date(),
    });
    await db
      .insert(schema.communitySpaceSettings)
      .values({ userId: gus.id, spaceId: club.id, app: "all", email: "none" });
    await db.insert(schema.communityReactions).values({
      postId: anaPost.id,
      userId: hal.id,
      reaction: "like",
    });
    await ok(
      await call(
        "PATCH",
        `/api/admin/community/spaces/${club.id}`,
        admin.cookie,
        {
          name: `club ${suffix}`,
          slug: club.slug,
          type: "discussion",
          access: { signedIn: true },
          join: {
            on: true,
            questions: [
              {
                id: "made",
                label: "What have you made?",
                kind: "text",
                options: [],
                required: true,
              },
            ],
          },
        },
      ),
    );
    const adminSpace = (
      await ok(await call("GET", "/api/admin/community", admin.cookie))
    ).spaces.find((each: Json) => each.id === club.id);
    assert.equal(adminSpace.join.on, true);
    for (const who of [fay, gus, hal]) {
      const [row] = await requestOf(who.id, club.id);
      assert.equal(row?.status, "approved", who.name);
      assert.equal(row?.source, "existing");
    }
    assert.equal((await requestOf(dee.id, club.id)).length, 0);
    assert.equal(
      (await overview(fay)).spaces.find((each: Json) => each.id === club.id)
        .open,
      true,
    );
    // Ana posted there already: in. Bo wasn't: asked.
    const anaClub = (await overview(ana)).spaces.find(
      (each: Json) => each.id === club.id,
    );
    assert.equal(anaClub.open, true);
    assert.equal(anaClub.join, null);
    const boClub = (await overview(bo)).spaces.find(
      (each: Json) => each.id === club.id,
    );
    assert.equal(boClub.open, false);
    assert.equal(boClub.join.status, "none");
    assert.match(boClub.lock, /Ask to join this space/);
    // The space's moderator isn't asked.
    assert.equal(
      (await overview(mod)).spaces.find((each: Json) => each.id === club.id)
        .open,
      true,
    );
    // Someone the community hasn't let in asks the community first.
    await refused(
      await askSpace(club.slug, dee, [{ questionId: "made", answer: "Mugs" }]),
      403,
    );
    await ok(
      await askSpace(club.slug, bo, [
        { questionId: "made", answer: "Candles" },
      ]),
      201,
    );
    // Club's moderator decides it.
    const clubRequest = (await queue(mod)).joins.find(
      (each: Json) => each.person.id === bo.id,
    );
    assert.equal(clubRequest?.space?.id, club.id);
    await refused(await decide(clubRequest.id, "approve", viewer), 403);
    await ok(await decide(clubRequest.id, "approve", mod));
    assert.equal(
      (await overview(bo)).spaces.find((each: Json) => each.id === club.id)
        .open,
      true,
    );
    await mail.tick();
    assert.match(
      to(bo.email).at(-1)?.subject ?? "",
      new RegExp(`^You're in: club ${suffix} in Starter's community`),
    );

    /* Turning it off lets everyone waiting in ---------------------------- */

    await ok(
      await askCommunity(dee, [{ questionId: "why", answer: "Curious" }]),
      201,
    );
    await saveSettings({ join: { on: false, questions } });
    const [deeIn] = await requestOf(dee.id, null);
    assert.equal(deeIn?.status, "approved");
    assert.equal((await overview(dee)).join, null);
    assert.equal(
      (await bell(dee)).notifications.find((each: Json) => each.kind === "join")
        ?.detail,
      "join_approved",
    );
    // Questions are kept for next time.
    assert.equal(
      (await ok(await call("GET", "/api/admin/community", admin.cookie)))
        .settings.join.questions.length,
      2,
    );

    /* Profile fields ------------------------------------------------------ */

    const field = async (body: Json) => {
      const made = await ok(
        await call(
          "POST",
          "/api/admin/members/profile-fields",
          admin.cookie,
          body,
        ),
        201,
      );
      fieldIds.push(made.id);
      return made as Json;
    };
    await refused(
      await call("POST", "/api/admin/members/profile-fields", ana.cookie, {
        label: "Nope",
        kind: "text",
      }),
      403,
    );
    await refused(
      await call("POST", "/api/admin/members/profile-fields", admin.cookie, {
        label: "Stage",
        kind: "choice",
        options: ["Only"],
      }),
      400,
    );
    const what = await field({ label: `What I do ${suffix}`, kind: "text" });
    const stage = await field({
      label: `Stage ${suffix}`,
      kind: "choice",
      options: ["Idea", "Selling", "Scaling"],
    });
    const shop = await field({ label: `Shop ${suffix}`, kind: "link" });
    const phone = await field({
      label: `Phone ${suffix}`,
      kind: "text",
      private: true,
    });
    assert.equal(
      (await auditRows(stage.id, "profile_field.created")).length,
      1,
    );
    // Ana's profile is public, so the demo can open it (PRD 114).
    const profileOf = async (
      who: { cookie: string; name: string },
      name: string,
      fields: Json,
    ) =>
      call("PUT", "/api/members/profile", who.cookie, {
        handle: `${name}-${suffix}`,
        displayName: "",
        bio: "",
        location: "",
        links: [],
        visibility: name === "ana" ? "public" : "members",
        fields,
      });
    assert.match(
      await refused(
        await profileOf(ana, "ana", { [stage.id]: "Retired" }),
        400,
      ),
      /choose one of the answers/,
    );
    assert.match(
      await refused(
        await profileOf(ana, "ana", { [shop.id]: "http://insecure.example" }),
        400,
      ),
      new RegExp(`Shop ${suffix}`),
    );
    await refused(await profileOf(ana, "ana", { unknown: "x" }), 400);
    const anaMine = await ok(
      await profileOf(ana, "ana", {
        [what.id]: "Pottery classes",
        [stage.id]: "Selling",
        [shop.id]: "https://ana.example/shop",
        [phone.id]: "+44 7700 900000",
      }),
    );
    assert.equal(anaMine.answers[phone.id], "+44 7700 900000");
    assert.equal(anaMine.fieldDefinitions.length >= 4, true);
    await ok(await profileOf(bo, "bo", { [stage.id]: "Idea" }));
    // An empty answer clears one; one left out is kept.
    const cleared = await ok(await profileOf(bo, "bo", { [stage.id]: "" }));
    assert.equal(cleared.answers[stage.id], undefined);
    await ok(await profileOf(bo, "bo", { [stage.id]: "Idea" }));

    // Her page shows the public ones, in order; never the private one.
    const page = await ok(
      await call("GET", `/api/members/profiles/ana-${suffix}`, bo.cookie),
    );
    const ours = (fields: Json[]) =>
      fields.filter((each) => fieldIds.includes(each.id));
    assert.deepEqual(
      ours(page.profile.fields).map((each: Json) => each.value),
      ["Pottery classes", "Selling", "https://ana.example/shop"],
    );
    const demoPage = await ok(
      await call("GET", `/api/members/profiles/ana-${suffix}`, viewer.cookie),
    );
    assert.ok(
      ours(demoPage.profile.fields).every(
        (each: Json) => each.value === hiddenInDemo,
      ),
    );
    // Admins see them all, private too; the demo, hidden.
    const adminView = await ok(
      await call("GET", `/api/admin/members/profiles/${ana.id}`, admin.cookie),
    );
    assert.equal(
      ours(adminView.fields).find((each: Json) => each.id === phone.id)?.value,
      "+44 7700 900000",
    );
    const demoAdminView = await ok(
      await call("GET", `/api/admin/members/profiles/${ana.id}`, viewer.cookie),
    );
    assert.ok(
      ours(demoAdminView.fields).every(
        (each: Json) => each.value === hiddenInDemo,
      ),
    );

    // The directory: on the cards, and a list's answer filters it.
    const directory = async (who: { cookie: string }, query = "") =>
      ok(await call("GET", `/api/community/directory${query}`, who.cookie));
    const all = await directory(bo);
    assert.ok(!all.fields.some((each: Json) => each.id === phone.id));
    const anaCard = all.members.find((each: Json) => each.id === ana.id);
    assert.deepEqual(
      ours(anaCard.fields).map((each: Json) => each.id),
      [what.id, stage.id, shop.id],
    );
    const selling = await directory(
      bo,
      `?field=${encodeURIComponent(`${stage.id}:Selling`)}`,
    );
    assert.deepEqual(
      selling.members.map((each: Json) => each.id),
      [ana.id],
    );
    const both = await directory(
      bo,
      `?field=${encodeURIComponent(`${stage.id}:Selling`)}&field=${encodeURIComponent(`${what.id}:Pottery classes`)}`,
    );
    assert.deepEqual(
      both.members.map((each: Json) => each.id),
      [ana.id],
    );
    // A private field doesn't filter (nor one that's gone): it's ignored,
    // so nothing about its answers shows.
    const byPhone = await directory(
      bo,
      `?field=${encodeURIComponent(`${phone.id}:+44 7700 900000`)}`,
    );
    assert.equal(byPhone.total, all.total);
    // Search reads the text fields too.
    const pottery = await directory(bo, `?q=${encodeURIComponent("pottery")}`);
    assert.ok(pottery.members.some((each: Json) => each.id === ana.id));
    await refused(
      await call("GET", "/api/community/directory?field=nocolon", bo.cookie),
      400,
    );

    // Taking an answer off the list clears it for those who chose it.
    await ok(
      await call(
        "PATCH",
        `/api/admin/members/profile-fields/${stage.id}`,
        admin.cookie,
        {
          label: `Stage ${suffix}`,
          kind: "choice",
          options: ["Idea", "Scaling"],
        },
      ),
    );
    const anaAfter = await ok(
      await call("GET", "/api/members/profile", ana.cookie),
    );
    assert.equal(anaAfter.answers[stage.id], undefined);
    const boAfter = await ok(
      await call("GET", "/api/members/profile", bo.cookie),
    );
    assert.equal(boAfter.answers[stage.id], "Idea");
    // A new kind clears everyone's.
    await ok(
      await call(
        "PATCH",
        `/api/admin/members/profile-fields/${what.id}`,
        admin.cookie,
        { label: `What I do ${suffix}`, kind: "link" },
      ),
    );
    assert.equal(
      (await ok(await call("GET", "/api/members/profile", ana.cookie))).answers[
        what.id
      ],
      undefined,
    );
    // Showing a private field clears what was given as private, so her
    // phone number never reaches her page; hiding a shown one keeps them.
    const patchField = (id: string, body: Json) =>
      call(
        "PATCH",
        `/api/admin/members/profile-fields/${id}`,
        admin.cookie,
        body,
      );
    await ok(
      await patchField(stage.id, {
        label: `Stage ${suffix}`,
        kind: "choice",
        options: ["Idea", "Scaling"],
        private: true,
      }),
    );
    assert.equal(
      (await ok(await call("GET", "/api/members/profile", bo.cookie))).answers[
        stage.id
      ],
      "Idea",
    );
    await ok(
      await patchField(phone.id, {
        label: `Phone ${suffix}`,
        kind: "text",
        private: false,
      }),
    );
    assert.equal(
      (await ok(await call("GET", "/api/members/profile", ana.cookie))).answers[
        phone.id
      ],
      undefined,
    );
    const shownPage = await ok(
      await call("GET", `/api/members/profiles/ana-${suffix}`, bo.cookie),
    );
    assert.ok(
      !shownPage.profile.fields.some((each: Json) => each.id === phone.id),
    );

    // The order is every field, once.
    const listed = await ok(
      await call("GET", "/api/admin/members/profile-fields", admin.cookie),
    );
    const ids = listed.fields.map((each: Json) => each.id as string);
    await refused(
      await call(
        "PUT",
        "/api/admin/members/profile-fields/order",
        admin.cookie,
        {
          ids: ids.slice(1),
        },
      ),
      400,
    );
    const reordered = await ok(
      await call(
        "PUT",
        "/api/admin/members/profile-fields/order",
        admin.cookie,
        {
          ids: [...ids].reverse(),
        },
      ),
    );
    assert.deepEqual(
      reordered.fields.map((each: Json) => each.id),
      [...ids].reverse(),
    );

    // Deleting one deletes the answers to it.
    await ok(
      await call(
        "DELETE",
        `/api/admin/members/profile-fields/${shop.id}`,
        admin.cookie,
      ),
    );
    const left = await db
      .select()
      .from(schema.memberProfileValues)
      .where(eq(schema.memberProfileValues.fieldId, shop.id));
    assert.equal(left.length, 0);
    assert.equal((await auditRows(shop.id, "profile_field.deleted")).length, 1);
    // The demo can't change them.
    await refused(
      await call(
        "DELETE",
        `/api/admin/members/profile-fields/${phone.id}`,
        viewer.cookie,
      ),
      403,
    );
  } finally {
    if (fieldIds.length)
      await db
        .delete(schema.memberProfileFields)
        .where(inArray(schema.memberProfileFields.id, fieldIds));
    if (spaceIds.length) {
      await db
        .delete(schema.communityPosts)
        .where(inArray(schema.communityPosts.spaceId, spaceIds));
      await db
        .delete(schema.communitySpaces)
        .where(inArray(schema.communitySpaces.id, spaceIds));
    }
    if (settingsBefore) {
      await db.delete(schema.communitySettings);
      if (settingsBefore.length)
        await db.insert(schema.communitySettings).values(settingsBefore);
    }
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
