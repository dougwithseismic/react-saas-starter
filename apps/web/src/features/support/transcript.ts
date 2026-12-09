/*
 * "Email me this chat" (PRD 143, part B1), in the panel's header and on
 * the app's Support page: the server sends the conversation, as the
 * customer saw it (no notes), to the address they gave. Three an hour; the
 * server says so in words past that.
 */
import {
  type SupportTranscriptInput,
  supportTranscriptSchema,
} from "@repo/contracts";
import { useMutation } from "@tanstack/react-query";
import { post, problemOf } from "../../lib/api";

const emailTranscript = (input: SupportTranscriptInput) =>
  post("/api/support/transcript", supportTranscriptSchema, input);

export const transcriptLabel = "Email me this chat";

/** The button's state for one conversation; null when it can't be sent. */
export function useTranscript(conversationId: string | null) {
  const send = useMutation({ mutationFn: emailTranscript });
  // What it says is about the conversation it was asked for, not one
  // opened since.
  const mine =
    !!conversationId && send.variables?.conversationId === conversationId;
  return {
    sending: mine && send.isPending,
    sent: mine && send.isSuccess ? send.data.email : null,
    problem: mine && send.isError ? problemOf(send.error) : null,
    send: () => {
      if (conversationId && !send.isPending) send.mutate({ conversationId });
    },
  };
}
