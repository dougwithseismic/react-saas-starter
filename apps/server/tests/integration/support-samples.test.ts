/*
 * The sample support conversation (PRD 140, part B2), on a database of its
 * own, since it's added only once and the audit log that says so can't be
 * cleaned up: the site patch's dry run and its line, the add (Open,
 * unread for the team, the reply and the note by the first admin), the
 * read-only demo reading it whole, nobody emailed, and a second run adding
 * nothing.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { isSampleConversation, templateSupport } from "@repo/contracts";
import { createDatabase, eq, schema } from "@repo/db";
import { fullView, privacyFor } from "../../src/lib/demo-privacy.js";
import { runSitePatch } from "../../src/modules/pages/template-patch.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";
import {
  describeSupportSample,
  installSupportSample,
} from "../../src/modules/support/samples.js";
import { createSupport } from "../../src/modules/support/service.js";
import { emptyDatabases } from "./databases.js";

test("the sample support conversation: added once, open, read whole by the demo, and never emailed", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabases([`support_samples_${suffix}`]);
  if (!made) return t.skip("the test database's user can't create databases");
  const url = made.urls[0] as string;
  const { db, pool } = createDatabase(url);
  const realtime = createRealtime(db, { url });
  const emailed: unknown[] = [];
  const support = createSupport(db, {
    realtime,
    origin: "http://localhost:4300",
    emailReady: true,
    sendEmail: async (message) => {
      emailed.push(message);
    },
  });
  const { conversation, contact } = templateSupport;
  // The site patch's support step as site-patch.ts runs it.
  const patch = async (apply: boolean) =>
    (
      await runSitePatch(db, {
        apply,
        template: [],
        support: async (tx, options) =>
          describeSupportSample(
            await installSupportSample(tx, options),
            options.apply,
          ),
      })
    ).support;

  try {
    // The template is on the site, so the patch reaches its samples.
    await db.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorId: `admin_${suffix}`,
      actorEmail: "admin@example.test",
      action: "page.template_installed",
    });
    const admin = {
      id: `admin_${suffix}`,
      name: `Ada ${suffix}`,
      email: `admin-${suffix}@example.com`,
      role: "admin",
      emailVerified: true,
    };
    await db.insert(schema.user).values(admin);

    const subject = "Hi! Do you answer here, or should I email you?";
    assert.equal(
      await patch(false),
      `Support: adds a sample conversation to the inbox, "${subject}", labelled Sample data and still open.`,
    );
    assert.equal(
      (await db.select().from(schema.supportConversations)).length,
      0,
    );

    assert.equal(
      await patch(true),
      `Support: added a sample conversation to the inbox, "${subject}", labelled Sample data and still open.`,
    );
    const [added] = await db
      .select()
      .from(schema.supportConversations)
      .where(eq(schema.supportConversations.id, conversation.id));
    assert.equal(added?.status, "open");
    assert.equal(added?.contactId, contact.id);
    assert.ok(isSampleConversation(added?.id));
    const [audited] = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "support.sample_added"));
    assert.equal(audited?.actorId, "site-patch");
    assert.equal(audited?.targetId, conversation.id);

    // In Open, unassigned, unread by the team.
    const inbox = await support.inbox({ status: "open" }, admin.id, fullView);
    const [row] = inbox.conversations;
    assert.equal(row?.id, conversation.id);
    assert.equal(row?.subject, subject);
    assert.equal(row?.unread, true);
    assert.equal(row?.assignee, null);
    assert.equal(row?.customer.name, contact.name);
    const opened = await support.conversation(conversation.id, fullView);
    assert.deepEqual(
      opened.messages.map((message) => [
        message.kind,
        message.author?.id ?? null,
      ]),
      [
        ["customer", null],
        ["team", admin.id],
        ["note", admin.id],
        ["customer", null],
      ],
    );

    // The demo reads the made-up conversation whole.
    const demo = privacyFor({ id: `viewer_${suffix}`, role: "viewer" });
    const shown = await support.conversation(conversation.id, demo);
    assert.equal(shown.conversation.subject, subject);
    assert.equal(shown.conversation.customer.name, contact.name);
    assert.equal(shown.conversation.customer.email, contact.email);
    assert.deepEqual(
      shown.messages.map((message) => message.body),
      templateSupport.messages.map((message) => message.body),
    );

    // The visitor read the reply: nobody is emailed.
    assert.equal(
      await support.emailUnread(new Date(Date.now() + 3_600_000)),
      0,
    );
    assert.equal(emailed.length, 0);
    // Nor when the team practises a reply on it: its visitor is made up.
    await support.reply(
      conversation.id,
      admin.id,
      { body: "Yes, attach it here.", kind: "team" },
      fullView,
    );
    assert.equal(
      await support.emailUnread(new Date(Date.now() + 3_600_000)),
      0,
    );
    assert.equal(emailed.length, 0);

    // Once: never again, whatever happened to it.
    await db
      .delete(schema.supportContacts)
      .where(eq(schema.supportContacts.id, contact.id));
    assert.equal(
      await patch(true),
      "Support: no sample conversation added, because it was added before.",
    );
    assert.equal(
      (await installSupportSample(db, { apply: false })).reason,
      "it was added before",
    );
    assert.equal(
      (await db.select().from(schema.supportConversations)).length,
      0,
    );
  } finally {
    await realtime.close();
    await pool.end();
    await made.drop();
  }
});
