/*
 * Admin → Emails and its Design (PRD 145, part A), against a database: the
 * design starts from the site's styles, a colour that fails contrast isn't
 * saved, a saved design is what the next email is drawn in (its postal
 * address the newsletter's too), Reset follows the site again; the list
 * has every email with a live render and a test to the admin, or says
 * email isn't set up; the demo login reads and previews only; and every
 * write is in the audit log. Resend is stubbed: nothing leaves the machine.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type EmailCatalogEntry,
  type EmailDesign,
  type EmailDesignState,
  emailKinds,
  type NewsletterEmailPreview,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createEmailSender } from "../../src/modules/auth/email.js";
import { setEmailDesign } from "../../src/modules/email/brand.js";
import { emailPreviewLimit } from "../../src/modules/email/preview-limit.js";
import { readSettings } from "../../src/modules/newsletter/service.js";
import { stubResend } from "../fixtures/email.js";

const base = {
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  APP_NAME: "Acme",
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
};

test("an admin designs every email, previews them and tests them", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const env = readEnvironment({
    ...base,
    RESEND_API_KEY: "re_emaildesigntest",
    RESEND_WEBHOOK_SECRET: "whsec_emaildesigntest",
    EMAIL_FROM: "Acme <hello@mail.acme.test>",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const resend = stubResend();
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  // The same database with no email provider at all.
  const bare = createApp(db, auth, readEnvironment(base));
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const [settingsBefore] = await db
    .select()
    .from(schema.newsletterSettings)
    .where(eq(schema.newsletterSettings.id, "newsletter"));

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
    return { cookie, email, name };
  }
  const call = (
    cookie: string,
    method: string,
    path: string,
    body?: unknown,
    on = app,
  ) =>
    on.request(`/api/admin${path}`, {
      method,
      headers: {
        cookie,
        origin: env.APP_ORIGIN,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const sentTo = (email: string) =>
    resend.sent.filter((m) => m.to.includes(email));

  try {
    const admin = await account("design-admin", "admin");
    const viewer = await account("design-viewer", "viewer");

    // It starts from the site's styles, and the demo login reads it.
    const start = await call(admin.cookie, "GET", "/email/design");
    assert.equal(start.status, 200);
    const state = (await start.json()) as EmailDesignState;
    assert.equal(state.saved, false);
    assert.deepEqual(state.design, {
      ...state.fromSite,
      footer: { ...state.fromSite.footer },
    });
    assert.equal(
      (await call(viewer.cookie, "GET", "/email/design")).status,
      200,
    );

    const design: EmailDesign = {
      ...state.design,
      logo: { src: "/media/acme-logo.png", width: 120 },
      colors: {
        accent: "#0b6e4f",
        background: "#f3efe6",
        card: "#fffdf8",
        text: "#1f1a14",
      },
      button: "pill",
      footer: {
        postalAddress: `9 Test Lane ${suffix}`,
        socials: [{ network: "github", url: "https://github.com/acme" }],
      },
    };

    // Text that fails contrast isn't saved, and says why.
    const pale = await call(admin.cookie, "PUT", "/email/design", {
      ...design,
      colors: { ...design.colors, text: "#cccccc" },
    });
    assert.equal(pale.status, 400);
    assert.match(
      ((await pale.json()) as { error: { message: string } }).error.message,
      /Text on the card is .*4\.5:1/,
    );
    // The demo login can't save.
    assert.equal(
      (await call(viewer.cookie, "PUT", "/email/design", design)).status,
      403,
    );

    // An unsaved design is drawn on any email; the demo login may look.
    const preview = await call(viewer.cookie, "POST", "/email/design/preview", {
      design: { ...design, colors: { ...design.colors, accent: "#7a1fa2" } },
      sample: "newsletter.post",
    });
    assert.equal(preview.status, 200);
    const drawn = (await preview.json()) as { html: string; bytes: number };
    assert.ok(drawn.html.includes("#7a1fa2"));
    assert.ok(drawn.html.includes("/media/acme-logo.png"));
    assert.ok(!drawn.html.includes("%%"));
    assert.ok(drawn.bytes > 0);

    // Saved, it's what the next email of every kind is drawn in.
    const saved = await call(admin.cookie, "PUT", "/email/design", design);
    assert.equal(saved.status, 200, await saved.clone().text());
    const after = (await saved.json()) as EmailDesignState;
    assert.equal(after.saved, true);
    assert.equal(after.updatedBy, admin.name);
    assert.equal(after.design.colors.accent, "#0b6e4f");
    const { settings } = await readSettings(db);
    assert.equal(settings.postalAddress, `9 Test Lane ${suffix}`);
    // A save without the address leaves the newsletter's as it is.
    const { postalAddress: _address, ...socialsOnly } = design.footer;
    const kept = await call(admin.cookie, "PUT", "/email/design", {
      ...design,
      footer: socialsOnly,
    });
    assert.equal(kept.status, 200, await kept.clone().text());
    assert.equal(
      ((await kept.json()) as EmailDesignState).design.footer.postalAddress,
      `9 Test Lane ${suffix}`,
    );
    assert.equal(
      (await readSettings(db)).settings.postalAddress,
      `9 Test Lane ${suffix}`,
    );

    const visitor = `visitor-${suffix}@example.com`;
    await createEmailSender(env)({
      kind: "magicLink",
      email: visitor,
      name: "Sam",
      url: "http://localhost:4300/api/auth/magic-link/verify?token=t",
    });
    const sent = sentTo(visitor).at(-1);
    assert.ok(sent);
    assert.ok(sent.html.includes("#0b6e4f"));
    assert.ok(sent.html.includes("http://localhost:4300/media/acme-logo.png"));
    assert.ok(sent.html.includes(`9 Test Lane ${suffix}`));
    assert.ok(sent.html.includes("https://github.com/acme"));
    assert.ok(sent.text.includes(`9 Test Lane ${suffix}`));

    // The list: every email by stream, each with who, what and whether.
    const listed = await call(viewer.cookie, "GET", "/email/catalog");
    assert.equal(listed.status, 200);
    const { emails } = (await listed.json()) as { emails: EmailCatalogEntry[] };
    assert.equal(emails.length, emailKinds.length + 6);
    assert.deepEqual(
      [...new Set(emails.map((email) => email.stream))],
      ["account", "newsletter", "automations", "reports"],
    );
    const byId = new Map(emails.map((email) => [email.id, email]));
    assert.equal(byId.get("account.magicLink")?.on, true);
    assert.equal(
      byId.get("account.magicLink")?.open.to,
      "/admin/email/templates/magicLink",
    );
    // No sending domain for the newsletter here: it says so.
    const newsletterPost = byId.get("newsletter.post");
    assert.equal(newsletterPost?.on, false);
    assert.match(newsletterPost?.status ?? "", /^Off: /);
    // A recipe that isn't on says that it isn't.
    assert.equal(byId.get("reports.weekly-report")?.on, false);

    // Each draws with sample values in the saved design.
    for (const id of [
      "account.resetPassword",
      "newsletter.welcome",
      "automations.email",
      "reports.site-audit",
      "reports.weekly-report",
      "reports.publish-notification",
    ]) {
      const drawnOne = await call(
        viewer.cookie,
        "GET",
        `/email/catalog/${id}/preview`,
      );
      assert.equal(drawnOne.status, 200, id);
      const { html } = (await drawnOne.json()) as { html: string };
      assert.ok(html.includes("/media/acme-logo.png"), `${id}: no logo`);
      assert.ok(!html.includes("%%"), `${id}: a slot left`);
    }
    // An account email's saved words show in its preview, as a test sends them.
    const reworded = await call(
      admin.cookie,
      "PUT",
      "/email/templates/resetPassword",
      {
        subject: "Your reset link",
        preview: "",
        content: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: `Reworded ${suffix}` }],
            },
            {
              type: "button",
              attrs: { href: "{{url}}" },
              content: [{ type: "text", text: "Choose a password" }],
            },
          ],
        },
      },
    );
    assert.equal(reworded.status, 200, await reworded.clone().text());
    const asSaved = (await (
      await call(
        viewer.cookie,
        "GET",
        "/email/catalog/account.resetPassword/preview",
      )
    ).json()) as { subject: string; html: string };
    assert.equal(asSaved.subject, "Your reset link");
    assert.ok(asSaved.html.includes(`Reworded ${suffix}`));
    assert.ok(asSaved.html.includes("/media/acme-logo.png"));
    const unknown = await call(
      admin.cookie,
      "GET",
      "/email/catalog/nope/preview",
    );
    assert.equal(unknown.status, 400);

    // A test goes to the admin alone; the demo login can't send one.
    const before = sentTo(admin.email).length;
    const tested = await call(
      admin.cookie,
      "POST",
      "/email/catalog/account.magicLink/test",
    );
    assert.equal(tested.status, 200, await tested.clone().text());
    assert.deepEqual(await tested.json(), { to: admin.email });
    assert.equal(sentTo(admin.email).length, before + 1);
    const report = await call(
      admin.cookie,
      "POST",
      "/email/catalog/reports.weekly-report/test",
    );
    assert.equal(report.status, 200, await report.clone().text());
    assert.equal(sentTo(admin.email).length, before + 2);
    assert.ok(sentTo(admin.email).at(-1)?.html.includes("#0b6e4f"));
    assert.equal(
      (
        await call(
          viewer.cookie,
          "POST",
          "/email/catalog/account.magicLink/test",
        )
      ).status,
      403,
    );
    // Where email isn't set up, the test says so instead of sending.
    const blocked = await call(
      admin.cookie,
      "POST",
      "/email/catalog/newsletter.post/test",
    );
    assert.equal(blocked.status, 409);
    assert.match(
      ((await blocked.json()) as { error: { message: string } }).error.message,
      /^Email isn't set up/,
    );
    const noProvider = await call(
      admin.cookie,
      "POST",
      "/email/catalog/account.magicLink/test",
      undefined,
      bare,
    );
    assert.equal(noProvider.status, 409);
    assert.match(
      ((await noProvider.json()) as { error: { message: string } }).error
        .message,
      /^Email isn't set up: add /,
    );
    const offList = (await (
      await call(admin.cookie, "GET", "/email/catalog", undefined, bare)
    ).json()) as { emails: EmailCatalogEntry[] };
    assert.equal(
      offList.emails.find((email) => email.id === "account.magicLink")?.on,
      false,
    );
    assert.equal(sentTo(admin.email).length, before + 2);

    // The post editor's email: the draft drawn in the brand, filled as a
    // test fills it, with no pixel.
    const draft: NewsletterEmailPreview = {
      post: {
        title: "Spring notes",
        subtitle: "",
        cover: null,
        body: "Hello [readers](/pricing).",
        paidBody: "Members only.",
        access: { rule: { paid: true }, paywall: null },
        preheader: "",
        authors: [],
        episode: null,
        poll: {
          question: "Which?",
          answers: [{ label: "This" }, { label: "That" }],
          multiple: false,
          closesAt: null,
          results: "voters",
        },
      },
      webPath: "/newsletter/spring-notes",
      copy: "free",
    };
    const editor = await call(
      viewer.cookie,
      "POST",
      "/newsletter/email-preview",
      draft,
    );
    assert.equal(editor.status, 200, await editor.clone().text());
    const { html: postHtml } = (await editor.json()) as { html: string };
    assert.ok(postHtml.includes("#0b6e4f"));
    assert.ok(postHtml.includes("Which?"));
    assert.ok(!postHtml.includes("Members only."));
    assert.ok(!postHtml.includes("%%"));
    assert.doesNotMatch(postHtml, /<img\b[^>]*\bsrc=""/);

    // Reset follows the site's styles again; the address stays.
    const reset = await call(admin.cookie, "POST", "/email/design/reset");
    assert.equal(reset.status, 200);
    const back = (await reset.json()) as EmailDesignState;
    assert.equal(back.saved, false);
    assert.equal(back.design.colors.accent, back.fromSite.colors.accent);
    assert.equal(back.design.footer.postalAddress, `9 Test Lane ${suffix}`);
    assert.equal(
      (await call(viewer.cookie, "POST", "/email/design/reset")).status,
      403,
    );

    // Every write is in the audit log; the previews aren't writes.
    const logged = await db
      .select({
        action: schema.auditLog.action,
        target: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(inArray(schema.auditLog.actorEmail, [admin.email, viewer.email]));
    assert.deepEqual(
      logged.map((row) => `${row.action}:${row.target ?? ""}`).sort(),
      [
        "email.design_reset:",
        "email.design_saved:",
        "email.design_saved:",
        "email.template_saved:resetPassword",
        "email.test_sent:account.magicLink",
        "email.test_sent:reports.weekly-report",
      ],
    );

    // Each preview is a render: so many a minute each, the demo login too.
    const busy = await account("design-busy", "viewer");
    let refused: Response | null = null;
    for (let at = 0; at <= emailPreviewLimit.limit && !refused; at += 1) {
      const drawnAgain = await call(
        busy.cookie,
        "POST",
        "/email/design/preview",
        {
          design,
        },
      );
      if (drawnAgain.status === 429) refused = drawnAgain;
      else assert.equal(drawnAgain.status, 200);
    }
    assert.ok(refused, "never refused");
    assert.ok(Number(refused.headers.get("retry-after")) > 0);
  } finally {
    setEmailDesign(null);
    resend.restore();
    await db.delete(schema.emailBrand);
    await db
      .delete(schema.emailTemplates)
      .where(inArray(schema.emailTemplates.authorId, users));
    if (settingsBefore)
      await db
        .update(schema.newsletterSettings)
        .set({ settings: settingsBefore.settings })
        .where(eq(schema.newsletterSettings.id, "newsletter"));
    else
      await db
        .delete(schema.newsletterSettings)
        .where(eq(schema.newsletterSettings.id, "newsletter"));
    await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
