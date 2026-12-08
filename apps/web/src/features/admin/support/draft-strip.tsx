/*
 * The agent's draft, above the composer (PRD 142). Under Approval an agent's
 * reply waits here, and the customer sees nothing until someone presses
 * Send: as it is, after Edit, or not at all with Discard. It goes out under
 * the agent's name. Nothing shows when no draft waits, or when the draft
 * can't be read: the composer is all there is then.
 */
import {
  type SupportConversation,
  type SupportDraftState,
  supportHiddenText,
  supportLimits,
} from "@repo/contracts";
import { Button, cn, Textarea, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot } from "lucide-react";
import { useId, useState } from "react";
import { problemOf } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { clock, fullTime } from "../../support/format";
import {
  discardDraft,
  draftKey,
  draftOptions,
  sendDraft,
} from "./agent-queries";
import { conversationKey, refreshSupport } from "./queries";

// Someone else sent or discarded it, the agent wrote a newer one (404), or
// a person has the conversation now and it's out of date (409).
const stale = (failure: unknown) =>
  failure instanceof ApiError &&
  (failure.status === 404 || failure.status === 409);

/** The draft Edit was pressed on, and the words so far. */
type Editing = { id: string; resolve: boolean; original: string; body: string };

export function DraftStrip({
  conversationId,
  customer,
  readOnly,
  onSent,
}: {
  conversationId: string;
  /** The customer's name, for the toast. */
  customer: string;
  readOnly: boolean;
  /** After it's sent: the conversation shows its newest message. */
  onSent?: () => void;
}) {
  const client = useQueryClient();
  const id = useId();
  const query = useQuery(draftOptions(conversationId));
  const [editing, setEditing] = useState<Editing | null>(null);
  const draft = query.data?.draft ?? null;

  const cleared = () => {
    setEditing(null);
    client.setQueryData<SupportDraftState>(draftKey(conversationId), (state) =>
      state ? { ...state, draft: null } : state,
    );
  };
  const failed = (failure: unknown) => {
    if (stale(failure)) {
      toast.error(
        failure instanceof ApiError && failure.status === 409
          ? problemOf(failure)
          : "That draft isn't waiting any more",
      );
      setEditing(null);
      void query.refetch();
      refreshSupport(client);
    } else toast.error(problemOf(failure));
  };

  const send = useMutation({
    mutationFn: ({ draftId, body }: { draftId: string; body?: string }) =>
      sendDraft(draftId, body),
    onSuccess: (result: SupportConversation, { draftId }) => {
      if (query.data?.draft?.id === draftId) cleared();
      client.setQueryData(conversationKey(conversationId), result);
      onSent?.();
      refreshSupport(client);
      toast.success(
        result.conversation.status === "resolved"
          ? `Sent to ${customer} and resolved`
          : `Sent to ${customer}`,
      );
    },
    onError: failed,
  });
  const discard = useMutation({
    mutationFn: (draftId: string) => discardDraft(draftId),
    onSuccess: (_result, draftId) => {
      if (query.data?.draft?.id === draftId) cleared();
      refreshSupport(client);
      toast.success("Draft discarded");
    },
    onError: failed,
  });

  if (!draft) return null;
  const agent = query.data?.agentName ?? "The agent";
  const hidden = draft.body === supportHiddenText;
  const busy = send.isPending || discard.isPending;
  const edited = editing?.body.trim() ?? "";
  // The agent wrote a newer draft while this one was being edited: the
  // edit can't be sent in its place unseen, so it says so.
  const replaced = editing !== null && editing.id !== draft.id;
  const sendLabel =
    (editing?.resolve ?? draft.resolve) ? "Send and resolve" : "Send";

  return (
    <section
      aria-labelledby={`${id}-title`}
      data-testid="support-draft"
      className="shrink-0 px-3 pt-1 max-sm:px-2"
    >
      <div className="grid gap-2 rounded-xl border border-tint/50 border-dashed bg-tint/5 p-2.5">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-0.5 text-[11px] text-muted-foreground">
          <Bot aria-hidden className="size-3 shrink-0 text-tint" />
          <h3 id={`${id}-title`} className="font-[550] text-foreground">
            {agent} drafted a reply{draft.resolve && " that resolves it"}
          </h3>
          <span aria-hidden>·</span>
          <time dateTime={draft.createdAt} title={fullTime(draft.createdAt)}>
            {clock(draft.createdAt)}
          </time>
          <span className="ml-auto">
            {customer} sees nothing until you send it.
          </span>
        </div>
        {editing === null ? (
          <p
            className={cn(
              "max-h-48 overflow-y-auto whitespace-pre-wrap break-words px-0.5 text-foreground leading-[1.55] [overflow-wrap:anywhere]",
              hidden && "italic opacity-70",
            )}
          >
            {draft.body}
          </p>
        ) : (
          <>
            <label htmlFor={`${id}-edit`} className="sr-only">
              Edit the reply to {customer}
            </label>
            <Textarea
              id={`${id}-edit`}
              autoFocus
              rows={4}
              value={editing.body}
              maxLength={supportLimits.body}
              disabled={busy}
              onChange={(event) =>
                setEditing({ ...editing, body: event.target.value })
              }
              className="max-h-60 bg-panel"
            />
            {replaced && (
              <p role="status" className="px-0.5 text-[12px] text-warning">
                {agent} wrote a newer draft while you were editing. Copy your
                edit if you need it, then Cancel to read the new one.
              </p>
            )}
          </>
        )}
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {editing === null ? (
            <>
              <Button
                variant="ghost"
                disabled={readOnly || busy}
                loading={discard.isPending}
                onClick={() => discard.mutate(draft.id)}
              >
                Discard
              </Button>
              <Button
                variant="secondary"
                disabled={readOnly || busy || hidden}
                onClick={() =>
                  setEditing({
                    id: draft.id,
                    resolve: draft.resolve,
                    original: draft.body,
                    body: draft.body,
                  })
                }
              >
                Edit
              </Button>
              <Button
                disabled={readOnly || busy}
                loading={send.isPending}
                onClick={() => send.mutate({ draftId: draft.id })}
              >
                {sendLabel}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setEditing(null)}
              >
                Cancel
              </Button>
              <Button
                disabled={readOnly || busy || !edited || replaced}
                loading={send.isPending}
                onClick={() =>
                  send.mutate({
                    draftId: editing.id,
                    body:
                      edited === editing.original.trim() ? undefined : edited,
                  })
                }
              >
                {sendLabel}
              </Button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
