/*
 * A new reply from the team, said aloud wherever focus is (PRD 140): the
 * bubble's launcher and the app's Support page each put it in a polite
 * live region while a conversation is open, and for a signed-in customer
 * it makes a short sound too (part B2, reply-sound.ts). The replies a
 * conversation opened with aren't news; one that arrives after is.
 */
import { type SupportMessage, supportFilesText } from "@repo/contracts";
import { useEffect, useRef, useState } from "react";
import { playReplySound } from "./reply-sound";

/** A message's first words, for the screen reader. */
function excerpt(body: string) {
  const line = body.replace(/\s+/g, " ").trim();
  return line.length > 120 ? `${line.slice(0, 117)}…` : line;
}

/**
 * "New reply from Ana: …" for the newest reply to arrive in `messages`
 * (null: no conversation yet), with a setter for other news of the same
 * conversation (the Support page's "Ana is typing…"). `chime`: and the
 * sound, for someone signed in.
 */
export function useReplyNews(
  messages: readonly SupportMessage[] | null,
  { chime = false }: { chime?: boolean } = {},
) {
  const [news, setNews] = useState("");
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!messages) return;
    const team = messages.filter((message) => message.kind === "team");
    const seen = known.current;
    if (!seen) {
      known.current = new Set(team.map((message) => message.id));
      return;
    }
    const fresh = team.filter((message) => !seen.has(message.id));
    for (const message of fresh) seen.add(message.id);
    const last = fresh.at(-1);
    if (!last) return;
    const words =
      excerpt(last.body) || supportFilesText(last.attachments.length || 1);
    setNews(`New reply from ${last.author?.name ?? "the team"}: ${words}`);
    if (chime) playReplySound();
  }, [messages, chime]);
  return [news, setNews] as const;
}
