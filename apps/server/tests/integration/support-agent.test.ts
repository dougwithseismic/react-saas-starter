import assert from "node:assert/strict";
import test from "node:test";
import { supportHiddenText } from "@repo/contracts";
import { and, createDatabase, eq, inArray, or, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import type { Session } from "../../src/lib/context.js";
import type { AgentCaller } from "../../src/modules/agent-tools/registry.js";
import { createAgentTools } from "../../src/modules/agent-tools/service.js";
import type { AgentToolServices } from "../../src/modules/agent-tools/tools.js";
import { createAnswers } from "../../src/modules/answers/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createRealtime } from "../../src/modules/realtime/hub.js";
import { createSupportAgent } from "../../src/modules/support/agent.js";
import { createSupport } from "../../src/modules/support/service.js";
import { testIp } from "./client-ip.js";

/*
 * Your agent answers support (PRD 142), against a database. Off, the
 * support tools that write refuse and say so. Under Approval a reply waits
 * as a draft above the composer and the customer sees nothing until an
 * admin sends it (or an edit of it) under the agent's name; Discard drops
 * it. On, it goes straight out. A customer who asks for a person, in words
 * or with the button, gets the conversation back as Open and unassigned,
 * and the agent stays out. Make it an answer drafts an answer with no
 * customer name or email in it.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const writers = [
  "draft_support_reply",
  "send_support_reply",
  "resolve_support_conversation",
  "draft_answer_from_conversation",
] as const;
const supportToolNames = [
  ...writers,
  "list_support_conversations",
  "read_support_conversation",
  "search_help",
];

test("support's agent: off, approval, on, a person please, and answers", {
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
    emailReady: false,
    origin: env.APP_ORIGIN,
    teamName: async () => "Acme",
  });
  const answers = createAnswers(db);
  const supportAgent = createSupportAgent(db, { realtime, answers });
  const agentTools = createAgentTools(db, {
    support,
    supportAgent,
    answers,
    origin: env.APP_ORIGIN,
  } as unknown as AgentToolServices);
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
  const answerIds: string[] = [];
  const settingsBefore = await support.settings();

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
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200): Promise<Json> {
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? {} : response.json();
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
  const write = (cookie: string | undefined, body: string) =>
    call("POST", "/api/support/messages", cookie, { body, surface: "app" });
  const me = async (cookie: string) =>
    ok(await call("GET", "/api/support/me", cookie));
  const teamSaid = (thread: Json) =>
    thread.messages.filter((message: Json) => message.kind === "team");
  async function audited(action: string, targetId?: string) {
    const rows = await db
      .select({
        targetId: schema.auditLog.targetId,
        details: schema.auditLog.details,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, action),
          inArray(schema.auditLog.actorId, users),
        ),
      );
    return rows.filter((row) => !targetId || row.targetId === targetId);
  }
  async function conversationRow(id: string) {
    const [row] = await db
      .select()
      .from(schema.supportConversations)
      .where(eq(schema.supportConversations.id, id));
    assert.ok(row);
    return row;
  }

  try {
    const admin = await signup("admin");
    const viewer = await signup("viewer");
    const ana = await signup("ana");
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
    // Off until an admin says otherwise.
    await db.delete(schema.supportAgentSettings);

    // The agent holds the admin's token.
    const caller: AgentCaller = {
      session: {
        user: {
          id: admin.id,
          email: `admin-${suffix}@example.com`,
          role: "admin",
        },
        session: {},
      } as unknown as Session,
      headers: new Headers(),
      ip: "10.9.8.7",
    };
    const tool = (name: string, input: Json) =>
      agentTools.call(caller, name, input, "mcp");
    async function used(name: string, input: Json): Promise<Json> {
      const outcome = await tool(name, input);
      assert.ok(outcome.ok, JSON.stringify(outcome));
      return outcome.result as Json;
    }
    async function refused(name: string, input: Json, code: string) {
      const outcome = await tool(name, input);
      assert.equal(outcome.ok, false, `${name} should be refused`);
      if (outcome.ok) throw new Error("unreachable");
      assert.equal(outcome.code, code, outcome.message);
      return outcome.message;
    }

    const asked = await ok(
      await write(
        ana.cookie,
        `Hello! I'm Ana, ana-${suffix}@example.com. Can I pay yearly?`,
      ),
    );
    const conversation = asked.thread.id as string;
    await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${conversation}/messages`,
        admin.cookie,
        { body: `Ana is a VIP ${suffix}`, kind: "note" },
      ),
    );

    /* Off: the agent reads, and can't write -------------------------------- */

    const listed = await used("list_support_conversations", {
      assignee: "none",
      limit: 50,
    });
    assert.equal(listed.agent.mode, "off");
    assert.equal(listed.agent.name, "Assistant");
    const row = listed.conversations.find(
      (each: Json) => each.id === conversation,
    );
    assert.ok(row, "the inbox lists it");
    assert.equal(row.agentAnswering, false);
    assert.equal(row.handedOver, false);
    const read = await used("read_support_conversation", { conversation });
    const note = read.messages.find((each: Json) => each.kind === "note");
    assert.equal(note.internal, true, "notes are marked internal");
    assert.ok(
      read.messages
        .filter((each: Json) => each.kind !== "note")
        .every((each: Json) => !("internal" in each)),
    );
    for (const name of writers) {
      const message = await refused(
        name,
        name === "draft_support_reply" || name === "send_support_reply"
          ? { conversation, body: "Yes, from Billing." }
          : { conversation },
        "FORBIDDEN",
      );
      assert.match(message, /Support's agent is off/);
    }
    // Asking for a person where no agent answers changes nothing.
    const stillOpen = await ok(
      await call("POST", "/api/support/person", ana.cookie),
    );
    assert.equal(stillOpen.thread.status, "open");
    assert.equal((await conversationRow(conversation)).handedOverAt, null);

    /* Approval: a draft waits for Send ------------------------------------- */

    assert.equal(
      (
        await call("PUT", "/api/admin/support/agent", viewer.cookie, {
          mode: "approval",
          name: "Ada",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call("PUT", "/api/admin/support/agent", admin.cookie, {
          mode: "approval",
          name: "  ",
        })
      ).status,
      400,
    );
    assert.deepEqual(
      await ok(
        await call("PUT", "/api/admin/support/agent", admin.cookie, {
          mode: "approval",
          name: " Ada, the assistant ",
        }),
      ),
      { mode: "approval", name: "Ada, the assistant" },
    );
    assert.deepEqual((await audited("support.agent_updated"))[0]?.details, {
      mode: "approval",
      name: "Ada, the assistant",
    });

    const drafted = await used("draft_support_reply", {
      conversation,
      body: "Hi Ana, yes: open Billing and pick Yearly.",
    });
    assert.match(drafted.message, /waits in the conversation/);
    const waiting = await ok(
      await call(
        "GET",
        `/api/admin/support/conversations/${conversation}/draft`,
        admin.cookie,
      ),
    );
    assert.equal(waiting.agentName, "Ada, the assistant");
    assert.equal(waiting.draft.id, drafted.draft.id);
    assert.equal(
      waiting.draft.body,
      "Hi Ana, yes: open Billing and pick Yearly.",
    );
    // The demo sees that one waits, not its words.
    const masked = await ok(
      await call(
        "GET",
        `/api/admin/support/conversations/${conversation}/draft`,
        viewer.cookie,
      ),
    );
    assert.equal(masked.draft.body, supportHiddenText);
    // The customer sees nothing yet.
    assert.deepEqual(teamSaid((await me(ana.cookie)).thread), []);
    assert.equal(
      (
        await used("list_support_conversations", { limit: 50 })
      ).conversations.find((each: Json) => each.id === conversation)
        .draftWaiting,
      true,
    );

    // send_support_reply waits too, and replaces the draft.
    const held = await used("send_support_reply", {
      conversation,
      body: "Hi Ana, yes: open Billing and pick Yearly. Second try.",
    });
    assert.equal(held.sent, false);
    assert.notEqual(held.draft.id, drafted.draft.id);
    assert.deepEqual(teamSaid((await me(ana.cookie)).thread), []);
    assert.match(
      await refused(
        "resolve_support_conversation",
        { conversation },
        "FORBIDDEN",
      ),
      /needs approval/,
    );
    // The replaced draft can't be sent unseen.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/support/drafts/${drafted.draft.id}/send`,
          admin.cookie,
          {},
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/support/drafts/${held.draft.id}/send`,
          viewer.cookie,
          {},
        )
      ).status,
      403,
    );

    const edit =
      "Hi Ana, yes: open Billing and pick Yearly. It starts at your next renewal.";
    const sent = await ok(
      await call(
        "POST",
        `/api/admin/support/drafts/${held.draft.id}/send`,
        admin.cookie,
        { body: edit },
      ),
    );
    assert.equal(sent.conversation.status, "waiting");
    assert.equal(
      sent.conversation.assignee,
      null,
      "the agent isn't a teammate",
    );
    const out = sent.messages.at(-1);
    assert.equal(out.body, edit);
    assert.equal(out.byAgent, true);
    assert.equal(out.author.name, "Ada, the assistant");
    const [sentAudit] = await audited("support.draft_sent", conversation);
    assert.equal((sentAudit?.details as Json)?.edited, true);
    assert.ok(!JSON.stringify(sentAudit?.details).includes("Yearly"));
    const anaSees = (await me(ana.cookie)).thread;
    assert.equal(teamSaid(anaSees).length, 1);
    assert.equal(teamSaid(anaSees)[0].author.name, "Ada, the assistant");
    assert.equal(teamSaid(anaSees)[0].byAgent, true);
    assert.equal(anaSees.agentAnswering, true);
    assert.ok(
      anaSees.messages.every((each: Json) => each.kind !== "note"),
      "the customer never sees a note",
    );

    // Discard drops a draft; it's gone for everyone.
    const another = await used("draft_support_reply", {
      conversation,
      body: "Anything else?",
    });
    await ok(
      await call(
        "DELETE",
        `/api/admin/support/drafts/${another.draft.id}`,
        admin.cookie,
      ),
      204,
    );
    assert.equal(
      (
        await call(
          "DELETE",
          `/api/admin/support/drafts/${another.draft.id}`,
          admin.cookie,
        )
      ).status,
      404,
    );
    const none = await ok(
      await call(
        "GET",
        `/api/admin/support/conversations/${conversation}/draft`,
        admin.cookie,
      ),
    );
    assert.equal(none.draft, null);
    assert.deepEqual(
      (await audited("support.draft_discarded")).map((each) => each.details),
      [{ conversationId: conversation }],
    );
    assert.equal(teamSaid((await me(ana.cookie)).thread).length, 1);

    /* On: replies go straight out ------------------------------------------ */

    await ok(
      await call("PUT", "/api/admin/support/agent", admin.cookie, {
        mode: "on",
        name: "Ada, the assistant",
      }),
    );
    const straight = await used("send_support_reply", {
      conversation,
      body: "Is there anything else I can help with?",
    });
    assert.equal(straight.sent, true);
    assert.equal(teamSaid((await me(ana.cookie)).thread).length, 2);

    /* "Talk to a person", in words ----------------------------------------- */

    const handed = await ok(
      await write(ana.cookie, "Can I talk to a person please?"),
    );
    assert.equal(handed.thread.id, conversation);
    assert.equal(handed.thread.status, "open");
    assert.equal(handed.thread.agentAnswering, false);
    assert.equal(handed.thread.messages.at(-1).event, "handed_over");
    assert.equal(handed.thread.messages.at(-1).body, "Asked for a person");
    const after = await conversationRow(conversation);
    assert.equal(after.assigneeId, null);
    assert.ok(after.handedOverAt);
    for (const name of ["send_support_reply", "draft_support_reply"])
      assert.match(
        await refused(name, { conversation, body: "Still me" }, "CONFLICT"),
        /asked for a person/,
      );
    assert.equal(
      (await used("read_support_conversation", { conversation })).conversation
        .handedOver,
      true,
    );
    assert.equal(teamSaid((await me(ana.cookie)).thread).length, 2);

    /* …and with the button ------------------------------------------------- */

    const visitor = await write(undefined, `How do refunds work? ${suffix}`);
    const visitorCookieValue = visitorCookie(visitor) ?? "";
    assert.ok(visitorCookieValue);
    const second = (await visitor.json()).thread.id as string;
    await used("send_support_reply", {
      conversation: second,
      body: "Refunds go back to the card within 5 days.",
    });
    await used("draft_support_reply", {
      conversation: second,
      body: "A draft nobody sends.",
    });
    const pressed = await ok(
      await call("POST", "/api/support/person", visitorCookieValue),
    );
    assert.equal(pressed.thread.status, "open");
    assert.equal(pressed.thread.agentAnswering, false);
    assert.equal((await conversationRow(second)).assigneeId, null);
    const dropped = await ok(
      await call(
        "GET",
        `/api/admin/support/conversations/${second}/draft`,
        admin.cookie,
      ),
    );
    assert.equal(dropped.draft, null, "a waiting draft goes with it");
    assert.equal(dropped.handedOver, true);

    // Someone on the team has a third: the agent leaves it alone, and the
    // draft it wrote before they took it goes.
    const draftsIn = async (id: string) =>
      (
        await db
          .select({ id: schema.supportDrafts.id })
          .from(schema.supportDrafts)
          .where(eq(schema.supportDrafts.conversationId, id))
      ).length;
    const teamMessagesIn = async (id: string) =>
      (
        await db
          .select({ id: schema.supportMessages.id })
          .from(schema.supportMessages)
          .where(
            and(
              eq(schema.supportMessages.conversationId, id),
              eq(schema.supportMessages.kind, "team"),
            ),
          )
      ).length;
    const third = (
      await ok(await write(undefined, `Do you have an API? ${suffix}`))
    ).thread.id as string;
    const early = await used("draft_support_reply", {
      conversation: third,
      body: "Yes, there's a REST API.",
    });
    await ok(
      await call(
        "PATCH",
        `/api/admin/support/conversations/${third}`,
        admin.cookie,
        { assigneeId: admin.id },
      ),
    );
    assert.equal(await draftsIn(third), 0, "assigning drops the draft");
    assert.match(
      await refused(
        "send_support_reply",
        { conversation: third, body: "Yes." },
        "CONFLICT",
      ),
      /Someone on the team/,
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/support/drafts/${early.draft.id}/send`,
          admin.cookie,
          {},
        )
      ).status,
      404,
    );

    // A teammate's reply drops the draft too.
    const fourth = (
      await ok(await write(undefined, `Is there an SDK? ${suffix}`))
    ).thread.id as string;
    await used("draft_support_reply", {
      conversation: fourth,
      body: "Not yet.",
    });
    await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${fourth}/messages`,
        admin.cookie,
        { body: "We have one for Node.", kind: "team" },
      ),
    );
    assert.equal(await draftsIn(fourth), 0, "a teammate's reply drops it");

    // A teammate takes a fifth as Send is pressed: Send refuses and drops it
    // (the conversation's row is checked under its lock).
    const fifth = (await ok(await write(undefined, `Can I export? ${suffix}`)))
      .thread.id as string;
    const raced = await used("draft_support_reply", {
      conversation: fifth,
      body: "Yes, from Settings.",
    });
    await db
      .update(schema.supportConversations)
      .set({ assigneeId: admin.id })
      .where(eq(schema.supportConversations.id, fifth));
    assert.equal(
      (
        await ok(
          await call(
            "GET",
            `/api/admin/support/conversations/${fifth}/draft`,
            admin.cookie,
          ),
        )
      ).draft,
      null,
      "no agent draft shows in a teammate's conversation",
    );
    const late = await call(
      "POST",
      `/api/admin/support/drafts/${raced.draft.id}/send`,
      admin.cookie,
      {},
    );
    assert.equal(late.status, 409);
    assert.match(JSON.stringify(await late.json()), /Someone on the team/);
    assert.equal(await draftsIn(fifth), 0, "the refused draft is dropped");
    assert.equal(await teamMessagesIn(fifth), 0, "nothing reached them");

    /* Make it an answer ---------------------------------------------------- */

    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/support/conversations/${conversation}/answer`,
          admin.cookie,
        )
      ).status,
      409,
      "only a resolved conversation",
    );
    await ok(
      await call(
        "PATCH",
        `/api/admin/support/conversations/${conversation}`,
        admin.cookie,
        { status: "resolved" },
      ),
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/support/conversations/${conversation}/answer`,
          viewer.cookie,
        )
      ).status,
      403,
    );
    const made = await ok(
      await call(
        "POST",
        `/api/admin/support/conversations/${conversation}/answer`,
        admin.cookie,
      ),
    );
    answerIds.push(made.id);
    assert.equal(made.question, "Can I pay yearly?");
    assert.equal(made.editor, `/admin/answers/${made.id}/edit`);
    const [answer] = await db
      .select()
      .from(schema.answers)
      .where(eq(schema.answers.id, made.id));
    assert.ok(answer);
    assert.equal(answer.status, "draft");
    assert.equal(answer.agentDraftedAt, null, "a person made it");
    const words = JSON.stringify([
      answer.question,
      answer.shortAnswer,
      answer.body,
    ]);
    for (const secret of ["Ana", "ana", suffix, "@example.com", "VIP"])
      assert.ok(!words.includes(secret), `"${secret}" is in ${words}`);
    assert.match(answer.body, /open Billing and pick Yearly/);
    assert.equal(
      (await audited("support.answer_drafted", conversation)).length,
      1,
    );

    // An agent can too; its draft says an agent wrote it, at its own address.
    const byAgent = await used("draft_answer_from_conversation", {
      conversation,
    });
    answerIds.push(byAgent.answer.id);
    assert.equal(byAgent.answer.status, "draft");
    assert.notEqual(byAgent.answer.path, `/answers/${made.slug}`);
    const [agentAnswer] = await db
      .select({ agentDraftedAt: schema.answers.agentDraftedAt })
      .from(schema.answers)
      .where(eq(schema.answers.id, byAgent.answer.id));
    assert.ok(agentAnswer?.agentDraftedAt);

    /* Off again: waiting drafts go ---------------------------------------- */

    const sixth = (
      await ok(await write(undefined, `Do you do refunds? ${suffix}`))
    ).thread.id as string;
    await used("draft_support_reply", {
      conversation: sixth,
      body: "Within 30 days.",
    });
    assert.equal(await draftsIn(sixth), 1);
    await ok(
      await call("PUT", "/api/admin/support/agent", admin.cookie, {
        mode: "off",
        name: "Ada, the assistant",
      }),
    );
    assert.equal(await draftsIn(sixth), 0, "turning it off drops drafts");
  } finally {
    await support
      .saveSettings(settingsBefore, users[0] as string)
      .catch(() => {});
    await db.delete(schema.supportAgentSettings);
    await realtime.close();
    if (answerIds.length)
      await db
        .delete(schema.answers)
        .where(inArray(schema.answers.id, answerIds));
    await db
      .delete(schema.agentToolCalls)
      .where(inArray(schema.agentToolCalls.tool, supportToolNames));
    const owned = users.length
      ? await db
          .select({ id: schema.supportContacts.id })
          .from(schema.supportContacts)
          .where(inArray(schema.supportContacts.userId, users))
      : [];
    const contactIds = [...visitors, ...owned.map((each) => each.id)].filter(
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
  }
});
