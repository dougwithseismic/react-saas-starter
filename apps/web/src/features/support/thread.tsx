/*
 * A conversation as its customer reads it (PRD 140), shared by the bubble's
 * panel and the app's Support page: messages arranged into days, events
 * and runs from one side, links made clickable (never HTML), "Seen" under
 * their latest message once the team has read it, who's typing, marking
 * it read, help that may answer a first message, and the words for when
 * the team is away. `TypingBubble` and `EventLine` are the Support page's
 * and Admin → Support's alike (the bubble draws its own, in panel.css).
 */
import {
  linkParts,
  type SupportMessage,
  type SupportTeammate,
  type SupportThread,
  supportLimits,
} from "@repo/contracts";
import { Avatar, cn } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type HelpLink, helpOptions, readSupport } from "./chat-queries";
import { backLabel, clock, dayLabel, fullTime } from "./format";

const groupGapMs = 5 * 60_000;

/** A message's text with its web addresses as links; never HTML. */
export function Linked({ text }: { text: string }) {
  return (
    <>
      {linkParts(text).map((part, index) =>
        part.kind === "link" ? (
          <a
            // Parts never reorder.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={index}
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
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

export type Group = {
  type: "group";
  side: "customer" | "team";
  author: SupportTeammate | null;
  messages: SupportMessage[];
};
export type Item =
  | { type: "day"; key: string; label: string }
  | { type: "event"; message: SupportMessage }
  | Group;

const dayOf = (iso: string) => new Date(iso).toDateString();

/**
 * Day lines (none for a conversation that's all today), events, and runs
 * of messages from one side (one teammate) written within a few minutes
 * of each other. Notes never reach the customer; any that did would be
 * left out here too.
 */
export function arrange(messages: SupportMessage[], now: number): Item[] {
  const items: Item[] = [];
  let day = dayOf(new Date(now).toISOString());
  let group: Group | null = null;
  for (const message of messages) {
    if (message.kind === "note") continue;
    const on = dayOf(message.createdAt);
    if (on !== day) {
      items.push({
        type: "day",
        key: on,
        label: dayLabel(message.createdAt, now),
      });
      day = on;
      group = null;
    }
    if (message.kind === "event") {
      items.push({ type: "event", message });
      group = null;
      continue;
    }
    const side = message.kind === "customer" ? "customer" : "team";
    const last = group?.messages.at(-1);
    if (
      group &&
      last &&
      group.side === side &&
      (side === "customer" || group.author?.id === message.author?.id) &&
      Date.parse(message.createdAt) - Date.parse(last.createdAt) < groupGapMs
    )
      group.messages.push(message);
    else {
      group = {
        type: "group",
        side,
        author: message.author,
        messages: [message],
      };
      items.push(group);
    }
  }
  return items;
}

/** Their latest message, once the team has read up to it; else null. */
export function seenByTeamId(
  thread: Pick<SupportThread, "messages" | "teamReadAt"> | null,
) {
  if (!thread?.teamReadAt) return null;
  const latest = thread.messages
    .filter((message) => message.kind === "customer")
    .at(-1);
  if (!latest) return null;
  return Date.parse(thread.teamReadAt) >= Date.parse(latest.createdAt)
    ? latest.id
    : null;
}

/** The newest message's id: a new one clears "is typing…". */
export const newestId = (thread: Pick<SupportThread, "messages"> | null) =>
  thread?.messages.at(-1)?.id;

/** "We're away right now. Back Monday at 9:00." */
export function awayText(back: Date | null, now = Date.now()) {
  return back
    ? `We're away right now. Back ${backLabel(back, now)}.`
    : "We're away right now.";
}

/** "Ana", "Ana and Ben", "Ana, Ben and Cy". */
export function namesText(names: readonly string[]) {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Who's typing, by the name the signal gave: their face if it's known. */
export function typistOf(
  name: string | null,
  messages: readonly SupportMessage[],
  team: readonly Pick<SupportTeammate, "name" | "image">[] = [],
): Pick<SupportTeammate, "name" | "image"> | null {
  if (!name) return null;
  return (
    messages
      .flatMap((message) => message.author ?? [])
      .find((teammate) => teammate.name === name) ??
    team.find((teammate) => teammate.name === name) ?? { name, image: null }
  );
}

/* Hooks ----------------------------------------------------------------- */

/** The time, kept current every half a minute while `on` ("Just now"). */
export function useNow(on = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [on]);
  return now;
}

/**
 * Marks the conversation read while `enabled`, the tab is in view and the
 * team has written something unread. `key` says what's been read up to:
 * it's marked once for each, and again after a mark that failed, or once
 * it read as read and then unread again (a reload that read before the
 * mark landed, arriving after it).
 */
export function useMarkRead(
  thread: Pick<SupportThread, "id" | "unread"> | null,
  {
    enabled,
    key,
    onRead,
  }: {
    enabled: boolean;
    key: string | null;
    /** Once it's marked: what the caller's copies should say now. */
    onRead: (conversationId: string) => void;
  },
) {
  const marked = useRef<string | null>(null);
  const latest = useRef(onRead);
  useLayoutEffect(() => {
    latest.current = onRead;
  });
  const { mutate } = useMutation({
    mutationFn: (conversationId: string) => readSupport(conversationId),
    // Not marked after all: the next look tries again.
    onError: () => {
      marked.current = null;
    },
    onSuccess: (_result, conversationId) => latest.current(conversationId),
  });
  const id = thread?.id;
  const unread = thread?.unread ?? 0;
  useEffect(() => {
    if (unread === 0) marked.current = null;
    if (!enabled || !id || !key || unread === 0) return;
    const check = () => {
      if (document.visibilityState !== "visible" || marked.current === key)
        return;
      marked.current = key;
      mutate(id);
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [enabled, id, key, unread, mutate]);
}

const noHelp: readonly HelpLink[] = [];

/**
 * Guides and answers that may answer what's being typed, while `on` and
 * once there are a few characters to go on.
 */
export function useHelpSuggestions(
  words: string,
  on: boolean,
  limit: number = supportLimits.suggestions,
) {
  const suggesting = on && words.length >= supportLimits.suggestFrom;
  const help = useQuery({ ...helpOptions(words, limit), enabled: suggesting });
  return suggesting ? (help.data ?? noHelp) : noHelp;
}

/* Shared pieces --------------------------------------------------------- */

/**
 * Someone writing: their face, three dots, and a line ("Ana is typing…").
 * `spoken` is what a screen reader hears when the line leaves out who.
 */
export function TypingBubble({
  who,
  label,
  spoken,
  className,
  faceClassName,
}: {
  who: Pick<SupportTeammate, "name" | "image">;
  label: string;
  spoken?: string;
  className?: string;
  /** The face's size. */
  faceClassName?: string;
}) {
  return (
    <li data-kind="typing" className={cn("flex items-end gap-2", className)}>
      <span className="shrink-0" aria-hidden>
        <Avatar
          name={who.name}
          src={who.image}
          size="md"
          className={cn("text-[10px]", faceClassName)}
        />
      </span>
      <div className="grid justify-items-start gap-1">
        <span
          aria-hidden
          className="flex h-[37px] items-center gap-1 rounded-2xl rounded-bl-md bg-muted px-3.5"
        >
          {[0, 160, 320].map((delay) => (
            <span
              key={delay}
              style={{ animationDelay: `${delay}ms` }}
              className="size-1.5 animate-pulse rounded-full bg-muted-foreground motion-reduce:animate-none"
            />
          ))}
        </span>
        <span className="px-1 text-[11px] text-muted-foreground">
          {spoken ? (
            <>
              <span className="sr-only">{spoken}</span>
              <span aria-hidden>{label}</span>
            </>
          ) : (
            label
          )}
        </span>
      </div>
    </li>
  );
}

/** An event (assigned, resolved, reopened) as a small centred line. */
export function EventLine({
  message,
  className,
}: {
  message: Pick<SupportMessage, "body" | "createdAt">;
  className?: string;
}) {
  return (
    <li
      data-kind="event"
      className={cn(
        "flex items-center gap-2 text-[11px] text-muted-foreground",
        className,
      )}
    >
      <span aria-hidden className="h-px flex-1 bg-border" />
      <span className="min-w-0 text-center">
        {message.body} ·{" "}
        <time dateTime={message.createdAt} title={fullTime(message.createdAt)}>
          {clock(message.createdAt)}
        </time>
      </span>
      <span aria-hidden className="h-px flex-1 bg-border" />
    </li>
  );
}
