/*
 * The site as an app on this device (PRD 102, part D): the service worker
 * (public/sw.js), the member's last lesson kept for the offline page
 * (public/offline.html), what kind of device this is, and web push in
 * this browser. Signing out, or in as someone else, forgets it here
 * (forgetThisDevice).
 */

import { isEmbeddedFrame } from "../../lib/embed-frame";

/** Where the offline page finds the member's last lesson. */
export const offlineLessonKey = "offline-lesson";
/** The lesson's text kept for offline reading, at most. */
const lessonTextLimit = 100_000;

/**
 * Chrome's and Edge's offer to install the site, held for the install
 * prompt (install-prompt.tsx) instead of the browser's own bar: the site
 * asks once a member has come back a few times, never on a first visit.
 */
type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
let heldInstall: InstallEvent | null = null;
export const installOfferEvent = "site:install-offer";

/** The browser's held offer to install, if it made one. */
export function installOffer() {
  return heldInstall;
}

/** Shows the browser's install dialog; whether they installed. */
export async function acceptInstallOffer() {
  const offer = heldInstall;
  if (!offer) return false;
  heldInstall = null;
  await offer.prompt();
  const choice = await offer.userChoice.catch(() => null);
  return choice?.outcome === "accepted";
}

/**
 * Registers the service worker, once the page has loaded, and holds the
 * browser's offer to install. Not in a frame.
 */
export function registerServiceWorker() {
  if (typeof window === "undefined" || isEmbeddedFrame()) return;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    heldInstall = event as InstallEvent;
    window.dispatchEvent(new Event(installOfferEvent));
  });
  window.addEventListener("appinstalled", () => {
    heldInstall = null;
  });
  if (!("serviceWorker" in navigator)) return;
  const register = () =>
    void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

export type OfflineLesson = {
  title: string;
  course: string;
  path: string;
  text: string;
};

/** Keeps the lesson just opened, for the offline page. */
export function rememberLesson(lesson: OfflineLesson) {
  try {
    localStorage.setItem(
      offlineLessonKey,
      JSON.stringify({
        ...lesson,
        text: lesson.text.slice(0, lessonTextLimit),
        at: Date.now(),
      }),
    );
  } catch {
    // Storage refused or full: the offline page goes without it.
  }
}

/** Who turned push on in this browser: it stays on only for them. */
const pushOwnerKey = "push-owner";

/** The member push is on for in this browser, if any. */
export function pushOwner() {
  try {
    return localStorage.getItem(pushOwnerKey);
  } catch {
    return null;
  }
}

/** Notes the member push was just turned on for, in this browser. */
export function notePushOwner(userId: string) {
  try {
    localStorage.setItem(pushOwnerKey, userId);
  } catch {
    // Not kept: the next sign-in or sign-out turns push off here.
  }
}

/**
 * Forgets what this browser kept for the member who's leaving: their last
 * lesson, the pages the service worker kept and, unless they're the one
 * signed in now, the courses they saved for offline (PRD 137). Push stays on only while
 * the member who turned it on is the one signed in now (`stillOwner`, so
 * signing in again after a session ran out keeps it); otherwise it's
 * turned off here, and the push service then tells the server it's gone.
 */
export async function forgetThisDevice(
  stillOwner: (userId: string) => Promise<boolean>,
) {
  try {
    localStorage.removeItem(offlineLessonKey);
  } catch {
    // Nothing kept.
  }
  await import("../offline/store")
    .then(({ forgetUnlessOwner }) => forgetUnlessOwner(stillOwner))
    .catch(() => undefined);
  const owner = pushOwner();
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator))
    return;
  const registration = await navigator.serviceWorker
    .getRegistration()
    .catch(() => undefined);
  registration?.active?.postMessage({ type: "signed-out" });
  if (owner && (await stillOwner(owner).catch(() => false))) return;
  try {
    localStorage.removeItem(pushOwnerKey);
  } catch {
    // Nothing kept.
  }
  await unsubscribeDevice().catch(() => null);
}

/* What kind of device ----------------------------------------------------- */

/** Opened from the home screen, as an app. */
export function isStandalone() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

/** A phone-sized screen. */
export const phoneQuery = "(max-width: 767px)";

/** An iPhone or iPad, where Safari's Share menu adds to the home screen. */
export function isIos() {
  if (typeof navigator === "undefined") return false;
  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    // iPadOS asks for the desktop site and says it's a Mac.
    (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

/* Web push ---------------------------------------------------------------- */

export type DevicePush =
  /** This browser can't show the site's notifications at all. */
  | "unsupported"
  /** iPhone and iPad show them only for a site on the home screen. */
  | "needs-install"
  /** The member said no; only the browser's settings can undo it. */
  | "blocked"
  | "off"
  | "on";

const pushSupported = () =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

/** This browser's push subscription, if it has one. */
async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager?.getSubscription()) ?? null;
}

/** Whether notifications are on in this browser, and its subscription. */
export async function devicePush(): Promise<{
  state: DevicePush;
  subscription: PushSubscription | null;
}> {
  if (!pushSupported())
    return {
      state: isIos() && !isStandalone() ? "needs-install" : "unsupported",
      subscription: null,
    };
  if (Notification.permission === "denied")
    return { state: "blocked", subscription: null };
  const subscription = await currentSubscription();
  return {
    state: subscription && Notification.permission === "granted" ? "on" : "off",
    subscription,
  };
}

/** The VAPID key as the bytes `subscribe` takes. */
function keyBytes(key: string) {
  const padded = `${key}${"=".repeat((4 - (key.length % 4)) % 4)}`
    .replaceAll("-", "+")
    .replaceAll("_", "/");
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function sameBytes(kept: ArrayBuffer | null, key: Uint8Array) {
  if (!kept || kept.byteLength !== key.length) return false;
  const bytes = new Uint8Array(kept);
  return key.every((byte, index) => bytes[index] === byte);
}

/** What the server is sent: the endpoint and the browser's keys. */
export function subscriptionBody(subscription: PushSubscription) {
  const json = subscription.toJSON();
  return {
    endpoint: subscription.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
  };
}

/**
 * Asks the browser, after the member tapped "Turn on notifications", and
 * subscribes. Null when they said no. A subscription made with another
 * key (the site's VAPID keys changed) is replaced: pushes signed with the
 * new key wouldn't reach it.
 */
export async function subscribeDevice(publicKey: string) {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return null;
  const registration = await navigator.serviceWorker.ready;
  const key = keyBytes(publicKey);
  const existing = await registration.pushManager.getSubscription();
  if (existing && sameBytes(existing.options.applicationServerKey, key))
    return existing;
  await existing?.unsubscribe().catch(() => false);
  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
}

/** Turns push off in this browser; the endpoint it had, if any. */
export async function unsubscribeDevice() {
  const subscription = await currentSubscription();
  if (!subscription) return null;
  const { endpoint } = subscription;
  await subscription.unsubscribe().catch(() => false);
  return endpoint;
}
