/*
 * Your chats, in the bubble (PRD 140 C): every conversation of theirs,
 * newest first (this browser's for a visitor, the account's once signed
 * in), with how each stands and its unread replies. Picking one shows its
 * whole history in the panel. One is open at a time, so a new chat waits
 * until the open one is resolved.
 */
import type { SupportMyConversation } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { supportConversationsOptions } from "./chat-queries";
import { fullTime, shortTime, supportStatusWords } from "./format";
import "./chats.css";

export function ChatList({
  userId,
  now,
  onPick,
}: {
  userId: string | null;
  now: number;
  onPick: (chat: SupportMyConversation) => void;
}) {
  // Read again each time it's opened: a reply or a resolve may have come
  // in since.
  const list = useQuery({
    ...supportConversationsOptions(userId),
    refetchOnMount: "always",
  });
  if (list.isPending)
    return (
      <p className="support-note" role="status">
        <LoaderCircle className="support-spin" aria-hidden="true" />
        Loading your chats…
      </p>
    );
  if (list.isError)
    return (
      <div className="support-note" role="alert">
        We couldn't load your chats.{" "}
        <button
          type="button"
          className="support-link"
          onClick={() => void list.refetch()}
        >
          Try again
        </button>
      </div>
    );
  const chats = list.data.conversations;
  if (!chats.length)
    return <p className="support-note">Your chats with us show here.</p>;
  return (
    <ul className="support-chats" aria-label="Your chats">
      {chats.map((chat) => {
        const unread = chat.unread > 0;
        return (
          <li key={chat.id}>
            <button
              type="button"
              className="support-chat"
              data-chat={chat.id}
              data-unread={unread || undefined}
              onClick={() => onPick(chat)}
            >
              <span className="support-chat-line">
                {unread && <span className="support-chat-dot" aria-hidden />}
                <span className="support-chat-subject">{chat.subject}</span>
                <time
                  dateTime={chat.lastMessageAt}
                  title={fullTime(chat.lastMessageAt)}
                  className="support-chat-time"
                >
                  {shortTime(chat.lastMessageAt, now)}
                </time>
              </span>
              <span className="support-chat-line">
                <span className="support-chat-preview">{chat.preview}</span>
                <span className="support-chat-status" data-status={chat.status}>
                  {supportStatusWords[chat.status]}
                </span>
              </span>
              {unread && (
                <span className="support-sr">
                  {chat.unread === 1
                    ? ", 1 unread reply"
                    : `, ${chat.unread} unread replies`}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
