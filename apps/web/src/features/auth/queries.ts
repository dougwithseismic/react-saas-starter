import { authMethodsResponseSchema } from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { authClient, unwrap } from "../../lib/auth-client";
import {
  borrowedSession,
  framedSession,
  lendSession,
} from "../../lib/frame-session";
import { queryClient } from "../../lib/query-client";
import { noteSignedIn } from "../../lib/signed-in-hint";
export const sessionKey = ["auth", "session"] as const;
const fetchSession = async (signal: AbortSignal) =>
  unwrap(await authClient.getSession({ fetchOptions: { signal } }));
export const sessionOptions = queryOptions({
  queryKey: sessionKey,
  // A frame in Admin → Design or on /ui-kit takes the session of the page
  // around it, or that it has none (lib/frame-session.ts), and keeps it
  // while it's drawn.
  queryFn: async ({ signal }) => {
    const borrowed = borrowedSession() as
      | Awaited<ReturnType<typeof fetchSession>>
      | undefined;
    return borrowed !== undefined ? borrowed : fetchSession(signal);
  },
  staleTime: framedSession ? Number.POSITIVE_INFINITY : 0,
  retry: false,
});
lendSession(() => queryClient.getQueryData(sessionKey));
// Each read of the session keeps the first paint's hint in step with it
// (lib/signed-in-hint.ts): the site's header shows "Your account" or the
// visitor's button from it. Not in a frame, which draws the site as a
// visitor sees it.
if (typeof window !== "undefined" && window.self === window.top)
  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    const [area, what, ...rest] = event.query.queryKey;
    if (area !== sessionKey[0] || what !== sessionKey[1] || rest.length) return;
    const session = event.query.state.data as { user?: unknown } | null;
    noteSignedIn(Boolean(session?.user));
  });

/** Which sign-in methods this deployment has configured (public). */
export const authMethodsOptions = queryOptions({
  queryKey: ["auth-methods"],
  queryFn: ({ signal }) =>
    api("/api/auth-methods", authMethodsResponseSchema, signal),
  staleTime: 5 * 60_000,
  retry: false,
});

/** Every account signed in on this browser (multi-session). */
export const deviceSessionsOptions = queryOptions({
  queryKey: ["auth", "device-sessions"],
  queryFn: async ({ signal }) =>
    unwrap(
      await authClient.multiSession.listDeviceSessions({
        fetchOptions: { signal },
      }),
    ),
  staleTime: 30_000,
});

export const organisationsOptions = queryOptions({
  queryKey: ["organisations"],
  queryFn: async ({ signal }) =>
    unwrap(await authClient.organization.list({ fetchOptions: { signal } })),
  staleTime: 30_000,
});

export const passkeysOptions = queryOptions({
  queryKey: ["account", "passkeys"],
  queryFn: async ({ signal }) =>
    unwrap(
      await authClient.passkey.listUserPasskeys({ fetchOptions: { signal } }),
    ),
});

export const linkedAccountsOptions = queryOptions({
  queryKey: ["account", "linked"],
  queryFn: async ({ signal }) =>
    unwrap(await authClient.listAccounts({ fetchOptions: { signal } })),
});

/**
 * Where to go after signing in: a same-origin `redirect`, or the dashboard.
 * Never one with a control character: a URL parser drops tabs and line
 * breaks, so `/\t/evil.example` would read as `//evil.example`.
 */
export function safeRedirect(target: string | null | undefined) {
  return target?.startsWith("/") &&
    !target.startsWith("//") &&
    !target.includes("\\") &&
    !/\p{Cc}/u.test(target)
    ? target
    : "/dashboard";
}

/**
 * Where a new account goes after a social, magic-link or SSO sign-up:
 * onboarding, with the `redirect` it came with when that's safe, so a
 * paywall's sign-up still comes back to its page (and its checkout).
 */
export function newUserCallback(
  origin: string,
  redirect: string | null | undefined,
) {
  return redirect && safeRedirect(redirect) === redirect
    ? `${origin}/onboarding?redirect=${encodeURIComponent(redirect)}`
    : `${origin}/onboarding`;
}
