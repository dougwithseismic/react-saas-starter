import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createDatabase, eq, inArray, or, schema } from "@repo/db";
import sharp from "sharp";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import type { PushMessage } from "../../src/modules/community/push.js";
import { diskStorage } from "../../src/modules/media/storage.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";
import { createSupportFiles } from "../../src/modules/support/files.js";
import { createSupport } from "../../src/modules/support/service.js";
import { testIp } from "./client-ip.js";

/*
 * Files and push in support chat (PRD 140, part B2), against a database,
 * with files kept in a temporary folder. A visitor attaches a photo and a
 * PDF before their first message; only they and the team can open them.
 * The team's note keeps its file from the customer. A blocked contact's
 * files aren't taken. Files picked before signing in still go. The demo,
 * open by design, opens files as the team does but can't upload. Unsent
 * files are swept after a day, their bytes before their rows. A signed-in
 * customer with notifications on gets one push for an unread reply.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const photo = () =>
  sharp({
    create: { width: 1200, height: 800, channels: 3, background: "#3366cc" },
  })
    .jpeg({ quality: 90 })
    .withMetadata({ exif: { IFD0: { Copyright: "A photographer" } } })
    .toBuffer();
const pdf = new TextEncoder().encode(
  "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n",
);

test("support chat: files both ways, kept private, and a push for replies", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "support-files-"));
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
  const files = createSupportFiles(db, { storage: diskStorage(dir) });
  const pushed: { userId: string; message: PushMessage }[] = [];
  const support = createSupport(db, {
    realtime,
    sendEmail: async () => {},
    emailReady: true,
    origin: env.APP_ORIGIN,
    teamName: async () => "Acme",
    files,
    push: async (userId, message) => {
      pushed.push({ userId, message });
    },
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const visitors: string[] = [];
  const uploaded: string[] = [];
  const settingsBefore = await support.settings();

  function headers(cookie?: string, ip = testIp()) {
    return {
      origin: env.APP_ORIGIN,
      [CLIENT_IP_HEADER]: ip,
      ...(cookie ? { cookie } : {}),
    };
  }
  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      headers: { "content-type": "application/json", ...headers(cookie) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200): Promise<Json> {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? {} : response.json();
  }
  function upload(
    path: string,
    name: string,
    bytes: Uint8Array,
    cookie?: string,
  ) {
    return app.request(`${path}?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "content-length": String(bytes.length),
        ...headers(cookie),
      },
      body: bytes as Uint8Array<ArrayBuffer>,
    });
  }
  async function uploadOk(
    path: string,
    name: string,
    bytes: Uint8Array,
    cookie?: string,
  ) {
    const file = await ok(await upload(path, name, bytes, cookie), 201);
    uploaded.push(file.id);
    return file;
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
    return { cookie, id: result.user.id as string };
  }
  const visitorIdOf = (cookie: string) => {
    const value = decodeURIComponent(cookie.slice("support_vid=".length));
    return value.slice(0, value.lastIndexOf("."));
  };
  function visitorCookie(response: Response) {
    const found = response.headers
      .getSetCookie()
      .find((line) => line.startsWith("support_vid="));
    if (!found) return null;
    const cookie = found.split(";")[0] as string;
    const value = decodeURIComponent(cookie.slice("support_vid=".length));
    if (value) visitors.push(value.slice(0, value.lastIndexOf(".")));
    return value ? cookie : null;
  }
  async function arrive(body: string, attachments?: string[]) {
    const response = await call("POST", "/api/support/messages", undefined, {
      body,
      surface: "site",
      path: "/pricing",
      ...(attachments ? { attachments } : {}),
    });
    const me = await ok(response);
    return { me, cookie: visitorCookie(response) as string };
  }
  const thread = (cookie: string) =>
    call("GET", "/api/support/me", cookie).then((response) => ok(response));
  const reply = (cookie: string, id: string, body: Json) =>
    call("POST", `/api/admin/support/conversations/${id}/messages`, cookie, {
      kind: "team",
      ...body,
    });
  const open = (url: string, cookie?: string) =>
    app.request(url, { headers: headers(cookie) });

  try {
    const admin = await signup("admin");
    const viewer = await signup("viewer");
    const ana = await signup("ana");
    const bo = await signup("bo");
    for (const [id, role] of [
      [admin.id, "admin"],
      [viewer.id, "viewer"],
    ] as const)
      await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    await support.saveSettings({ siteChat: true, appChat: true }, admin.id);

    /* What's taken -------------------------------------------------------- */

    const text = new TextEncoder().encode("just some words, not a file");
    assert.equal(
      (await upload("/api/support/attachments", "notes.txt", text)).status,
      415,
    );
    assert.equal(
      (await upload("/api/support/attachments", "empty.pdf", new Uint8Array()))
        .status,
      400,
    );
    const huge = new Uint8Array(10 * 1024 * 1024 + 1);
    huge.set(pdf);
    assert.equal(
      (await upload("/api/support/attachments", "huge.pdf", huge)).status,
      413,
    );
    // Words or a file: an empty message is still refused.
    assert.equal(
      (
        await call("POST", "/api/support/messages", undefined, {
          body: " ",
          surface: "site",
        })
      ).status,
      400,
    );

    /* A visitor attaches before their first message ----------------------- */

    const image = await uploadOk(
      "/api/support/attachments",
      "IMG_2041.jpeg",
      await photo(),
    );
    assert.equal(image.kind, "image");
    assert.equal(image.name, "IMG_2041.webp");
    assert.equal(image.width, 1200);
    assert.equal(image.height, 800);
    const invoice = await uploadOk(
      "/api/support/attachments",
      "Invoice March.pdf",
      pdf,
    );
    assert.equal(invoice.kind, "pdf");
    assert.equal(invoice.width, null);

    const vic = await arrive("", [image.id, invoice.id]);
    const conversationId = vic.me.thread.id as string;
    const [first] = vic.me.thread.messages;
    assert.equal(first.body, "");
    assert.deepEqual(
      first.attachments.map((file: Json) => file.name),
      ["IMG_2041.webp", "Invoice March.pdf"],
    );
    const sentImage = first.attachments[0];
    assert.equal(sentImage.url, `/api/support/attachments/${image.id}`);
    assert.equal(sentImage.thumb, `${sentImage.url}?size=thumb`);
    assert.equal(first.attachments[1].thumb, null);

    // Sent once: it can't go again.
    assert.equal(
      (
        await call("POST", "/api/support/messages", vic.cookie, {
          body: "Again",
          surface: "site",
          attachments: [image.id],
        })
      ).status,
      400,
    );

    /* Only that customer and the team open them --------------------------- */

    const served = await open(sentImage.url, vic.cookie);
    assert.equal(served.status, 200, await served.clone().text());
    assert.equal(served.headers.get("content-type"), "image/webp");
    assert.equal(served.headers.get("cache-control"), "private, no-store");
    assert.equal(served.headers.get("x-content-type-options"), "nosniff");
    // Opened on its own, an image can't run or load anything.
    const sandboxed = "default-src 'none'; sandbox";
    assert.equal(served.headers.get("content-security-policy"), sandboxed);
    const bytes = Buffer.from(await served.arrayBuffer());
    const meta = await sharp(bytes).metadata();
    assert.equal(meta.width, 1200);
    assert.equal(meta.exif, undefined, "no camera or location data");
    const thumb = await open(sentImage.thumb, vic.cookie);
    assert.equal(thumb.status, 200);
    assert.equal(
      (await sharp(Buffer.from(await thumb.arrayBuffer())).metadata()).width,
      640,
    );
    const servedPdf = await open(first.attachments[1].url, vic.cookie);
    assert.equal(servedPdf.headers.get("content-type"), "application/pdf");
    assert.match(
      servedPdf.headers.get("content-disposition") ?? "",
      /^inline; filename\*=UTF-8''Invoice%20March\.pdf$/,
    );
    assert.deepEqual(new Uint8Array(await servedPdf.arrayBuffer()), pdf);
    // Not a PDF: browsers show a blank page for one under that policy.
    assert.equal(servedPdf.headers.get("content-security-policy"), null);

    const stranger = await arrive("Hello from someone else");
    for (const cookie of [undefined, stranger.cookie, ana.cookie, admin.cookie])
      assert.equal((await open(sentImage.url, cookie)).status, 404);
    const forTeam = await open(
      `/api/admin/support/attachments/${image.id}`,
      admin.cookie,
    );
    assert.equal(forTeam.status, 200);
    assert.equal(forTeam.headers.get("content-security-policy"), sandboxed);
    assert.equal(
      (await open(`/api/admin/support/attachments/${image.id}`, ana.cookie))
        .status,
      403,
    );
    // Another visitor can't send a file that isn't theirs.
    assert.equal(
      (
        await call("POST", "/api/support/messages", stranger.cookie, {
          body: "",
          surface: "site",
          attachments: [invoice.id],
        })
      ).status,
      400,
    );

    /* A blocked contact's files aren't taken ------------------------------ */

    const before = await uploadOk(
      "/api/support/attachments",
      "before.pdf",
      pdf,
      stranger.cookie,
    );
    await ok(
      await call(
        "PUT",
        `/api/admin/support/contacts/${visitorIdOf(stranger.cookie)}/block`,
        admin.cookie,
      ),
      204,
    );
    const refused = await upload(
      "/api/support/attachments",
      "after.pdf",
      pdf,
      stranger.cookie,
    );
    assert.equal(refused.status, 403);
    assert.equal(
      (await refused.json()).error.message,
      "Files can't be sent from this chat.",
    );
    assert.equal(
      (
        await call("POST", "/api/support/messages", stranger.cookie, {
          body: "Here it is",
          surface: "site",
          attachments: [before.id],
        })
      ).status,
      403,
    );
    // Words still go, kept for their own view as before.
    await ok(
      await call("POST", "/api/support/messages", stranger.cookie, {
        body: "Hello?",
        surface: "site",
      }),
    );
    const [unclaimed] = await db
      .select({ messageId: schema.supportAttachments.messageId })
      .from(schema.supportAttachments)
      .where(eq(schema.supportAttachments.id, before.id));
    assert.equal(unclaimed?.messageId, null, "left for the sweep");

    /* Files picked before signing in still go ----------------------------- */

    // Signed in, the visitor's cookie still there.
    const cy = await signup("cy");
    const cyVisit = await arrive("Before I sign in");
    const picked = await uploadOk(
      "/api/support/attachments",
      "picked.pdf",
      pdf,
      cyVisit.cookie,
    );
    const cySent = await ok(
      await call(
        "POST",
        "/api/support/messages",
        `${cy.cookie}; ${cyVisit.cookie}`,
        { body: "", surface: "app", attachments: [picked.id] },
      ),
    );
    assert.deepEqual(
      cySent.thread.messages.at(-1).attachments.map((file: Json) => file.id),
      [picked.id],
    );
    // And once the bubble has made the visitor's chat theirs, which takes
    // the cookie away.
    const di = await signup("di");
    const diVisit = await arrive("Me again");
    const waiting = await uploadOk(
      "/api/support/attachments",
      "waiting.pdf",
      pdf,
      diVisit.cookie,
    );
    const claimed = await call(
      "GET",
      "/api/support/me",
      `${di.cookie}; ${diVisit.cookie}`,
    );
    await ok(claimed);
    assert.match(
      claimed.headers.get("set-cookie") ?? "",
      /support_vid=;/,
      "the visitor's cookie goes",
    );
    const diSent = await ok(
      await call("POST", "/api/support/messages", di.cookie, {
        body: "",
        surface: "app",
        attachments: [waiting.id],
      }),
    );
    assert.deepEqual(
      diSent.thread.messages.at(-1).attachments.map((file: Json) => file.id),
      [waiting.id],
    );

    /* The team's files: a note's stays with the team ---------------------- */

    const screenshot = await uploadOk(
      "/api/admin/support/attachments",
      "screen.png",
      await sharp({
        create: { width: 300, height: 200, channels: 3, background: "#fff" },
      })
        .png()
        .toBuffer(),
      admin.cookie,
    );
    assert.equal(screenshot.kind, "image");
    // A team upload isn't the customer's to send.
    const guide = await uploadOk(
      "/api/admin/support/attachments",
      "Refund guide.pdf",
      pdf,
      admin.cookie,
    );
    assert.equal(
      (
        await call("POST", "/api/support/messages", vic.cookie, {
          body: "",
          surface: "site",
          attachments: [guide.id],
        })
      ).status,
      400,
    );
    await ok(
      await reply(admin.cookie, conversationId, {
        kind: "note",
        body: "",
        attachments: [screenshot.id],
      }),
    );
    const withReply = await ok(
      await reply(admin.cookie, conversationId, {
        body: "Here's how refunds work.",
        attachments: [guide.id],
      }),
    );
    const teamNote = withReply.messages.find(
      (message: Json) => message.kind === "note",
    );
    assert.equal(
      teamNote.attachments[0].url,
      `/api/admin/support/attachments/${screenshot.id}`,
    );
    assert.equal(
      (await open(teamNote.attachments[0].url, admin.cookie)).status,
      200,
    );
    const seen = await thread(vic.cookie);
    const teamReply = seen.thread.messages.at(-1);
    assert.equal(teamReply.kind, "team");
    assert.deepEqual(
      teamReply.attachments.map((file: Json) => [file.name, file.url]),
      [["Refund guide.pdf", `/api/support/attachments/${guide.id}`]],
    );
    assert.equal(
      (await open(teamReply.attachments[0].url, vic.cookie)).status,
      200,
    );
    assert.equal(
      (await open(`/api/support/attachments/${screenshot.id}`, vic.cookie))
        .status,
      404,
      "a note's file never reaches the customer",
    );
    // The inbox shows a message with no words by its files.
    const listed = await ok(
      await call(
        "GET",
        "/api/admin/support/conversations?status=waiting",
        admin.cookie,
      ),
    );
    assert.ok(
      listed.conversations.some(
        (row: Json) =>
          row.id === conversationId && row.subject === "Sent 2 files",
      ),
    );

    /* The demo ------------------------------------------------------------ */

    const demo = await ok(
      await call(
        "GET",
        `/api/admin/support/conversations/${conversationId}`,
        viewer.cookie,
      ),
    );
    // The demo is open by design: it opens files, as the team does.
    const demoFiles = demo.messages.flatMap(
      (message: Json) => message.attachments,
    );
    assert.equal(demoFiles.length, 4);
    assert.equal(
      (await open(`/api/admin/support/attachments/${image.id}`, viewer.cookie))
        .status,
      200,
    );
    // But it never writes.
    assert.equal(
      (
        await upload(
          "/api/admin/support/attachments",
          "demo.pdf",
          pdf,
          viewer.cookie,
        )
      ).status,
      403,
    );

    /* Unsent files go after a day ----------------------------------------- */

    const unsent = await uploadOk("/api/support/attachments", "late.pdf", pdf);
    const fresh = await uploadOk("/api/support/attachments", "new.pdf", pdf);
    const lately = await uploadOk("/api/support/attachments", "grace.pdf", pdf);
    await db
      .update(schema.supportAttachments)
      .set({ createdAt: new Date(Date.now() - 26 * 3_600_000) })
      .where(eq(schema.supportAttachments.id, unsent.id));
    // Past sending, but the sweep leaves it an hour longer, so it never
    // removes the bytes of a file a message is taking that moment.
    await db
      .update(schema.supportAttachments)
      .set({ createdAt: new Date(Date.now() - 24.5 * 3_600_000) })
      .where(eq(schema.supportAttachments.id, lately.id));
    // Too old to send now.
    assert.equal(
      (
        await call("POST", "/api/support/messages", vic.cookie, {
          body: "",
          surface: "site",
          attachments: [unsent.id],
        })
      ).status,
      400,
    );
    const [late] = await db
      .select({ key: schema.supportAttachments.key })
      .from(schema.supportAttachments)
      .where(eq(schema.supportAttachments.id, unsent.id));
    const lateKey = late?.key as string;
    // Storage refuses: the rows stay, so the bytes are tried again later.
    const disk = diskStorage(dir);
    const refusing = createSupportFiles(db, {
      storage: {
        ...disk,
        remove: async () => {
          throw new Error("Storage is down");
        },
      },
    });
    assert.equal(await refusing.sweep(), 0);
    assert.equal(await disk.head(lateKey), true);
    assert.equal(
      (
        await db
          .select({ id: schema.supportAttachments.id })
          .from(schema.supportAttachments)
          .where(eq(schema.supportAttachments.id, unsent.id))
      ).length,
      1,
    );
    assert.ok((await files.sweep()) >= 1);
    const left = await db
      .select({ id: schema.supportAttachments.id })
      .from(schema.supportAttachments)
      .where(
        inArray(schema.supportAttachments.id, [
          unsent.id,
          fresh.id,
          lately.id,
          image.id,
        ]),
      );
    assert.deepEqual(
      left.map((row) => row.id).sort(),
      [fresh.id, lately.id, image.id].sort(),
    );
    assert.equal(await disk.head(lateKey), false);

    // A file whose bytes couldn't be stored leaves no row behind.
    const failing = createSupportFiles(db, {
      storage: {
        ...disk,
        put: async () => {
          throw new Error("Storage is down");
        },
      },
    });
    const owner = `visitor:never-${suffix}`;
    await assert.rejects(
      failing.store(
        owner,
        "lost.pdf",
        new Request("http://localhost/upload", { method: "POST", body: pdf }),
      ),
      /Storage is down/,
    );
    assert.equal(
      (
        await db
          .select({ id: schema.supportAttachments.id })
          .from(schema.supportAttachments)
          .where(eq(schema.supportAttachments.owner, owner))
      ).length,
      0,
    );

    /* A push for an unread reply ------------------------------------------ */

    const mine = await ok(
      await call("POST", "/api/support/messages", ana.cookie, {
        body: `Can I change my plan? ${suffix}`,
        surface: "app",
        path: "/billing",
      }),
    );
    const anaConversation = mine.thread.id as string;
    const theirs = await ok(
      await call("POST", "/api/support/messages", bo.cookie, {
        body: "No notifications here",
        surface: "app",
      }),
    );
    await db.insert(schema.communityPushSubscriptions).values({
      id: crypto.randomUUID(),
      userId: ana.id,
      endpoint: `https://push.example.com/${suffix}`,
      p256dh: "key",
      auth: "auth",
    });
    // A note doesn't push.
    await ok(
      await reply(admin.cookie, anaConversation, {
        kind: "note",
        body: "Annual plan customer",
      }),
    );
    assert.equal(await support.pushReplies(new Date(Date.now() + 20_000)), 0);
    await ok(
      await reply(admin.cookie, anaConversation, { body: "Yes, any time." }),
    );
    await ok(await reply(admin.cookie, theirs.thread.id, { body: "Hi Bo" }));
    // Not straight away: they may be reading it.
    assert.equal(await support.pushReplies(new Date()), 0);
    const later = new Date(Date.now() + 11_000);
    assert.equal(await support.pushReplies(later), 1);
    const [sent] = pushed;
    assert.equal(sent?.userId, ana.id, "Bo has no notifications on");
    assert.deepEqual(sent?.message, {
      title: "Admin replied",
      body: "Yes, any time.",
      url: `/account/support/${anaConversation}`,
      tag: `support-${anaConversation}`,
    });
    // Once per reply.
    assert.equal(await support.pushReplies(new Date(later.getTime() + 1)), 0);
    // A reply they've read doesn't push.
    await db
      .update(schema.supportConversations)
      .set({ pushedAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.supportConversations.id, anaConversation));
    await ok(
      await reply(admin.cookie, anaConversation, { body: "Anything else?" }),
    );
    await ok(await call("POST", "/api/support/read", ana.cookie), 204);
    assert.equal(await support.pushReplies(new Date(Date.now() + 11_000)), 0);
    assert.equal(pushed.length, 1);
  } finally {
    await support
      .saveSettings(settingsBefore, users[0] as string)
      .catch(() => {});
    await realtime.close();
    if (uploaded.length)
      await db
        .delete(schema.supportAttachments)
        .where(inArray(schema.supportAttachments.id, uploaded));
    const owned = users.length
      ? await db
          .select({ id: schema.supportContacts.id })
          .from(schema.supportContacts)
          .where(inArray(schema.supportContacts.userId, users))
      : [];
    const contactIds = [...visitors, ...owned.map((row) => row.id)].filter(
      (id) => /^[0-9a-f-]{36}$/.test(id),
    );
    if (contactIds.length)
      await db
        .delete(schema.supportContacts)
        .where(
          or(
            inArray(schema.supportContacts.id, contactIds),
            inArray(schema.supportContacts.mergedIntoId, contactIds),
          ),
        );
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(dir, { recursive: true, force: true });
  }
});
