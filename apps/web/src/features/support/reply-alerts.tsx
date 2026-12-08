/*
 * Telling a signed-in customer the team replied (PRD 140, part B2): the
 * switch for the short sound a reply makes while the site or app is open
 * (reply-sound.ts; kept in this browser), and "Turn on notifications" for
 * when it isn't: web push from PRD 102, part D, which the server sends ten
 * seconds after a reply they haven't read (modules/support/service.ts).
 */
import { isReadOnly } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Bell, Volume2, VolumeX } from "lucide-react";
import { useUiStore } from "../../stores/ui-store";
import { sessionOptions } from "../auth/queries";
import { useDevicePush } from "../community/device-push";
import { problemOf } from "../community/queries";
import "./reply-alerts.css";

/** The panel's switch for the reply sound. */
export function ReplySoundToggle({ className }: { className?: string }) {
  const muted = useUiStore((state) => state.supportSoundMuted);
  const setMuted = useUiStore((state) => state.setSupportSoundMuted);
  return (
    <button
      type="button"
      className={className}
      aria-label="Mute the reply sound"
      aria-pressed={muted}
      title={muted ? "The reply sound is off" : "Mute the reply sound"}
      onClick={() => setMuted(!muted)}
    >
      {muted ? <VolumeX aria-hidden="true" /> : <Volume2 aria-hidden="true" />}
    </button>
  );
}

/**
 * "Turn on notifications", for a signed-in customer whose browser can get
 * them and hasn't: nothing once it's on, blocked, or the site has no push.
 */
export function ReplyPushOffer({ className }: { className?: string }) {
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  // Only whether it's on: the notifications page keeps the server's copy.
  const push = useDevicePush(readOnly, { resend: false });
  if (readOnly || !push.publicKey || push.state !== "off") return null;
  const { publicKey } = push;
  return (
    <div className={className ?? "support-push"}>
      <Bell aria-hidden="true" />
      <p>Get a notification on this device when we reply.</p>
      <button
        type="button"
        className="support-link"
        disabled={push.busy}
        onClick={() => push.turnOn.mutate(publicKey)}
      >
        Turn on notifications
      </button>
      {push.turnOn.isError && (
        <p role="alert" className="support-push-problem">
          {problemOf(push.turnOn.error)}
        </p>
      )}
    </div>
  );
}
