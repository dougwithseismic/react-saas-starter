/*
 * Admin → Email → Templates (PRD 116, part B): a saved edit is what the
 * next email of its kind sends, a test send reaches the admin, Reset goes
 * back to the template in code, saving checks the kind's variables, the
 * demo login only reads, and every write is in the audit log. Resend is
 * stubbed: nothing leaves the machine.
 */
import assert from "node:assert/strict";
import test from "node:test";
import type {
  EmailTemplateDetail,
  EmailTemplateDraft,
  EmailTemplateSummary,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createEmailSender } from "../../src/modules/auth/email.js";
import { setTemplateEdits } from "../../src/modules/email/edits.js";
import { stubResend } from "../fixtures/email.js";

const kind = "toolResult";

const draft = (subject: string, link = "{{url}}"): EmailTemplateDraft => ({
  subject,
  preview: "Your {{title}} is ready",
  content: {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text: "Here's {{title}}, {{name}}." }],
      },
      {
        type: "button",
        attrs: { href: link },
        content: [{ type: "text", text: "See it" }],
      },
    ],
  },
});

test("an admin edits an email, tests it, and resets it", {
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
    RESEND_API_KEY: "re_emailtemplatestest",
    RESEND_WEBHOOK_SECRET: "whsec_emailtemplatestest",
    EMAIL_FROM: "Acme <hello@mail.acme.test>",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const resend = stubResend();
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];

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
    return { cookie, email };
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
  const send = createEmailSender(env);
  const toVisitor = (email: string) =>
    send({
      kind,
      email,
      url: "http://localhost:4300/tools/roi?result=abc",
      name: "Sam",
      title: "your ROI estimate",
    });
  const sentTo = (email: string) =>
    resend.sent.filter((m) => m.to.includes(email));

  try {
    const admin = await account("templates-admin", "admin");
    const viewer = await account("templates-viewer", "viewer");
    const visitor = `visitor-${suffix}@example.com`;

    // Every kind is listed, on its template in code.
    const list = await call(admin.cookie, "GET", "");
    assert.equal(list.status, 200);
    const { templates } = (await list.json()) as {
      templates: EmailTemplateSummary[];
    };
    assert.equal(templates.length, 17);
    const start = (await (
      await call(admin.cookie, "GET", `/${kind}`)
    ).json()) as EmailTemplateDetail;
    assert.equal(start.edited, false);
    assert.match(start.default.html, /\{\{url\}\}/);
    assert.ok(start.sample.bytes > 0);
    assert.deepEqual(
      start.variables.filter((v) => v.required).map((v) => v.name),
      ["url"],
    );

    // A draft missing the link it needs, or using a variable it isn't
    // given, isn't saved.
    const missing = await call(
      admin.cookie,
      "PUT",
      `/${kind}`,
      draft("Your result", "https://acme.test"),
    );
    assert.equal(missing.status, 400);
    assert.match((await missing.json()).error.message, /\{\{url\}\}/);
    const unknown = await call(
      admin.cookie,
      "PUT",
      `/${kind}`,
      draft("For {{organizationName}}"),
    );
    assert.equal(unknown.status, 400);

    // A preview shows the draft with sample values and saves nothing.
    const preview = await call(
      admin.cookie,
      "POST",
      `/${kind}/preview`,
      draft("Results from {{siteName}}"),
    );
    assert.equal(preview.status, 200);
    assert.equal((await preview.json()).subject, "Results from Acme");

    // The demo login reads but can't change anything.
    assert.equal((await call(viewer.cookie, "GET", `/${kind}`)).status, 200);
    assert.equal(
      (await call(viewer.cookie, "PUT", `/${kind}`, draft("Nope"))).status,
      403,
    );

    // Saved, it's what the next email of the kind sends.
    const saved = await call(
      admin.cookie,
      "PUT",
      `/${kind}`,
      draft("{{title}} from {{siteName}}"),
    );
    assert.equal(saved.status, 200);
    const edited = (await saved.json()) as EmailTemplateDetail;
    assert.equal(edited.edited, true);
    assert.equal(edited.version, 1);
    assert.equal(edited.updatedBy, "templates-admin");
    assert.equal(edited.current?.subject, "{{title}} from {{siteName}}");
    await toVisitor(visitor);
    const [sent] = sentTo(visitor);
    assert.equal(sent?.subject, "your ROI estimate from Acme");
    assert.match(
      String(sent?.html),
      /Here&#x27;s your ROI estimate, Sam\.|Here's your ROI estimate, Sam\./,
    );
    assert.ok(String(sent?.html).includes("/tools/roi?result=abc"));

    // A test send reaches the admin: the draft given, or what sends now.
    const tested = await call(admin.cookie, "POST", `/${kind}/test`, {
      draft: draft("Draft: {{title}}"),
    });
    assert.equal(tested.status, 200);
    assert.deepEqual(await tested.json(), { to: admin.email });
    assert.match(String(sentTo(admin.email).at(-1)?.subject), /^Draft: /);
    // A draft Save would refuse isn't sent either.
    const sentBefore = sentTo(admin.email).length;
    const refused = await call(admin.cookie, "POST", `/${kind}/test`, {
      draft: draft("Draft: {{title}}", "https://acme.test"),
    });
    assert.equal(refused.status, 400);
    assert.equal(sentTo(admin.email).length, sentBefore);
    const current = await call(admin.cookie, "POST", `/${kind}/test`);
    assert.equal(current.status, 200);
    assert.match(String(sentTo(admin.email).at(-1)?.subject), / from Acme$/);

    // Reset goes back to the template in code, kept in the history.
    const reset = await call(admin.cookie, "POST", `/${kind}/reset`);
    assert.equal(reset.status, 200);
    const after = (await reset.json()) as EmailTemplateDetail;
    assert.equal(after.edited, false);
    assert.equal(after.current, null);
    assert.deepEqual(
      after.versions.map((v) => [v.version, v.reset]),
      [
        [2, true],
        [1, false],
      ],
    );
    // Each version's words load on their own; a Reset's are the template in code.
    const one = await call(admin.cookie, "GET", `/${kind}/versions/1`);
    assert.equal(one.status, 200);
    const words = (await one.json()) as {
      edit: EmailTemplateDraft | null;
    };
    assert.equal(words.edit?.subject, "{{title}} from {{siteName}}");
    const two = await call(admin.cookie, "GET", `/${kind}/versions/2`);
    assert.deepEqual(await two.json(), { version: 2, edit: null });
    const none = await call(admin.cookie, "GET", `/${kind}/versions/9`);
    assert.equal(none.status, 404);
    await toVisitor(visitor);
    assert.equal(
      sentTo(visitor).at(-1)?.subject,
      "Your result: your ROI estimate",
    );

    // A failing lookup sends the template in code rather than nothing.
    setTemplateEdits(async () => {
      throw new Error("database down");
    });
    await toVisitor(visitor);
    assert.equal(sentTo(visitor).length, 3);

    // Every write is in the audit log, by kind.
    const logged = await db
      .select({
        action: schema.auditLog.action,
        target: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(inArray(schema.auditLog.actorEmail, [admin.email]));
    const actions = logged
      .filter((row) => row.target === kind)
      .map((row) => row.action)
      .sort();
    assert.deepEqual(actions, [
      "email.template_reset",
      "email.template_saved",
      "email.template_test_sent",
      "email.template_test_sent",
    ]);
  } finally {
    setTemplateEdits(null);
    resend.restore();
    await db
      .delete(schema.emailTemplates)
      .where(inArray(schema.emailTemplates.authorId, users));
    await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
