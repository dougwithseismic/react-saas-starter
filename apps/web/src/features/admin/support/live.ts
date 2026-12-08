/*
 * Admin → Support live (PRD 140): while the screen is open the stream
 * stays open on the team's topic, and each `support.changed` reads the
 * inbox again, and the open conversation when it's the one that changed.
 * Events carry ids only, so a note's words never ride the stream; a
 * `ready` or `reset` (the stream opened, or missed too much) reads both.
 */
import { realtimeTopic } from "@repo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import {
  useRealtime,
  useRealtimeEvent,
  useRealtimeTopic,
} from "../../../lib/realtime";
import { refreshSupport } from "./queries";

export const supportTopic = realtimeTopic.staff("support");

export function useSupportLive(openId: string | undefined) {
  const client = useQueryClient();
  useRealtime(true);
  useRealtimeTopic(supportTopic);
  useRealtimeEvent("support.changed", ({ topic, data }) => {
    if (topic !== supportTopic) return;
    refreshSupport(
      client,
      data.conversationId === openId ? data.conversationId : undefined,
    );
  });
  useRealtimeEvent("ready", () => refreshSupport(client, openId));
  useRealtimeEvent("reset", () => refreshSupport(client, openId));
}
