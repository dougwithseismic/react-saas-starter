/*
 * Emails on the canvas for agents (PRD 146, part C): an agent reads an
 * account email's blocks, adds, changes and removes them in its draft
 * (never what sends), can't remove the action link's button or the footer
 * or change the button's link, is refused a change made from an older
 * copy, checks the email and sends itself a test; a Markdown post has no
 * blocks to change; the demo login reads but never writes. Resend is
 * stubbed: nothing leaves the machine.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { type AccountEmailDesign, emailKey } from "@repo/contracts";
import { createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { noAccountDraft } from "../../src/modules/email/account-designs.js";
import { setTemplateEdits } from "../../src/modules/email/edits.js";
import { stubResend } from "../fixtures/email.js";

// A kind no other test writes a draft of.
const kind = "paywallLink";
const key = emailKey("account", kind);
const writers = [
  "insert_email_block",
  "update_email_block",
  "remove_email_block",
  "send_email_test",
];

type Block = {
  id: string;
  type: string;
  parent: string | null;
  children: string[];
  props: Record<string, unknown>;
  locked: string | null;
};
type Design = {
  email: { key: string; updatedAt: string; readOnly: string | null };
  blocks: Block[] | null;
  problems: { level: string; message: string }[];
};
type Saved = { updatedAt: string; problems: unknown[]; message: string };

test("agents design emails: blocks in the draft, locks, conflicts, checks and tests", {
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
    RESEND_API_KEY: "re_emaildesigntools",
    RESEND_WEBHOOK_SECRET: "whsec_emaildesigntools",
    EMAIL_FROM: "Acme <hello@mail.acme.test>",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const resend = stubResend();
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const clean = async () => {
    await db
      .delete(schema.emailAccountDrafts)
      .where(eq(schema.emailAccountDrafts.kind, kind));
    await db
      .delete(schema.emailVersions)
      .where(eq(schema.emailVersions.email, key));
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, writers));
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
  const call = (method: string, path: string, cookie: string, body?: unknown) =>
    app.request(path, {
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
  const tool = async (cookie: string, name: string, input: unknown) => {
    const response = await call("POST", `/api/agent/tools/${name}`, cookie, {
      input,
    });
    return {
      status: response.status,
      body: (await response.json()) as {
        result?: unknown;
        error?: { code: string; message: string };
      },
    };
  };
  async function done<T>(
    cookie: string,
    name: string,
    input: unknown,
  ): Promise<T> {
    const answer = await tool(cookie, name, input);
    assert.equal(answer.status, 200, `${name}: ${JSON.stringify(answer.body)}`);
    return answer.body.result as T;
  }
  async function refused(
    cookie: string,
    name: string,
    input: unknown,
    status: number,
    code: string,
    message?: RegExp,
  ) {
    const answer = await tool(cookie, name, input);
    assert.equal(
      answer.status,
      status,
      `${name}: ${JSON.stringify(answer.body)}`,
    );
    assert.equal(answer.body.error?.code, code);
    if (message) assert.match(answer.body.error?.message ?? "", message);
  }

  try {
    await clean();
    const admin = await account("tools-admin", "admin");
    const viewer = await account("tools-viewer", "viewer");

    /* Reading --------------------------------------------------------- */

    const listed = await done<{ emails: { key: string; kind: string }[] }>(
      admin.cookie,
      "list_emails",
      {},
    );
    assert.ok(
      listed.emails.some((each) => each.key === key && each.kind === "account"),
    );
    const read = await done<Design>(admin.cookie, "get_email_design", { key });
    assert.equal(read.email.key, key);
    assert.equal(read.email.updatedAt, noAccountDraft);
    assert.equal(read.email.readOnly, null);
    assert.ok(read.blocks);
    const blocks = read.blocks;
    const button = blocks.find(
      (block) => block.type === "EmailButton" && block.props.href === "{{url}}",
    );
    assert.ok(button?.locked, "the action link's button stays");
    assert.match(button.locked, /action link/);
    const footer = blocks.find((block) => block.type === "EmailFooter");
    assert.ok(footer?.locked, "the footer stays");
    const section = blocks.find((block) => block.type === "EmailSection");
    assert.ok(section);
    assert.equal(
      read.problems.filter((problem) => problem.level === "error").length,
      0,
    );
    // The demo login reads too.
    const viewerRead = await done<Design>(viewer.cookie, "get_email_design", {
      key,
    });
    assert.equal(viewerRead.blocks?.length, blocks.length);

    /* Writes are off until an admin turns them on ---------------------- */

    assert.equal(
      (
        await tool(admin.cookie, "insert_email_block", {
          key,
          updatedAt: read.email.updatedAt,
          parent: section.id,
          type: "EmailText",
        })
      ).status,
      404,
    );
    for (const name of writers)
      await ok(
        await call("PATCH", `/api/admin/agent-tools/${name}`, admin.cookie, {
          mode: "on",
        }),
      );

    /* Adding, changing and removing a block ---------------------------- */

    const inserted = await done<Saved & { id: string }>(
      admin.cookie,
      "insert_email_block",
      {
        key,
        updatedAt: read.email.updatedAt,
        parent: section.id,
        type: "EmailText",
        index: 0,
        props: { text: `Agent words ${suffix}` },
      },
    );
    assert.match(inserted.message, /draft/);
    assert.notEqual(inserted.updatedAt, noAccountDraft);
    let design = await done<Design>(admin.cookie, "get_email_design", { key });
    assert.equal(design.email.updatedAt, inserted.updatedAt);
    const added = design.blocks?.find((block) => block.id === inserted.id);
    assert.equal(added?.type, "EmailText");
    assert.equal(added?.parent, section.id);
    assert.equal(added?.props.text, `Agent words ${suffix}`);
    assert.equal(
      design.blocks?.find((block) => block.id === section.id)?.children[0],
      inserted.id,
      "at the index given",
    );
    // It goes to the draft: nothing sends from it until a person publishes.
    const draft = await ok<AccountEmailDesign>(
      await call(
        "GET",
        `/api/admin/email/templates/${kind}/design`,
        admin.cookie,
      ),
    );
    assert.equal(draft.changed, true);
    assert.equal(draft.live, "code");
    assert.ok(
      JSON.stringify(draft.draft.design).includes(`Agent words ${suffix}`),
    );

    const updated = await done<Saved>(admin.cookie, "update_email_block", {
      key,
      updatedAt: inserted.updatedAt,
      nodeId: inserted.id,
      props: { text: `Changed words ${suffix}` },
      subject: `Your link to {{title}} ${suffix}`,
    });
    design = await done<Design>(admin.cookie, "get_email_design", { key });
    assert.equal(
      design.blocks?.find((block) => block.id === inserted.id)?.props.text,
      `Changed words ${suffix}`,
    );
    let at = updated.updatedAt;

    /* A change from an older copy is refused --------------------------- */

    await refused(
      admin.cookie,
      "update_email_block",
      {
        key,
        updatedAt: inserted.updatedAt,
        nodeId: inserted.id,
        props: { text: "From an older copy" },
      },
      409,
      "CONFLICT",
    );
    await refused(
      admin.cookie,
      "insert_email_block",
      {
        key,
        updatedAt: noAccountDraft,
        parent: section.id,
        type: "EmailDivider",
      },
      409,
      "CONFLICT",
    );

    /* What stays ------------------------------------------------------- */

    await refused(
      admin.cookie,
      "remove_email_block",
      { key, updatedAt: at, nodeId: button.id },
      400,
      "INVALID_INPUT",
      /action link/,
    );
    await refused(
      admin.cookie,
      "remove_email_block",
      { key, updatedAt: at, nodeId: footer.id },
      400,
      "INVALID_INPUT",
      /footer/,
    );
    // Nor the section around the button.
    await refused(
      admin.cookie,
      "remove_email_block",
      { key, updatedAt: at, nodeId: section.id },
      400,
      "INVALID_INPUT",
      /holds a block that stays/,
    );
    await refused(
      admin.cookie,
      "update_email_block",
      {
        key,
        updatedAt: at,
        nodeId: button.id,
        props: { href: "https://elsewhere.example.com" },
      },
      400,
      "INVALID_INPUT",
      /action link/,
    );
    // Its words can change.
    at = (
      await done<Saved>(admin.cookie, "update_email_block", {
        key,
        updatedAt: at,
        nodeId: button.id,
        props: { label: "Read it now" },
      })
    ).updatedAt;
    design = await done<Design>(admin.cookie, "get_email_design", { key });
    const relabelled = design.blocks?.find((block) => block.id === button.id);
    assert.equal(relabelled?.props.label, "Read it now");
    assert.equal(relabelled?.props.href, "{{url}}");
    assert.ok(relabelled?.locked);
    // Only sections go in the email itself, and never a second message.
    await refused(
      admin.cookie,
      "insert_email_block",
      { key, updatedAt: at, parent: "ROOT", type: "EmailText" },
      400,
      "INVALID_INPUT",
    );
    await refused(
      admin.cookie,
      "insert_email_block",
      { key, updatedAt: at, parent: section.id, type: "EmailMessage" },
      400,
      "INVALID_INPUT",
    );

    /* Checks ------------------------------------------------------------ */

    const clean1 = await done<{ ok: boolean; problems: unknown[] }>(
      admin.cookie,
      "check_email",
      { key },
    );
    assert.equal(clean1.ok, true, JSON.stringify(clean1.problems));
    // A button that goes nowhere stops it.
    const nowhere = await done<Saved & { id: string }>(
      admin.cookie,
      "insert_email_block",
      {
        key,
        updatedAt: at,
        parent: section.id,
        type: "EmailButton",
        props: { label: "Nowhere", href: "" },
      },
    );
    assert.ok(nowhere.problems.length > 0, "the save says what's wrong");
    const checked = await done<{
      ok: boolean;
      problems: { level: string; message: string }[];
    }>(admin.cookie, "check_email", { key });
    assert.equal(checked.ok, false);
    assert.ok(
      checked.problems.some(
        (problem) =>
          problem.level === "error" && /Nowhere.*no link/.test(problem.message),
      ),
    );
    // Nor is it sent as a test while it's wrong.
    const sentBefore = resend.sent.length;
    await refused(admin.cookie, "send_email_test", { key }, 400, "TOOL_ERROR");
    assert.equal(resend.sent.length, sentBefore);
    at = (
      await done<Saved>(admin.cookie, "remove_email_block", {
        key,
        updatedAt: nowhere.updatedAt,
        nodeId: nowhere.id,
      })
    ).updatedAt;
    design = await done<Design>(admin.cookie, "get_email_design", { key });
    assert.ok(!design.blocks?.some((block) => block.id === nowhere.id));
    assert.equal(
      (await done<{ ok: boolean }>(admin.cookie, "check_email", { key })).ok,
      true,
    );

    /* A test send ------------------------------------------------------- */

    const sent = await done<{ sentTo: string[] }>(
      admin.cookie,
      "send_email_test",
      { key },
    );
    assert.deepEqual(sent.sentTo, [admin.email]);
    const mail = resend.sent.at(-1);
    assert.deepEqual(mail?.to, [admin.email]);
    assert.ok(String(mail?.html).includes(`Changed words ${suffix}`));
    assert.match(String(mail?.subject), new RegExp(`${suffix}$`));

    /* A post written in Markdown has no blocks to change --------------- */

    const post = await ok<{ id: string; updatedAt: string }>(
      await call("POST", "/api/admin/newsletter/posts", admin.cookie, {
        title: `Markdown post ${suffix}`,
      }),
      201,
    );
    const postKey = emailKey("post", post.id);
    const postDesign = await done<Design>(admin.cookie, "get_email_design", {
      key: postKey,
    });
    assert.equal(postDesign.blocks, null);
    await refused(
      admin.cookie,
      "insert_email_block",
      {
        key: postKey,
        updatedAt: post.updatedAt,
        parent: "ROOT",
        type: "EmailSection",
      },
      400,
      "INVALID_INPUT",
      /Markdown/,
    );
    await refused(
      admin.cookie,
      "get_email_design",
      { key: `post:missing-${suffix}` },
      404,
      "NOT_FOUND",
    );

    /* The demo login reads, never writes -------------------------------- */

    for (const [name, input] of [
      [
        "insert_email_block",
        { key, updatedAt: at, parent: section.id, type: "EmailDivider" },
      ],
      ["update_email_block", { key, updatedAt: at, subject: "Nope" }],
      ["remove_email_block", { key, updatedAt: at, nodeId: inserted.id }],
      ["send_email_test", { key }],
    ] as const)
      await refused(viewer.cookie, name, input, 403, "FORBIDDEN");
    assert.equal(
      (await done<{ ok: boolean }>(viewer.cookie, "check_email", { key })).ok,
      true,
    );

    /* The agent's saves are the email's history ------------------------ */

    const history = await ok<{
      versions: { event: string; author: { id: string } | null }[];
    }>(await call("GET", `/api/admin/emails/${key}/versions`, admin.cookie));
    assert.ok(history.versions.length >= 1);
    assert.ok(
      history.versions.every(
        (version) =>
          version.event === "saved" && version.author?.id === admin.id,
      ),
    );
  } finally {
    setTemplateEdits(null);
    resend.restore();
    await clean();
    await db
      .delete(schema.newsletterPosts)
      .where(like(schema.newsletterPosts.title, `%${suffix}%`));
    await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
