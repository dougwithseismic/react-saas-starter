/*
 * Your agent answers support (PRD 142). The server calls no model: the
 * owner's agent answers through the support tools (agent-tools/
 * support-tools.ts), and this is what they and Admin → Support call.
 * Shapes are in packages/contracts/src/support-agent.ts.
 *
 * - The mode (off, approval, on) and the name customers see. The tools
 *   check the mode; this keeps the rules of where the agent may answer.
 * - The agent answers only conversations nobody on the team has, and
 *   never after the customer asked for a person. Its replies don't assign
 *   it: it isn't a teammate.
 * - A draft waits above the composer, one per conversation (a new one
 *   replaces it), until an admin sends or discards it. Sent, it goes out
 *   under the agent's name.
 * - Asking for a person (in words or with the chat's button) moves the
 *   conversation to Open, drops a waiting draft, and keeps the agent out
 *   of it from then on. Round robin (PRD 143) gives it out then, since it
 *   leaves conversations to the agent until a customer asks.
 * - Make it an answer: a resolved conversation as a draft answer, with
 *   names, emails and phone numbers taken out (answer-from.ts).
 */
import { randomUUID } from "node:crypto";
import {
  asksForPerson,
  realtimeTopic,
  type SupportAgentMode,
  type SupportAgentSettings,
  type SupportAnswerMade,
  type SupportDraft,
  type SupportDraftState,
  slugFrom,
  supportAgentDefaultName,
  supportHiddenText,
  supportLimits,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
  schema,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Privacy } from "../../lib/demo-privacy.js";
import type { Answers } from "../answers/service.js";
import type { Realtime } from "../realtime/hub.js";
import { answerFrom } from "./answer-from.js";
import { eventText, iso, statusFields } from "./shared.js";
import { assignRoundRobin } from "./team.js";

const {
  supportAgentSettings: settingsTable,
  supportDrafts: drafts,
  supportConversations: conversations,
  supportMessages: messages,
  supportContacts: contacts,
  user,
} = schema;

type DraftRow = typeof drafts.$inferSelect;

const gone = () =>
  new HTTPException(404, { message: "That draft isn't waiting any more" });

export type SupportAgentFlags = {
  /** The customer asked for a person: the agent stays out. */
  handedOver: boolean;
  /** A draft waits for an admin's Send. */
  draftWaiting: boolean;
  /** The agent has answered and may carry on. */
  agentAnswering: boolean;
};

