import assert from "node:assert/strict";
import test from "node:test";
import {
  type SupportImportResult,
  supportImportLimits,
  supportLimits,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, or, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";
import { supportImportKey } from "../../src/modules/support/import.js";
import { createSupport } from "../../src/modules/support/service.js";
import { testIp } from "./client-ip.js";

/*
 * Importing past support conversations (PRD 143, part B2), against a
 * database. The check lists what a file would add and each bad row's
 * reason, and writes nothing. The import adds the conversations with their
 * times, in time order whatever the file's order, resolved unless the file
 * says otherwise; matches people by an account's or a contact's email;
 * keeps one open at a time; and leaves the reply email, the push and the
 * waiting email alone. The same file again adds nothing. Only admins can
 * do either, and the audit log keeps counts, never words or emails. Times
 * are in 2018: past (a time in the future is refused), and away from
 * other tests' Reports.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

/** A CSV cell, quoted when it needs to be. */
const cell = (value: string) =>
  /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
const csvOf = (rows: string[][]) =>
  `${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;

test("support: importing past conversations from a CSV", {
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
    origin: env.APP_ORIGIN,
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
  const visitorId = crypto.randomUUID();
  const visitorEmail = `visitor-${suffix}@example.com`;
  const newEmail = `new-${suffix}@example.com`;
  // An account whose address nobody confirmed: anyone can sign up as it.
  const unconfirmedEmail = `unconfirmed-${suffix}@example.com`;
  const keys: string[] = [];

  async function call(path: string, cookie: string | undefined, body: unknown) {
    return app.request(path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    });
  }
  const importing = (csv: string, dryRun: boolean, cookie?: string) =>
    call("/api/admin/support/import", cookie, { csv, dryRun });
  async function ok(response: Response): Promise<SupportImportResult> {
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return response.json();
  }
  async function refused(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    const body: Json = await response.json();
    assert.equal(typeof body.error?.code, "string");
    assert.equal(typeof body.error?.message, "string");
    return body.error.message as string;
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
      email: result.user.email as string,
    };
  }
  const imported = () =>
    keys.length
      ? db
          .select()
          .from(schema.supportConversations)
          .where(inArray(schema.supportConversations.importKey, keys))
      : Promise.resolve([]);
  const conversationOf = async (value: string, email: string) => {
    const [row] = await db
      .select()
      .from(schema.supportConversations)
      .where(
        eq(
          schema.supportConversations.importKey,
          supportImportKey(value, email),
        ),
      );
    assert.ok(row, `conversation ${value} imported`);
    return row;
  };
  const messagesOf = (conversationId: string) =>
    db
      .select()
      .from(schema.supportMessages)
      .where(eq(schema.supportMessages.conversationId, conversationId))
      .orderBy(schema.supportMessages.createdAt);
  const at = (iso: string) => new Date(iso).getTime();

  try {
    const admin = await signup("admin");
    const editor = await signup("editor");
    const viewer = await signup("viewer");
    const member = await signup("member");
    // Another admin, whose email a row can name.
    const ben = await signup("ben");
    // A customer with an account (its address confirmed) and no support
    // contact yet.
    const customer = await signup("customer");
    await db
      .update(schema.user)
      .set({ emailVerified: true })
      .where(eq(schema.user.id, customer.id));
    const unconfirmed = await signup("unconfirmed");
    assert.equal(unconfirmed.email, unconfirmedEmail);
    for (const [id, role] of [
      [admin.id, "admin"],
      [ben.id, "admin"],
      [editor.id, "content-editor"],
      [viewer.id, "viewer"],
    ] as const)
      await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
    // The admin signed in with a passkey, as admin changes need.
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));
    // A visitor who typed an address in the bubble (nobody checked it),
    // with a conversation still open.
    await db.insert(schema.supportContacts).values({
      id: visitorId,
      email: visitorEmail,
      name: "Vic Visitor",
    });
    const visitorOpen = crypto.randomUUID();
    await db.insert(schema.supportConversations).values({
      id: visitorOpen,
      contactId: visitorId,
      status: "open",
      surface: "site",
      subject: "Still open",
    });

    const a = `A-${suffix}`;
    const b = `B-${suffix}`;
    const c = `C-${suffix}`;
    const d = `D-${suffix}`;
    // The account's address in another case: matched all the same.
    const customerEmail = customer.email.toUpperCase();
    const header = [
      "Conversation",
      "Time",
      "From",
      "Customer Email",
      "Customer Name",
      "Teammate Email",
      "Words",
      "Status",
    ];
    const long = "x".repeat(supportLimits.body + 1);
    const rows: string[][] = [
      header,
      // A: out of order; the team's reply before the customer's question
      // in the file. No status: resolved.
      [
        a,
        "2018-03-01T09:05:00Z",
        "team",
        "",
        "",
        admin.email.toUpperCase(),
        "Yes, annual is 20% off.",
        "",
      ],
      [
        a,
        "2018-03-01T10:00:00+01:00",
        "customer",
        customerEmail,
        "Cara Customer",
        "",
        "Can I pay yearly?",
        "",
      ],
      [
        a,
        "2018-03-01T09:06:00Z",
        "note",
        "",
        "",
        ben.email,
        "Offered the discount",
        "",
      ],
      [
        a,
        "2018-03-01T09:10:00Z",
        "Customer",
        customerEmail,
        "",
        "",
        'Thanks, "great", done.\nBye',
        "",
      ],
      // B: open, for the address the visitor typed.
      [
        b,
        "2018-03-02T08:00:00Z",
        "customer",
        visitorEmail,
        "Vic",
        "",
        "Where's my order?",
        "open",
      ],
      // C: a new person; open, then waiting from the team's reply.
      [
        c,
        "2018-03-04T12:00:00Z",
        "customer",
        newEmail,
        "Nia New",
        "",
        "Do you ship to Norway?",
        "open",
      ],
      [
        c,
        "2018-03-04T12:30:00Z",
        "team",
        newEmail,
        "",
        admin.email,
        "We do!",
        "waiting",
      ],
      // No teammate: the admin importing it wrote it.
      [c, "2018-03-04T12:31:00Z", "note", "", "", "", "Check the courier", ""],
      // D: the same new person, open, but before C: C stays open.
      [
        d,
        "2018-03-03T12:00:00Z",
        "customer",
        newEmail,
        "Nia New",
        "",
        "Hello?",
        "open",
      ],
      // E: a teammate who isn't an admin: the whole conversation's out.
      [
        `E-${suffix}`,
        "2018-03-05T09:00:00Z",
        "customer",
        `e-${suffix}@example.com`,
        "",
        "",
        "Hi",
        "",
      ],
      [
        `E-${suffix}`,
        "2018-03-05T09:01:00Z",
        "team",
        "",
        "",
        member.email,
        "Hello",
        "",
      ],
      // F to J: a time, a from, words, a customer email and a
      // conversation that can't be read.
      [
        `F-${suffix}`,
        "yesterday",
        "customer",
        `f-${suffix}@example.com`,
        "",
        "",
        "Hi",
        "",
      ],
      [
        `G-${suffix}`,
        "2018-03-05T09:00:00Z",
        "bot",
        `g-${suffix}@example.com`,
        "",
        "",
        "Hi",
        "",
      ],
      [
        `H-${suffix}`,
        "2018-03-05T09:00:00Z",
        "customer",
        `h-${suffix}@example.com`,
        "",
        "",
        long,
        "",
      ],
      [`I-${suffix}`, "2018-03-05T09:00:00Z", "customer", "", "", "", "Hi", ""],
      [
        `I-${suffix}`,
        "2018-03-05T09:02:00Z",
        "customer",
        "not an email",
        "",
        "",
        "Hello?",
        "",
      ],
      [
        "",
        "2018-03-05T09:00:00Z",
        "customer",
        `j-${suffix}@example.com`,
        "",
        "",
        "Hi",
        "",
      ],
      // A time in the future is a typo: it would sit above every chat.
      [
        `K-${suffix}`,
        "2099-01-01T09:00:00Z",
        "customer",
        `k-${suffix}@example.com`,
        "",
        "",
        "Hi",
        "",
      ],
    ];
    const csv = csvOf(rows);
    keys.push(
      ...[
        [a, customer.email],
        [b, visitorEmail],
        [c, newEmail],
        [d, newEmail],
      ].map(([value, email]) =>
        supportImportKey(value as string, email as string),
      ),
    );
    // The file's lines: the header is 1, and A's last row takes two.
    const expected = {
      rows: 18,
      conversations: 4,
      messages: 9,
      contacts: { created: 2, matched: 1 },
      alreadyImported: 0,
      resolvedOneOpen: 1,
      leftOut: 6,
      badRows: 8,
      bad: [
        { line: 13, reason: "teammate" },
        { line: 14, reason: "time" },
        { line: 15, reason: "from" },
        { line: 16, reason: "words" },
        { line: 17, reason: "customer_email" },
        { line: 18, reason: "customer_email" },
        { line: 19, reason: "conversation" },
        { line: 20, reason: "time" },
      ],
    };

    // Signed out, a member, a content editor and the read-only demo can't
    // check or import.
    for (const dryRun of [true, false]) {
      await refused(await importing(csv, dryRun), 401);
      for (const who of [member, editor, viewer])
        await refused(await importing(csv, dryRun, who.cookie), 403);
    }

    // The check: what it would add, each bad row's reason, nothing written.
    const check = await ok(await importing(csv, true, admin.cookie));
    assert.deepEqual(check, { dryRun: true, ...expected });
    assert.deepEqual(await imported(), []);
    const made = await db
      .select({ id: schema.supportContacts.id })
      .from(schema.supportContacts)
      .where(
        or(
          eq(schema.supportContacts.email, newEmail),
          eq(schema.supportContacts.email, visitorEmail),
          eq(schema.supportContacts.userId, customer.id),
        ),
      );
    assert.deepEqual(made, [{ id: visitorId }]);

    // A file that isn't the shape, or has too many rows, is refused.
    assert.match(
      await refused(
        await importing(
          "name,email\nAda,ada@example.com\n",
          true,
          admin.cookie,
        ),
        400,
      ),
      /conversation, time, from, customer_email, words/,
    );
    assert.equal(
      (await importing(csvOf([header]), true, admin.cookie)).status,
      400,
    );
    const many = csvOf([
      header,
      ...Array.from({ length: supportImportLimits.rows + 1 }, (_, n) => [
        `M-${n}`,
        "2018-03-01T09:00:00Z",
        "customer",
        `m-${suffix}@example.com`,
        "",
        "",
        "Hi",
        "",
      ]),
    ]);
    // Over the app's usual 1 MB, so this is the import's own limit.
    assert.ok(JSON.stringify({ csv: many }).length > 1024 * 1024);
    await refused(await importing(many, true, admin.cookie), 413);

    // The import: the same counts, written.
    const startedAt = Date.now();
    const done = await ok(await importing(csv, false, admin.cookie));
    assert.deepEqual(done, { dryRun: false, ...expected });
    assert.equal((await imported()).length, 4);

    // A: the account's contact, made now; its rows in time order;
    // resolved at its last row.
    const [accountContact] = await db
      .select()
      .from(schema.supportContacts)
      .where(eq(schema.supportContacts.userId, customer.id));
    assert.ok(accountContact);
    assert.equal(accountContact.email, customer.email);
    const first = await conversationOf(a, customer.email);
    assert.equal(first.contactId, accountContact.id);
    assert.equal(first.status, "resolved");
    assert.equal(first.surface, "site");
    assert.equal(first.subject, "Can I pay yearly?");
    assert.equal(first.assigneeId, null);
    assert.equal(first.createdAt.getTime(), at("2018-03-01T09:00:00Z"));
    assert.equal(first.lastMessageAt.getTime(), at("2018-03-01T09:10:00Z"));
    assert.equal(first.lastCustomerAt?.getTime(), at("2018-03-01T09:10:00Z"));
    assert.equal(first.lastTeamAt?.getTime(), at("2018-03-01T09:05:00Z"));
    assert.equal(first.resolvedAt?.getTime(), at("2018-03-01T09:10:00Z"));
    assert.equal(first.awaitingSince, null);
    assert.equal(first.snoozedUntil, null);
    for (const sent of [first.emailedAt, first.pushedAt]) {
      assert.ok(sent);
      assert.ok(sent.getTime() >= startedAt - 1000);
    }
    const said = await messagesOf(first.id);
    assert.deepEqual(
      said.map((message) => [
        message.kind,
        message.authorId,
        message.createdAt.toISOString(),
      ]),
      [
        ["customer", null, "2018-03-01T09:00:00.000Z"],
        ["team", admin.id, "2018-03-01T09:05:00.000Z"],
        ["note", ben.id, "2018-03-01T09:06:00.000Z"],
        ["customer", null, "2018-03-01T09:10:00.000Z"],
      ],
    );
    assert.equal(said[3]?.body, 'Thanks, "great", done.\nBye');

    // B: never the visitor's contact, whose address is only what they
    // typed: a contact of its own, which nobody's cookie holds, so B
    // stays open (the visitor's open one isn't this person's).
    const second = await conversationOf(b, visitorEmail);
    assert.notEqual(second.contactId, visitorId);
    const [madeForB] = await db
      .select()
      .from(schema.supportContacts)
      .where(eq(schema.supportContacts.id, second.contactId));
    assert.equal(madeForB?.email, visitorEmail);
    assert.equal(madeForB?.userId, null);
    assert.equal(second.status, "open");
    assert.equal(second.resolvedAt, null);

    // C and D: one new contact, with its name; C, the latest, keeps the
    // file's status (waiting, from its last row with one) and D is
    // resolved.
    const fresh = await db
      .select()
      .from(schema.supportContacts)
      .where(eq(schema.supportContacts.email, newEmail));
    assert.equal(fresh.length, 1);
    assert.equal(fresh[0]?.name, "Nia New");
    assert.equal(fresh[0]?.userId, null);
    const third = await conversationOf(c, newEmail);
    assert.equal(third.contactId, fresh[0]?.id);
    assert.equal(third.status, "waiting");
    assert.equal(third.resolvedAt, null);
    assert.equal(third.awaitingSince, null);
    // A note isn't a message to the customer: the team's reply is last.
    assert.equal(third.lastMessageAt.getTime(), at("2018-03-04T12:30:00Z"));
    assert.deepEqual(
      (await messagesOf(third.id)).map((message) => [
        message.kind,
        message.authorId,
      ]),
      [
        ["customer", null],
        ["team", admin.id],
        ["note", admin.id],
      ],
    );
    const fourth = await conversationOf(d, newEmail);
    assert.equal(fourth.contactId, fresh[0]?.id);
    assert.equal(fourth.status, "resolved");

    // Nothing from the bad rows' conversations.
    const leftOut = await db
      .select({ id: schema.supportContacts.id })
      .from(schema.supportContacts)
      .where(eq(schema.supportContacts.email, `e-${suffix}@example.com`));
    assert.deepEqual(leftOut, []);

    // The same file again adds nothing.
    const again = await ok(await importing(csv, false, admin.cookie));
    assert.deepEqual(again, {
      ...expected,
      dryRun: false,
      conversations: 0,
      messages: 0,
      contacts: { created: 0, matched: 0 },
      alreadyImported: 4,
      resolvedOneOpen: 0,
    });
    assert.equal((await imported()).length, 4);
    const recheck = await ok(await importing(csv, true, admin.cookie));
    assert.equal(recheck.alreadyImported, 4);
    assert.equal(recheck.conversations, 0);

    // A later file: the person an earlier import made is found by email,
    // and an account nobody confirmed isn't (a contact of its own).
    const e = `E-${suffix}`;
    const f = `F-${suffix}`;
    keys.push(
      supportImportKey(e, newEmail),
      supportImportKey(f, unconfirmedEmail),
    );
    const later = await ok(
      await importing(
        csvOf([
          header,
          [e, "2018-04-01T09:00:00Z", "customer", newEmail, "", "", "Hi", ""],
          [
            f,
            "2018-04-01T09:00:00Z",
            "customer",
            unconfirmedEmail,
            "",
            "",
            "Hi",
            "",
          ],
        ]),
        false,
        admin.cookie,
      ),
    );
    assert.deepEqual(later.contacts, { created: 1, matched: 1 });
    assert.equal((await conversationOf(e, newEmail)).contactId, fresh[0]?.id);
    const [madeForF] = await db
      .select()
      .from(schema.supportContacts)
      .where(
        eq(
          schema.supportContacts.id,
          (await conversationOf(f, unconfirmedEmail)).contactId,
        ),
      );
    assert.equal(madeForF?.userId, null);

    // Audited three times (the imports, not the checks), with counts only.
    const audited = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          eq(schema.auditLog.action, "support.imported"),
        ),
      )
      .orderBy(schema.auditLog.createdAt);
    assert.equal(audited.length, 3);
    assert.deepEqual(audited[0]?.details, {
      rows: 18,
      conversations: 4,
      messages: 9,
      contactsCreated: 2,
      contactsMatched: 1,
      alreadyImported: 0,
      resolvedOneOpen: 1,
      leftOut: 6,
      badRows: 8,
    });
    for (const entry of audited) {
      for (const value of Object.values(entry.details))
        assert.equal(typeof value, "number");
      assert.equal(entry.targetId, null);
      assert.equal(entry.targetLabel, null);
    }
  } finally {
    await realtime.close();
    const owned = users.length
      ? await db
          .select({ id: schema.supportContacts.id })
          .from(schema.supportContacts)
          .where(inArray(schema.supportContacts.userId, users))
      : [];
    const contactIds = [visitorId, ...owned.map((row) => row.id)];
    await db
      .delete(schema.supportConversations)
      .where(
        or(
          inArray(schema.supportConversations.contactId, contactIds),
          ...(keys.length
            ? [inArray(schema.supportConversations.importKey, keys)]
            : []),
        ),
      );
    await db
      .delete(schema.supportContacts)
      .where(
        or(
          inArray(schema.supportContacts.id, contactIds),
          inArray(schema.supportContacts.email, [
            newEmail,
            visitorEmail,
            unconfirmedEmail,
          ]),
        ),
      );
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
