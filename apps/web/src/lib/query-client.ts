import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { ApiError } from "./auth-client";
import { ssrContext } from "./ssr";

// A 401 that means "that code or password was wrong", not "you're signed out".
// The form shows these; sending people to sign-in would lose their place.
const credentialErrors = new Set([
  "INVALID_CODE",
  "INVALID_BACKUP_CODE",
  "INVALID_OTP",
  "INVALID_PASSWORD",
  "INVALID_EMAIL_OR_PASSWORD",
]);
// Pages that are themselves part of signing in.
const signInPages = /^\/(sign-|two-factor|forgot-password|reset-password)/;

function handleUnauthorized(error: unknown) {
  if (
    error instanceof ApiError &&
    error.status === 401 &&
    !(error.code && credentialErrors.has(error.code)) &&
    typeof window !== "undefined" &&
    !signInPages.test(window.location.pathname)
  ) {
    window.location.assign(
      `/sign-in?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`,
    );
  }
}
export function createQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({ onError: handleUnauthorized }),
    mutationCache: new MutationCache({ onError: handleUnauthorized }),
    defaultOptions: {
      queries: {
        // Asked once even when the browser says it's offline: the service
        // worker may answer from a course saved for offline (PRD 137).
        // Retries still wait for the connection.
        networkMode: "offlineFirst",
        staleTime: 30_000,
        gcTime: 300_000,
        retry: (count, error) =>
          !(error instanceof ApiError && error.status < 500) && count < 1,
        refetchOnWindowFocus: true,
      },
      mutations: { retry: false },
    },
  });
}
const browserClient = createQueryClient();
/**
 * The app's query client. During a server render each request has its own
 * (see `lib/ssr.ts`), so this resolves to it; in the browser it is one client.
 */
export const queryClient: QueryClient =
  typeof window === "undefined"
    ? new Proxy(browserClient, {
        get(_target, property) {
          const client = ssrContext()?.queryClient ?? browserClient;
          const value = Reflect.get(client, property, client);
          return typeof value === "function" ? value.bind(client) : value;
        },
      })
    : browserClient;
