/*
 * Every email's history (PRD 146, part C): one admin's saves a few minutes
 * apart are one version, someone else's save starts another, a publish
 * seals; unchanged saves add nothing; a version draws its copy; Restore
 * writes it back into the draft as a new version; a campaign's and a saved
 * template's saves land under their own keys; an email that isn't there
 * is a 404.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type AccountEmailDesign,
  type EmailTree,
  type EmailVersion,
  type EmailVersionList,
  emailKey,
  emailTreeBuilder,
  emailTreeRoot,
  newEmailNode,
} from "@repo/contracts";
import { asc, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { noAccountDraft } from "../../src/modules/email/account-designs.js";
import { setTemplateEdits } from "../../src/modules/email/edits.js";

// A kind no other test publishes.
const kind = "invitation";
const accountKey = emailKey("account", kind);

/** The design with a text block of these words at the end of its first section. */
function withText(tree: EmailTree, text: string): EmailTree {
  const copy = structuredClone(tree);
  const section = copy[emailTreeRoot]?.nodes[0];
  assert.ok(section);
  const id = `t${crypto.randomUUID().replaceAll("-", "").slice(0, 8)}`;
  copy[id] = newEmailNode("EmailText", section, { text });
  copy[section]?.nodes.push(id);
  return copy;
}

/** A broadcast's design, its heading naming it. */
function broadcast(words: string): EmailTree {
  const { tree, add, footer } = emailTreeBuilder();
  const band = add("EmailSection", emailTreeRoot);
  add("EmailHeading", band, { text: words, level: "h1" });
  add("EmailText", band, { text: "Read the notes." });
  add("EmailButton", band, { label: "See the plans", href: "/pricing" });
  footer({ text: "From the team." });
  return tree;
}