export function createSupportAgent(
  db: Database,
  {
    realtime,
    answers,
  }: {
    realtime: Pick<Realtime, "publish">;
    answers?: Pick<Answers, "draft">;
  },
) {
  /** To the team, and to the customer's view when `toCustomer`. */
  async function publish(
    conversationId: string,
    toCustomer: boolean,
    on: Database | Transaction = db,
  ) {
    await realtime.publish(
      [
        ...(toCustomer ? [realtimeTopic.support(conversationId)] : []),
        realtimeTopic.staff("support"),
      ],
      "support.changed",
      { conversationId },
      on,
    );
  }

  // ---- Settings ----

  async function settings(): Promise<SupportAgentSettings> {
    const [row] = await db.select().from(settingsTable).limit(1);
    return {
      mode: (row?.mode as SupportAgentMode | undefined) ?? "off",
      name: row?.name ?? supportAgentDefaultName,
    };
  }

  /** Off drops the drafts waiting: nothing the agent wrote goes out then. */
  async function saveSettings(input: SupportAgentSettings, adminId: string) {
    const dropped = await db.transaction(async (tx) => {
      await tx
        .insert(settingsTable)
        .values({ id: "default", ...input, updatedBy: adminId })
        .onConflictDoUpdate({
          target: settingsTable.id,
          set: { ...input, updatedAt: new Date(), updatedBy: adminId },
        });
      if (input.mode !== "off") return [];
      return tx
        .delete(drafts)
        .returning({ conversationId: drafts.conversationId });
    });
    for (const { conversationId } of dropped)
      await publish(conversationId, false);
    return settings();
  }

  // ---- Where the agent may answer ----

  /**
   * The conversation and its customer. In a transaction, `tx` locks the
   * conversation's row until it ends, so a handover or a teammate taking
   * it can't land between a check and what follows it. Everything here
   * takes the conversation before the drafts, as the handover does.
   */
  async function conversationOf(conversationId: string, tx?: Transaction) {
    const query = (tx ?? db)
      .select({
        id: conversations.id,
        status: conversations.status,
        assigneeId: conversations.assigneeId,
        handedOverAt: conversations.handedOverAt,
        blockedAt: contacts.blockedAt,
      })
      .from(conversations)
      .innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .where(eq(conversations.id, conversationId))
      .limit(1);
    const [row] = await (tx
      ? query.for("update", { of: conversations })
      : query);
    if (!row) throw new HTTPException(404, { message: "No such conversation" });
    return row;
  }
  type ConversationRow = Awaited<ReturnType<typeof conversationOf>>;

  /** Why the agent may not answer there, or null when it may. */
  function refusal(
    row: Pick<ConversationRow, "handedOverAt" | "assigneeId" | "blockedAt">,
  ) {
    if (row.handedOverAt)
      return new HTTPException(409, {
        message:
          "The customer asked for a person, so the agent leaves this conversation to the team",
      });
    if (row.assigneeId)
      return new HTTPException(409, {
        message:
          "Someone on the team has this conversation, so the agent leaves it to them",
      });
    if (row.blockedAt)
      return new HTTPException(409, {
        message: "This customer is blocked: nothing reaches them",
      });
    return null;
  }

  /** The conversation, if the agent may answer it; refused with why not. */
  async function answerable(conversationId: string, tx?: Transaction) {
    const row = await conversationOf(conversationId, tx);
    const refused = refusal(row);
    if (refused) throw refused;
    return row;
  }

  async function agentAnswered(conversationId: string) {
    const [row] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          isNotNull(messages.agentName),
        ),
      )
      .limit(1);
    return !!row;
  }

  /** For each conversation: handed over, a draft waiting, the agent answering. */
  async function flags(ids: string[]) {
    const found = new Map<string, SupportAgentFlags>();
    if (!ids.length) return found;
    const [rows, waiting, answered] = await Promise.all([
      db
        .select({
          id: conversations.id,
          assigneeId: conversations.assigneeId,
          handedOverAt: conversations.handedOverAt,
        })
        .from(conversations)
        .where(inArray(conversations.id, ids)),
      db
        .select({ conversationId: drafts.conversationId })
        .from(drafts)
        .where(inArray(drafts.conversationId, ids)),
      db
        .selectDistinct({ conversationId: messages.conversationId })
        .from(messages)
        .where(
          and(
            inArray(messages.conversationId, ids),
            isNotNull(messages.agentName),
          ),
        ),
    ]);
    const drafted = new Set(waiting.map((row) => row.conversationId));
    const replied = new Set(answered.map((row) => row.conversationId));
    for (const row of rows)
      found.set(row.id, {
        handedOver: !!row.handedOverAt,
        // Out of date once a person has it: a teammate's reply takes it.
        draftWaiting:
          drafted.has(row.id) && !row.handedOverAt && !row.assigneeId,
        agentAnswering:
          !row.handedOverAt && !row.assigneeId && replied.has(row.id),
      });
    return found;
  }

  // ---- Drafts ----

  const draftOf = (row: DraftRow, privacy?: Privacy): SupportDraft => ({
    id: row.id,
    conversationId: row.conversationId,
    body: privacy?.masks ? supportHiddenText : row.body,
    resolve: row.resolve,
    createdAt: iso(row.createdAt),
  });

  async function draftState(
    conversationId: string,
    privacy: Privacy,
  ): Promise<SupportDraftState> {
    const row = await conversationOf(conversationId);
    const [[draft], current] = await Promise.all([
      db
        .select()
        .from(drafts)
        .where(eq(drafts.conversationId, conversationId))
        .limit(1),
      settings(),
    ]);
    return {
      // Once a person has it (a teammate's reply takes it), or the customer
      // asked for one, the draft is out of date and Send would refuse it.
      draft: draft && !refusal(row) ? draftOf(draft, privacy) : null,
      agentName: current.name,
      handedOver: !!row.handedOverAt,
    };
  }

  /** The agent's draft, in place of any waiting there. */
  async function saveDraft(
    conversationId: string,
    authorId: string,
    input: { body: string; resolve?: boolean },
  ) {
    const values = {
      // A new id, so Send on the one it replaced can't send this unseen.
      id: randomUUID(),
      body: input.body,
      resolve: !!input.resolve,
      authorId,
      createdAt: new Date(),
    };
    const saved = await db.transaction(async (tx) => {
      await answerable(conversationId, tx);
      const [row] = await tx
        .insert(drafts)
        .values({ ...values, conversationId })
        .onConflictDoUpdate({ target: drafts.conversationId, set: values })
        .returning();
      await publish(conversationId, false, tx);
      return row;
    });
    if (!saved) throw new Error("The draft was not saved");
    return draftOf(saved);
  }

  async function discardDraft(draftId: string) {
    const [row] = await db
      .delete(drafts)
      .where(eq(drafts.id, draftId))
      .returning({ conversationId: drafts.conversationId });
    if (!row) throw gone();
    await publish(row.conversationId, false);
    return row.conversationId;
  }

  // ---- Replies ----

  /**
   * The agent's reply into the conversation, under its name. It doesn't
   * assign the conversation or mark it read: a person hasn't seen it.
   * `authorId` is who stands behind it: whose token, or who pressed Send.
   */
  async function postReply(
    tx: Transaction,
    row: Pick<ConversationRow, "id" | "status">,
    input: { body: string; resolve: boolean; authorId: string; name: string },
  ) {
    const now = new Date();
    const messageId = randomUUID();
    const wasResolved = row.status === "resolved";
    const event = (what: "reopened" | "resolved", offset: number) =>
      tx.insert(messages).values({
        id: randomUUID(),
        conversationId: row.id,
        kind: "event",
        event: what,
        authorId: input.authorId,
        body: eventText(what, what === "resolved" ? input.name : null),
        createdAt: new Date(now.getTime() + offset),
      });
    if (wasResolved && !input.resolve) await event("reopened", -1);
    await tx.insert(messages).values({
      id: messageId,
      conversationId: row.id,
      kind: "team",
      authorId: input.authorId,
      agentName: input.name,
      body: input.body,
      createdAt: now,
    });
    if (input.resolve && !wasResolved) await event("resolved", 1);
    await tx
      .update(conversations)
      .set({
        // A reply ends a snooze and the customer's wait (PRD 143).
        ...statusFields(
          { status: input.resolve ? "resolved" : "waiting" },
          now,
        ),
        lastMessageAt: now,
        lastTeamAt: now,
      })
      .where(eq(conversations.id, row.id));
    // A draft waiting there is out of date once a reply goes.
    await tx.delete(drafts).where(eq(drafts.conversationId, row.id));
    await publish(row.id, true, tx);
    return messageId;
  }

  /** The agent's reply, straight to the customer (the mode is On). */
  async function reply(
    conversationId: string,
    authorId: string,
    input: { body: string; resolve?: boolean },
  ) {
    const { name } = await settings();
    const messageId = await db.transaction(async (tx) =>
      postReply(tx, await answerable(conversationId, tx), {
        body: input.body,
        resolve: !!input.resolve,
        authorId,
        name,
      }),
    );
    return { messageId, status: input.resolve ? "resolved" : "waiting" };
  }

  /** An admin pressed Send: the draft (or their edit of it) goes out. */
  async function sendDraft(
    draftId: string,
    adminId: string,
    input: { body?: string },
  ) {
    const [draft] = await db
      .select()
      .from(drafts)
      .where(eq(drafts.id, draftId))
      .limit(1);
    if (!draft) throw gone();
    const { name } = await settings();
    const sent = await db.transaction(async (tx) => {
      const row = await conversationOf(draft.conversationId, tx);
      // Taken first, so two Sends at once send it once.
      const [taken] = await tx
        .delete(drafts)
        .where(eq(drafts.id, draftId))
        .returning({ id: drafts.id });
      if (!taken) throw gone();
      // Since it was drafted the customer asked for a person, or a teammate
      // took it: the agent is out, and the dropped draft stays dropped.
      const refused = refusal(row);
      if (refused) {
        await publish(row.id, false, tx);
        return { refused };
      }
      return {
        messageId: await postReply(tx, row, {
          body: input.body ?? draft.body,
          resolve: draft.resolve,
          authorId: adminId,
          name,
        }),
      };
    });
    if ("refused" in sent) throw sent.refused;
    const { messageId } = sent;
    return {
      conversationId: draft.conversationId,
      messageId,
      edited: input.body !== undefined && input.body !== draft.body,
    };
  }

  /** The agent resolves the conversation (the mode is On). */
  async function resolve(conversationId: string, authorId: string) {
    const { name } = await settings();
    const now = new Date();
    const changed = await db.transaction(async (tx) => {
      const row = await answerable(conversationId, tx);
      if (row.status === "resolved") return false;
      await tx.insert(messages).values({
        id: randomUUID(),
        conversationId,
        kind: "event",
        event: "resolved",
        authorId,
        body: eventText("resolved", name),
        createdAt: now,
      });
      await tx
        .update(conversations)
        .set(statusFields({ status: "resolved" }, now))
        .where(eq(conversations.id, conversationId));
      await publish(conversationId, true, tx);
      return true;
    });
    return { changed };
  }

  // ---- A person, please ----

  /**
   * The customer asked for a person: back to Open and unassigned, a
   * waiting draft dropped, and the agent kept out from now on. Only where
   * the agent could be answering: nobody on the team has it, it isn't
   * handed over already, and the agent is on or has answered here. A
   * blocked customer's ask changes nothing. True when it was handed over.
   */
  async function askForPerson(conversationId: string) {
    const row = await conversationOf(conversationId);
    if (row.handedOverAt || row.assigneeId || row.blockedAt) return false;
    const { mode } = await settings();
    if (mode === "off" && !(await agentAnswered(conversationId))) return false;
    const now = new Date();
    return db.transaction(async (tx) => {
      const [taken] = await tx
        .update(conversations)
        .set({
          // Their wait for a person starts now, if it hadn't (PRD 143).
          ...statusFields({ status: "open", wait: "start" }, now),
          handedOverAt: now,
        })
        .where(
          and(
            eq(conversations.id, conversationId),
            isNull(conversations.handedOverAt),
            // Unassigned: a teammate who took it since is the person they
            // asked for, and keeps it.
            isNull(conversations.assigneeId),
          ),
        )
        .returning({ id: conversations.id });
      if (!taken) return false;
      await tx.delete(drafts).where(eq(drafts.conversationId, conversationId));
      await tx.insert(messages).values({
        id: randomUUID(),
        conversationId,
        kind: "event",
        event: "handed_over",
        body: eventText("handed_over", null),
        createdAt: now,
      });
      // The agent is out: round robin may give it to someone (PRD 143).
      await assignRoundRobin(tx, conversationId, now);
      await publish(conversationId, true, tx);
      return true;
    });
  }

  /** A customer's message: if it asks for a person, hands it over. */
  async function customerWrote(conversationId: string, body: string) {
    if (!asksForPerson(body)) return false;
    return askForPerson(conversationId);
  }

  // ---- Make it an answer ----

  /**
   * A resolved conversation as a draft answer: the customer's question and
   * the team's replies with the customer's and the team's names, emails
   * and phone numbers taken out. `byAgent` marks it "Drafted by an agent";
   * an agent may give the question, short answer, body and topics, which
   * are scrubbed the same way.
   */
  async function makeAnswer(
    conversationId: string,
    actorId: string,
    {
      byAgent = false,
      question,
      shortAnswer,
      body,
      topics,
    }: {
      byAgent?: boolean;
      question?: string;
      shortAnswer?: string;
      body?: string;
      topics?: string[];
    } = {},
  ): Promise<SupportAnswerMade> {
    if (!answers)
      throw new HTTPException(503, {
        message: "Answers aren't available here",
      });
    const [row] = await db
      .select({
        status: conversations.status,
        contactName: contacts.name,
        accountName: user.name,
      })
      .from(conversations)
      .innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .leftJoin(user, eq(user.id, contacts.userId))
      .where(eq(conversations.id, conversationId))
      .limit(1);
    if (!row) throw new HTTPException(404, { message: "No such conversation" });
    if (row.status !== "resolved")
      throw new HTTPException(409, {
        message:
          "Resolve the conversation first: an answer comes from one that's done",
      });
    const said = await db
      .select({
        kind: messages.kind,
        body: messages.body,
        authorId: messages.authorId,
      })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          inArray(messages.kind, ["customer", "team"]),
        ),
      )
      .orderBy(asc(messages.createdAt), asc(messages.id))
      .limit(supportLimits.page);
    const replies = said.filter((message) => message.kind === "team");
    if (!replies.length)
      throw new HTTPException(409, {
        message: "Nobody has replied here, so there's no answer to make",
      });
    const authorIds = [
      ...new Set(
        said
          .map((message) => message.authorId)
          .filter((id): id is string => !!id),
      ),
    ];
    // Whoever wrote here, and everyone on the team, who a reply may name
    // without having written.
    const team = await db
      .select({ name: user.name })
      .from(user)
      .where(
        or(
          inArray(user.role, ["admin", "viewer", "content-editor"]),
          ...(authorIds.length ? [inArray(user.id, authorIds)] : []),
        ),
      )
      .limit(2000);
    const made = answerFrom({
      asked: said
        .filter((message) => message.kind === "customer")
        .map((message) => message.body),
      replies: replies.map((message) => message.body),
      names: [
        row.contactName,
        row.accountName,
        ...team.map((person) => person.name),
      ],
      overrides: { question, shortAnswer, body },
    });
    const asked = made.question || "A question from support";
    const base = slugFrom(asked, 90) || "support-answer";
    // An address another answer has (or redirects from) gets a number.
    for (let attempt = 1; ; attempt++) {
      const slug = attempt === 1 ? base : `${base}-${attempt}`;
      try {
        const { answer } = await answers.draft(
          actorId,
          {
            question: asked,
            slug,
            shortAnswer: made.shortAnswer || asked,
            body: made.body,
            topics,
            sources: [],
            note: "Made from a support conversation",
          },
          { byPerson: !byAgent },
        );
        return {
          id: answer.id,
          slug: answer.slug,
          question: answer.question,
          editor: `/admin/answers/${encodeURIComponent(answer.id)}/edit`,
        };
      } catch (error) {
        if (
          attempt < 5 &&
          error instanceof HTTPException &&
          error.status === 409
        )
          continue;
        throw error;
      }
    }
  }

  return {
    settings,
    saveSettings,
    flags,
    draftState,
    saveDraft,
    discardDraft,
    reply,
    sendDraft,
    resolve,
    askForPerson,
    customerWrote,
    makeAnswer,
  };
}

export type SupportAgent = ReturnType<typeof createSupportAgent>;
