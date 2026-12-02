/*
 * The line of script that decides a top banner's room before the first
 * paint (room.tsx, PRD 88): it reads this browser's storage and hides the
 * room of a banner that isn't due. Quiet time leaves banners be (PRD 106),
 * so only how often it shows decides. Kept apart from the banner's
 * drawing, so what builds it loads without the site's blocks.
 */
import type { SiteOverlay } from "@repo/contracts";
import { visitKeys, visitTimeout } from "../../../lib/visit";
import { seenKey } from "./seen";

type RoomArgs = {
  /** This overlay's record in storage (seen.ts). */
  key: string;
  cap: string;
  days: number;
  stop: string;
  closes: number;
  wait: number;
  /** The visit (lib/visit.ts) and how long it lasts without a page view. */
  visitKey: string;
  timeout: number;
};

/**
 * Whether this browser shows it on this visit (how often it shows, the
 * rules in seen.ts), run in the server's HTML as a string before the first
 * paint: so nothing from outside it. One not due hides its room; one that
 * is moves the fixed header below it.
 */
function holdRoom(args: RoomArgs) {
  const room = document.currentScript?.previousElementSibling;
  if (!(room instanceof HTMLElement)) return;
  try {
    const now = Date.now();
    const read = (key: string) => {
      try {
        const value = JSON.parse(localStorage.getItem(key) ?? "null");
        return value && typeof value === "object" ? value : {};
      } catch {
        return {};
      }
    };
    // The visit under way; none when the last ran out, as this page then
    // starts one.
    const visit = read(args.visitKey);
    const current =
      typeof visit.lastActive === "number" &&
      now - visit.lastActive < args.timeout
        ? visit.id
        : null;
    const seen = read(args.key);
    const at = typeof seen.at === "number" ? seen.at : null;
    const thisVisit = current != null && seen.visit === current;
    const closed = typeof seen.closes === "number" ? seen.closes : 0;
    const due =
      !(args.stop !== "never" && seen.done === true) &&
      !(args.stop === "acted" && (seen.acted === true || seen.done === true)) &&
      !(args.closes > 0 && closed >= args.closes) &&
      !(
        args.wait > 0 &&
        typeof seen.closedAt === "number" &&
        now - seen.closedAt < args.wait * 864e5
      ) &&
      (args.cap === "always" ||
        (args.cap === "session" && !thisVisit) ||
        (args.cap === "once" && at === null) ||
        (args.cap === "days" &&
          (at === null || now - at >= args.days * 864e5)));
    if (!due) {
      room.hidden = true;
      return;
    }
  } catch {
    // Storage is off: it's due, as the runtime finds it.
  }
  // Measured as the room measures it once the page is up (room.tsx), so
  // taking over writes nothing new unless the size changed.
  document.documentElement.style.setProperty(
    "--site-banner-offset",
    `${room.getBoundingClientRect().height}px`,
  );
}

/** The script that decides a banner's room before the first paint. */
export function roomScript(overlay: SiteOverlay) {
  const { frequency } = overlay.settings;
  const args: RoomArgs = {
    key: seenKey(overlay.id),
    cap: frequency.cap,
    days: frequency.cap === "days" ? frequency.days : 0,
    stop: frequency.stopWhen,
    closes: frequency.closes ?? 0,
    wait: frequency.closeWait ?? 0,
    visitKey: visitKeys.visit,
    timeout: visitTimeout,
  };
  // Safe inside a <script>: nothing in it closes the tag.
  const json = JSON.stringify(args).replace(/</g, "\\u003c");
  return `(${holdRoom.toString()})(${json})`;
}
