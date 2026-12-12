import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createRoadmap } from "../../src/modules/roadmap/service.js";

test("public roadmap: submission, atomic voting, MRR weighting, comments, admin CRUD, notifications and audit log", {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);

  const sentNotices: Array<{ to: string; subject: string; body: string }> = [];
  let failEmailFor = "";

  const roadmap = createRoadmap(db, env, {
    emailReady: true,
    sendNotice: async (to, data) => {
      if (failEmailFor && to === failEmailFor) {
        throw new Error("Simulated SMTP failure");
      }
      sentNotices.push({ to, subject: data.subject, body: data.body });
    },
  });

  const auth = createAuth(db, env);
  const app = createApp(db, auth, env, { roadmap });

  const nextIp = () =>
    `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;
  const password = "correct-horse-battery-staple";

  const headersOf = (cookie?: string, ip = nextIp()) => ({
    origin: env.APP_ORIGIN,
    "content-type": "application/json",
    [CLIENT_IP_HEADER]: ip,
    ...(cookie ? { cookie } : {}),
  });

  const createdUsers: string[] = [];
  const createdOrgs: string[] = [];
  const createdItemIds: string[] = [];

  const signUp = async (email: string, name: string) => {
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: headersOf(),
      body: JSON.stringify({ email, password, name }),
    });
    assert.equal(res.status, 200, `sign-up failed for ${email}`);
    const cookie = res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    const body = (await res.json()) as { user: { id: string } };
    createdUsers.push(body.user.id);
    return { cookie, userId: body.user.id, email };
  };

  const createOrg = async (cookie: string, name: string, slug: string) => {
    const res = await app.request("/api/auth/organization/create", {
      method: "POST",
      headers: headersOf(cookie),
      body: JSON.stringify({ name, slug }),
    });
    assert.equal(res.status, 200, `org create failed for ${slug}`);
    const body = (await res.json()) as { id: string };
    createdOrgs.push(body.id);
    return body.id;
  };

  try {
    // 1. Signed-out auth guards.
    assert.equal(
      (
        await app.request("/api/roadmap", {
          method: "POST",
          headers: headersOf(),
          body: JSON.stringify({ title: "Unauthenticated idea" }),
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await app.request("/api/roadmap/rm_missing/vote", {
          method: "POST",
          headers: headersOf(),
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await app.request("/api/roadmap/rm_missing/comments", {
          method: "POST",
          headers: headersOf(),
          body: JSON.stringify({ body: "Hello" }),
        })
      ).status,
      401,
    );
    assert.equal(
      (await app.request("/api/admin/roadmap", { headers: headersOf() }))
        .status,
      401,
    );

    // 2. Create users: admin, viewer, freeUser, proUser1, proUser2 (same Pro org), teamUser, unverifiedUser.
    const admin = await signUp(`admin-rm-${suffix}@example.com`, "Ada Admin");
    const viewer = await signUp(
      `viewer-rm-${suffix}@example.com`,
      "Vera Viewer",
    );
    const freeUser = await signUp(`free-rm-${suffix}@example.com`, "Fred Free");
    const proUser1 = await signUp(`pro1-rm-${suffix}@example.com`, "Paula Pro");
    const proUser2 = await signUp(`pro2-rm-${suffix}@example.com`, "Peter Pro");
    const teamUser = await signUp(`team-rm-${suffix}@example.com`, "Tina Team");
    const unverifiedUser = await signUp(
      `unver-rm-${suffix}@example.com`,
      "Uma Unverified",
    );

    await db
      .update(schema.user)
      .set({ role: "admin", emailVerified: true })
      .where(eq(schema.user.id, admin.userId));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.userId));
    await db
      .update(schema.user)
      .set({ role: "viewer", emailVerified: true })
      .where(eq(schema.user.id, viewer.userId));
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(
        inArray(schema.user.id, [
          freeUser.userId,
          proUser1.userId,
          proUser2.userId,
          teamUser.userId,
        ]),
      );
    await db
      .update(schema.user)
      .set({ emailVerified: false })
      .where(eq(schema.user.id, unverifiedUser.userId));

    // Create organisations: Free, Pro, Team (4 seats), and a canceled Pro org.
    const freeOrgId = await createOrg(
      freeUser.cookie,
      `Free Org ${suffix}`,
      `free-org-${suffix}`,
    );
    const proOrgId = await createOrg(
      proUser1.cookie,
      `Pro Org ${suffix}`,
      `pro-org-${suffix}`,
    );
    const teamOrgId = await createOrg(
      teamUser.cookie,
      `Team Org ${suffix}`,
      `team-org-${suffix}`,
    );

    // Add proUser2 to the same Pro org to verify distinct org MRR deduplication.
    await db.insert(schema.member).values({
      id: `mem_pro2_${suffix}`,
      organizationId: proOrgId,
      userId: proUser2.userId,
      role: "member",
      createdAt: new Date(),
    });

    // Seed subscriptions for Pro (active -> £15/mo = 1500p), Team (trialing, 4 seats -> £32/mo = 3200p), Free (canceled Pro -> £0).
    const now = new Date();
    await db.insert(schema.subscriptions).values([
      {
        id: `sub_free_canceled_${suffix}`,
        organizationId: freeOrgId,
        stripeCustomerId: `cus_free_${suffix}`,
        plan: "pro",
        status: "canceled",
        quantity: 1,
        stripeEventAt: now,
      },
      {
        id: `sub_pro_${suffix}`,
        organizationId: proOrgId,
        stripeCustomerId: `cus_pro_${suffix}`,
        plan: "pro",
        status: "active",
        quantity: 1,
        stripeEventAt: now,
      },
      {
        id: `sub_team_${suffix}`,
        organizationId: teamOrgId,
        stripeCustomerId: `cus_team_${suffix}`,
        plan: "team",
        status: "trialing",
        quantity: 4,
        stripeEventAt: now,
      },
    ]);

    // 3. Regular member gets 403 on admin endpoints; viewer can GET but gets 403 on writes.
    assert.equal(
      (
        await app.request("/api/admin/roadmap", {
          headers: headersOf(freeUser.cookie),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await app.request("/api/admin/roadmap", {
          headers: headersOf(viewer.cookie),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await app.request("/api/admin/roadmap", {
          method: "POST",
          headers: headersOf(viewer.cookie),
          body: JSON.stringify({ title: "Viewer blocked item" }),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await app.request("/api/roadmap", {
          method: "POST",
          headers: headersOf(viewer.cookie),
          body: JSON.stringify({ title: "Viewer blocked submit" }),
        })
      ).status,
      403,
    );

    // 4. Member submits a feature request -> under_review, voteCount = 1, votedByMe = true.
    const submitRes = await app.request("/api/roadmap", {
      method: "POST",
      headers: headersOf(proUser1.cookie),
      body: JSON.stringify({
        title: `Slack digests ${suffix}`,
        description: "Send weekly roadmap updates to Slack.",
        category: "integration",
      }),
    });
    assert.equal(submitRes.status, 201);
    const submitted = (await submitRes.json()) as {
      id: string;
      status: string;
      voteCount: number;
      votedByMe: boolean;
      category: string;
    };
    createdItemIds.push(submitted.id);
    assert.equal(submitted.status, "under_review");
    assert.equal(submitted.category, "integration");
    assert.equal(submitted.voteCount, 1);
    assert.equal(submitted.votedByMe, true);

    // 5. Atomic vote toggle: teamUser votes (+1), unvotes (-1), votes again (+1).
    const vote1 = await app.request(`/api/roadmap/${submitted.id}/vote`, {
      method: "POST",
      headers: headersOf(teamUser.cookie),
    });
    assert.equal(vote1.status, 200);
    assert.deepEqual(await vote1.json(), {
      itemId: submitted.id,
      voted: true,
      voteCount: 2,
    });

    const unvote = await app.request(`/api/roadmap/${submitted.id}/vote`, {
      method: "POST",
      headers: headersOf(teamUser.cookie),
    });
    assert.equal(unvote.status, 200);
    assert.deepEqual(await unvote.json(), {
      itemId: submitted.id,
      voted: false,
      voteCount: 1,
    });

    const revote = await app.request(`/api/roadmap/${submitted.id}/vote`, {
      method: "POST",
      headers: headersOf(teamUser.cookie),
    });
    assert.equal(revote.status, 200);
    assert.deepEqual(await revote.json(), {
      itemId: submitted.id,
      voted: true,
      voteCount: 2,
    });

    // proUser2 (same Pro org), freeUser (canceled/free), and unverifiedUser vote too.
    for (const voter of [proUser2, freeUser, unverifiedUser]) {
      const r = await app.request(`/api/roadmap/${submitted.id}/vote`, {
        method: "POST",
        headers: headersOf(voter.cookie),
      });
      assert.equal(r.status, 200);
    }

    // 6. Comments: member comment is unofficial, admin comment is official.
    const memberCommentRes = await app.request(
      `/api/roadmap/${submitted.id}/comments`,
      {
        method: "POST",
        headers: headersOf(teamUser.cookie),
        body: JSON.stringify({ body: "We need this for our weekly standup." }),
      },
    );
    assert.equal(memberCommentRes.status, 201);
    const memberComment = (await memberCommentRes.json()) as {
      isOfficial: boolean;
      body: string;
    };
    assert.equal(memberComment.isOfficial, false);

    const adminCommentRes = await app.request(
      `/api/roadmap/${submitted.id}/comments`,
      {
        method: "POST",
        headers: headersOf(admin.cookie),
        body: JSON.stringify({ body: "Scheduled for Q1!" }),
      },
    );
    assert.equal(adminCommentRes.status, 201);
    const adminComment = (await adminCommentRes.json()) as {
      isOfficial: boolean;
    };
    assert.equal(adminComment.isOfficial, true);

    const detailRes = await app.request(`/api/roadmap/${submitted.id}`, {
      headers: headersOf(proUser1.cookie),
    });
    assert.equal(detailRes.status, 200);
    const detail = (await detailRes.json()) as {
      item: { voteCount: number; commentCount: number; votedByMe: boolean };
      comments: Array<{ isOfficial: boolean; body: string }>;
    };
    assert.equal(detail.item.voteCount, 5);
    assert.equal(detail.item.commentCount, 2);
    assert.equal(detail.item.votedByMe, true);
    assert.equal(detail.comments.length, 2);
    assert.equal(detail.comments[0]?.isOfficial, false);
    assert.equal(detail.comments[1]?.isOfficial, true);

    // 7. Admin creates official items: one pinned planned, one declined, one private.
    const createOfficial = async (body: Record<string, unknown>) => {
      const r = await app.request("/api/admin/roadmap", {
        method: "POST",
        headers: headersOf(admin.cookie),
        body: JSON.stringify(body),
      });
      assert.equal(r.status, 201);
      const item = (await r.json()) as {
        id: string;
        status: string;
        isPinned: boolean;
        isPublic: boolean;
      };
      createdItemIds.push(item.id);
      return item;
    };

    const pinnedItem = await createOfficial({
      title: `Audit exports ${suffix}`,
      description: "Scheduled CSV exports.",
      status: "planned",
      category: "feature",
      isPinned: true,
      isPublic: true,
    });
    const declinedItem = await createOfficial({
      title: `Legacy XML ${suffix}`,
      description: "Out of scope.",
      status: "declined",
      category: "feature",
      isPinned: false,
      isPublic: true,
    });
    const privateItem = await createOfficial({
      title: `Internal secret ${suffix}`,
      description: "Private internal idea.",
      status: "planned",
      category: "improvement",
      isPinned: false,
      isPublic: false,
    });

    // Public list hides declined & private items, puts pinned first, supports search & category filter.
    const publicListRes = await app.request(
      `/api/roadmap?q=${encodeURIComponent(suffix)}`,
      { headers: headersOf(proUser1.cookie) },
    );
    assert.equal(publicListRes.status, 200);
    const publicList = (await publicListRes.json()) as {
      items: Array<{ id: string; votedByMe: boolean }>;
    };
    const publicIds = publicList.items.map((i) => i.id);
    assert.equal(publicIds[0], pinnedItem.id, "pinned item ranks first");
    assert.ok(publicIds.includes(submitted.id));
    assert.ok(!publicIds.includes(declinedItem.id), "declined is hidden");
    assert.ok(!publicIds.includes(privateItem.id), "private is hidden");

    // 8. Admin board returns all items with accurate MRR weighting:
    // submitted item has votes from proUser1 & proUser2 (same Pro org = £15/mo = 1500p ONCE),
    // teamUser (Team org, 4 seats = 4 * £8/mo = 3200p), freeUser (canceled = £0), unverifiedUser (no org = £0).
    // Expected: voterMrrPence = 4700, payingVoterCount = 2.
    const adminBoardRes = await app.request("/api/admin/roadmap", {
      headers: headersOf(admin.cookie),
    });
    assert.equal(adminBoardRes.status, 200);
    const adminBoard = (await adminBoardRes.json()) as {
      items: Array<{
        id: string;
        voterMrrPence: number;
        payingVoterCount: number;
        voteCount: number;
      }>;
      summary: {
        totalItems: number;
        plannedOrInProgress: number;
        shippedItems: number;
        totalVotes: number;
        totalVoterMrrPence: number;
      };
    };
    const adminSubmitted = adminBoard.items.find((i) => i.id === submitted.id);
    assert.ok(adminSubmitted);
    assert.equal(adminSubmitted.voteCount, 5);
    assert.equal(
      adminSubmitted.voterMrrPence,
      4700,
      "Pro (£15) counted once + Team 4-seat (£32) = 4700p",
    );
    assert.equal(adminSubmitted.payingVoterCount, 2);
    assert.ok(adminBoard.items.some((i) => i.id === declinedItem.id));
    assert.ok(adminBoard.items.some((i) => i.id === privateItem.id));
    assert.ok(adminBoard.summary.totalItems >= 4);
    assert.ok(adminBoard.summary.plannedOrInProgress >= 2);
    assert.ok(adminBoard.summary.totalVotes >= 5);

    // 9. PATCH status -> shipped sets shippedAt and best-effort notifies verified voters
    //    (even when one voter's email send throws, PATCH still succeeds!).
    failEmailFor = freeUser.email;
    const patchRes = await app.request(`/api/admin/roadmap/${submitted.id}`, {
      method: "PATCH",
      headers: headersOf(admin.cookie),
      body: JSON.stringify({ status: "shipped" }),
    });
    assert.equal(patchRes.status, 200);
    const patched = (await patchRes.json()) as {
      item: { status: string; shippedAt: string | null };
      notifiedVoters: number;
    };
    assert.equal(patched.item.status, "shipped");
    assert.ok(patched.item.shippedAt, "shippedAt set when shipped");
    // Verified voters: proUser1, proUser2, teamUser, freeUser (freeUser fails -> 3 succeeded; unverifiedUser excluded).
    assert.equal(patched.notifiedVoters, 3);
    assert.equal(sentNotices.length, 3);
    const notifiedEmails = new Set(sentNotices.map((n) => n.to));
    assert.ok(notifiedEmails.has(proUser1.email));
    assert.ok(notifiedEmails.has(proUser2.email));
    assert.ok(notifiedEmails.has(teamUser.email));
    assert.ok(!notifiedEmails.has(unverifiedUser.email));
    assert.match(sentNotices[0]?.subject ?? "", /Shipped:/i);

    // 10. Admin delete removes item (204) and returns 404 afterwards.
    const deleteRes = await app.request(
      `/api/admin/roadmap/${declinedItem.id}`,
      {
        method: "DELETE",
        headers: headersOf(admin.cookie),
      },
    );
    assert.equal(deleteRes.status, 204);
    assert.equal(
      (
        await app.request(`/api/roadmap/${declinedItem.id}`, {
          headers: headersOf(admin.cookie),
        })
      ).status,
      404,
    );

    // 11. Verify audit log entries for roadmap.created, roadmap.updated, roadmap.deleted.
    const auditEntries = await db
      .select({
        action: schema.auditLog.action,
        targetType: schema.auditLog.targetType,
        targetId: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorId, admin.userId));
    const actions = new Set(auditEntries.map((e) => e.action));
    assert.ok(actions.has("roadmap.created"), "audit recorded roadmap.created");
    assert.ok(actions.has("roadmap.updated"), "audit recorded roadmap.updated");
    assert.ok(actions.has("roadmap.deleted"), "audit recorded roadmap.deleted");
    assert.ok(
      auditEntries.some(
        (e) =>
          e.action === "roadmap.updated" &&
          e.targetType === "roadmap_item" &&
          e.targetId === submitted.id,
      ),
    );
  } finally {
    if (createdItemIds.length) {
      await db
        .delete(schema.roadmapItems)
        .where(inArray(schema.roadmapItems.id, createdItemIds));
    }
    if (createdOrgs.length) {
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, createdOrgs));
    }
    if (createdUsers.length) {
      await db.delete(schema.user).where(inArray(schema.user.id, createdUsers));
    }
    await pool.end();
  }
});
