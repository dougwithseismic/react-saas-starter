import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { DataExportState } from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { strFromU8, unzipSync } from "fflate";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { isSecretColumn } from "../../src/modules/data-export/collect.js";
import { createDataExports } from "../../src/modules/data-export/service.js";

test("data export: a person gets every table about them and nobody else, an owner gets the organisation without secrets or other workspaces, and both are gone after a day", {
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
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const organizations: string[] = [];
  const subscribers: string[] = [];
  const affiliates: string[] = [];
  const groupId = `g-${suffix}`;

  const randomIp = () =>
    `10.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`;
  const request = (
    method: string,
    path: string,
    options: { cookie?: string; body?: unknown } = {},
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": "data-export-test",
        [CLIENT_IP_HEADER]: randomIp(),
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  async function account(name: string) {
    const email = `${name}-${suffix}@example.com`;
    const response = await request("POST", "/api/auth/sign-up/email", {
      body: { email, name, password: "correct-horse-battery-staple" },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = (await response.json()) as { user: { id: string } };
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: result.user.id, email, cookie };
  }
  async function organization(name: string, cookie: string) {
    const response = await request("POST", "/api/auth/organization/create", {
      cookie,
      body: { name, slug: `${name.toLowerCase()}-${suffix}` },
    });
    assert.equal(response.status, 200, await response.clone().text());
    const { id, slug } = (await response.json()) as {
      id: string;
      slug: string;
    };
    organizations.push(id);
    return { id, slug };
  }
  // Asks until the export is built, then downloads and unzips it.
  async function built(path: string, cookie: string) {
    for (let tries = 0; tries < 100; tries += 1) {
      const response = await request("GET", path, { cookie });
      assert.equal(response.status, 200);
      const state = (await response.json()) as DataExportState;
      if (state.export?.status === "ready") return state;
      assert.notEqual(
        state.export?.status,
        "failed",
        state.export?.error ?? "",
      );
      await sleep(100);
    }
    throw new Error("The export wasn't built");
  }
  async function unzip(url: string, cookie: string) {
    const response = await request("GET", url, { cookie });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(response.headers.get("content-type"), "application/zip");
    assert.equal(response.headers.get("cache-control"), "no-store");
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    const text = Object.fromEntries(
      Object.entries(files).map(([name, bytes]) => [name, strFromU8(bytes)]),
    );
    const table = (name: string) =>
      JSON.parse(text[`json/${name}.json`] ?? "[]") as Record<
        string,
        unknown
      >[];
    return { text, table, all: Object.values(text).join("\n") };
  }

  try {
    const alice = await account("alice");
    const bob = await account("bob");
    // Alice has proved her address; Bob hasn't.
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, alice.id));
    const carolEmail = `carol-${suffix}@example.com`;
    const heron = await organization("Heron", alice.cookie);
    const otter = await organization("Otter", bob.cookie);
    await db.insert(schema.member).values({
      id: `m-bob-${suffix}`,
      organizationId: heron.id,
      userId: bob.id,
      role: "member",
    });
    const week = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await db.insert(schema.invitation).values([
      // Alice invites Carol: Alice's part, not Carol's address.
      {
        id: `i-carol-${suffix}`,
        organizationId: heron.id,
        email: carolEmail,
        role: "member",
        expiresAt: week,
        inviterId: alice.id,
      },
      // Bob invites Alice: hers, without Bob.
      {
        id: `i-alice-${suffix}`,
        organizationId: otter.id,
        email: alice.email.toUpperCase(),
        role: "member",
        expiresAt: week,
        inviterId: bob.id,
      },
    ]);
    for (const who of [alice, bob]) {
      const id = `s-${who.id}`;
      subscribers.push(id);
      await db.insert(schema.subscribers).values({
        id,
        email: who.email,
        source: "test",
        consentText: "Send me the newsletter",
        consentAt: new Date(),
        confirmTokenHash: `confirm-${id}`,
        unsubscribeTokenHash: `unsubscribe-${id}`,
      });
    }
    // Alice set up Heron's single sign-on: its client secret is never hers
    // to download.
    await db.insert(schema.ssoProvider).values({
      id: `sso-${suffix}`,
      issuer: "https://idp.example.com",
      providerId: `heron-${suffix}`,
      domain: `heron-${suffix}.example.com`,
      userId: alice.id,
      organizationId: heron.id,
      oidcConfig: JSON.stringify({
        clientId: "heron-client",
        clientSecret: `sso-secret-${suffix}`,
      }),
    });
    // Alice and Bob are both affiliates; Bob referred Alice's Heron and
    // Alice referred Bob's Otter. Alice's referrals come through her
    // affiliate row, and the one about her through her own id: both, once.
    await db
      .insert(schema.affiliateGroups)
      .values({ id: groupId, slug: groupId, name: "Exporters" });
    for (const [id, who] of [
      [`aff-1-${suffix}`, alice],
      [`aff-2-${suffix}`, bob],
    ] as const) {
      affiliates.push(id);
      await db.insert(schema.affiliates).values({
        id,
        userId: who.id,
        status: "approved",
        code: `x${id.slice(4, 5)}${suffix}`,
        pitch: "",
        groupId,
        payoutMethod: "paypal",
        payoutDetails: "",
      });
    }
    await db.insert(schema.affiliateReferrals).values([
      {
        organizationId: heron.id,
        affiliateId: `aff-2-${suffix}`,
        referredUserId: alice.id,
        source: "link",
      },
      {
        organizationId: otter.id,
        affiliateId: `aff-1-${suffix}`,
        referredUserId: bob.id,
        source: "link",
      },
    ]);
    await db.insert(schema.analyticsEvents).values([
      {
        id: `e-alice-${suffix}`,
        name: "test.alice",
        source: "server",
        userId: alice.id,
      },
      {
        id: `e-bob-${suffix}`,
        name: "test.bob",
        source: "server",
        userId: bob.id,
      },
    ]);

    // Signed out, nothing.
    assert.equal(
      (await request("GET", "/api/account/data-export")).status,
      401,
    );
    assert.equal(
      (await request("POST", "/api/account/data-export")).status,
      401,
    );

    const fresh = (await (
      await request("GET", "/api/account/data-export", { cookie: alice.cookie })
    ).json()) as DataExportState;
    assert.equal(fresh.export, null);
    assert.equal(fresh.remaining, 3);

    const asked = await request("POST", "/api/account/data-export", {
      cookie: alice.cookie,
    });
    assert.equal(asked.status, 202, await asked.clone().text());
    const queued = (await asked.json()) as DataExportState;
    assert.ok(queued.export);
    assert.equal(queued.remaining, 2);
    const ready = await built("/api/account/data-export", alice.cookie);
    assert.ok(ready.export?.downloadUrl);
    assert.match(
      ready.export.fileName ?? "",
      /^my-data-\d{4}-\d{2}-\d{2}\.zip$/,
    );

    const mine = await unzip(ready.export.downloadUrl, alice.cookie);
    assert.ok(mine.text["README.txt"]?.includes(alice.email));
    const manifest = JSON.parse(mine.text["manifest.json"] ?? "{}") as {
      tables: { name: string; rows: number }[];
    };
    const read = new Set(manifest.tables.map((table) => table.name));
    assert.equal(
      manifest.tables.length,
      read.size,
      "each table is listed once",
    );
    for (const name of [
      "user",
      "session",
      "account",
      "member",
      "invitation",
      "subscribers",
      "analytics_events",
      "affiliates",
      "audit_log",
    ])
      assert.ok(read.has(name), `${name} was read`);
    assert.deepEqual(
      mine.table("user").map((row) => row.email),
      [alice.email],
    );
    assert.ok(mine.text["csv/user.csv"]?.startsWith("id,"));
    assert.ok(mine.table("session").length >= 1);
    assert.ok(mine.table("session").every((row) => !("token" in row)));
    assert.ok(mine.table("account").every((row) => !("password" in row)));
    assert.deepEqual(
      mine
        .table("member")
        .map((row) => row.organization_id)
        .sort(),
      [heron.id],
    );
    assert.deepEqual(
      mine
        .table("analytics_events")
        .filter((row) => String(row.name).startsWith("test."))
        .map((row) => row.name),
      ["test.alice"],
    );
    assert.deepEqual(
      mine.table("subscribers").map((row) => row.consent_text),
      ["Send me the newsletter"],
    );
    const invitations = mine.table("invitation");
    const toAlice = invitations.find((row) => row.id === `i-alice-${suffix}`);
    assert.equal(toAlice?.inviter_id, null);
    const fromAlice = invitations.find((row) => row.id === `i-carol-${suffix}`);
    assert.deepEqual(Object.keys(fromAlice ?? {}).sort(), [
      "created_at",
      "expires_at",
      "id",
      "inviter_id",
    ]);
    // Who referred her, and whom she referred (each workspace left out).
    assert.deepEqual(
      mine
        .table("affiliate_referrals")
        .map((row) => [row.affiliate_id, row.organization_id])
        .sort(),
      [
        [`aff-1-${suffix}`, null],
        [`aff-2-${suffix}`, null],
      ],
    );
    assert.ok(!mine.all.includes("sso-secret-"), "no client secret");
    // Nothing about anyone else: not Bob, not Carol.
    for (const other of [bob.id, bob.email, carolEmail])
      assert.ok(!mine.all.includes(other), `${other} isn't in Alice's export`);
    for (const row of Object.keys(mine.text)
      .filter((name) => name.startsWith("json/"))
      .flatMap((name) => mine.table(name.slice(5, -5))))
      for (const key of Object.keys(row))
        assert.ok(!isSecretColumn(key), `${key} is left out`);

    // Only Alice downloads it.
    assert.equal(
      (await request("GET", ready.export.downloadUrl, { cookie: bob.cookie }))
        .status,
      404,
    );
    assert.equal((await request("GET", ready.export.downloadUrl)).status, 401);

    // One at a time, three a day.
    const building = randomUUID();
    await db.insert(schema.dataExports).values({
      id: building,
      userId: bob.id,
      status: "building",
      leaseUntil: new Date(Date.now() + 60_000),
      expiresAt: new Date(Date.now() + 60_000),
    });
    assert.equal(
      (
        await request("POST", "/api/account/data-export", {
          cookie: bob.cookie,
        })
      ).status,
      409,
    );
    await db
      .delete(schema.dataExports)
      .where(eq(schema.dataExports.id, building));
    // Bob hasn't verified his address, so what's kept under it (his
    // newsletter subscription) isn't his to download yet.
    assert.equal(
      (
        await request("POST", "/api/account/data-export", {
          cookie: bob.cookie,
        })
      ).status,
      202,
    );
    const bobs = await built("/api/account/data-export", bob.cookie);
    assert.ok(bobs.export?.downloadUrl);
    const his = await unzip(bobs.export.downloadUrl, bob.cookie);
    assert.deepEqual(his.table("subscribers"), []);
    assert.ok(his.text["README.txt"]?.includes("until you verify it"));
    assert.deepEqual(
      his.table("user").map((row) => row.id),
      [bob.id],
    );
    for (const _ of [1, 2]) {
      const again = await request("POST", "/api/account/data-export", {
        cookie: alice.cookie,
      });
      assert.equal(again.status, 202, await again.clone().text());
      await built("/api/account/data-export", alice.cookie);
    }
    const limited = await request("POST", "/api/account/data-export", {
      cookie: alice.cookie,
    });
    assert.equal(limited.status, 429);

    // The workspace: its owners only.
    const workspacePath = `/api/organizations/${heron.id}/data-export`;
    assert.equal(
      (await request("GET", workspacePath, { cookie: bob.cookie })).status,
      403,
    );
    assert.equal(
      (await request("POST", workspacePath, { cookie: bob.cookie })).status,
      403,
    );
    const exported = await request("POST", workspacePath, {
      cookie: alice.cookie,
    });
    assert.equal(exported.status, 202, await exported.clone().text());
    const workspaceReady = await built(workspacePath, alice.cookie);
    assert.ok(workspaceReady.export?.downloadUrl);
    assert.ok(
      workspaceReady.export.fileName?.startsWith(`${heron.slug}-export-`),
    );
    // A member who isn't an owner can't download it, even with the link.
    assert.equal(
      (
        await request("GET", workspaceReady.export.downloadUrl, {
          cookie: bob.cookie,
        })
      ).status,
      404,
    );
    const workspace = await unzip(
      workspaceReady.export.downloadUrl,
      alice.cookie,
    );
    assert.deepEqual(
      workspace.table("organization").map((row) => row.id),
      [heron.id],
    );
    assert.deepEqual(
      workspace
        .table("members")
        .map((row) => row.email)
        .sort(),
      [alice.email, bob.email].sort(),
    );
    assert.deepEqual(
      workspace.table("invitation").map((row) => row.email),
      [carolEmail],
    );
    // No client secret, and no audit log without a plan that has one.
    assert.ok(!workspace.all.includes("sso-secret-"), "no client secret");
    assert.deepEqual(workspace.table("audit_log"), []);
    assert.ok(
      workspace.text["README.txt"]?.includes("The audit log isn't included"),
    );
    // Billing is off here, so invoices are named as left out.
    assert.ok(
      workspace.text["README.txt"]?.includes("Invoices aren't included"),
    );
    // No other workspace.
    for (const other of [otter.id, otter.slug])
      assert.ok(
        !workspace.all.includes(other),
        `${other} isn't in Heron's export`,
      );
    for (const name of Object.keys(workspace.text).filter((file) =>
      file.startsWith("json/"),
    ))
      for (const row of workspace.table(name.slice(5, -5)))
        for (const key of Object.keys(row))
          assert.ok(!isSecretColumn(key), `${key} is left out`);

    // On the Team plan the log comes too, as its Audit log tab shows it: the
    // organisation's own actions, not an admin's requests or who
    // impersonated whom.
    const day = 24 * 60 * 60 * 1000;
    await db.insert(schema.planGrants).values({
      id: `grant-${suffix}`,
      organizationId: heron.id,
      plan: "team",
      startsAt: new Date(Date.now() - day),
      endsAt: new Date(Date.now() + 30 * day),
      orderId: `order-${suffix}`,
      orderItemId: `item-${suffix}`,
    });
    await db.insert(schema.auditLog).values({
      id: randomUUID(),
      actorId: alice.id,
      actorEmail: alice.email,
      action: "admin.request",
      organizationId: heron.id,
    });
    assert.equal(
      (await request("POST", workspacePath, { cookie: alice.cookie })).status,
      202,
    );
    const withLog = await built(workspacePath, alice.cookie);
    assert.ok(withLog.export?.downloadUrl);
    const logged = await unzip(withLog.export.downloadUrl, alice.cookie);
    const entries = logged.table("audit_log");
    assert.ok(entries.some((row) => row.action === "organization.created"));
    assert.ok(entries.every((row) => row.action !== "admin.request"));
    for (const row of entries)
      for (const key of ["request_id", "impersonated_user_id"])
        assert.ok(!(key in row), `${key} is left out`);

    // Every export is audited.
    const audited = await db
      .select()
      .from(schema.auditLog)
      .where(inArray(schema.auditLog.actorId, [alice.id]));
    assert.equal(
      audited.filter((entry) => entry.action === "user.data_exported").length,
      3,
    );
    const workspaceEntry = audited.find(
      (entry) => entry.action === "organization.data_exported",
    );
    assert.equal(workspaceEntry?.organizationId, heron.id);
    assert.equal(workspaceEntry?.userAgent, "data-export-test");

    // A day on, the links are gone and the files deleted.
    const tomorrow = createDataExports(db, {
      appOrigin: env.APP_ORIGIN,
      appName: env.APP_NAME,
      now: () => new Date(Date.now() + 25 * 60 * 60 * 1000),
    });
    assert.equal(
      await tomorrow.download(workspaceReady.export.id, alice.id),
      null,
    );
    assert.equal(
      (await tomorrow.state({ userId: alice.id, organizationId: null })).export,
      null,
    );
    assert.equal(
      (await tomorrow.state({ userId: alice.id, organizationId: null }))
        .remaining,
      3,
    );
    assert.ok((await tomorrow.prune()) >= 6);
    const left = await db
      .select({ id: schema.dataExports.id })
      .from(schema.dataExports)
      .where(and(inArray(schema.dataExports.userId, [alice.id, bob.id])));
    assert.deepEqual(left, []);
    assert.equal(
      (
        await request("GET", workspaceReady.export.downloadUrl, {
          cookie: alice.cookie,
        })
      ).status,
      404,
    );
  } finally {
    if (affiliates.length)
      await db
        .delete(schema.affiliates)
        .where(inArray(schema.affiliates.id, affiliates));
    await db
      .delete(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, groupId));
    if (subscribers.length)
      await db
        .delete(schema.subscribers)
        .where(inArray(schema.subscribers.id, subscribers));
    if (organizations.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, organizations));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
