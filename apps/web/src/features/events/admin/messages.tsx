/*
 * Admin → Events → People, part C2 (PRD 147): the event's messages to its
 * attendees (each opens on the email canvas, full window), and what
 * attendees answered when the after-event email asked how it was.
 */
import {
  type AdminCommunityEvent,
  eventFeedbackScoreLabels,
} from "@repo/contracts";
import { Badge, Button, ConfirmAction, SettingsCard, toast } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Mail } from "lucide-react";
import { queryClient } from "../../../lib/query-client";
import { useReadOnly } from "../../admin/export-link";
import { count, people, when } from "../../newsletter/admin/shared";
import {
  createMessage,
  deleteMessage,
  feedbackSummaryOptions,
  messageListOptions,
  messagesKey,
} from "../messages/queries";

const statusBadges = {
  draft: { label: "Draft", variant: "outline" },
  sending: { label: "Sending", variant: "tint" },
  sent: { label: "Sent", variant: "success" },
} as const;

/** Its messages, newest first, and a new one to everyone. */
export function MessagesCard({ event }: { event: AdminCommunityEvent }) {
  const readOnly = useReadOnly();
  const navigate = useNavigate();
  const list = useQuery(messageListOptions(event.id));
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: messagesKey(event.id) });
  const create = useMutation({
    mutationFn: () => createMessage(event.id),
    onSuccess: (made) => {
      refresh();
      void navigate({
        to: "/admin/events/$eventId/messages/$messageId",
        params: { eventId: event.id, messageId: made.id },
      });
    },
    onError: (error) => toast.error(error.message),
  });
  const remove = useMutation({
    mutationFn: (messageId: string) => deleteMessage(event.id, messageId),
    onSuccess: () => {
      refresh();
      toast.success("Deleted the draft");
    },
    onError: (error) => toast.error(error.message),
  });
  const messages = list.data?.messages ?? [];
  return (
    <SettingsCard
      title="Messages to attendees"
      description="Email everyone with a ticket or a place, or only some tiers, through the newsletter's sending. Reminders go a day and an hour before on their own, and a thank-you two hours after it ends."
    >
      <div className="grid gap-3" data-testid="event-messages">
        {!readOnly && (
          <Button
            className="justify-self-start"
            disabled={create.isPending}
            onClick={() => create.mutate()}
          >
            <Mail />
            Email attendees
          </Button>
        )}
        {list.isError ? (
          <p className="text-destructive">{list.error.message}</p>
        ) : !list.data ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : messages.length === 0 ? (
          <p className="text-muted-foreground">No messages yet.</p>
        ) : (
          <ul className="grid divide-y divide-(--fr-panel-divider)">
            {messages.map((message) => {
              const badge = statusBadges[message.status];
              return (
                <li
                  key={message.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <Link
                    to="/admin/events/$eventId/messages/$messageId"
                    params={{ eventId: event.id, messageId: message.id }}
                    className="grid min-w-0 hover:underline"
                  >
                    <span className="truncate font-[550] text-foreground">
                      {message.subject || "No subject yet"}
                    </span>
                    <span className="truncate text-muted-foreground">
                      {message.status === "draft"
                        ? `Saved ${when(message.updatedAt)}`
                        : `${message.status === "sent" ? "Sent" : "Sending"} to ${people(message.recipients)}${message.sentAt ? ` on ${when(message.sentAt)}` : ""}${message.skipped ? ` · ${count(message.skipped)} skipped` : ""}${message.failed ? ` · ${count(message.failed)} failed` : ""}`}
                    </span>
                  </Link>
                  <span className="flex items-center gap-1.5">
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                    {message.status === "draft" && !readOnly && (
                      <ConfirmAction
                        size="sm"
                        title="Delete this draft?"
                        description={`“${message.subject || "No subject yet"}” goes for good. Nobody got it.`}
                        confirmLabel="Delete it"
                        disabled={remove.isPending}
                        onConfirm={() => remove.mutate(message.id)}
                      >
                        Delete
                      </ConfirmAction>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SettingsCard>
  );
}

/** What attendees said when the after-event email asked; once anyone has. */
export function FeedbackCard({ event }: { event: AdminCommunityEvent }) {
  const summary = useQuery(feedbackSummaryOptions(event.id));
  if (!summary.data || summary.data.count === 0) return null;
  const { average, scores, answers } = summary.data;
  const most = Math.max(...scores, 1);
  return (
    <SettingsCard
      title="How it went"
      description="What attendees answered when the email after the event asked how it was."
    >
      <div className="grid gap-4" data-testid="event-feedback">
        <p className="text-foreground">
          <strong className="font-[650] text-[15px]">
            {average === null ? "—" : `${average} of 5`}
          </strong>{" "}
          <span className="text-muted-foreground">
            from {people(summary.data.count)}
          </span>
        </p>
        <dl className="grid gap-1">
          {[5, 4, 3, 2, 1].map((score) => (
            <div
              key={score}
              className="grid grid-cols-[88px_1fr_40px] items-center gap-2"
            >
              <dt className="text-muted-foreground">
                {score} · {eventFeedbackScoreLabels[score]}
              </dt>
              <span
                aria-hidden="true"
                className="h-1.5 rounded-full bg-(--fr-input)"
              >
                <span
                  className="block h-full rounded-full bg-tint"
                  style={{
                    width: `${((scores[score - 1] ?? 0) / most) * 100}%`,
                  }}
                />
              </span>
              <dd className="text-right text-foreground tabular-nums">
                {count(scores[score - 1] ?? 0)}
              </dd>
            </div>
          ))}
        </dl>
        {answers.some((answer) => answer.comment) && (
          <ul className="grid divide-y divide-(--fr-panel-divider)">
            {answers
              .filter((answer) => answer.comment)
              .map((answer, index) => (
                // Names can repeat, and a viewer's are masked alike.
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
                <li key={index} className="grid gap-0.5 py-2">
                  <span className="text-foreground leading-[1.5]">
                    “{answer.comment}”
                  </span>
                  <span className="text-muted-foreground">
                    {answer.name} · {answer.score} of 5 · {when(answer.at)}
                  </span>
                </li>
              ))}
          </ul>
        )}
      </div>
    </SettingsCard>
  );
}