test("email history: coalesced saves, sealed publishes, drawn versions, restore, and every kind of email", {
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
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const templateIds: string[] = [];
  const keys = new Set<string>([accountKey]);
  const clean = async () => {
    await db
      .delete(schema.emailAccountDrafts)
      .where(eq(schema.emailAccountDrafts.kind, kind));
    await db
      .delete(schema.emailVersions)
      .where(inArray(schema.emailVersions.email, [...keys]));
    await db
      .delete(schema.emailTemplates)
      .where(eq(schema.emailTemplates.kind, kind));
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
    app.request(`/api${path}`, {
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
  const designPath = `/admin/email/templates/${kind}/design`;
  const draftOf = async (cookie: string) =>
    (await ok<AccountEmailDesign>(await call(cookie, "GET", designPath))).draft;
  const save = async (cookie: string, design: EmailTree, base: string) =>
    (
      await ok<{ updatedAt: string }>(
        await call(cookie, "PUT", designPath, { design, baseUpdatedAt: base }),
      )
    ).updatedAt;
  const history = async (cookie: string, key: string) =>
    ok<EmailVersionList>(
      await call(cookie, "GET", `/admin/emails/${key}/versions`),
    );
  const sealed = async (key: string) =>
    (
      await db
        .select({
          number: schema.emailVersions.number,
          sealed: schema.emailVersions.sealed,
        })
        .from(schema.emailVersions)
        .where(eq(schema.emailVersions.email, key))
        .orderBy(asc(schema.emailVersions.number))
    ).map((row) => [row.number, row.sealed]);

  try {
    await clean();
    const ada = await account("history-ada", "admin");
    const lin = await account("history-lin", "admin");
    const viewer = await account("history-viewer", "viewer");

    /* One admin's saves are one version -------------------------------- */

    assert.deepEqual((await history(ada.cookie, accountKey)).versions, []);
    const start = await draftOf(ada.cookie);
    assert.equal(start.updatedAt, noAccountDraft);
    const first = withText(start.design, `First words ${suffix}`);
    let at = await save(ada.cookie, first, start.updatedAt);
    const firstAgain = withText(first, `More words ${suffix}`);
    at = await save(ada.cookie, firstAgain, at);
    let list = await history(ada.cookie, accountKey);
    assert.equal(list.keep, 100);
    assert.deepEqual(
      list.versions.map((v) => [v.number, v.event, v.author?.name]),
      [[1, "saved", "history-ada"]],
    );
    assert.equal(list.versions[0]?.changes.first, true);
    assert.equal(list.versions[0]?.summary, "First saved copy");
    const v1 = list.versions[0]?.id as string;
    // The coalesced version holds the newest save.
    const one = await ok<EmailVersion>(
      await call(
        ada.cookie,
        "GET",
        `/admin/emails/${accountKey}/versions/${v1}`,
      ),
    );
    assert.deepEqual(one.snapshot.design, firstAgain);
    assert.ok(one.html.includes(`More words ${suffix}`), "its copy, drawn");
    assert.ok(one.html.includes("<html") || one.html.includes("<!DOCTYPE"));

    /* Someone else's save starts another; theirs coalesce too ---------- */

    const lins = withText(firstAgain, `Lin's words ${suffix}`);
    at = await save(lin.cookie, lins, at);
    at = await save(lin.cookie, withText(lins, `And more ${suffix}`), at);
    list = await history(lin.cookie, accountKey);
    assert.deepEqual(
      list.versions.map((v) => [v.number, v.event, v.author?.name]),
      [
        [2, "saved", "history-lin"],
        [1, "saved", "history-ada"],
      ],
    );
    assert.ok(!list.versions[0]?.changes.first);
    assert.match(list.versions[0]?.summary ?? "", /block/);
    assert.deepEqual(await sealed(accountKey), [
      [1, true],
      [2, false],
    ]);

    /* A save that changes nothing adds nothing ------------------------- */

    const current = await draftOf(ada.cookie);
    at = await save(ada.cookie, current.design, current.updatedAt);
    assert.equal((await history(ada.cookie, accountKey)).versions.length, 2);

    /* Publish seals, and is a version of its own ----------------------- */

    const published = await ok<AccountEmailDesign>(
      await call(ada.cookie, "POST", `${designPath}/publish`),
    );
    assert.equal(published.live, "design");
    list = await history(ada.cookie, accountKey);
    assert.deepEqual(
      list.versions.map((v) => [v.number, v.event]),
      [
        [3, "published"],
        [2, "saved"],
        [1, "saved"],
      ],
    );
    assert.deepEqual(await sealed(accountKey), [
      [1, true],
      [2, true],
      [3, true],
    ]);
    // A save after it starts a new version, even by the same admin.
    at = await save(
      ada.cookie,
      withText(current.design, `After ${suffix}`),
      noAccountDraft,
    );
    list = await history(ada.cookie, accountKey);
    assert.deepEqual(
      list.versions.map((v) => [v.number, v.event]).slice(0, 2),
      [
        [4, "saved"],
        [3, "published"],
      ],
    );

    /* The demo login reads the history but can't restore --------------- */

    // The team by their initials, as on a page's history (PRD 114).
    const forViewer = await history(viewer.cookie, accountKey);
    assert.equal(forViewer.versions.length, 4);
    assert.deepEqual(
      [...new Set(forViewer.versions.map((version) => version.author?.name))],
      ["H."],
    );
    const viewerVersion = await call(
      viewer.cookie,
      "GET",
      `/admin/emails/${accountKey}/versions/${v1}`,
    );
    assert.equal(viewerVersion.status, 200);
    const viewerBody = await viewerVersion.text();
    assert.ok(!viewerBody.includes("history-ada"), viewerBody.slice(0, 300));
    assert.equal(
      (
        await call(
          viewer.cookie,
          "POST",
          `/admin/emails/${accountKey}/versions/${v1}/restore`,
        )
      ).status,
      403,
    );

    /* Restore writes the version back into the draft ------------------- */

    const restored = await ok<{ updatedAt: string }>(
      await call(
        ada.cookie,
        "POST",
        `/admin/emails/${accountKey}/versions/${v1}/restore`,
      ),
    );
    assert.notEqual(restored.updatedAt, at);
    const back = await ok<AccountEmailDesign>(
      await call(ada.cookie, "GET", designPath),
    );
    assert.deepEqual(back.draft.design, firstAgain);
    assert.equal(back.draft.updatedAt, restored.updatedAt);
    assert.equal(back.live, "design", "a restore never sends by itself");
    assert.equal(back.changed, true);
    list = await history(ada.cookie, accountKey);
    assert.deepEqual(
      list.versions.map((v) => [v.number, v.event]).slice(0, 2),
      [
        [5, "restored"],
        [4, "saved"],
      ],
    );
    assert.deepEqual((await sealed(accountKey)).at(-1), [5, true]);
    // The next save after a restore starts its own version.
    await save(ada.cookie, withText(firstAgain, "Edited"), restored.updatedAt);
    list = await history(ada.cookie, accountKey);
    assert.deepEqual(
      list.versions[0] && [list.versions[0].number, list.versions[0].event],
      [6, "saved"],
    );

    /* A campaign's saves are its email's history ----------------------- */

    const campaign = await ok<{ id: string; updatedAt: string; kind: string }>(
      await call(ada.cookie, "POST", "/admin/newsletter/campaigns", {
        title: `History campaign ${suffix}`,
        start: {
          subject: `Spring ${suffix}`,
          preheader: "",
          body: "",
          design: broadcast(`Spring ${suffix}`),
        },
      }),
      201,
    );
    assert.equal(campaign.kind, "campaign");
    const postKey = emailKey("post", campaign.id);
    keys.add(postKey);
    const changedCampaign = broadcast(`Summer ${suffix}`);
    const savedCampaign = await ok<{ updatedAt: string }>(
      await call(ada.cookie, "PUT", `/admin/newsletter/posts/${campaign.id}`, {
        baseUpdatedAt: campaign.updatedAt,
        design: changedCampaign,
        subject: `Summer ${suffix}`,
      }),
    );
    await ok(
      await call(ada.cookie, "PUT", `/admin/newsletter/posts/${campaign.id}`, {
        baseUpdatedAt: savedCampaign.updatedAt,
        preheader: "Twenty percent off",
      }),
    );
    const campaignHistory = await history(ada.cookie, postKey);
    assert.deepEqual(
      campaignHistory.versions.map((v) => [v.number, v.event]),
      [[1, "saved"]],
    );
    const campaignVersion = await ok<EmailVersion>(
      await call(
        ada.cookie,
        "GET",
        `/admin/emails/${postKey}/versions/${campaignHistory.versions[0]?.id}`,
      ),
    );
    assert.deepEqual(campaignVersion.snapshot.design, changedCampaign);
    assert.equal(campaignVersion.snapshot.subject, `Summer ${suffix}`);
    assert.equal(campaignVersion.snapshot.preheader, "Twenty percent off");
    assert.ok(campaignVersion.html.includes(`Summer ${suffix}`));
    // The email as it is, by its key.
    const asItIs = await ok<{ key: string; name: string; readOnly: unknown }>(
      await call(ada.cookie, "GET", `/admin/emails/${postKey}`),
    );
    assert.equal(asItIs.key, postKey);
    assert.equal(asItIs.name, `History campaign ${suffix}`);
    assert.equal(asItIs.readOnly, null);
    // As the editor has it: published but never emailed still changes;
    // scheduled doesn't.
    const readOnlyAs = async (status: "published" | "scheduled") => {
      await db
        .update(schema.newsletterPosts)
        .set({ status })
        .where(eq(schema.newsletterPosts.id, campaign.id));
      return (
        await ok<{ readOnly: string | null }>(
          await call(ada.cookie, "GET", `/admin/emails/${postKey}`),
        )
      ).readOnly;
    };
    assert.equal(await readOnlyAs("published"), null);
    assert.match((await readOnlyAs("scheduled")) ?? "", /scheduled/);
    await db
      .update(schema.newsletterPosts)
      .set({ status: "draft" })
      .where(eq(schema.newsletterPosts.id, campaign.id));

    /* A saved template's saves are its history ------------------------- */

    const template = await ok<{
      id: string;
      name: string;
      subject: string;
      preheader: string;
      body: string;
    }>(
      await call(ada.cookie, "POST", "/admin/email/library", {
        name: `History template ${suffix}`,
        subject: `Template ${suffix}`,
        preheader: "",
        body: "",
        design: broadcast(`Template ${suffix}`),
      }),
      201,
    );
    templateIds.push(template.id);
    const templateKey = emailKey("template", template.id);
    keys.add(templateKey);
    const changedTemplate = broadcast(`Template changed ${suffix}`);
    await ok(
      await call(ada.cookie, "PUT", `/admin/email/library/${template.id}`, {
        name: template.name,
        subject: template.subject,
        preheader: template.preheader,
        body: template.body,
        design: changedTemplate,
      }),
    );
    const templateHistory = await history(ada.cookie, templateKey);
    assert.deepEqual(
      templateHistory.versions.map((v) => [v.number, v.event]),
      [[1, "saved"]],
    );
    const templateVersion = await ok<EmailVersion>(
      await call(
        ada.cookie,
        "GET",
        `/admin/emails/${templateKey}/versions/${templateHistory.versions[0]?.id}`,
      ),
    );
    assert.deepEqual(templateVersion.snapshot.design, changedTemplate);
    assert.ok(templateVersion.html.includes(`Template changed ${suffix}`));

    /* An email that isn't there, or a version of another one ----------- */

    for (const missing of [
      "account:nothing",
      `post:missing-${suffix}`,
      `template:missing-${suffix}`,
      `automation:missing-${suffix}:step`,
    ]) {
      assert.equal(
        (await call(ada.cookie, "GET", `/admin/emails/${missing}/versions`))
          .status,
        404,
        missing,
      );
      assert.equal(
        (await call(ada.cookie, "GET", `/admin/emails/${missing}`)).status,
        404,
        missing,
      );
    }
    assert.equal(
      (
        await call(
          ada.cookie,
          "GET",
          `/admin/emails/${templateKey}/versions/${v1}`,
        )
      ).status,
      404,
      "a version of another email",
    );
    assert.equal(
      (
        await call(
          ada.cookie,
          "POST",
          `/admin/emails/${templateKey}/versions/${v1}/restore`,
        )
      ).status,
      404,
      "restoring a version of another email",
    );
    assert.equal(
      (await call(ada.cookie, "GET", "/admin/emails/not-a-key/versions"))
        .status,
      400,
    );

    /* The restore is in the audit log, by key -------------------------- */

    const logged = await db
      .select({
        action: schema.auditLog.action,
        targetType: schema.auditLog.targetType,
        target: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorEmail, ada.email));
    assert.deepEqual(
      logged
        .filter((row) => row.action === "email.version_restored")
        .map((row) => [row.targetType, row.target]),
      [["email", accountKey]],
    );
  } finally {
    setTemplateEdits(null);
    await clean();
    await db
      .delete(schema.newsletterPosts)
      .where(like(schema.newsletterPosts.title, `%${suffix}%`));
    if (templateIds.length)
      await db
        .delete(schema.emailSavedTemplates)
        .where(inArray(schema.emailSavedTemplates.id, templateIds));
    await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
