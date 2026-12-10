/*
 * Account mail on the canvas (PRD 146, part C): an account email opens as
 * blocks with its action link's button locked, the editor's saves go to a
 * draft (a save on an older draft is a 409), Publish refuses a design
 * without the parts its email needs and otherwise makes the design what
 * the next email of its kind sends, a test reaches the admin, Discard and
 * Reset go back, a message kind needs its message block, the demo login
 * only reads and draws, and every write is in the audit log. Resend is
 * stubbed: nothing leaves the machine.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type AccountEmailDesign,
  calendarLinks,
  type EmailTree,
  type EmailTreeNode,
  emailKey,
  newEmailNode,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createEmailSender } from "../../src/modules/auth/email.js";
import { noAccountDraft } from "../../src/modules/email/account-designs.js";
import { setTemplateEdits } from "../../src/modules/email/edits.js";
import { stubResend } from "../fixtures/email.js";

// Kinds no other test publishes, so a design left here can't leak.
const linkKind = "resetPassword";
const messageKind = "formNotification";
const kinds = [linkKind, messageKind];

/** The block of a design that matches, with its id. */
function find(
  tree: EmailTree,
  matches: (node: EmailTreeNode) => boolean,
): [string, EmailTreeNode] {
  const found = Object.entries(tree).find(([, node]) => matches(node));
  assert.ok(found, "the design has the block");
  return found;
}
const slotOf = (node: EmailTreeNode) =>
  (node.custom as { slot?: unknown } | undefined)?.slot;

/** The design without one block. */
function without(tree: EmailTree, id: string): EmailTree {
  const copy = structuredClone(tree);
  const node = copy[id];
  assert.ok(node?.parent);
  const parent = copy[node.parent];
  assert.ok(parent);
  parent.nodes = parent.nodes.filter((each) => each !== id);
  delete copy[id];
  return copy;
}

/** The design with a text block of these words at the end of its first section. */
function withText(tree: EmailTree, text: string): EmailTree {
  const copy = structuredClone(tree);
  const section = copy.ROOT?.nodes[0];
  assert.ok(section);
  const id = `t${crypto.randomUUID().replaceAll("-", "").slice(0, 8)}`;
  copy[id] = newEmailNode("EmailText", section, { text });
  copy[section]?.nodes.push(id);
  return copy;
}

