/*
 * Your agent answers support (PRD 142). The server calls no model: the
 * buyer's own agent (Claude Code over MCP, say) reads conversations and
 * answers through the support tools, under a name the owner gives it.
 *
 * - The mode, in Admin → Support → Settings → Agent: Off (the support
 *   tools that write refuse), Approval (a reply waits above the composer
 *   until an admin presses Send) or On (it goes to the customer).
 * - A customer can always ask for a person, in words ("talk to a person")
 *   or with the chat's button: the conversation goes back to Open,
 *   unassigned, and the agent stops answering there.
 * - A resolved conversation becomes a draft answer (Answers), with the
 *   customer's and the team's names, emails and numbers taken out.
 *
 * Routes (admins; the demo reads):
 * - `GET|PUT /api/admin/support/agent`
 * - `GET /api/admin/support/conversations/:id/draft`
 * - `POST /api/admin/support/drafts/:id/send`, `DELETE /api/admin/support/drafts/:id`
 * - `POST /api/admin/support/conversations/:id/answer`
 * And the customer's `POST /api/support/person`.
 */
import { z } from "zod";
import { answerLimits } from "./answers.js";
import { supportLimits, supportStatuses } from "./support.js";

export const supportAgentModes = ["off", "approval", "on"] as const;
export const supportAgentModeSchema = z.enum(supportAgentModes);
export type SupportAgentMode = z.infer<typeof supportAgentModeSchema>;
export const supportAgentModeLabels: Record<SupportAgentMode, string> = {
  off: "Off",
  approval: "Approval",
  on: "On",
};

export const supportAgentLimits = {
  /** The agent's name, as customers see it. */
  name: 60,
  /** Conversations list_support_conversations gives at most. */
  list: 50,
  /** Results search_help gives at most, per kind. */
  search: 10,
} as const;

export const supportAgentDefaultName = "Assistant";

export const supportAgentSettingsSchema = z.object({
  mode: supportAgentModeSchema,
  /** What customers see beside its replies: "Ada, the assistant". */
  name: z.string(),
});
export type SupportAgentSettings = z.infer<typeof supportAgentSettingsSchema>;
export const supportAgentSettingsInputSchema = z
  .object({
    mode: supportAgentModeSchema,
    name: z
      .string()
      .trim()
      .min(1, "Give it a name")
      .max(supportAgentLimits.name),
  })
  .strict();

/** A reply the agent drafted, waiting for an admin's Send. */
export const supportDraftSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  body: z.string(),
  /** Resolve the conversation as it goes. */
  resolve: z.boolean(),
  createdAt: z.string(),
});
export type SupportDraft = z.infer<typeof supportDraftSchema>;

/** `GET /api/admin/support/conversations/:id/draft`. */
export const supportDraftStateSchema = z.object({
  draft: supportDraftSchema.nullable(),
  /** The agent's name, for "Ada drafted a reply". */
  agentName: z.string(),
  /** The customer asked for a person: the agent stopped here. */
  handedOver: z.boolean(),
});
export type SupportDraftState = z.infer<typeof supportDraftStateSchema>;

/** Send a draft, as it is or as the admin edited it. */
export const supportDraftSendSchema = z
  .object({
    body: z.string().trim().min(1).max(supportLimits.body).optional(),
  })
  .strict();
export type SupportDraftSend = z.infer<typeof supportDraftSendSchema>;

/** "Make it an answer": the draft answer made. */
export const supportAnswerMadeSchema = z.object({
  id: z.string(),
  slug: z.string(),
  question: z.string(),
  /** Where an admin edits and publishes it. */
  editor: z.string(),
});
export type SupportAnswerMade = z.infer<typeof supportAnswerMadeSchema>;

// ---- The tools' inputs ----

const conversation = z
  .uuid()
  .describe(
    "The conversation's id, from list_support_conversations (`conversations[].id`)",
  );
