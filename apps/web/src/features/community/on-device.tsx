/*
 * The notifications page's own parts for the installed app (PRD 102, part
 * D): the recent notifications, which the phone tab bar's Notifications
 * opens to, and notifications on this device (web push, device-push.ts).
 * A site without VAPID keys says it isn't set up.
 */
import { communityPushOffText } from "@repo/contracts";
import type { DevicePush } from "../install/device";
import { NotificationItems, useNotificationList } from "./bell";
import { useDevicePush } from "./device-push";
import { problemOf } from "./queries";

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
  const { key, state, publicKey, turnOn, turnOff, busy } =
    useDevicePush(readOnly);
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
          onClick={() => publicKey && turnOn.mutate(publicKey)}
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
