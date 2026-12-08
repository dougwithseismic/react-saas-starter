/*
 * Your agent answers support (PRD 142). The server calls no model: the
 * owner's agent reads the inbox, looks answers up in the public docs and
 * Answers, and replies under the name the owner gives it.
 *
 * The writers are on in the registry (Admin → Agents can still turn each
 * off): support's own mode, in Admin → Support → Settings → Agent, says
 * what they do. Off, they refuse and say so. Approval, a reply waits as a
 * draft above the composer until an admin presses Send. On, it goes to
 * the customer. The agent stays out of conversations someone on the team
 * has and those where the customer asked for a person. Reads give what the
 * admin's token can read, notes marked `internal`.
 */
import {
  answerPath,
  docPath,
  type SupportAgentSettings,
  supportAnswerToolInputSchema,
  supportFirstNameToken,
  supportListToolInputSchema,
  supportReadToolInputSchema,
  supportReplyToolInputSchema,
  supportResolveToolInputSchema,
  supportSearchToolInputSchema,
} from "@repo/contracts";
import { privacyFor } from "../../lib/demo-privacy.js";
import type { Answers } from "../answers/service.js";
import type { PublicDocs } from "../docs/service.js";
import type { SupportAgent } from "../support/agent.js";
import type { Support } from "../support/service.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  noInput,
} from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const drafts = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;
const sends = { ...drafts, openWorldHint: true } as const;
const resolves = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
} as const;

const conversationPath = (id: string) =>
  `/admin/support/${encodeURIComponent(id)}`;

