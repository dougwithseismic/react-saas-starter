import { useCallback, useRef } from "react";
import { ApiError } from "../../lib/auth-client";

/** Runs saves one after another, so a slow one never lands after a later one. */
export function useSerial() {
  const last = useRef<Promise<unknown>>(Promise.resolve());
  return useCallback(<T>(run: () => Promise<T>): Promise<T> => {
    const next = last.current.then(run, run);
    last.current = next.catch(() => undefined);
    return next;
  }, []);
}

/** A version clash, as the editor's autosave knows it. */
export const clash = (error: unknown) =>
  error instanceof ApiError && error.status === 409
    ? new ApiError(error.message, 409, "CONFLICT")
    : error;

/** A campaign's or post's footer: why they get it, and its two links. */
export const subscriberReason = (siteName: string) =>
  `You're getting this because you subscribed to ${siteName || "this site"}.`;
export const subscriberLinks = [
  { href: "#", label: "Manage what you get" },
  { href: "#", label: "Unsubscribe" },
];
