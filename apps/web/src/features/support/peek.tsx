/*
 * A hello from Admin → Live peeking above the chat button (PRD 141, part
 * B; hello.ts): who said it and their words, which open the panel, and a
 * close that waves it away. It goes once the hello's read (the panel marks
 * it so) or another conversation is the bubble's.
 */
import { liveChatLimits, type SupportThread } from "@repo/contracts";
import { X } from "lucide-react";
import { hidePeek, usePeek } from "./hello";
import "./peek.css";

const clipped = (body: string) => {
  const line = body.replace(/\s+/g, " ").trim();
  return line.length > liveChatLimits.peek
    ? `${line.slice(0, liveChatLimits.peek - 1)}…`
    : line;
};

/** Inside the launcher's root, which places it and gives it its colours. */
export function HelloPeek({
  thread,
  onOpen,
}: {
  thread: SupportThread | null;
  onOpen: () => void;
}) {
  const peeking = usePeek();
  const hello =
    thread && peeking === thread.id && thread.unread > 0
      ? thread.messages.filter((message) => message.kind === "team").at(-1)
      : undefined;
  const who = hello?.author?.name ?? "The team";
  const words = hello ? clipped(hello.body) : "";
  return (
    <>
      {/* Always there, so the hello is read out as it arrives. */}
      <p className="support-sr" aria-live="polite" aria-atomic="true">
        {hello ? `${who} says: ${words}` : ""}
      </p>
      {hello && (
        <div className="support-peek">
          <button
            type="button"
            className="support-peek-open"
            onClick={() => {
              hidePeek();
              onOpen();
            }}
          >
            <span className="support-peek-who">{who}</span>
            <span className="support-peek-text">{words}</span>
          </button>
          <button
            type="button"
            className="support-peek-close"
            aria-label={`Dismiss ${who}'s message`}
            onClick={hidePeek}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
