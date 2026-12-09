/*
 * A support conversation's messages as the team reads them (PRD 140):
 * oldest first, a day's heading between days, the customer's on the left,
 * the team's on the right with who wrote them, notes in yellow (the team's
 * alone), and events (assigned, resolved, reopened) as small centred
 * lines. "Seen" sits under the team's last message once the customer has
 * read it, and "Typing…" after the last while the customer types (part
 * B1). Text is plain; links are made clickable, nothing else is read.
 * Files show under their message, a note's inside it (part B2).
 */
import {
  linkParts,
  type SupportMessage,
  supportErasedText,
  supportHiddenText,
} from "@repo/contracts";
import { Avatar, cn } from "@repo/ui";
import { Bot, Lock } from "lucide-react";
import { Fragment } from "react";
import { MessageFiles } from "../../support/attachments";
import { clock, dayLabel, fullTime, sameDay } from "../../support/format";
import { EventLine, TypingBubble } from "../../support/thread";

/** Messages this close together from the same person share one byline. */
const groupMs = 5 * 60_000;

const who = (message: SupportMessage) =>
  message.kind === "customer"
    ? "customer"
    : (message.author?.id ?? message.kind);

/** Whether the next message carries on this one's group (same person, same kind, soon after). */
function continues(message: SupportMessage, next: SupportMessage | undefined) {
  if (!next || message.kind === "event" || next.kind === "event") return false;
  return (
    next.kind === message.kind &&
    who(next) === who(message) &&
    Date.parse(next.createdAt) - Date.parse(message.createdAt) < groupMs &&
    sameDay(message.createdAt, next.createdAt)
  );
}

function MessageText({ body }: { body: string }) {
  if (body === supportHiddenText || body === supportErasedText)
    return <span className="italic opacity-70">{body}</span>;
  return (
    <>
      {linkParts(body).map((part, index) =>
        part.kind === "link" ? (
          <a
            // Parts never reorder.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={index}
            href={part.href}
            target="_blank"
            rel="noreferrer noopener"
            className="underline decoration-current/40 underline-offset-2 hover:decoration-current"
          >
            {part.text}
          </a>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts never reorder
          <Fragment key={index}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}

function MessageItem({
  message,
  customer,
  byline = true,
  seen = false,
}: {
  message: SupportMessage;
  /** The customer's name, for their messages. */
  customer: string;
  /** The last of a group shows who and when. */
  byline?: boolean;
  seen?: boolean;
}) {
  const time = (
    <time dateTime={message.createdAt} title={fullTime(message.createdAt)}>
      {clock(message.createdAt)}
    </time>
  );
  if (message.kind === "event")
    return <EventLine message={message} className="py-1.5" />;
  const mine = message.kind !== "customer";
  const note = message.kind === "note";
  const author = mine ? (message.author?.name ?? "The team") : customer;
  return (
    <li
      data-kind={message.kind}
      className={cn(
        "flex items-end gap-2",
        mine ? "flex-row-reverse pl-8 max-sm:pl-4" : "pr-8 max-sm:pr-4",
        byline ? "pb-2.5" : "pb-0.5",
      )}
    >
      <span className="w-6 shrink-0" aria-hidden>
        {byline && (
          <Avatar
            name={author}
            src={mine ? message.author?.image : null}
            size="md"
            className="size-6 text-[10px]"
          />
        )}
      </span>
      <div
        className={cn(
          "grid min-w-0 max-w-[min(36rem,100%)] gap-1",
          mine ? "justify-items-end" : "justify-items-start",
        )}
      >
        {(message.body || note) && (
          <div
            className={cn(
              "min-w-0 whitespace-pre-wrap break-words px-3 py-2 leading-[1.55] [overflow-wrap:anywhere]",
              note
                ? "rounded-xl border border-warning/35 bg-warning-dimmed text-foreground"
                : mine
                  ? "rounded-2xl bg-tint text-white"
                  : "rounded-2xl bg-muted text-foreground",
              !note && byline && (mine ? "rounded-br-md" : "rounded-bl-md"),
            )}
          >
            <span className="sr-only">
              {note ? `Note from ${author}: ` : `${author}: `}
            </span>
            {note && (
              <span
                aria-hidden
                className="mb-1 flex items-center gap-1 font-[550] text-[11px] text-warning"
              >
                <Lock className="size-2.5" />
                Note — only the team sees this
              </span>
            )}
            {message.body && <MessageText body={message.body} />}
            {note && <MessageFiles files={message.attachments} />}
          </div>
        )}
        {!note && <MessageFiles files={message.attachments} />}
        {byline && (
          <span className="px-1 text-[11px] text-muted-foreground">
            {message.byAgent && (
              <Bot
                aria-hidden
                className="mr-1 inline size-3 align-[-2px] text-tint"
              />
            )}
            {author}
            {message.byAgent && " (agent)"} · {time}
            {seen && <span className="text-foreground/70"> · Seen</span>}
          </span>
        )}
      </div>
    </li>
  );
}

/** The team's last reply, if the customer has read up to it. */
export function seenMessageId(
  messages: readonly SupportMessage[],
  customerReadAt: string | null,
) {
  const last = [...messages]
    .reverse()
    .find((message) => message.kind === "team");
  if (!last || !customerReadAt) return null;
  return Date.parse(customerReadAt) >= Date.parse(last.createdAt)
    ? last.id
    : null;
}

export function MessageList({
  messages,
  customer,
  customerReadAt,
  typing = false,
}: {
  messages: readonly SupportMessage[];
  customer: string;
  customerReadAt: string | null;
  /** The customer is typing now. */
  typing?: boolean;
}) {
  const seen = seenMessageId(messages, customerReadAt);
  return (
    <ol aria-label="Messages, oldest first" className="grid content-end">
      {messages.map((message, index) => {
        const previous = messages[index - 1];
        const newDay =
          !previous || !sameDay(previous.createdAt, message.createdAt);
        return (
          <Fragment key={message.id}>
            {newDay && (
              <li className="sticky top-0 z-[1] flex justify-center py-2">
                <span className="rounded-full bg-background/90 px-2 py-0.5 font-[550] text-[11px] text-muted-foreground shadow-card backdrop-blur">
                  {dayLabel(message.createdAt)}
                </span>
              </li>
            )}
            <MessageItem
              message={message}
              customer={customer}
              byline={
                !continues(message, messages[index + 1]) || seen === message.id
              }
              seen={seen === message.id}
            />
          </Fragment>
        );
      })}
      {/* Where their next message will land. */}
      {typing && (
        <TypingBubble
          who={{ name: customer, image: null }}
          label="Typing…"
          spoken={`${customer} is typing…`}
          className="pr-8 pb-2.5"
          faceClassName="size-6"
        />
      )}
    </ol>
  );
}
