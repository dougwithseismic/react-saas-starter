/*
 * Direct messages for agents (PRD 118, part A): a member's agent reads that
 * member's own inbox and conversations, nobody else's, by the same rules
 * as the app (members of the community only; a read-only account reads
 * counts, never what anyone wrote). Reading here doesn't mark anything
 * read. Agents don't send messages. An admin acting as the member reads
 * none of it, here any more than in the app.
 */
import { communityHref } from "@repo/contracts";
import { z } from "zod";
import type { Session } from "../../lib/context.js";
import { privacyFor } from "../../lib/demo-privacy.js";
import type { Community } from "../community/service.js";
import type { Messages } from "../messages/service.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  noInput,
} from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;

export const impersonatingText =
  "An admin acting as a member can't read their messages";

// Admins don't read members' messages (PRD 118). The app's routes refuse an
// impersonation in the middleware; tools take the same cookie, so they
// refuse it here.
function notImpersonating(session: Session) {
  if (session.session.impersonatedBy)
    throw new AgentToolFailure("FORBIDDEN", impersonatingText, 403);
}

const conversationInputSchema = z
  .object({
    conversation: z
      .uuid()
      .describe(
        "The conversation's id, from my_messages (`conversations[].id`)",
      ),
    before: z
      .uuid()
      .optional()
      .describe(
        "A message's id: the page of older messages before it (`messages[0].id` when `more` is true)",
      ),
  })
  .strict();

export function messageTools({
  community,
  messages,
}: {
  community?: Pick<Community, "scopeFor" | "settings">;
  messages?: Pick<Messages, "inbox" | "conversation">;
}): AgentTool[] {
  const services = () => {
    if (!community || !messages)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Messages aren't available here",
        503,
      );
    return { community, messages };
  };
  const scopeOf = (user: {
    id: string;
    name: string;
    email: string;
    role?: string | null;
  }) =>
    services().community.scopeFor({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role ?? "user",
    });
  return [
    defineTool({
      name: "my_messages",
      title: "Read my message inbox",
      description:
        "The signed-in member's own direct-message conversations, latest first: who each is with, the latest message, how many are unread, and the conversation's address. Only their own; reading doesn't mark anything read. Open one with read_my_conversation.",
      audience: "user",
      input: noInput,
      annotations: readOnly,
      async handler(_input, { session }) {
        notImpersonating(session);
        const { community, messages } = services();
        const scope = await scopeOf(session.user);
        const [inbox, { path }] = await Promise.all([
          messages.inbox(scope, privacyFor(session.user)),
          community.settings(),
        ]);
        return {
          ...inbox,
          conversations: inbox.conversations.map((each) => ({
            ...each,
            href: communityHref.conversation(path, each.id),
          })),
        };
      },
    }),
    defineTool({
      name: "read_my_conversation",
      title: "Read one of my conversations",
      description:
        "One of the signed-in member's own conversations: its messages oldest first (the latest page, or the page before `before`), whether there are older ones, and whether they can write in it now and if not why. Reading doesn't mark it read.",
      audience: "user",
      input: conversationInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        notImpersonating(session);
        const { messages } = services();
        const scope = await scopeOf(session.user);
        return messages.conversation(
          scope,
          input.conversation,
          { before: input.before },
          privacyFor(session.user),
        );
      },
    }),
  ];
}
