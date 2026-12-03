import { readOnlyMessage } from "@repo/contracts";
import { ApiError } from "../../lib/auth-client";

// Better Auth's error codes, said the way a person would want to hear them:
// what happened and what to do next.
const messages: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD:
    "Invalid email or password. Check both, or reset your password.",
  INVALID_PASSWORD: "That password isn't right.",
  USER_ALREADY_EXISTS:
    "An account with this email already exists. Sign in instead.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
    "An account with this email already exists. Sign in instead.",
  EMAIL_NOT_VERIFIED: "Verify your email first. We've sent you a new link.",
  PASSWORD_TOO_SHORT: "Use a longer password: at least 12 characters.",
  PASSWORD_TOO_LONG: "That password is too long.",
  PASSWORD_COMPROMISED:
    "That password has appeared in a data breach. Choose a different one.",
  INVALID_TOKEN: "This link is invalid or has expired. Ask for a new one.",
  INVALID_CODE:
    "That code isn't right. Check your authenticator and try again.",
  INVALID_TWO_FACTOR_COOKIE:
    "Your sign-in timed out. Sign in again to get a new code.",
  INVALID_BACKUP_CODE: "That backup code isn't right, or it was already used.",
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE:
    "Too many attempts. Sign in again to get a new code.",
  OTP_HAS_EXPIRED: "That code has expired. Ask for a new one.",
  SESSION_EXPIRED: "For your security, sign in again to do that.",
  CREDENTIAL_ACCOUNT_NOT_FOUND:
    "This account signs in another way. Use Google, GitHub, a passkey or an email link.",
  SOCIAL_ACCOUNT_ALREADY_LINKED:
    "That account is already linked to another user.",
  FAILED_TO_UNLINK_LAST_ACCOUNT:
    "That's your only way to sign in. Add a password or another account first.",
  ORGANIZATION_ALREADY_EXISTS: "That address is taken. Try another.",
  ORGANIZATION_SLUG_ALREADY_TAKEN: "That address is taken. Try another.",
  YOU_ARE_NOT_ALLOWED_TO_CREATE_A_NEW_ORGANIZATION:
    "You can't create another organisation on this account.",
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: "Already in the organisation.",
  USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION:
    "Already invited: resend it from Pending invitations.",
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE:
    "Only owners can invite someone as an owner.",
  INVITATION_LIMIT_REACHED:
    "This organisation has too many open invitations. Revoke a few first.",
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER:
    "You're the only owner. Make someone else an owner, or transfer ownership, first.",
  YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER:
    "The organisation needs an owner. Make someone else an owner first.",
  YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER:
    "Only owners can change an owner's role.",
  // The server's own words for the read-only demo (PRD 106).
  READ_ONLY: `${readOnlyMessage}.`,
  PASSKEY_REQUIRED:
    "Admin changes need a passkey sign-in from the last 15 minutes.",
  PASSKEY_SETUP_REQUIRED:
    "Add a passkey to your account to make admin changes.",
  IMPERSONATING:
    "Not while impersonating: sign-in, billing and deletion stay with the account's owner.",
  SESSION_NOT_FRESH:
    "For your security, sign in again (within the last day) to add a passkey.",
  SSO_REQUIRED:
    "Your organisation signs in with single sign-on. Choose “Sign in with SSO” and use your work email.",
  OWNER_REQUIRED: "Only the organisation's owners can manage single sign-on.",
  YOU_CANNOT_BAN_YOURSELF: "You can't ban yourself.",
  YOU_CANNOT_IMPERSONATE_ADMINS: "Admins can't be impersonated.",
};

/** A sentence to show for any error from Better Auth or the API. */
export function friendlyAuthError(error: unknown): string {
  if (error instanceof ApiError) {
    const known = error.code ? messages[error.code] : undefined;
    if (known) return known;
    if (error.status === 429)
      return "Too many attempts. Wait a minute, then try again.";
    if (error.status === 403 && /read.?only|demo/i.test(error.message))
      return messages.READ_ONLY ?? error.message;
    return error.message;
  }
  if (error instanceof DOMException && error.name === "NotAllowedError")
    return "The passkey prompt was closed or timed out. Try again.";
  if (error instanceof TypeError && /fetch/i.test(error.message))
    return "We couldn't reach the server. Check your connection and try again.";
  if (error instanceof Error) return error.message;
  return "Something went wrong. Try again.";
}
