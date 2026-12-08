/*
 * Web push in this browser (PRD 102, part D), for whatever offers it: the
 * notifications page, and support chat's "Turn on notifications" (PRD
 * 140, part B2). Push is asked for only when the member taps the button,
 * never on load. A browser it's on in for this member is sent to the
 * server again, so the server still has it (it keeps a member's newest
 * browsers only); an offer that only needs to know whether it's on can
 * skip that.
 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { sessionOptions } from "../auth/queries";
import {
  type DevicePush,
  devicePush,
  notePushOwner,
  pushOwner,
  subscribeDevice,
  subscriptionBody,
  unsubscribeDevice,
} from "../install/device";
import { pushKeyOptions, subscribePush, unsubscribePush } from "./queries";

export function useDevicePush(readOnly: boolean, { resend = true } = {}) {
  const key = useQuery(pushKeyOptions);
  const session = useQuery(sessionOptions);
  const [state, setState] = useState<DevicePush | null>(null);
  const userId = session.data?.user.id;
  useEffect(() => {
    let live = true;
    devicePush()
      .then((found) => {
        if (!live) return;
        setState(found.state);
        if (
          found.subscription &&
          found.state === "on" &&
          resend &&
          !readOnly &&
          userId &&
          pushOwner() === userId
        )
          void subscribePush(subscriptionBody(found.subscription)).catch(
            () => undefined,
          );
      })
      .catch(() => live && setState("unsupported"));
    return () => {
      live = false;
    };
  }, [readOnly, resend, userId]);
  const turnOn = useMutation({
    mutationFn: async (publicKey: string): Promise<DevicePush> => {
      const subscription = await subscribeDevice(publicKey);
      if (!subscription)
        return Notification.permission === "denied" ? "blocked" : "off";
      try {
        await subscribePush(subscriptionBody(subscription));
        if (userId) notePushOwner(userId);
      } catch (error) {
        // The server didn't take it: nothing would arrive, so it's off here.
        await subscription.unsubscribe().catch(() => false);
        throw error;
      }
      return "on";
    },
    onSuccess: setState,
  });
  const turnOff = useMutation({
    mutationFn: async () => {
      const endpoint = await unsubscribeDevice();
      if (endpoint) await unsubscribePush(endpoint).catch(() => undefined);
    },
    onSuccess: () => setState("off"),
  });
  const publicKey =
    key.data?.enabled && key.data.publicKey ? key.data.publicKey : null;
  return {
    key,
    /** How it is in this browser; null while it's being checked. */
    state,
    /** The site's key, when push is set up. */
    publicKey,
    turnOn,
    turnOff,
    busy: turnOn.isPending || turnOff.isPending,
  };
}
