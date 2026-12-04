/*
 * The notifications page's own parts for the installed app (PRD 102, part
 * D): the recent notifications, which the phone tab bar's Notifications
 * opens to, and notifications on this device (web push). Push is asked for
 * only when the member taps "Turn on notifications", never on load; a site
 * without VAPID keys says it isn't set up.
 */
import { communityPushOffText } from "@repo/contracts";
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
import { NotificationItems, useNotificationList } from "./bell";
import {
  problemOf,
  pushKeyOptions,
  subscribePush,
  unsubscribePush,
} from "./queries";

export function RecentNotifications({ readOnly }: { readOnly: boolean }) {
  const { list, markRead, open } = useNotificationList(readOnly);
  const unread = list.data?.unread ?? 0;
  return (
    <section
      className="cm-card cm-settings-section cm-recent"
      aria-labelledby="cm-recent-heading"
    >
      <div className="cm-recent-head">
        <h2 id="cm-recent-heading" className="cm-section-title">
          Recent
        </h2>
        {unread > 0 && !readOnly && (
          <button
            type="button"
            className="cm-bell-all"
            disabled={markRead.isPending}
            onClick={() => markRead.mutate(undefined)}
          >
            Mark all read
          </button>
        )}
      </div>
      <NotificationItems list={list} open={open} />
    </section>
  );
}

const stateNotes: Partial<Record<DevicePush, string>> = {
  unsupported: "This browser can't show notifications from this site.",
  "needs-install":
    "On iPhone and iPad, add this site to your home screen first: tap Share, then Add to Home Screen, and open it from there.",
  blocked:
    "Notifications from this site are blocked in your browser's settings. Allow them there, then come back here.",
};

/** Notifications on this device: web push, opt-in. */
export function DevicePushSection({ readOnly }: { readOnly: boolean }) {
  const key = useQuery(pushKeyOptions);
  const session = useQuery(sessionOptions);
  const [state, setState] = useState<DevicePush | null>(null);
  const userId = session.data?.user.id;
  // How it is in this browser now. One on for this member is sent again,
  // so the server still has it (it keeps a member's newest browsers only).
  useEffect(() => {
    let live = true;
    devicePush()
      .then((found) => {
        if (!live) return;
        setState(found.state);
        if (
          found.subscription &&
          found.state === "on" &&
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
  }, [readOnly, userId]);
  const turnOn = useMutation({
    mutationFn: async (publicKey: string): Promise<DevicePush> => {
      const subscription = await subscribeDevice(publicKey);
      if (!subscription)
        return Notification.permission === "denied" ? "blocked" : "off";
      try {
        await subscribePush(subscriptionBody(subscription));
        if (session.data) notePushOwner(session.data.user.id);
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
  const busy = turnOn.isPending || turnOff.isPending;
  const note = state ? stateNotes[state] : undefined;
  return (
    <section
      className="cm-card cm-settings-section"
      aria-labelledby="cm-device-heading"
    >
      <h2 id="cm-device-heading" className="cm-section-title">
        On this device
      </h2>
      <p className="cm-muted cm-small">
        What shows in the bell, on this phone or computer too, even when the
        site isn't open. Each browser is turned on on its own.
      </p>
      {key.isPending || state === null ? (
        <p className="cm-muted cm-small" aria-busy="true">
          Checking this browser…
        </p>
      ) : key.isError ? (
        <p role="alert" className="cm-problem">
          {problemOf(key.error)}
        </p>
      ) : !key.data.enabled || !key.data.publicKey ? (
        <p className="cm-note">{communityPushOffText}</p>
      ) : readOnly ? (
        <p className="cm-note">This account can't turn on notifications.</p>
      ) : note ? (
        <p className="cm-note">{note}</p>
      ) : state === "on" ? (
        <>
          <p className="cm-small" role="status">
            On in this browser.
          </p>
          <button
            type="button"
            className="site-btn cm-new"
            data-variant="outline-dark"
            disabled={busy}
            onClick={() => turnOff.mutate()}
          >
            Turn off notifications
          </button>
        </>
      ) : (
        <button
          type="button"
          className="site-btn cm-new"
          disabled={busy}
          onClick={() =>
            key.data.publicKey && turnOn.mutate(key.data.publicKey)
          }
        >
          Turn on notifications
        </button>
      )}
      {(turnOn.isError || turnOff.isError) && (
        <p role="alert" className="cm-problem">
          {problemOf(turnOn.error ?? turnOff.error)}
        </p>
      )}
    </section>
  );
}