export function supportTools({
  support,
  agent,
  answers,
  docs,
  origin,
}: {
  support?: Pick<Support, "inbox" | "conversation" | "savedReplies">;
  agent?: SupportAgent;
  answers?: Pick<Answers, "library">;
  docs?: Pick<PublicDocs, "search">;
  origin?: string;
}): AgentTool[] {
  const services = () => {
    if (!support || !agent)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Support isn't available here",
        503,
      );
    return { support, agent };
  };
  /** Support's agent mode, refused when it's off. */
  async function turnedOn(): Promise<SupportAgentSettings> {
    const settings = await services().agent.settings();
    if (settings.mode === "off")
      throw new AgentToolFailure(
        "FORBIDDEN",
        "Support's agent is off. An admin turns it on in Admin → Support → Settings → Agent.",
        403,
      );
    return settings;
  }
  const absolute = (path: string) => (origin ? `${origin}${path}` : path);

  return [
    defineTool({
      name: "list_support_conversations",
      title: "List support conversations",
      description:
        "The support inbox, newest first: each conversation's id, status (open is the team's turn, waiting the customer's), subject, customer, who on the team has it, the newest message cut short, and whether the customer asked for a person (handedOver: leave it to the team), a draft waits for an admin (draftWaiting) or you're already answering (agentAnswering). Filter by status (default open), assignee (me, none or a teammate's id; answer only none) and since (ISO 8601). Also gives support's agent mode and the name you answer as.",
      audience: "admin",
      input: supportListToolInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const { support, agent } = services();
        const [inbox, settings] = await Promise.all([
          support.inbox(
            { status: input.status, assignee: input.assignee },
            session.user.id,
            privacyFor(session.user),
          ),
          agent.settings(),
        ]);
        const since = input.since ? Date.parse(input.since) : 0;
        const recent = inbox.conversations.filter(
          (row) => Date.parse(row.lastMessageAt) > since,
        );
        const rows = recent.slice(0, input.limit);
        const flags = await agent.flags(rows.map((row) => row.id));
        return {
          agent: settings,
          conversations: rows.map((row) => ({
            id: row.id,
            status: row.status,
            subject: row.subject,
            customer: { name: row.customer.name, email: row.customer.email },
            assignee: row.assignee
              ? { id: row.assignee.id, name: row.assignee.name }
              : null,
            preview: row.preview,
            lastMessageAt: row.lastMessageAt,
            unreadByTeam: row.unread,
            ...(flags.get(row.id) ?? {
              handedOver: false,
              draftWaiting: false,
              agentAnswering: false,
            }),
          })),
          counts: inbox.counts,
          hasMore: inbox.hasMore || recent.length > rows.length,
        };
      },
    }),
    defineTool({
      name: "list_support_saved_replies",
      title: "List support's saved replies",
      description: `The team's saved replies in Admin → Support (PRD 143), by title: each one's id, title and words. Use one when it answers what the customer asked, in its words. Fill ${supportFirstNameToken} with the customer's first name, or "there" when you don't know it.`,
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      async handler(_input, { session }) {
        if (!support)
          throw new AgentToolFailure(
            "TOOL_ERROR",
            "Support isn't available here",
            503,
          );
        const replies = await support.savedReplies(privacyFor(session.user));
        return {
          replies: replies.map(({ id, title, body }) => ({ id, title, body })),
        };
      },
    }),
    defineTool({
      name: "read_support_conversation",
      title: "Read a support conversation",
      description:
        "One conversation, oldest message first: the customer's messages, the team's replies (yours have byAgent), events (assigned, resolved, asked for a person) and the team's notes, marked internal: true. Never repeat a note to the customer. Also gives the customer's details the admin sees, a draft waiting for an admin, whether the customer asked for a person (handedOver: then leave it to the team) and support's agent mode. Find ids with list_support_conversations.",
      audience: "admin",
      input: supportReadToolInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const { support, agent } = services();
        const privacy = privacyFor(session.user);
        const [found, state, flags, settings] = await Promise.all([
          support.conversation(input.conversation, privacy),
          agent.draftState(input.conversation, privacy),
          agent.flags([input.conversation]),
          agent.settings(),
        ]);
        const { conversation, panel, messages } = found;
        const customer = conversation.customer.name ?? "The customer";
        return {
          agent: settings,
          conversation: {
            id: conversation.id,
            status: conversation.status,
            subject: conversation.subject,
            surface: conversation.surface,
            startedPath: conversation.startedPath,
            assignee: conversation.assignee
              ? {
                  id: conversation.assignee.id,
                  name: conversation.assignee.name,
                }
              : null,
            handedOver: state.handedOver,
            agentAnswering: flags.get(conversation.id)?.agentAnswering ?? false,
            admin: absolute(conversationPath(conversation.id)),
          },
          customer: panel,
          messages: messages.map((message) => ({
            id: message.id,
            kind: message.kind,
            from:
              message.kind === "customer"
                ? customer
                : (message.author?.name ?? null),
            body: message.body,
            createdAt: message.createdAt,
            ...(message.kind === "note" ? { internal: true } : {}),
            ...(message.byAgent ? { byAgent: true } : {}),
          })),
          draft: state.draft,
        };
      },
    }),
    defineTool({
      name: "search_help",
      title: "Search the help",
      description:
        "Looks a customer's question up in what the site publishes: the public docs (/docs) and Answers (/answers). Gives each match's title or question, the short answer or the line that matched, and its address to read or link to. Answer only from these; when nothing fits, leave the conversation for the team.",
      audience: "admin",
      input: supportSearchToolInputSchema,
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        const [library, pages] = await Promise.all([
          answers?.library({ q: input.query, limit: input.limit }),
          docs?.search(input.query),
        ]);
        return {
          answers: (library?.answers ?? []).map((answer) => ({
            question: answer.question,
            shortAnswer: answer.shortAnswer,
            topics: answer.topics.map((topic) => topic.name),
            url: absolute(answerPath(answer.slug)),
          })),
          docs: (pages ?? []).slice(0, input.limit).map((doc) => ({
            title: doc.title,
            section: doc.section,
            heading: doc.heading?.text ?? null,
            excerpt: doc.excerpt,
            url: absolute(
              `${docPath(doc.slug)}${doc.heading ? `#${doc.heading.id}` : ""}`,
            ),
          })),
        };
      },
    }),
    defineTool({
      name: "draft_support_reply",
      title: "Draft a support reply",
      description:
        "Drafts a reply in a conversation for the team: it waits above the reply box in Admin → Support, with Send, Edit and Discard, and the customer sees nothing until an admin sends it, under your name. A new draft replaces the one waiting. resolve: true resolves the conversation as it's sent. Refused when support's agent is off, when someone on the team has the conversation, and after the customer asked for a person.",
      audience: "admin",
      input: supportReplyToolInputSchema,
      annotations: drafts,
      on: true,
      async handler(input, { session }) {
        const settings = await turnedOn();
        const draft = await services().agent.saveDraft(
          input.conversation,
          session.user.id,
          input,
        );
        return {
          draft: { id: draft.id, resolve: draft.resolve },
          review: absolute(conversationPath(input.conversation)),
          message: `Drafted. It waits in the conversation until an admin sends it as ${settings.name}; the customer sees nothing until then.`,
        };
      },
    }),
    defineTool({
      name: "send_support_reply",
      title: "Send a support reply",
      description:
        "Replies to the customer under your name (support's agent name). With support's agent On it goes at once; with Approval it waits as a draft for an admin's Send, and the answer says so. resolve: true resolves the conversation too. Refused when support's agent is off, when someone on the team has the conversation, and after the customer asked for a person. Use only what search_help found; never repeat an internal note.",
      audience: "admin",
      input: supportReplyToolInputSchema,
      annotations: sends,
      on: true,
      async handler(input, { session }) {
        const settings = await turnedOn();
        const { agent } = services();
        if (settings.mode === "approval") {
          const draft = await agent.saveDraft(
            input.conversation,
            session.user.id,
            input,
          );
          return {
            sent: false,
            draft: { id: draft.id, resolve: draft.resolve },
            review: absolute(conversationPath(input.conversation)),
            message:
              "Support's agent needs approval: this waits as a draft above the reply box until an admin presses Send.",
          };
        }
        const sent = await agent.reply(
          input.conversation,
          session.user.id,
          input,
        );
        return {
          sent: true,
          messageId: sent.messageId,
          status: sent.status,
          message: `Sent to the customer as ${settings.name}.`,
        };
      },
    }),
    defineTool({
      name: "resolve_support_conversation",
      title: "Resolve a support conversation",
      description:
        "Marks a conversation resolved; the customer sees it is, and writing again reopens it. Only with support's agent On: with Approval, draft your last reply with resolve: true and it resolves when an admin sends it. Refused when someone on the team has the conversation, and after the customer asked for a person.",
      audience: "admin",
      input: supportResolveToolInputSchema,
      annotations: resolves,
      on: true,
      async handler(input, { session }) {
        const settings = await turnedOn();
        if (settings.mode === "approval")
          throw new AgentToolFailure(
            "FORBIDDEN",
            "Support's agent needs approval: draft your last reply with draft_support_reply and resolve: true, and it resolves when an admin sends it.",
            403,
          );
        const { changed } = await services().agent.resolve(
          input.conversation,
          session.user.id,
        );
        return {
          status: "resolved",
          message: changed ? "Resolved." : "It was already resolved.",
        };
      },
    }),
    defineTool({
      name: "draft_answer_from_conversation",
      title: "Draft an answer from a support conversation",
      description:
        "Turns a resolved conversation into a draft answer in Admin → Answers, for an admin to edit and publish: the customer's question and the team's replies, with the customer's and the team's names, emails and phone numbers taken out. Give question, shortAnswer (40 to 60 words), body (Markdown) and topics to write it yourself; they're cleaned the same way. Nothing is published. Refused when support's agent is off or the conversation isn't resolved.",
      audience: "admin",
      input: supportAnswerToolInputSchema,
      annotations: drafts,
      on: true,
      async handler(input, { session }) {
        await turnedOn();
        const { conversation, ...written } = input;
        const made = await services().agent.makeAnswer(
          conversation,
          session.user.id,
          { byAgent: true, ...written },
        );
        return {
          answer: { id: made.id, path: answerPath(made.slug), status: "draft" },
          editor: absolute(made.editor),
          message: `Drafted "${made.question}" in Answers. Nothing is published until a person publishes it.`,
        };
      },
    }),
  ];
}
