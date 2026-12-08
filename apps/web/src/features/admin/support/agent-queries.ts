/*
 * Your agent answers support (PRD 142): the agent's mode and name, the
 * draft waiting in a conversation (Send, Edit and Send, Discard) and Make
 * it an answer. The routes and shapes are in
 * packages/contracts/src/support-agent.ts. The draft sits under the
 * conversation's key, so a live change or a write refreshes it with the
 * conversation.
 */
import {
  type SupportAgentSettings,
  supportAgentSettingsSchema,
  supportAnswerMadeSchema,
  supportConversationSchema,
  supportDraftStateSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api, post, remove } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { conversationKey, supportKey } from "./queries";

const base = "/api/admin/support";

export const agentKey = [...supportKey, "agent"] as const;
export const draftKey = (conversationId: string) =>
  [...conversationKey(conversationId), "draft"] as const;

export const supportAgentOptions = queryOptions({
  queryKey: agentKey,
  queryFn: ({ signal }) =>
    api(`${base}/agent`, supportAgentSettingsSchema, signal),
});
export const saveSupportAgent = (input: SupportAgentSettings) =>
  post(`${base}/agent`, supportAgentSettingsSchema, input, "PUT");

export const draftOptions = (conversationId: string) =>
  queryOptions({
    queryKey: draftKey(conversationId),
    queryFn: ({ signal }) =>
      api(
        `${base}/conversations/${encodeURIComponent(conversationId)}/draft`,
        supportDraftStateSchema,
        signal,
      ),
    // A draft that can't be read shows nothing: no point asking again.
    retry: (count, error) =>
      !(error instanceof ApiError && error.status < 500) && count < 2,
  });

/** Sends the draft, as it is or with the admin's edit: the conversation. */
export const sendDraft = (draftId: string, body?: string) =>
  post(
    `${base}/drafts/${encodeURIComponent(draftId)}/send`,
    supportConversationSchema,
    body === undefined ? {} : { body },
  );
export const discardDraft = (draftId: string) =>
  remove(`${base}/drafts/${encodeURIComponent(draftId)}`);

/** A draft answer from a resolved conversation, names taken out. */
export const makeAnswer = (conversationId: string) =>
  post(
    `${base}/conversations/${encodeURIComponent(conversationId)}/answer`,
    supportAnswerMadeSchema,
  );
