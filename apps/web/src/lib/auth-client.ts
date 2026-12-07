import { apiKeyClient } from "@better-auth/api-key/client";
import { passkeyClient } from "@better-auth/passkey/client";
import { ssoClient } from "@better-auth/sso/client";
import {
  adminClient,
  inferAdditionalFields,
  lastLoginMethodClient,
  magicLinkClient,
  multiSessionClient,
  organizationClient,
  twoFactorClient,
} from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { stepUpFetch } from "./step-up";

// Set by the router, so a password sign-in that needs a second factor moves
// to /two-factor without a full page load.
let twoFactorRedirect: (() => void) | null = null;
export function onTwoFactorRequired(handler: () => void) {
  twoFactorRedirect = handler;
}

export const authClient = createAuthClient({
  // A server render never signs in; any absolute origin will do there.
  baseURL:
    typeof window === "undefined" ? "http://localhost" : window.location.origin,
  // Admin changes refused for want of a recent passkey ask for it and retry.
  fetchOptions: { customFetchImpl: stepUpFetch },
  plugins: [
    organizationClient(),
    twoFactorClient({
      onTwoFactorRedirect: () => {
        if (twoFactorRedirect) twoFactorRedirect();
        else window.location.assign(`/two-factor${window.location.search}`);
      },
    }),
    passkeyClient(),
    magicLinkClient(),
    multiSessionClient(),
    lastLoginMethodClient(),
    // Impersonation, bans and session revocation. Adds the user's ban fields
    // and the session's impersonatedBy.
    adminClient(),
    // Personal access tokens for the MCP endpoint (account → Access tokens).
    apiKeyClient(),
    // "Sign in with SSO" through an organisation's identity provider. Its
    // settings go through /api/organizations/{id}/sso, not the plugin.
    ssoClient({ domainVerification: { enabled: true } }),
    // The server's app-wide role. It only decides what the menu shows; the
    // server checks it on every admin request. onboardedAt is set when the
    // user finishes the first-run flow. canPublish lets a content editor
    // publish (PRD 83, part B); the server checks that too.
    inferAdditionalFields({
      user: {
        role: { type: "string", required: false, input: false },
        onboardedAt: { type: "date", required: false },
        canPublish: { type: "boolean", required: false, input: false },
      },
    }),
  ],
});
export type Session = typeof authClient.$Infer.Session;
type Result<T> =
  | { data: T; error: null }
  | { data: null; error: { message?: string; status?: number; code?: string } };
export class ApiError extends Error {
  constructor(
    message: string,
    public status = 500,
    public code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export function unwrap<T>(result: Result<T>): T {
  if (result.error)
    throw new ApiError(
      result.error.message ?? "The request could not be completed",
      result.error.status ?? 500,
      result.error.code,
    );
  return result.data;
}
