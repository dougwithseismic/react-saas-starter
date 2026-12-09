import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  type DataExportState,
  supportErasedName,
  supportErasedText,
  templateSupport,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { strFromU8, unzipSync } from "fflate";
import { serializeSigned } from "hono/utils/cookie";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { fullView } from "../../src/lib/demo-privacy.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { storageFromEnv } from "../../src/modules/media/storage.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";
import { supportReport } from "../../src/modules/support/reports.js";
import { createSupport } from "../../src/modules/support/service.js";
import { testIp } from "./client-ip.js";

/*
 * Support's data (PRD 143, part B2), against a database:
 * - an admin's export of every conversation, notes and files' names
 *   included, which only an admin may ask for and only they download;
 * - a customer's own export holding their chats as they saw them;
 * - deleting their account, which leaves Reports' figures as they were and
 *   nothing about them, and an old visitor cookie starting afresh.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

test("support: the export, a person's own export, and account deletion", {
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
  const realtime = createRealtime(db, { url: env.DATABASE_URL });
  const support = createSupport(db, {
    realtime,
    sendEmail: async () => {},
    emailReady: true,
    origin: env.APP_ORIGIN,
    teamName: async () => "Acme",
  });
  const app = createApp(
    db,
    auth,
    env,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    realtime,
    undefined,
    support,
  );
  const { storage } = storageFromEnv(env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const organizations: string[] = [];
  const contactIds: string[] = [];
  const exportIds: string[] = [];
  const fileKey = `support/${crypto.randomUUID().replaceAll("-", "")}/${suffix.slice(0, 8)}/640.webp`;

  async function call(
    path: string,
    cookie?: string,
    method = "GET",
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
  /** A customer's message, and the visitor cookie it set, if it did. */
  async function write(body: string, cookie?: string) {
    const response = await call("/api/support/messages", cookie, "POST", {
      body,
      surface: "site",
      path: "/pricing",
    });
    const me = await ok(response);
    const found = response.headers
      .getSetCookie()
      .find((line) => line.startsWith("support_vid="));
    const set = found?.split(";")[0];
    const value = set
      ? decodeURIComponent(set.slice("support_vid=".length))
      : null;
    const visitorId = value ? value.slice(0, value.lastIndexOf(".")) : null;
    if (visitorId) contactIds.push(visitorId);
    return { me, cookie: set ?? null, visitorId };
  }
  async function signup(name: string) {
    const email = `${name}-${suffix}@example.com`;
    const response = await auth.api.signUpEmail({
      body: {
        email,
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
    return { cookie, id: result.user.id as string, email };
  }
  // Asks until the export is built.
  async function built(path: string, cookie: string) {
    for (let tries = 0; tries < 100; tries += 1) {
      const state = (await ok(await call(path, cookie))) as DataExportState;
      if (state.export?.id && !exportIds.includes(state.export.id))
        exportIds.push(state.export.id);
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
    const response = await call(url, cookie);
    assert.equal(response.status, 200, await response.clone().text());
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    const text = Object.fromEntries(
      Object.entries(files).map(([name, bytes]) => [name, strFromU8(bytes)]),
    );
    const table = (name: string) =>
      JSON.parse(text[`json/${name}.json`] ?? "[]") as Json[];
    return { text, table, all: Object.values(text).join("\n") };
  }
  const report = (now: Date) =>
    supportReport(db, { days: 7, hours: null, privacy: fullView, now });

  try {
    const admin = await signup("admin");
    const second = await signup("second");
    const editor = await signup("editor");
    const viewer = await signup("viewer");
    const member = await signup("member");
    const owner = await signup("owner");
    for (const [id, role] of [
      [admin.id, "admin"],
      [second.id, "admin"],
      [editor.id, "content-editor"],
      [viewer.id, "viewer"],
    ] as const)
      await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
    // Admin changes need a recent passkey sign-in.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(inArray(schema.session.userId, [admin.id, second.id]));
    const made = await call(
      "/api/auth/organization/create",
      owner.cookie,
      "POST",
      { name: "Owner", slug: `owner-${suffix}` },
    );
    organizations.push((await ok(made)).id);

    // A visitor writes, signs up and writes again on the same browser:
    // the conversation becomes their account's.
    const visitor = await write("Hello from a visitor");
    assert.ok(visitor.cookie && visitor.visitorId);
    const customer = await signup("customer");
    // Opening the bubble signed in claims the visitor's conversation.
    await ok(
      await call("/api/support/me", `${visitor.cookie}; ${customer.cookie}`),
    );
    await write("Still me, signed in", customer.cookie);
    const [contact] = await db
      .select()
      .from(schema.supportContacts)
      .where(eq(schema.supportContacts.userId, customer.id));
    assert.ok(contact);
    contactIds.push(contact.id);
    const [conversation] = await db
      .select()
      .from(schema.supportConversations)
      .where(eq(schema.supportConversations.contactId, contact.id));
    assert.ok(conversation);
    const conversationId = conversation.id;
    // The team's side: a reply, a note, the resolve, a snooze and a file.
    const customerMessages = await db
      .select({ id: schema.supportMessages.id })
      .from(schema.supportMessages)
      .where(eq(schema.supportMessages.conversationId, conversationId));
    const now = new Date();
    const later = (seconds: number) => new Date(now.getTime() + seconds * 1000);
    await db.insert(schema.supportMessages).values([
      {
        id: crypto.randomUUID(),
        conversationId,
        kind: "team",
        body: "A reply from the team",
        authorId: admin.id,
        createdAt: later(1),
      },
      {
        id: crypto.randomUUID(),
        conversationId,
        kind: "note",
        body: "An internal note about them",
        authorId: admin.id,
        createdAt: later(2),
      },
      {
        id: crypto.randomUUID(),
        conversationId,
        kind: "event",
        event: "resolved",
        body: `Admin ${suffix} marked this resolved`,
        createdAt: later(3),
      },
    ]);
    await db
      .update(schema.supportConversations)
      .set({
        assigneeId: admin.id,
        status: "snoozed",
        snoozedUntil: later(3600),
      })
      .where(eq(schema.supportConversations.id, conversationId));
    await db.insert(schema.supportRatings).values({
      conversationId,
      score: "good",
      comment: "Great help, thank you",
      assigneeId: admin.id,
    });
    await storage.put(fileKey, new Uint8Array([1, 2, 3]), "image/webp");
    const fileId = crypto.randomUUID();
    await db.insert(schema.supportAttachments).values({
      id: fileId,
      messageId: customerMessages[0]?.id,
      owner: `user:${customer.id}`,
      kind: "image",
      name: "receipt.webp",
      mime: "image/webp",
      size: 3,
      key: fileKey,
    });
    await db.insert(schema.supportEmailLinks).values({
      id: crypto.randomUUID(),
      contactId: contact.id,
      conversationId,
      tokenHash: `hash-${suffix}`,
      expiresAt: later(86_400),
    });

    // ---- Their own export: their chat as they saw it ----
    await ok(
      await call("/api/account/data-export", customer.cookie, "POST"),
      202,
    );
    const theirs = await built("/api/account/data-export", customer.cookie);
    assert.ok(theirs.export?.downloadUrl);
    const own = await unzip(theirs.export.downloadUrl, customer.cookie);
    const [shownConversation] = own.table("support_conversations");
    assert.equal(shownConversation?.id, conversationId);
    // A snooze is open to them; the team's columns are empty.
    assert.equal(shownConversation?.status, "open");
    for (const column of [
      "assignee_id",
      "snoozed_until",
      "awaiting_since",
      "alerted_at",
      "handed_over_at",
    ])
      assert.equal(shownConversation?.[column], null, column);
    assert.deepEqual(
      own
        .table("support_messages")
        .map((row) => row.kind)
        .sort(),
      ["customer", "customer", "team"],
    );
    assert.ok(own.all.includes("A reply from the team"));
    assert.ok(!own.all.includes("An internal note"));
    assert.ok(!own.all.includes("marked this resolved"));
    assert.equal(
      own.table("support_ratings")[0]?.comment,
      "Great help, thank you",
    );
    const [ownFile] = own.table("support_attachments");
    assert.equal(ownFile?.name, "receipt.webp");
    assert.equal(ownFile?.owner, null);
    assert.ok(!("key" in (ownFile ?? {})) && !own.all.includes(fileKey));
    // The admin it's assigned to doesn't get the customer's words.
    await ok(await call("/api/account/data-export", admin.cookie, "POST"), 202);
    const adminOwn = await built("/api/account/data-export", admin.cookie);
    assert.ok(adminOwn.export?.downloadUrl);
    const adminZip = await unzip(adminOwn.export.downloadUrl, admin.cookie);
    assert.ok(
      !adminZip.all.includes("Hello from a visitor"),
      Object.keys(adminZip.text)
        .filter((name) => adminZip.text[name]?.includes("Hello from a visitor"))
        .join(", "),
    );

    // ---- The support export: admins only ----
    const path = "/api/admin/support/export";
    assert.equal((await call(path)).status, 401);
    assert.equal((await call(path, undefined, "POST")).status, 401);
    for (const who of [member, editor, viewer, owner])
      assert.equal((await call(path, who.cookie, "POST")).status, 403);
    // The read-only demo neither: it's an export of people.
    for (const who of [member, editor, owner, viewer])
      assert.equal((await call(path, who.cookie)).status, 403);
    await ok(await call(path, admin.cookie, "POST"), 202);
    // One at a time.
    const again = await call(path, admin.cookie, "POST");
    assert.equal(again.status, 409);
    assert.match((await again.json()).error.message, /already being built/);
    const ready = await built(path, admin.cookie);
    // For the whole site: another admin is told the one building isn't
    // theirs, since they'll never see it. (One held as building, so the
    // background build can't finish it first.)
    const held = crypto.randomUUID();
    await db.insert(schema.dataExports).values({
      id: held,
      userId: admin.id,
      kind: "support",
      status: "building",
      claimToken: "held",
      leaseUntil: new Date(Date.now() + 3_600_000),
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    try {
      const others = await call(path, second.cookie, "POST");
      assert.equal(others.status, 409);
      assert.match((await others.json()).error.message, /^Another admin's/);
    } finally {
      await db
        .delete(schema.dataExports)
        .where(eq(schema.dataExports.id, held));
    }
    assert.ok(ready.export?.downloadUrl);
    assert.match(ready.export.fileName ?? "", /^support-export-/);
    const all = await unzip(ready.export.downloadUrl, admin.cookie);
    assert.ok(all.text["README.txt"]?.includes("Every support conversation"));
    const manifest = JSON.parse(all.text["manifest.json"] ?? "{}");
    assert.equal(manifest.kind, "support");
    // Notes and events too, and the file by name without its bytes.
    const exported = all
      .table("support_messages")
      .filter((row) => row.conversation_id === conversationId);
    assert.deepEqual(exported.map((row) => row.kind).sort(), [
      "customer",
      "customer",
      "event",
      "note",
      "team",
    ]);
    assert.ok(all.all.includes("An internal note about them"));
    const [file] = all
      .table("support_attachments")
      .filter((row) => row.id === fileId);
    assert.deepEqual(Object.keys(file ?? {}).sort(), [
      "created_at",
      "id",
      "kind",
      "message_id",
      "mime",
      "name",
      "size",
    ]);
    assert.ok(
      all
        .table("support_contacts")
        .some((row) => row.email === customer.email || row.id === contact.id),
    );
    // Never the sample conversation.
    assert.ok(
      !all
        .table("support_conversations")
        .some((row) => row.id === templateSupport.conversation.id),
    );
    // Only the admin who asked downloads it, and only while an admin.
    assert.equal(
      (await call(ready.export.downloadUrl, second.cookie)).status,
      404,
    );
    await db
      .update(schema.user)
      .set({ role: "user" })
      .where(eq(schema.user.id, admin.id));
    assert.equal(
      (await call(ready.export.downloadUrl, admin.cookie)).status,
      404,
    );
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    // Audited with counts, never what's in it.
    let audited: Json | undefined;
    for (let tries = 0; tries < 50 && !audited; tries += 1) {
      [audited] = await db
        .select({ details: schema.auditLog.details })
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.action, "support.exported"),
            eq(schema.auditLog.actorId, admin.id),
          ),
        );
      if (!audited) await sleep(50);
    }
    assert.ok(audited);
    assert.equal(typeof audited.details.conversations, "number");
    assert.ok(!JSON.stringify(audited).includes("Hello"));

    // ---- Deleting the account ----
    // A second browser chatted as a visitor too, then signed in: merged.
    const other = await write("From my phone");
    assert.ok(other.cookie && other.visitorId);
    await ok(
      await call("/api/support/me", `${other.cookie}; ${customer.cookie}`),
    );
    const [merged] = await db
      .select()
      .from(schema.supportContacts)
      .where(eq(schema.supportContacts.id, other.visitorId));
    assert.equal(merged?.mergedIntoId, contact.id);
    const at = later(7200);
    const before = await report(at);
    await ok(
      await call("/api/auth/delete-user", customer.cookie, "POST", {
        password: "correct-horse-battery-staple",
      }),
    );
    assert.deepEqual(await report(at), before);
    // Their contact (the visitor's, which became theirs), and the one
    // merged into it.
    const erasedContacts = await db
      .select()
      .from(schema.supportContacts)
      .where(
        inArray(schema.supportContacts.id, [
          contact.id,
          visitor.visitorId,
          other.visitorId,
        ]),
      );
    assert.equal(
      erasedContacts.length,
      new Set([contact.id, visitor.visitorId, other.visitorId]).size,
    );
    for (const each of erasedContacts) {
      assert.ok(each.deletedAt);
      assert.equal(each.name, null);
      assert.equal(each.email, null);
      assert.equal(each.userId, null);
    }
    const erased = erasedContacts;
    const [kept] = await db
      .select()
      .from(schema.supportConversations)
      .where(eq(schema.supportConversations.id, conversationId));
    assert.equal(kept?.status, "snoozed");
    assert.equal(kept?.assigneeId, admin.id);
    assert.equal(kept?.subject, supportErasedText);
    // The page it started on goes too: a path can name someone.
    assert.equal(kept?.startedPath, null);
    const allLeft = await db
      .select()
      .from(schema.supportMessages)
      .innerJoin(
        schema.supportConversations,
        eq(
          schema.supportConversations.id,
          schema.supportMessages.conversationId,
        ),
      )
      .where(eq(schema.supportConversations.contactId, contact.id));
    // The phone's conversation is theirs now, and as empty.
    assert.equal(allLeft.length, 6);
    assert.ok(
      allLeft.every(
        ({ support_messages: row }) =>
          row.kind === "event" || row.body === supportErasedText,
      ),
    );
    const left = allLeft
      .map(({ support_messages: row }) => row)
      .filter((row) => row.conversationId === conversationId);
    assert.equal(left.length, 5);
    for (const row of left)
      assert.equal(
        row.body,
        row.kind === "event" ? "Marked resolved" : supportErasedText,
      );
    assert.ok(
      left
        .filter((row) => row.kind !== "customer")
        .every((row) => row.kind === "event" || row.authorId === admin.id),
    );
    assert.ok(
      left
        .filter((row) => row.kind === "customer")
        .every((row) => !row.authorId),
    );
    const [rating] = await db
      .select()
      .from(schema.supportRatings)
      .where(eq(schema.supportRatings.conversationId, conversationId));
    assert.equal(rating?.score, "good");
    assert.equal(rating?.comment, null);
    assert.equal(rating?.assigneeId, admin.id);
    assert.equal(
      (
        await db
          .select()
          .from(schema.supportAttachments)
          .where(eq(schema.supportAttachments.id, fileId))
      ).length,
      0,
    );
    assert.equal(await storage.get(fileKey), null);
    assert.equal(
      (
        await db
          .select()
          .from(schema.supportEmailLinks)
          .where(eq(schema.supportEmailLinks.contactId, contact.id))
      ).length,
      0,
    );
    // Nothing about them is left in what support keeps.
    const everything = JSON.stringify([erased, kept, allLeft, rating]);
    for (const trace of [
      customer.email,
      customer.id,
      "Hello from a visitor",
      "Still me",
      "From my phone",
      "Great help",
      "internal note",
      `Admin ${suffix}`,
    ])
      assert.ok(!everything.includes(trace), trace);
    // The inbox says who it was.
    const inbox = await ok(
      await call(
        `/api/admin/support/conversations/${conversationId}`,
        admin.cookie,
      ),
    );
    assert.equal(inbox.conversation.customer.name, supportErasedName);
    assert.equal(inbox.conversation.customer.deleted, true);
    // An old browser's cookie starts afresh: the visitor's (merged), and
    // one naming their account's contact, which now has no account.
    const named = (
      await serializeSigned("support_vid", contact.id, env.BETTER_AUTH_SECRET)
    ).split(";")[0] as string;
    for (const cookie of [visitor.cookie, other.cookie, named]) {
      const fresh = await write("A new visitor now", cookie);
      assert.ok(fresh.visitorId);
      assert.ok(
        ![contact.id, visitor.visitorId, other.visitorId].includes(
          fresh.visitorId,
        ),
      );
      assert.equal(fresh.me.thread.messages.length, 1);
    }
  } finally {
    await realtime.close();
    if (exportIds.length)
      await db
        .delete(schema.dataExports)
        .where(inArray(schema.dataExports.id, exportIds));
    const ids = contactIds.filter((id) => /^[0-9a-f-]{36}$/.test(id));
    if (ids.length) {
      await db
        .delete(schema.supportConversations)
        .where(inArray(schema.supportConversations.contactId, ids));
      await db
        .delete(schema.supportContacts)
        .where(inArray(schema.supportContacts.id, ids));
    }
    await storage.remove([fileKey]).catch(() => {});
    if (organizations.length)
      await db
        .delete(schema.organization)
        .where(inArray(schema.organization.id, organizations));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
