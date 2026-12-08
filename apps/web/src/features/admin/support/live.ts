/*
 * Admin → Support live (PRD 140): while the screen is open the stream
 * stays open on the team's topic, and each `support.changed` reads the
 * inbox again, and the open conversation when it's the one that changed.
 * Events carry ids only, so a note's words never ride the stream; a
 * `ready` or `reset` (the stream opened, or missed too much) reads both.
 * A customer's `support.typing` shows "Typing…" (typing.ts) until their
 * conversation next changes.
 */
import { realtimeTopic } from "@repo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import {
  useRealtime,
  useRealtimeEvent,
  useRealtimeTopic,
} from "../../../lib/realtime";
import { refreshSupport } from "./queries";
import { clearTyping, markTyping } from "./typing";

const supportTopic = realtimeTopic.staff("support");

export function useSupportLive(openId: string | undefined) {
  const client = useQueryClient();
  useRealtime(true);
  useRealtimeTopic(supportTopic);
  useRealtimeEvent("support.changed", ({ topic, data }) => {
    if (topic !== supportTopic) return;
    clearTyping(data.conversationId);
    refreshSupport(
      client,
      data.conversationId === openId ? data.conversationId : undefined,
    );
  });
  useRealtimeEvent("support.typing", ({ topic, data }) => {
    if (topic === supportTopic && data.who === "customer")
      markTyping(data.conversationId);
  });
  useRealtimeEvent("ready", () => refreshSupport(client, openId));
  useRealtimeEvent("reset", () => refreshSupport(client, openId));
}
