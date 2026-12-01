import { authMethodsResponseSchema } from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { authClient, unwrap } from "../../lib/auth-client";
export const sessionKey = ["auth", "session"] as const;
export const sessionOptions = queryOptions({
  queryKey: sessionKey,
  queryFn: async ({ signal }) =>
    unwrap(await authClient.getSession({ fetchOptions: { signal } })),
  staleTime: 0,
  retry: false,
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

/** Where to go after signing in: a same-origin `redirect`, or the dashboard. */
export function safeRedirect(target: string | null | undefined) {
  return target?.startsWith("/") &&
    !target.startsWith("//") &&
    !target.includes("\\")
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