const replyBody = z
  .string()
  .trim()
  .min(1)
  .max(supportLimits.body)
  .describe("Plain text the customer reads. Links are made clickable.");

export const supportListToolInputSchema = z
  .object({
    status: z
      .enum([...supportStatuses, "all"])
      .default("open")
      .describe(
        "open (the team's turn, the default), waiting (the customer's), resolved or all",
      ),
    assignee: z
      .string()
      .max(100)
      .optional()
      .describe("me, none (nobody has it), or a teammate's id"),
    since: z
      .string()
      .datetime({ offset: true })
      .optional()
      .describe("Only conversations with a message after this (ISO 8601)"),
    limit: z.number().int().min(1).max(supportAgentLimits.list).default(20),
  })
  .strict();

export const supportReadToolInputSchema = z.object({ conversation }).strict();

export const supportSearchToolInputSchema = z
  .object({
    query: z
      .string()
      .trim()
      .min(2)
      .max(200)
      .describe("Words from the customer's question"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(supportAgentLimits.search)
      .default(5)
      .describe("Results per kind (docs, answers)"),
  })
  .strict();

export const supportReplyToolInputSchema = z
  .object({
    conversation,
    body: replyBody,
    resolve: z
      .boolean()
      .optional()
      .describe("Resolve the conversation as the reply goes"),
  })
  .strict();

export const supportResolveToolInputSchema = z
  .object({ conversation })
  .strict();

export const supportAnswerToolInputSchema = z
  .object({
    conversation,
    question: z
      .string()
      .trim()
      .min(1)
      .max(answerLimits.question)
      .optional()
      .describe(
        "The question as a reader would ask it, ending in ?. Default: the customer's first message",
      ),
    shortAnswer: z
      .string()
      .trim()
      .min(1)
      .max(answerLimits.shortAnswer)
      .optional()
      .describe(
        "The direct answer in 40 to 60 words. Default: the team's first reply",
      ),
    body: z
      .string()
      .trim()
      .min(1)
      .max(answerLimits.body)
      .optional()
      .describe(
        "The full answer in Markdown. Default: the team's replies, in order",
      ),
    topics: z
      .array(z.string().trim().min(1).max(60))
      .max(answerLimits.topicsPerAnswer)
      .optional()
      .describe("Topic names or slugs, the main one first"),
  })
  .strict();

// ---- Asking for a person ----

// A handover can't be undone, so these ask plainly; the chat's button is
// there for everything else.
const asksForPersonPatterns = [
  // "talk to a person", "speak with a real human", "chat to someone"
  /\b(talk|speak|chat|get through)\s+(to|with)\s+(a|an|some|the|your)?\s*(real|actual|live)?\s*(person|human|someone|somebody|staff|team member|member of (the )?(staff|team)|operator|representative|rep)\b/i,
  // "a real person", "an actual human"
  /\b(a|an)\s+(real|actual|live)\s+(person|human)\b/i,
  // "human please", "a person please", "Human!" as the whole message
  /^\s*(a\s+)?(real\s+)?(human|person|operator)\s*,?\s*(please|pls)?[\s.!]*$/i,
  // "not a bot", "stop the bot" (not "AI-powered")
  /\b(not|no more|stop)\s+(a|the)?\s*(bot|robot|ai|assistant)\b(?!-)/i,
];

/** Whether a customer's message asks for a person instead of the agent. */
export function asksForPerson(text: string) {
  return asksForPersonPatterns.some((pattern) => pattern.test(text));
}

/** The prompt Admin → Support → Settings → Agent gives to paste. */
export function supportAgentPrompt(name: string) {
  return `Answer our open support conversations as "${name}". Call list_support_conversations with assignee none, then for each one read it with read_support_conversation and look the answer up with search_help. Reply with draft_support_reply, or send_support_reply if it's turned on, and use only what our docs and answers say. If you can't find the answer, or they want a person, leave it for the team. Never repeat anything marked internal. When a resolved conversation would help other customers, turn it into an answer with draft_answer_from_conversation.`;
}
