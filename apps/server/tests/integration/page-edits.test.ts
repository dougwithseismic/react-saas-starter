/*
 * Agents' page edits (PRD 58) against a real database: propose_page_edit is
 * off until an admin turns it on, refuses keys, links and stale reads, and
 * never touches the draft. An admin accepts part of an edit (only those
 * fields change), declines the rest, and is told when the page changed
 * since the agent read it instead of having it overwritten.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

type Field = {
  key: string;
  before: string;
  text: string;
  current: string | null;
  status: string;
};
type Edit = {
  id: string;
  status: string;
  stale: boolean;
  baseUpdatedAt: string;
  fields: Field[];
};

test("agents propose page edits that admins accept field by field", {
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
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const pageIds: string[] = [];
  const tool = "propose_page_edit";

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function signUp(name: string, role: "admin" | "user") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `tests-${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    const signedUp = await response.json();
    users.push(signedUp.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, signedUp.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, signedUp.user.id));
    return { id: signedUp.user.id as string, cookie };
  }

  try {
    const admin = await signUp("admin", "admin");
    const member = await signUp("member", "user");
    const cookie = admin.cookie;
    const run = async (name: string, input: unknown) => {
      const reply = await call("POST", `/api/agent/tools/${name}`, cookie, {
        input,
      });
      return { status: reply.status, body: await reply.json() };
    };
    const setMode = (mode: string) =>
      call("PATCH", `/api/admin/agent-tools/${tool}`, cookie, { mode }).then(
        (reply) => ok(reply),
      );
    const getPage = (id: string) =>
      call("GET", `/api/admin/pages/${id}`, cookie).then((reply) => ok(reply));
    const edits = async (pageId: string) =>
      (
        await ok(
          await call("GET", `/api/admin/page-edits?pageId=${pageId}`, cookie),
        )
      ).edits as Edit[];
    const decide = (
      pageId: string,
      editId: string,
      decision: "accept" | "decline",
      body: unknown = {},
    ) =>
      call(
        "POST",
        `/api/admin/pages/${pageId}/edits/${editId}/${decision}`,
        cookie,
        body,
      );

    // A published page whose intro has a link in its text.
    const slug = `tests-${suffix}`;
    const created = await ok(
      await call("POST", "/api/admin/pages", cookie, {
        title: "Pricing",
        slug,
      }),
      201,
    );
    const pageId = created.id as string;
    pageIds.push(pageId);
    const content = structuredClone(created.content);
    content.intro.props.text = "Compare [the plans](/pricing) side by side.";
    await ok(
      await call("PATCH", `/api/admin/pages/${pageId}`, cookie, { content }),
    );
    await ok(await call("POST", `/api/admin/pages/${pageId}/publish`, cookie));

    // Reading gives the sections and the draft's updatedAt to send back.
    const read = await run("get_page_text", { path: `/${slug}` });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const before = await getPage(pageId);
    assert.equal(read.body.result.baseUpdatedAt, before.updatedAt);
    assert.match(read.body.result.instructions, /propose_page_edit/);
    const base = read.body.result.baseUpdatedAt as string;
    const proposal = (
      fields: { key: string; text: string }[],
      extra: Record<string, unknown> = {},
    ) => ({
      pageId,
      baseUpdatedAt: base,
      edits: [{ sectionId: "hero", fields }],
      note: "Mentions the new Team plan.",
      ...extra,
    });
    const threeFields = [
      { key: "heading:text", text: "Pricing for every team" },
      {
        key: "intro:text",
        text: "Compare [the plans](/pricing), Team included.",
      },
      { key: "cta:label", text: "Start a Team trial" },
    ];

    // Off until an admin turns it on.
    assert.equal((await run(tool, proposal(threeFields))).status, 404);
    await setMode("on");

    // Refused: keys that aren't text in the section, moved links, a missing
    // section, nothing changing, and a read that's out of date.
    const unknown = await run(
      tool,
      proposal([{ key: "cta:href", text: "/evil" }]),
    );
    assert.equal(unknown.status, 400);
    assert.match(unknown.body.error.message, /cta:href/);
    const relinked = await run(
      tool,
      proposal([{ key: "intro:text", text: "See [it](/elsewhere) now." }]),
    );
    assert.equal(relinked.status, 400);
    assert.match(relinked.body.error.message, /link addresses/);
    const absent = await run(tool, {
      ...proposal([]),
      edits: [{ sectionId: "nope", fields: [threeFields[0]] }],
    });
    assert.equal(absent.status, 404);
    const same = await run(
      tool,
      proposal([{ key: "heading:text", text: "Pricing" }]),
    );
    assert.equal(same.status, 400);
    assert.match(same.body.error.message, /change the text/);
    const old = await run(
      tool,
      proposal(threeFields, { baseUpdatedAt: "2020-01-01T00:00:00.000Z" }),
    );
    assert.equal(old.status, 409);
    assert.equal(old.body.error.code, "CONFLICT");
    assert.deepEqual(await edits(pageId), []);

    // A good call stores the edit; the draft stays as it was.
    const proposed = await run(tool, proposal(threeFields));
    assert.equal(proposed.status, 200, JSON.stringify(proposed.body));
    assert.equal(proposed.body.result.edit.status, "pending");
    assert.equal(proposed.body.result.editor, `/admin/pages/${pageId}/edit`);
    assert.match(proposed.body.result.message, /Proposed 3 changes/);
    const untouched = await getPage(pageId);
    assert.deepEqual(untouched.content, before.content);
    assert.equal(untouched.updatedAt, before.updatedAt);
    const visitors = await ok(
      await call("GET", `/api/pages?path=${encodeURIComponent(`/${slug}`)}`),
    );
    assert.equal(visitors.page.content.heading.props.text, "Pricing");

    // Admins see it with the old and new text; others can't.
    const [edit] = await edits(pageId);
    assert.ok(edit);
    assert.equal(edit.status, "pending");
    assert.equal(edit.stale, false);
    assert.deepEqual(
      edit.fields.map(({ key, before, current, status }) => ({
        key,
        before,
        current,
        status,
      })),
      [
        {
          key: "heading:text",
          before: "Pricing",
          current: "Pricing",
          status: "pending",
        },
        {
          key: "intro:text",
          before: "Compare [the plans](/pricing) side by side.",
          current: "Compare [the plans](/pricing) side by side.",
          status: "pending",
        },
        {
          key: "cta:label",
          before: untouched.content.cta.props.label,
          current: untouched.content.cta.props.label,
          status: "pending",
        },
      ],
    );
    assert.equal(
      (await call("GET", "/api/admin/page-edits", member.cookie)).status,
      403,
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/pages/${pageId}/edits/${edit.id}/accept`,
          member.cookie,
          {},
        )
      ).status,
      403,
    );
    // The sidebar's waiting count includes it.
    const overview = await ok(await call("GET", "/api/admin/overview", cookie));
    assert.ok(overview.pendingProposals >= 1);

    // Accepting part: only that field changes in the draft.
    const partly = await ok(
      await decide(pageId, edit.id, "accept", { keys: ["heading:text"] }),
    );
    assert.equal(partly.edit.status, "pending");
    assert.equal(
      partly.page.content.heading.props.text,
      "Pricing for every team",
    );
    // The rest of the draft is untouched.
    assert.deepEqual(
      { ...partly.page.content, heading: undefined },
      { ...untouched.content, heading: undefined },
    );
    // Fields still waiting were read against the draft as it is now.
    assert.equal(partly.edit.baseUpdatedAt, partly.page.updatedAt);
    assert.equal(partly.edit.stale, false);
    // Accepting a field twice, or on another page, is refused.
    assert.equal(
      (await decide(pageId, edit.id, "accept", { keys: ["heading:text"] }))
        .status,
      400,
    );
    assert.equal((await decide("other-page", edit.id, "accept")).status, 404);

    // Declining a field leaves the page alone.
    const declined = await ok(
      await decide(pageId, edit.id, "decline", { keys: ["cta:label"] }),
    );
    assert.equal(declined.page, null);
    assert.deepEqual(
      declined.edit.fields.map((field: Field) => field.status),
      ["accepted", "pending", "declined"],
    );
    assert.equal((await getPage(pageId)).updatedAt, partly.page.updatedAt);

    // Someone edits the page: accepting says so instead of overwriting.
    const retitled = await ok(
      await call("PATCH", `/api/admin/pages/${pageId}`, cookie, {
        title: "Pricing plans",
      }),
    );
    const [stale] = await edits(pageId);
    assert.equal(stale?.stale, true);
    const refused = await decide(pageId, edit.id, "accept");
    assert.equal(refused.status, 409);
    const refusal = await refused.json();
    assert.equal(refusal.error.code, "CONFLICT");
    assert.match(refusal.error.message, /changed since the agent read it/);
    const kept = await getPage(pageId);
    assert.equal(kept.updatedAt, retitled.updatedAt);
    assert.equal(
      kept.content.intro.props.text,
      "Compare [the plans](/pricing) side by side.",
    );
    // The admin goes ahead: the intro's text hadn't changed, so it applies.
    const forced = await ok(
      await decide(pageId, edit.id, "accept", { force: true }),
    );
    assert.equal(forced.edit.status, "partial");
    assert.equal(
      forced.page.content.intro.props.text,
      "Compare [the plans](/pricing), Team included.",
    );
    assert.equal(forced.page.title, "Pricing plans");
    // Decided edits can't be decided again.
    assert.equal((await decide(pageId, edit.id, "decline")).status, 409);

    // A field whose text changed is never overwritten, even when forced.
    const reread = await run("get_page_text", { pageId });
    const second = await run(tool, {
      ...proposal([{ key: "heading:text", text: "Plans for growing teams" }]),
      baseUpdatedAt: reread.body.result.baseUpdatedAt,
    });
    assert.equal(second.status, 200, JSON.stringify(second.body));
    const typed = structuredClone(forced.page.content);
    typed.heading.props.text = "Pricing that grows with you";
    await ok(
      await call("PATCH", `/api/admin/pages/${pageId}`, cookie, {
        content: typed,
      }),
    );
    const [changed] = await edits(pageId);
    assert.ok(changed);
    assert.equal(changed.fields[0]?.current, "Pricing that grows with you");
    const overwrite = await decide(pageId, changed.id, "accept", {
      force: true,
    });
    assert.equal(overwrite.status, 409);
    assert.match((await overwrite.json()).error.message, /changed since/);
    assert.equal(
      (await getPage(pageId)).content.heading.props.text,
      "Pricing that grows with you",
    );
    const dropped = await ok(await decide(pageId, changed.id, "decline"));
    assert.equal(dropped.edit.status, "declined");

    // A newer edit replaces one still waiting.
    const latest = await run("get_page_text", { pageId });
    const fresh = (text: string) =>
      run(tool, {
        ...proposal([{ key: "cta:label", text }]),
        baseUpdatedAt: latest.body.result.baseUpdatedAt,
      });
    assert.equal((await fresh("Try Team free")).status, 200);
    assert.equal((await fresh("Start with Team")).status, 200);
    const [newest, replaced] = await edits(pageId);
    assert.equal(newest?.status, "pending");
    assert.equal(newest?.fields[0]?.text, "Start with Team");
    assert.equal(replaced?.status, "replaced");

    // In Approval mode the call waits as a proposal; the edit is stored
    // only once an admin approves it, and still waits for review.
    await setMode("approval");
    const queued = await run(tool, {
      ...proposal([{ key: "cta:label", text: "Talk to us" }]),
      baseUpdatedAt: latest.body.result.baseUpdatedAt,
    });
    assert.equal(queued.status, 200, JSON.stringify(queued.body));
    assert.equal(queued.body.result.status, "pending");
    assert.equal((await edits(pageId))[0]?.fields[0]?.text, "Start with Team");
    const approved = await ok(
      await call(
        "POST",
        `/api/admin/agent-tools/proposals/${queued.body.result.proposalId}/approve`,
        cookie,
      ),
    );
    assert.equal(approved.status, "approved", JSON.stringify(approved));
    const [waiting] = await edits(pageId);
    assert.equal(waiting?.fields[0]?.text, "Talk to us");
    assert.equal(waiting?.status, "pending");
    assert.equal(
      (await getPage(pageId)).content.cta.props.label,
      untouched.content.cta.props.label,
    );

    // Accepts and declines are in the audit log, against the page.
    const audited = await db
      .select({
        action: schema.auditLog.action,
        targetId: schema.auditLog.targetId,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorId, admin.id),
          inArray(schema.auditLog.action, [
            "page.edit_accepted",
            "page.edit_declined",
          ]),
        ),
      );
    assert.deepEqual(
      new Set(audited.map((row) => row.action)),
      new Set(["page.edit_accepted", "page.edit_declined"]),
    );
    assert.ok(audited.every((row) => row.targetId === pageId));
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, tool));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
