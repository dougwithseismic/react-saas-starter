/*
 * What the site's audience forms send (PRD 35): signups, enquiries and
 * download requests, and the landing pages' token posts. Browser globals are
 * read only in handlers and effects, never while rendering, because the
 * public pages are also rendered on the server.
 */
import {
  type ContactInput,
  type DownloadRequestInput,
  okSchema,
  openedDownloadSchema,
  referralCodeSchema,
  referralParam,
  type SubscribeInput,
  subscribeResultSchema,
  subscriptionStateSchema,
  type ToolResultEmailInput,
  type VisitContext,
} from "@repo/contracts";
import { useCallback, useEffect, useRef } from "react";
import { post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";

const landingKey = "audience:landing";
const utmKeys = ["source", "medium", "campaign", "term", "content"] as const;

/**
 * Keeps the campaign tags and referring site of the visit's first page for
 * the tab's session, so a signup three pages later still credits them.
 */
export function rememberLanding() {
  try {
    if (sessionStorage.getItem(landingKey)) return;
    const params = new URLSearchParams(window.location.search);
    const utm: Record<string, string> = {};
    for (const key of utmKeys) {
      const value = params.get(`utm_${key}`)?.slice(0, 100);
      if (value) utm[key] = value;
    }
    sessionStorage.setItem(
      landingKey,
      JSON.stringify({ utm, referrer: document.referrer.slice(0, 300) }),
    );
  } catch {
    // Storage can be blocked; the signup still works without the context.
  }
}

const friendKey = "newsletter:friend";

/**
 * Keeps a newsletter referral code from the address (`?friend=`, PRD 100
 * part B) for the tab's session, so a signup on a later page still counts
 * for the friend who shared the link. The latest link followed wins.
 */
export function rememberFriend() {
  try {
    const code = new URLSearchParams(window.location.search).get(referralParam);
    if (code && referralCodeSchema.safeParse(code).success)
      sessionStorage.setItem(friendKey, code.trim());
  } catch {
    // Storage can be blocked; the signup still works, uncredited.
  }
}

/** The referral code this visit came with, for any newsletter signup. */
export function friendCode(): string | undefined {
  try {
    rememberFriend();
    return sessionStorage.getItem(friendKey) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Where the visitor is and came from; call when a form is sent. */
export function visitContext(): VisitContext {
  rememberLanding();
  let landing: { utm?: VisitContext["utm"]; referrer?: string } = {};
  try {
    landing = JSON.parse(sessionStorage.getItem(landingKey) ?? "{}");
  } catch {}
  return {
    page: window.location.pathname.slice(0, 300),
    ...(landing.referrer ? { referrer: landing.referrer } : {}),
    ...(landing.utm && Object.keys(landing.utm).length
      ? { utm: landing.utm }
      : {}),
  };
}

/**
 * How long the form has been on screen, for the server's bot check. Also
 * remembers the landing page once the first form appears.
 */
export function useFormTimer() {
  const shown = useRef<number | undefined>(undefined);
  useEffect(() => {
    shown.current = performance.now();
    rememberLanding();
  }, []);
  return useCallback(
    () =>
      shown.current === undefined
        ? undefined
        : Math.round(performance.now() - shown.current),
    [],
  );
}

/** The message to show for a failed post. */
export function problem(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 429)
      return "That's a lot of tries from here. Wait a few minutes, then send it again.";
    if (error.status < 500) return error.message;
    // It answered, so the connection is fine: the server had the problem.
    return "Something went wrong on our side. Try again in a moment.";
  }
  return "We couldn't reach the server. Check your connection and try again.";
}

/** A signup, with the newsletter referral code the visit came with. */
export const subscribe = (input: SubscribeInput) =>
  post("/api/audience/subscribe", subscribeResultSchema, {
    ...input,
    referral: input.referral ?? friendCode(),
  });
export const sendEnquiry = (input: ContactInput) =>
  post("/api/audience/contact", okSchema, input);
export const requestDownload = (input: DownloadRequestInput) =>
  post("/api/audience/downloads/request", okSchema, input);

/** A free tool's result; its consent box signs up, credited as `subscribe`. */
export const emailToolResult = (input: ToolResultEmailInput) =>
  post("/api/audience/tools/email", okSchema, {
    ...input,
    referral: input.referral ?? friendCode(),
  });

export const confirmSubscription = (token: string, open?: string) =>
  post("/api/audience/confirm", subscriptionStateSchema, {
    token,
    ...(open ? { open } : {}),
  });
export const unsubscribe = (token: string) =>
  post("/api/audience/unsubscribe", subscriptionStateSchema, { token });
export const resubscribe = (token: string) =>
  post("/api/audience/resubscribe", subscriptionStateSchema, { token });
export const openDownload = (token: string) =>
  post("/api/audience/downloads/open", openedDownloadSchema, { token });