test("account mail on the canvas: drafts, publish, the next send, test, discard and reset", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    APP_NAME: "Acme",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    RESEND_API_KEY: "re_accountdesigntest",
    RESEND_WEBHOOK_SECRET: "whsec_accountdesigntest",
    EMAIL_FROM: "Acme <hello@mail.acme.test>",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const resend = stubResend();
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  // This file's own rows only: the database may be shared.
  const clean = async () => {
    await db
      .delete(schema.emailAccountDrafts)
      .where(inArray(schema.emailAccountDrafts.kind, kinds));
    await db.delete(schema.emailVersions).where(
      inArray(
        schema.emailVersions.email,
        kinds.map((kind) => emailKey("account", kind)),
      ),
    );
    await db
      .delete(schema.emailTemplates)
      .where(inArray(schema.emailTemplates.kind, kinds));
  };

  async function account(name: string, role: "admin" | "viewer") {
    const email = `${name}-${suffix}@example.com`;
    const response = await auth.api.signUpEmail({
      body: { email, name, password: "correct-horse-battery-staple" },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, result.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, email, id: result.user.id as string };
  }
  const call = (cookie: string, method: string, path: string, body?: unknown) =>
    app.request(`/api/admin/email/templates${path}`, {
      method,
      headers: {
        cookie,
        origin: env.APP_ORIGIN,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  const send = createEmailSender(env);
  const sentTo = (email: string) =>
    resend.sent.filter((m) => m.to.includes(email));

  try {
    await clean();
    const admin = await account("design-admin", "admin");
    const viewer = await account("design-viewer", "viewer");
    const visitor = `visitor-${suffix}@example.com`;
    const path = `/${linkKind}/design`;

    /* The canvas opens on what sends now ------------------------------- */

    const opened = await ok<AccountEmailDesign>(
      await call(admin.cookie, "GET", path),
    );
    assert.equal(opened.kind, linkKind);
    assert.equal(opened.label, "Reset password");
    assert.equal(opened.live, "code");
    assert.equal(opened.changed, false);
    assert.equal(opened.publishedAt, null);
    assert.equal(opened.draft.updatedAt, noAccountDraft);
    assert.equal(opened.draft.updatedAt, new Date(0).toISOString());
    assert.ok(opened.draft.subject.length > 0);
    const [buttonId, button] = find(
      opened.draft.design,
      (node) => node.type.resolvedName === "EmailButton",
    );
    assert.equal(slotOf(button), "url", "the action link's button is locked");
    assert.equal((button.props as { href: string }).href, "{{url}}");
    assert.ok(
      opened.variables.some((each) => each.name === "url" && each.required),
    );
    assert.ok(opened.sample.values.url?.startsWith("http://localhost:4300"));

    // A message the server writes as blocks comes with them, so the
    // message block draws "How was it?" and a ticket's QR code as sent.
    // Reading makes no draft, so other kinds are safe to open here.
    const followUp = await ok<AccountEmailDesign>(
      await call(admin.cookie, "GET", "/eventFollowUp/design"),
    );
    const scores = followUp.sample.message.blocks?.find(
      (block) => block.type === "choices",
    );
    assert.ok(scores?.type === "choices", "the scores are a row of choices");
    assert.deepEqual(
      scores.options.map((option) => option.label),
      ["1", "2", "3", "4", "5"],
    );
    assert.ok(
      scores.options[0]?.href.startsWith("http://localhost:4300/feedback/"),
    );
    const ticket = await ok<AccountEmailDesign>(
      await call(admin.cookie, "GET", "/ticket/design"),
    );
    // The sample ticket isn't there, so its QR code comes inline, made as
    // a ticket's is: a GIF that loads on the canvas.
    const qr = ticket.sample.message.blocks?.find(
      (block) => block.type === "image",
    );
    assert.ok(qr?.type === "image", "the ticket's QR code is an image");
    assert.ok(qr.src.startsWith("data:image/gif;base64,"), qr.src.slice(0, 60));
    assert.match(
      Buffer.from(qr.src.split(",")[1] ?? "", "base64")
        .subarray(0, 6)
        .toString("latin1"),
      /^GIF8[79]a$/,
    );
    // A preview draws the email as it's sent, with the code's address.
    const drawnTicket = await ok<{ html: string }>(
      await call(admin.cookie, "POST", "/ticket/design/preview", {
        design: ticket.draft.design,
        subject: ticket.draft.subject,
        preheader: ticket.draft.preheader,
      }),
    );
    assert.ok(drawnTicket.html.includes("/api/tickets/abc.def/qr.gif"));
    assert.ok(!drawnTicket.html.includes("data:image/gif"));
    // An event's fields (PRD 155, part E): the made-up event's, or those of
    // the event the canvas previews with; a name that isn't one is blank.
    const fielded = {
      design: withText(
        ticket.draft.design,
        "On {{event.date}} at {{event.venue}}{{event.nope}}.",
      ),
      subject: "{{event.title}}",
      preheader: "",
    };
    const sampled = await ok<{ subject: string; html: string }>(
      await call(admin.cookie, "POST", "/ticket/design/preview", fielded),
    );
    assert.equal(sampled.subject, "Founders' breakfast");
    assert.match(sampled.html, /On Thu, 14 Jan 2027 at The Old Library\./);
    const chosen = await ok<{ subject: string; html: string }>(
      await call(admin.cookie, "POST", "/ticket/design/preview", {
        ...fielded,
        fields: {
          "event.title": "Demo night",
          "event.date": "Fri 1 Jan 2027",
          "event.venue": "The Hall",
        },
      }),
    );
    assert.equal(chosen.subject, "Demo night");
    assert.match(chosen.html, /On Fri 1 Jan 2027 at The Hall\./);
    assert.doesNotMatch(chosen.html, /\{\{/);
    // Values as long as an event's can be: a 20,000-character description
    // in Cyrillic, and its Google Calendar link, whose 1,500-character
    // excerpt percent-encodes to six characters a letter. A preview and a
    // test take them; the subject they fill stays one line of 300.
    const description = "Три коротких доклада, потом вопросы. "
      .repeat(600)
      .slice(0, 20_000);
    const googleCalendar = calendarLinks({
      id: "e-long",
      title: "Вечер основателей",
      description,
      startsAt: "2027-01-14T18:00:00.000Z",
      endsAt: "2027-01-14T21:00:00.000Z",
      location: "Москва, Тверская улица, 12",
      url: "http://localhost:4300/events/founders",
    }).google;
    // Past the 5,000 a value was capped at.
    assert.ok(googleCalendar.length > 5_000, `${googleCalendar.length}`);
    const longFields = {
      "event.description": description,
      "event.googleCalendar": googleCalendar,
    };
    const longDrawn = await ok<{ subject: string; html: string }>(
      await call(admin.cookie, "POST", "/ticket/design/preview", {
        design: withText(
          ticket.draft.design,
          "[Add it to Google Calendar]({{event.googleCalendar}})",
        ),
        subject: "{{event.description}}\n",
        preheader: "",
        fields: longFields,
      }),
    );
    assert.equal(longDrawn.subject, description.slice(0, 300));
    assert.ok(longDrawn.html.includes("calendar.google.com/calendar/render"));
    const longTest = await call(admin.cookie, "POST", "/ticket/design/test", {
      fields: longFields,
    });
    assert.equal(longTest.status, 200, await longTest.clone().text());

    /* Saves go to the draft; an older draft's save is a clash ---------- */

    const marker = `Ahoy ${suffix}`;
    const designed = withText(opened.draft.design, marker);
    const saved = await ok<{ updatedAt: string }>(
      await call(admin.cookie, "PUT", path, {
        design: designed,
        subject: `Reset for {{name}} at {{siteName}} ${suffix}`,
        baseUpdatedAt: opened.draft.updatedAt,
      }),
    );
    assert.notEqual(saved.updatedAt, noAccountDraft);
    const stale = await call(admin.cookie, "PUT", path, {
      design: opened.draft.design,
      baseUpdatedAt: opened.draft.updatedAt,
    });
    assert.equal(stale.status, 409);
    assert.match((await stale.json()).error.message, /changed elsewhere/);
    const reread = await ok<AccountEmailDesign>(
      await call(admin.cookie, "GET", path),
    );
    assert.equal(reread.changed, true);
    assert.equal(reread.live, "code", "nothing sends from a draft");
    assert.equal(reread.draft.updatedAt, saved.updatedAt);
    assert.deepEqual(reread.draft.design, designed);
    // The preheader alone changes; the rest is kept.
    const preheaderOnly = await ok<{ updatedAt: string }>(
      await call(admin.cookie, "PUT", path, {
        preheader: "Pick a new one",
        baseUpdatedAt: saved.updatedAt,
      }),
    );
    const kept = await ok<AccountEmailDesign>(
      await call(admin.cookie, "GET", path),
    );
    assert.equal(kept.draft.preheader, "Pick a new one");
    assert.equal(
      kept.draft.subject,
      `Reset for {{name}} at {{siteName}} ${suffix}`,
    );
    assert.deepEqual(kept.draft.design, designed);

    /* The demo login reads and draws, but never writes ------------------ */

    assert.equal((await call(viewer.cookie, "GET", path)).status, 200);
    const drawn = await ok<{ subject: string; html: string; bytes: number }>(
      await call(viewer.cookie, "POST", `${path}/preview`, {
        design: designed,
        subject: "Reset at {{siteName}}",
        preheader: "",
      }),
    );
    assert.equal(drawn.subject, "Reset at Acme");
    assert.ok(drawn.html.includes(marker));
    assert.ok(drawn.bytes > 0);
    for (const [method, where, body] of [
      [
        "PUT",
        path,
        { design: designed, baseUpdatedAt: preheaderOnly.updatedAt },
      ],
      ["POST", `${path}/publish`, undefined],
      ["POST", `${path}/discard`, undefined],
      ["POST", `${path}/reset`, undefined],
      ["POST", `${path}/test`, undefined],
    ] as const)
      assert.equal(
        (await call(viewer.cookie, method, where, body)).status,
        403,
        `${method} ${where} as a viewer`,
      );

    /* A test send reaches the admin, from the draft --------------------- */

    const tested = await call(admin.cookie, "POST", `${path}/test`);
    assert.equal(tested.status, 200, await tested.clone().text());
    assert.deepEqual(await tested.json(), { to: admin.email });
    const test1 = sentTo(admin.email).at(-1);
    assert.equal(test1?.subject, `Reset for Sam at Acme ${suffix}`);
    assert.ok(String(test1?.html).includes(marker));

    /* Publish refuses a design without its action link ----------------- */

    const noButton = without(designed, buttonId);
    const broken = await ok<{ updatedAt: string }>(
      await call(admin.cookie, "PUT", path, {
        design: noButton,
        baseUpdatedAt: preheaderOnly.updatedAt,
      }),
    );
    const refused = await call(admin.cookie, "POST", `${path}/publish`);
    assert.equal(refused.status, 400);
    assert.match((await refused.json()).error.message, /\{\{url\}\}/);
    // Nor is it sent as a test.
    const before = sentTo(admin.email).length;
    assert.equal(
      (await call(admin.cookie, "POST", `${path}/test`)).status,
      400,
    );
    assert.equal(sentTo(admin.email).length, before);
    // A value its subject names that it isn't given holds it too: reset
    // mail has no event, so `{{event.title}}` would arrive blank.
    const blankSubject = await ok<{ updatedAt: string }>(
      await call(admin.cookie, "PUT", path, {
        design: designed,
        subject: "Reset {{event.title}}",
        baseUpdatedAt: broken.updatedAt,
      }),
    );
    const refusedSubject = await call(admin.cookie, "POST", `${path}/publish`);
    assert.equal(refusedSubject.status, 400);
    assert.equal(
      (await refusedSubject.json()).error.message,
      "The subject: {{event.title}} isn't one of this email's values, so it would arrive blank. It can use {{name}}, {{url}}, {{siteName}}.",
    );

    /* With it, the design is what sends -------------------------------- */

    await ok(
      await call(admin.cookie, "PUT", path, {
        design: designed,
        subject: `Reset for {{name}} at {{siteName}} ${suffix}`,
        baseUpdatedAt: blankSubject.updatedAt,
      }),
    );
    const published = await ok<AccountEmailDesign>(
      await call(admin.cookie, "POST", `${path}/publish`),
    );
    assert.equal(published.live, "design");
    assert.equal(published.changed, false);
    assert.equal(published.publishedBy, "design-admin");
    // The demo login reads who published it by their initials (PRD 114).
    const viewerRead = await ok<AccountEmailDesign>(
      await call(viewer.cookie, "GET", path),
    );
    assert.equal(viewerRead.publishedBy, "D.");
    // The old words API can't write over the design now live (it would
    // save a version without it).
    const overWords = await call(admin.cookie, "PUT", `/${linkKind}`, {
      subject: "Words over the design",
      preview: "",
      content: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Hi {{name}}." }],
          },
          {
            type: "button",
            attrs: { href: "{{url}}" },
            content: [{ type: "text", text: "Reset" }],
          },
        ],
      },
    });
    assert.equal(overWords.status, 409, await overWords.clone().text());
    assert.ok(published.publishedAt);
    assert.equal(published.draft.updatedAt, noAccountDraft);
    assert.deepEqual(published.draft.design, designed);
    // Nothing left to publish.
    assert.equal(
      (await call(admin.cookie, "POST", `${path}/publish`)).status,
      400,
    );

    const resetLink = `http://localhost:4300/reset-password?token=tok-${suffix}`;
    await send({ kind: linkKind, email: visitor, url: resetLink, name: "Kim" });
    const sent = sentTo(visitor).at(-1);
    assert.equal(sent?.subject, `Reset for Kim at Acme ${suffix}`);
    assert.ok(String(sent?.html).includes(marker), "the design's words");
    assert.ok(
      String(sent?.html).includes(resetLink.replaceAll("&", "&amp;")),
      "the action link filled in",
    );
    assert.ok(!String(sent?.html).includes("{{url}}"));

    /* Discard drops a draft; Reset goes back to code -------------------- */

    await ok(
      await call(admin.cookie, "PUT", path, {
        design: withText(designed, "Second thoughts"),
        baseUpdatedAt: noAccountDraft,
      }),
    );
    const discarded = await ok<AccountEmailDesign>(
      await call(admin.cookie, "POST", `${path}/discard`),
    );
    assert.equal(discarded.changed, false);
    assert.equal(discarded.live, "design");
    assert.deepEqual(discarded.draft.design, designed);
    const reset = await ok<AccountEmailDesign>(
      await call(admin.cookie, "POST", `${path}/reset`),
    );
    assert.equal(reset.live, "code");
    assert.equal(reset.changed, false);
    assert.ok(
      !JSON.stringify(reset.draft.design).includes(marker),
      "the design is gone",
    );
    await send({ kind: linkKind, email: visitor, url: resetLink, name: "Kim" });
    assert.ok(!String(sentTo(visitor).at(-1)?.html).includes(marker));

    /* A message kind needs its message block ---------------------------- */

    const messagePath = `/${messageKind}/design`;
    const message = await ok<AccountEmailDesign>(
      await call(admin.cookie, "GET", messagePath),
    );
    const [messageId, messageBlock] = find(
      message.draft.design,
      (node) => node.type.resolvedName === "EmailMessage",
    );
    assert.equal(slotOf(messageBlock), "body");
    const noMessage = await ok<{ updatedAt: string }>(
      await call(admin.cookie, "PUT", messagePath, {
        design: without(message.draft.design, messageId),
        baseUpdatedAt: noAccountDraft,
      }),
    );
    const noBody = await call(admin.cookie, "POST", `${messagePath}/publish`);
    assert.equal(noBody.status, 400);
    assert.match((await noBody.json()).error.message, /message block/);
    const messageMarker = `Form words ${suffix}`;
    await ok(
      await call(admin.cookie, "PUT", messagePath, {
        design: withText(message.draft.design, messageMarker),
        baseUpdatedAt: noMessage.updatedAt,
      }),
    );
    const messagePublished = await ok<AccountEmailDesign>(
      await call(admin.cookie, "POST", `${messagePath}/publish`),
    );
    assert.equal(messagePublished.live, "design");
    await send({
      kind: messageKind,
      email: visitor,
      url: "http://localhost:4300/admin/forms",
      name: "",
      subject: "New answers",
      body: `The answers ${suffix}`,
    });
    const notified = String(sentTo(visitor).at(-1)?.html);
    assert.ok(notified.includes(messageMarker), "the design's words");
    assert.ok(notified.includes(`The answers ${suffix}`), "the message");

    /* Every write is in the audit log, by kind ------------------------- */

    const logged = await db
      .select({
        action: schema.auditLog.action,
        target: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(inArray(schema.auditLog.actorEmail, [admin.email]));
    assert.deepEqual(
      logged
        .filter((row) => row.target === linkKind)
        .map((row) => row.action)
        .sort(),
      [
        "email.account_draft_discarded",
        "email.account_draft_saved",
        "email.account_draft_saved",
        "email.account_draft_saved",
        "email.account_draft_saved",
        "email.account_draft_saved",
        "email.account_draft_saved",
        "email.account_published",
        "email.account_reset",
        "email.account_test_sent",
      ],
    );
    assert.deepEqual(
      logged
        .filter((row) => row.target === messageKind)
        .map((row) => row.action)
        .sort(),
      [
        "email.account_draft_saved",
        "email.account_draft_saved",
        "email.account_published",
      ],
    );
    const byViewer = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(inArray(schema.auditLog.actorEmail, [viewer.email]));
    assert.deepEqual(
      byViewer.filter((row) => row.action.startsWith("email.")),
      [],
      "a viewer's refused writes and drawn previews aren't logged",
    );
  } finally {
    setTemplateEdits(null);
    resend.restore();
    await clean();
    await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
